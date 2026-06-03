import hashlib
import json
import math
import os
import re
import time
import uuid
from decimal import Decimal
from typing import Any

import boto3

s3 = boto3.client("s3")
bedrock = boto3.client("bedrock-runtime")
dynamodb = boto3.resource("dynamodb")

BUCKET = os.environ["DOCUMENTS_BUCKET"]
TABLE_NAME = os.environ["LIBRARY_TABLE"]
USE_BEDROCK = os.environ.get("USE_BEDROCK", "false").lower() == "true"
ALLOW_LOCAL_MODEL_FALLBACK = os.environ.get("ALLOW_LOCAL_MODEL_FALLBACK", "true").lower() == "true"
EMBEDDING_MODEL_ID = os.environ.get("EMBEDDING_MODEL_ID", "amazon.titan-embed-text-v2:0")
TEXT_MODEL_ID = os.environ.get("TEXT_MODEL_ID", "anthropic.claude-3-haiku-20240307-v1:0")
MAX_DOCUMENT_BYTES = int(os.environ.get("MAX_DOCUMENT_BYTES", "20971520"))
MAX_DOCUMENT_CHUNKS = int(os.environ.get("MAX_DOCUMENT_CHUNKS", "800"))
MAX_LIBRARY_CHUNKS = int(os.environ.get("MAX_LIBRARY_CHUNKS", "3000"))
CHUNK_SIZE = int(os.environ.get("CHUNK_SIZE", "1200"))
CHUNK_OVERLAP = int(os.environ.get("CHUNK_OVERLAP", "180"))
ANSWER_SOURCE_LIMIT = int(os.environ.get("ANSWER_SOURCE_LIMIT", "5"))
MAX_SOURCES_PER_DOCUMENT = int(os.environ.get("MAX_SOURCES_PER_DOCUMENT", "3"))

table = dynamodb.Table(TABLE_NAME)


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    failures = []
    for record in event.get("Records", []):
        message_id = record.get("messageId", "unknown")
        try:
            _process_record(record)
        except Exception as exc:
            failures.append({"itemIdentifier": message_id})
            _log("worker.record_failed", {"messageId": message_id, "error": str(exc)})

    return {"batchItemFailures": failures}


def _process_record(record: dict[str, Any]) -> None:
    message = json.loads(record["body"])
    job_type = message.get("jobType")
    user_id = message["userId"]
    job_id = message["jobId"]
    started_at = _now_ms()

    try:
        _set_job_status(user_id, job_id, "PROCESSING", {"phase": "STARTED"})
        _emit_job_event(user_id, job_id, "job.started", "Worker Lambda가 작업을 시작했습니다.", {"jobType": job_type})
        if job_type == "DOCUMENT_INGEST":
            _ingest_document(message)
        elif job_type == "QUESTION_ANSWER":
            _answer_question(message)
        else:
            raise ValueError(f"Unsupported job type: {job_type}")
        _set_job_status(user_id, job_id, "DONE")
        _emit_job_event(
            user_id,
            job_id,
            "job.done",
            "작업이 완료되었습니다.",
            {"jobType": job_type, "durationMs": _now_ms() - started_at},
        )
    except Exception as exc:
        _set_job_status(user_id, job_id, "FAILED", {"error": str(exc)})
        if document_id := message.get("documentId"):
            _set_document_status(user_id, document_id, "FAILED", str(exc))
        failure_payload = {"error": str(exc), "durationMs": _now_ms() - started_at}
        _emit_job_event(user_id, job_id, "job.failed", "작업 처리 중 오류가 발생했습니다.", failure_payload)
        _log("worker.error", {"jobId": job_id, "jobType": job_type, **failure_payload})
        raise


