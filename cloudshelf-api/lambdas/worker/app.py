import hashlib
import json
import math
import os
import re
import time
from decimal import Decimal
from typing import Any

import boto3

s3 = boto3.client("s3")
bedrock = boto3.client("bedrock-runtime")
dynamodb = boto3.resource("dynamodb")

BUCKET = os.environ["DOCUMENTS_BUCKET"]
TABLE_NAME = os.environ["LIBRARY_TABLE"]
USE_BEDROCK = os.environ.get("USE_BEDROCK", "false").lower() == "true"
EMBEDDING_MODEL_ID = os.environ.get("EMBEDDING_MODEL_ID", "amazon.titan-embed-text-v2:0")
TEXT_MODEL_ID = os.environ.get("TEXT_MODEL_ID", "anthropic.claude-3-haiku-20240307-v1:0")

table = dynamodb.Table(TABLE_NAME)


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    for record in event.get("Records", []):
        message = json.loads(record["body"])
        job_type = message.get("jobType")
        user_id = message["userId"]
        job_id = message["jobId"]

        try:
            _set_job_status(user_id, job_id, "PROCESSING")
            if job_type == "DOCUMENT_INGEST":
                _ingest_document(message)
            elif job_type == "QUESTION_ANSWER":
                _answer_question(message)
            else:
                raise ValueError(f"Unsupported job type: {job_type}")
            _set_job_status(user_id, job_id, "DONE")
        except Exception as exc:
            _set_job_status(user_id, job_id, "FAILED", {"error": str(exc)})
            _log("worker.error", {"jobId": job_id, "jobType": job_type, "error": str(exc)})
            raise

    return {"ok": True}


def _ingest_document(message: dict[str, Any]) -> None:
    user_id = message["userId"]
    document_id = message["documentId"]
    object_key = message["objectKey"]
    document = _get_document(user_id, document_id)
    title = document.get("title", object_key.split("/")[-1])

    _set_document_status(user_id, document_id, "PROCESSING")
    obj = s3.get_object(Bucket=BUCKET, Key=object_key)
    raw = obj["Body"].read()
    text = _extract_text(raw, title)
    chunks = _chunk_text(text)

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
              "title": title,
              "text": chunk,
              "embedding": [_decimal(value) for value in embedding],
              "createdAt": _now(),
          }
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
    chunks = _load_chunks(user_id)
    query_embedding = _embed_text(question)
    ranked = _rank_chunks(query_embedding, chunks)[:5]
    answer = _generate_answer(question, ranked)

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
            return ""
    return raw.decode("utf-8", errors="ignore")


def _chunk_text(text: str, chunk_size: int = 900, overlap: int = 160) -> list[str]:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return ["문서에서 텍스트를 추출하지 못했습니다."]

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


def _load_chunks(user_id: str) -> list[dict[str, Any]]:
    response = table.query(
        KeyConditionExpression="pk = :pk AND begins_with(sk, :sk)",
        ExpressionAttributeValues={":pk": f"USER#{user_id}", ":sk": "CHUNK#"},
        Limit=500,
    )
    return response.get("Items", [])


def _rank_chunks(query_embedding: list[float], chunks: list[dict[str, Any]]) -> list[tuple[float, dict[str, Any]]]:
    ranked = []
    for chunk in chunks:
        embedding = [float(value) for value in chunk.get("embedding", [])]
        ranked.append((_cosine(query_embedding, embedding), chunk))
    ranked.sort(key=lambda pair: pair[0], reverse=True)
    return ranked


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b:
        return 0.0
    limit = min(len(a), len(b))
    dot = sum(a[i] * b[i] for i in range(limit))
    norm_a = math.sqrt(sum(value * value for value in a[:limit])) or 1.0
    norm_b = math.sqrt(sum(value * value for value in b[:limit])) or 1.0
    return dot / (norm_a * norm_b)


def _generate_answer(question: str, ranked: list[tuple[float, dict[str, Any]]]) -> str:
    context = "\n\n".join(
        f"[{index + 1}] {item.get('title', 'source')} / {item.get('chunkId')}\n{item.get('text', '')[:900]}"
        for index, (_score, item) in enumerate(ranked)
    )
    if USE_BEDROCK:
        try:
            response = bedrock.invoke_model(
                modelId=TEXT_MODEL_ID,
                body=json.dumps(
                    {
                        "anthropic_version": "bedrock-2023-05-31",
                        "max_tokens": 700,
                        "messages": [
                            {
                                "role": "user",
                                "content": (
                                    "너는 CloudShelf의 개인 지식 회상 에이전트야. "
                                    "아래 근거 안에서만 답하고, 관련 출처 번호를 함께 언급해.\n\n"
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

    if not ranked:
        return "아직 연결된 자료를 찾지 못했어요. 자료를 더 업로드하거나 검색어를 바꿔보세요."
    source_titles = ", ".join(item.get("title", "자료") for _score, item in ranked[:3])
    return f"관련 자료를 찾았습니다: {source_titles}. 상위 근거 chunk를 확인해보세요."


def _get_document(user_id: str, document_id: str) -> dict[str, Any]:
    response = table.get_item(Key={"pk": f"USER#{user_id}", "sk": f"DOC#{document_id}"})
    return response.get("Item") or {}


def _set_document_status(user_id: str, document_id: str, status: str) -> None:
    table.update_item(
        Key={"pk": f"USER#{user_id}", "sk": f"DOC#{document_id}"},
        UpdateExpression="SET #status = :status, updatedAt = :updatedAt",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={":status": status, ":updatedAt": _now()},
    )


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


def _decimal(value: float) -> Decimal:
    return Decimal(str(round(value, 8)))


def _now() -> int:
    return int(time.time())


def _log(event_name: str, payload: dict[str, Any]) -> None:
    print(json.dumps({"event": event_name, **payload}, ensure_ascii=False, default=str))