def _ingest_document(message: dict[str, Any]) -> None:
    user_id = message["userId"]
    job_id = message["jobId"]
    document_id = message["documentId"]
    object_key = message["objectKey"]
    document = _get_document(user_id, document_id)
    title = document.get("title", object_key.split("/")[-1])
    collection = document.get("collection", "default")

    _set_document_status(user_id, document_id, "PROCESSING")
    _set_job_status(user_id, job_id, "PROCESSING", {"phase": "FETCHING_DOCUMENT"})
    _emit_job_event(
        user_id,
        job_id,
        "document.fetching",
        "S3에서 원본 문서를 읽고 있습니다.",
        {"documentId": document_id, "objectKey": object_key},
    )
    obj = s3.get_object(Bucket=BUCKET, Key=object_key)
    raw = obj["Body"].read()
    if len(raw) > MAX_DOCUMENT_BYTES:
        raise ValueError(f"document exceeds {MAX_DOCUMENT_BYTES} byte limit")
    _set_job_status(user_id, job_id, "PROCESSING", {"phase": "EXTRACTING_TEXT"})
    text = _extract_text(raw, title)
    chunks = _chunk_text(text)
    if len(chunks) > MAX_DOCUMENT_CHUNKS:
        raise ValueError(f"document exceeds {MAX_DOCUMENT_CHUNKS} chunk limit")
    _emit_job_event(
        user_id,
        job_id,
        "document.extracted",
        "문서 텍스트를 chunk로 나누었습니다.",
        {"documentId": document_id, "chunkCount": len(chunks)},
    )

    _set_job_status(user_id, job_id, "PROCESSING", {"phase": "EMBEDDING_CHUNKS"})
    _delete_document_chunks(user_id, document_id)
    for index, chunk in enumerate(chunks):
        chunk_id = f"chunk-{index:04d}"
        embedding = _embed_text(chunk)
        table.put_item(
            Item={
                "pk": f"USER#{user_id}",
                "sk": f"CHUNK#{document_id}#{chunk_id}",
                "type": "CHUNK",
                "userId": user_id,
                "documentId": document_id,
                "chunkId": chunk_id,
                "collection": collection,
                "title": title,
                "text": chunk,
                "embedding": [_decimal(value) for value in embedding],
                "createdAt": _now(),
            }
        )

    _emit_job_event(
        user_id,
        job_id,
        "document.embedded",
        "모든 chunk embedding을 저장했습니다.",
        {"documentId": document_id, "chunkCount": len(chunks)},
    )

    table.update_item(
        Key={"pk": f"USER#{user_id}", "sk": f"DOC#{document_id}"},
        UpdateExpression="SET #status = :status, chunkCount = :chunkCount, updatedAt = :updatedAt",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={
            ":status": "DONE",
            ":chunkCount": len(chunks),
            ":updatedAt": _now(),
        },
    )
    _log("document.ingested", {"userId": user_id, "documentId": document_id, "chunkCount": len(chunks)})


def _answer_question(message: dict[str, Any]) -> None:
    user_id = message["userId"]
    job_id = message["jobId"]
    question = message["question"]
    collection = message.get("collection")
    history = _validate_history(message.get("history", []))
    _set_job_status(user_id, job_id, "PROCESSING", {"phase": "LOADING_MEMORY"})
    chunks = _load_chunks(user_id, collection)
    _emit_job_event(
        user_id,
        job_id,
        "question.memory_loaded",
        "사용자 도서관의 chunk 기억을 불러왔습니다.",
        {"chunkCount": len(chunks), "collection": collection or "ALL"},
    )
    _set_job_status(user_id, job_id, "PROCESSING", {"phase": "RETRIEVING_SOURCES"})
    query_embedding = _embed_text(_retrieval_query(question, history))
    ranked = _select_sources(_rank_chunks(query_embedding, chunks), ANSWER_SOURCE_LIMIT)
    _emit_job_event(
        user_id,
        job_id,
        "question.sources_ranked",
        "질문과 가까운 근거 chunk를 찾았습니다.",
        {"sourceCount": len(ranked)},
    )
    _set_job_status(user_id, job_id, "PROCESSING", {"phase": "GENERATING_ANSWER"})
    answer = _generate_answer(question, ranked, history)

    table.update_item(
        Key={"pk": f"USER#{user_id}", "sk": f"JOB#{job_id}"},
        UpdateExpression="SET answer = :answer, sources = :sources, updatedAt = :updatedAt",
        ExpressionAttributeValues={
            ":answer": answer,
            ":sources": [
                {
                    "documentId": item["documentId"],
                    "chunkId": item["chunkId"],
                    "title": item.get("title", ""),
                    "text": item.get("text", "")[:600],
                    "score": _decimal(score),
                }
                for score, item in ranked
            ],
            ":updatedAt": _now(),
        },
    )
    _log("question.answered", {"userId": user_id, "jobId": job_id, "sourceCount": len(ranked)})


def _validate_history(raw_history: Any) -> list[dict[str, str]]:
    if not isinstance(raw_history, list):
        return []
    turns = []
    for item in raw_history:
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        content = str(item.get("content", "")).strip()
        if role in {"assistant", "user"} and content:
            turns.append({"role": role, "content": content[:1200]})
    return turns[-6:]


def _retrieval_query(question: str, history: list[dict[str, str]]) -> str:
    if not history:
        return question
    recent_context = " ".join(turn["content"] for turn in history[-3:])
    return f"{recent_context} {question}"


def _extract_text(raw: bytes, file_name: str) -> str:
    lower_name = file_name.lower()
    if lower_name.endswith(".pdf"):
        try:
            from pypdf import PdfReader
            from io import BytesIO

            reader = PdfReader(BytesIO(raw))
            return "\n".join(page.extract_text() or "" for page in reader.pages)
        except Exception as exc:
            _log("pdf.extract_failed", {"fileName": file_name, "error": str(exc)})
            raise ValueError("could not extract text from PDF") from exc
    return raw.decode("utf-8", errors="ignore")


def _chunk_text(text: str, chunk_size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        raise ValueError("document does not contain extractable text")
    if chunk_size <= overlap:
        raise ValueError("chunk size must be greater than overlap")

    chunks = []
    start = 0
    while start < len(cleaned):
        end = min(start + chunk_size, len(cleaned))
        chunks.append(cleaned[start:end])
        if end == len(cleaned):
            break
        start = max(0, end - overlap)
    return chunks


def _embed_text(text: str) -> list[float]:
    if USE_BEDROCK:
        try:
            response = bedrock.invoke_model(
                modelId=EMBEDDING_MODEL_ID,
                body=json.dumps({"inputText": text[:8000]}),
                contentType="application/json",
                accept="application/json",
            )
            payload = json.loads(response["body"].read())
            embedding = payload.get("embedding")
            if embedding:
                return [float(value) for value in embedding]
        except Exception as exc:
            _log("bedrock.embedding_fallback", {"error": str(exc)})
            if not ALLOW_LOCAL_MODEL_FALLBACK:
                raise
    return _hash_embedding(text)


def _hash_embedding(text: str, dimensions: int = 64) -> list[float]:
    vector = [0.0] * dimensions
    for token in re.findall(r"[\w가-힣]+", text.lower()):
        digest = hashlib.sha256(token.encode("utf-8")).digest()
        index = int.from_bytes(digest[:2], "big") % dimensions
        sign = 1.0 if digest[2] % 2 else -1.0
        vector[index] += sign
    norm = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / norm for value in vector]


def _load_chunks(user_id: str, collection: str | None = None) -> list[dict[str, Any]]:
    chunks = _query_items(user_id, "CHUNK#", MAX_LIBRARY_CHUNKS)
    if collection:
        chunks = [chunk for chunk in chunks if chunk.get("collection") == collection]
    return chunks


def _rank_chunks(query_embedding: list[float], chunks: list[dict[str, Any]]) -> list[tuple[float, dict[str, Any]]]:
    ranked = []
    for chunk in chunks:
        embedding = [float(value) for value in chunk.get("embedding", [])]
        ranked.append((_cosine(query_embedding, embedding), chunk))
    ranked.sort(key=lambda pair: pair[0], reverse=True)
    return ranked


def _select_sources(
    ranked: list[tuple[float, dict[str, Any]]],
    limit: int,
) -> list[tuple[float, dict[str, Any]]]:
    selected = []
    per_document: dict[str, int] = {}

    for score, chunk in ranked:
        document_id = chunk.get("documentId", "")
        if per_document.get(document_id, 0) >= MAX_SOURCES_PER_DOCUMENT:
            continue
        selected.append((score, chunk))
        per_document[document_id] = per_document.get(document_id, 0) + 1
        if len(selected) >= limit:
            break

    if len(selected) < limit:
        selected_keys = {(item.get("documentId"), item.get("chunkId")) for _score, item in selected}
        for score, chunk in ranked:
            key = (chunk.get("documentId"), chunk.get("chunkId"))
            if key in selected_keys:
                continue
            selected.append((score, chunk))
            if len(selected) >= limit:
                break

    return selected


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b:
        return 0.0
    limit = min(len(a), len(b))
    dot = sum(a[i] * b[i] for i in range(limit))
    norm_a = math.sqrt(sum(value * value for value in a[:limit])) or 1.0
    norm_b = math.sqrt(sum(value * value for value in b[:limit])) or 1.0
    return dot / (norm_a * norm_b)


def _generate_answer(
    question: str,
    ranked: list[tuple[float, dict[str, Any]]],
    history: list[dict[str, str]] | None = None,
) -> str:
    if not ranked:
        return "아직 연결된 자료를 찾지 못했어요. 자료를 더 업로드하거나 검색어를 바꿔보세요."
    context = "\n\n".join(
        f"[{index + 1}] {item.get('title', 'source')} / {item.get('chunkId')}\n{item.get('text', '')[:900]}"
        for index, (_score, item) in enumerate(ranked)
    )
    conversation_context = _format_history(history or [])
    if USE_BEDROCK:
        try:
            response = bedrock.invoke_model(
                modelId=TEXT_MODEL_ID,
                body=json.dumps(
                    {
                        "anthropic_version": "bedrock-2023-05-31",
                        "max_tokens": 1200,
                        "messages": [
                            {
                                "role": "user",
                                "content": (
                                    "너는 CloudShelf의 개인 지식 회상 에이전트야. "
                                    "최근 대화 맥락으로 지시어와 후속 질문을 해석해. "
                                    "아래 근거를 우선 사용하고, 사용자의 요청이 일반 개념 보강을 요구하면 "
                                    "일반 지식은 '보강 설명'이라고 분리해서 짧게 덧붙여. "
                                    "관련 출처 번호를 함께 언급해. "
                                    "여러 자료가 함께 등장하면 공통점과 차이점을 나눠서 설명해. "
                                    "답변은 완성된 문장으로 끝내고, 너무 길어질 때는 핵심 항목 위주로 마무리해.\n\n"
                                    f"최근 대화:\n{conversation_context or '(없음)'}\n\n"
                                    f"질문: {question}\n\n근거:\n{context}"
                                ),
                            }
                        ],
                    }
                ),
                contentType="application/json",
                accept="application/json",
            )
            payload = json.loads(response["body"].read())
            content = payload.get("content", [])
            if content:
                return content[0].get("text", "")
        except Exception as exc:
            _log("bedrock.answer_fallback", {"error": str(exc)})
            if not ALLOW_LOCAL_MODEL_FALLBACK:
                raise

    source_titles = ", ".join(item.get("title", "자료") for _score, item in ranked[:3])
    return f"관련 자료를 찾았습니다: {source_titles}. 상위 근거 chunk를 확인해보세요."


def _format_history(history: list[dict[str, str]]) -> str:
    labels = {"assistant": "C", "user": "사용자"}
    return "\n".join(f"{labels.get(turn['role'], turn['role'])}: {turn['content']}" for turn in history[-6:])


def _get_document(user_id: str, document_id: str) -> dict[str, Any]:
    response = table.get_item(Key={"pk": f"USER#{user_id}", "sk": f"DOC#{document_id}"})
    return response.get("Item") or {}


def _set_document_status(user_id: str, document_id: str, status: str, error: str | None = None) -> None:
    expression = "SET #status = :status, updatedAt = :updatedAt"
    values = {":status": status, ":updatedAt": _now()}
    if error:
        expression += ", #error = :error"
        values[":error"] = error
    else:
        expression += " REMOVE #error"
    table.update_item(
        Key={"pk": f"USER#{user_id}", "sk": f"DOC#{document_id}"},
        UpdateExpression=expression,
        ExpressionAttributeNames={"#status": "status", "#error": "error"},
        ExpressionAttributeValues=values,
    )


def _delete_document_chunks(user_id: str, document_id: str) -> None:
    chunks = _query_items(user_id, f"CHUNK#{document_id}#", MAX_DOCUMENT_CHUNKS + 1)
    with table.batch_writer() as batch:
        for chunk in chunks:
            batch.delete_item(Key={"pk": chunk["pk"], "sk": chunk["sk"]})


def _query_items(user_id: str, sort_key_prefix: str, limit: int) -> list[dict[str, Any]]:
    items = []
    exclusive_start_key = None
    while len(items) < limit:
        request = {
            "KeyConditionExpression": "pk = :pk AND begins_with(sk, :sk)",
            "ExpressionAttributeValues": {":pk": f"USER#{user_id}", ":sk": sort_key_prefix},
            "Limit": limit - len(items),
        }
        if exclusive_start_key:
            request["ExclusiveStartKey"] = exclusive_start_key
        response = table.query(**request)
        items.extend(response.get("Items", []))
        exclusive_start_key = response.get("LastEvaluatedKey")
        if not exclusive_start_key:
            break
    return items


def _set_job_status(user_id: str, job_id: str, status: str, extra: dict[str, Any] | None = None) -> None:
    names = {"#status": "status"}
    values = {":status": status, ":updatedAt": _now()}
    expression = "SET #status = :status, updatedAt = :updatedAt"
    if extra:
        for key, value in extra.items():
            names[f"#{key}"] = key
            values[f":{key}"] = value
            expression += f", #{key} = :{key}"
    table.update_item(
        Key={"pk": f"USER#{user_id}", "sk": f"JOB#{job_id}"},
        UpdateExpression=expression,
        ExpressionAttributeNames=names,
        ExpressionAttributeValues=values,
    )


def _emit_job_event(
    user_id: str,
    job_id: str,
    event_name: str,
    message: str,
    payload: dict[str, Any] | None = None,
) -> None:
    created_at = _now_ms()
    item = {
        "pk": f"USER#{user_id}",
        "sk": f"EVENT#{job_id}#{created_at}#{uuid.uuid4().hex[:6]}",
        "type": "JOB_EVENT",
        "jobId": job_id,
        "eventName": event_name,
        "message": message,
        "payload": payload or {},
        "createdAt": created_at,
    }
    table.put_item(Item=item)
    _log(event_name, {"userId": user_id, "jobId": job_id, **(payload or {})})


def _decimal(value: float) -> Decimal:
    return Decimal(str(round(value, 8)))


def _now() -> int:
    return int(time.time())


def _now_ms() -> int:
    return int(time.time() * 1000)


def _log(event_name: str, payload: dict[str, Any]) -> None:
    print(json.dumps({"event": event_name, **payload}, ensure_ascii=False, default=str))
