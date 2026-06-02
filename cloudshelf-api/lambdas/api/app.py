import base64
import json
import os
import time
import uuid
from decimal import Decimal
from typing import Any

import boto3

s3 = boto3.client("s3")
sqs = boto3.client("sqs")
dynamodb = boto3.resource("dynamodb")

BUCKET = os.environ["DOCUMENTS_BUCKET"]
TABLE_NAME = os.environ["LIBRARY_TABLE"]
QUEUE_URL = os.environ["AGENT_QUEUE_URL"]
DEFAULT_USER_ID = os.environ.get("DEFAULT_USER_ID", "demo-user")

table = dynamodb.Table(TABLE_NAME)


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    route = _route(event)

    try:
        if route == ("GET", "/health"):
            return _json({"ok": True, "service": "cloudshelf-api"})

        if route == ("GET", "/documents"):
            return _json({"documents": _list_documents(_user_id(event))})

        if route == ("POST", "/documents/upload-url"):
            return _json(_create_upload_url(_user_id(event), _body(event)), status=201)

        if route[0] == "POST" and route[1].startswith("/documents/") and route[1].endswith("/process"):
            document_id = route[1].split("/")[2]
            return _json(_enqueue_document_job(_user_id(event), document_id), status=202)

        if route[0] == "GET" and route[1].startswith("/documents/"):
            document_id = route[1].split("/")[2]
            return _json({"document": _get_document(_user_id(event), document_id)})

        if route[0] == "GET" and route[1].startswith("/jobs/"):
            job_id = route[1].split("/")[2]
            return _json({"job": _get_job_with_events(_user_id(event), job_id)})

        if route == ("GET", "/search"):
            parameters = event.get("queryStringParameters") or {}
            return _json(
                {
                    "results": _search_chunks(
                        _user_id(event),
                        parameters.get("q", ""),
                        parameters.get("collection"),
                    )
                }
            )

        if route == ("POST", "/questions"):
            return _json(_enqueue_question_job(_user_id(event), _body(event)), status=202)

        if route == ("POST", "/notes"):
            return _json(_create_note(_user_id(event), _body(event)), status=201)

        if route == ("GET", "/notes"):
            document_id = (event.get("queryStringParameters") or {}).get("documentId")
            return _json({"notes": _list_notes(_user_id(event), document_id)})

        return _json({"message": "Not found", "route": route}, status=404)

    except Exception as exc:
        _log("api.error", {"error": str(exc), "route": route})
        return _json({"message": "Internal server error"}, status=500)


def _route(event: dict[str, Any]) -> tuple[str, str]:
    http = event.get("requestContext", {}).get("http", {})
    method = http.get("method", event.get("httpMethod", "GET"))
    raw_path = event.get("rawPath") or event.get("path") or "/"
    return method.upper(), raw_path.rstrip("/") or "/"


def _body(event: dict[str, Any]) -> dict[str, Any]:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    return json.loads(raw)


def _user_id(event: dict[str, Any]) -> str:
    headers = event.get("headers") or {}
    return headers.get("x-cloudshelf-user") or DEFAULT_USER_ID


def _list_documents(user_id: str) -> list[dict[str, Any]]:
    response = table.query(
        KeyConditionExpression="pk = :pk AND begins_with(sk, :sk)",
        ExpressionAttributeValues={":pk": f"USER#{user_id}", ":sk": "DOC#"},
        ScanIndexForward=False,
    )
    return [_clean_item(item) for item in response.get("Items", [])]


def _create_upload_url(user_id: str, body: dict[str, Any]) -> dict[str, Any]:
    document_id = f"doc-{uuid.uuid4().hex[:12]}"
    file_name = body.get("fileName", "untitled.txt")
    content_type = body.get("contentType", "text/plain")
    collection = body.get("collection", "default")
    now = _now()
    object_key = f"users/{user_id}/documents/{document_id}/{file_name}"

    table.put_item(
        Item={
            "pk": f"USER#{user_id}",
            "sk": f"DOC#{document_id}",
            "type": "DOCUMENT",
            "userId": user_id,
            "documentId": document_id,
            "title": file_name,
            "collection": collection,
            "objectKey": object_key,
            "contentType": content_type,
            "status": "WAITING_UPLOAD",
            "createdAt": now,
            "updatedAt": now,
        }
    )

    upload_url = s3.generate_presigned_url(
        "put_object",
        Params={"Bucket": BUCKET, "Key": object_key, "ContentType": content_type},
        ExpiresIn=900,
    )

    _log("document.upload_url_created", {"userId": user_id, "documentId": document_id})
    return {"documentId": document_id, "uploadUrl": upload_url, "objectKey": object_key}


def _enqueue_document_job(user_id: str, document_id: str) -> dict[str, Any]:
    document = _get_document(user_id, document_id)
    if not document:
        raise ValueError("document not found")

    job_id = f"job-{uuid.uuid4().hex[:12]}"
    now = _now()
    table.put_item(
        Item={
            "pk": f"USER#{user_id}",
            "sk": f"JOB#{job_id}",
            "type": "JOB",
            "jobId": job_id,
            "userId": user_id,
            "documentId": document_id,
            "jobType": "DOCUMENT_INGEST",
            "status": "QUEUED",
            "createdAt": now,
            "updatedAt": now,
        }
    )
    sqs.send_message(
        QueueUrl=QUEUE_URL,
        MessageBody=json.dumps(
            {
                "jobId": job_id,
                "jobType": "DOCUMENT_INGEST",
                "userId": user_id,
                "documentId": document_id,
                "objectKey": document["objectKey"],
            }
        ),
    )
    _emit_job_event(
        user_id,
        job_id,
        "job.queued",
        "문서 인덱싱 작업이 대기열에 들어갔습니다.",
        {"documentId": document_id},
    )
    _set_document_status(user_id, document_id, "QUEUED")
    return {"jobId": job_id, "status": "QUEUED"}


def _get_document(user_id: str, document_id: str) -> dict[str, Any] | None:
    response = table.get_item(Key={"pk": f"USER#{user_id}", "sk": f"DOC#{document_id}"})
    item = response.get("Item")
    return _clean_item(item) if item else None


def _get_job(user_id: str, job_id: str) -> dict[str, Any] | None:
    response = table.get_item(Key={"pk": f"USER#{user_id}", "sk": f"JOB#{job_id}"})
    item = response.get("Item")
    return _clean_item(item) if item else None


def _get_job_with_events(user_id: str, job_id: str) -> dict[str, Any] | None:
    job = _get_job(user_id, job_id)
    if not job:
        return None
    job["events"] = _list_job_events(user_id, job_id)
    return job


def _list_job_events(user_id: str, job_id: str) -> list[dict[str, Any]]:
    response = table.query(
        KeyConditionExpression="pk = :pk AND begins_with(sk, :sk)",
        ExpressionAttributeValues={":pk": f"USER#{user_id}", ":sk": f"EVENT#{job_id}#"},
        ScanIndexForward=True,
    )
    return [_clean_item(item) for item in response.get("Items", [])]


def _search_chunks(user_id: str, query: str, collection: str | None = None) -> list[dict[str, Any]]:
    if not query.strip():
        return []

    response = table.query(
        KeyConditionExpression="pk = :pk AND begins_with(sk, :sk)",
        ExpressionAttributeValues={":pk": f"USER#{user_id}", ":sk": "CHUNK#"},
        Limit=200,
    )
    terms = {term.lower() for term in query.split() if len(term) > 1}
    ranked = []
    for item in response.get("Items", []):
        if collection and item.get("collection") != collection:
            continue
        text = item.get("text", "")
        haystack = text.lower()
        score = sum(1 for term in terms if term in haystack)
        if score:
            ranked.append((score, item))

    ranked.sort(key=lambda pair: pair[0], reverse=True)
    return [
        {
            "documentId": item["documentId"],
            "chunkId": item["chunkId"],
            "title": item.get("title"),
            "text": item.get("text"),
            "score": score,
        }
        for score, item in ranked[:8]
    ]


def _enqueue_question_job(user_id: str, body: dict[str, Any]) -> dict[str, Any]:
    question = body.get("question", "").strip()
    if not question:
        raise ValueError("question is required")
    collection = body.get("collection")

    job_id = f"job-{uuid.uuid4().hex[:12]}"
    now = _now()
    item = {
        "pk": f"USER#{user_id}",
        "sk": f"JOB#{job_id}",
        "type": "JOB",
        "jobId": job_id,
        "userId": user_id,
        "jobType": "QUESTION_ANSWER",
        "question": question,
        "status": "QUEUED",
        "createdAt": now,
        "updatedAt": now,
    }
    if collection:
        item["collection"] = collection
    table.put_item(Item=item)
    message = {"jobId": job_id, "jobType": "QUESTION_ANSWER", "userId": user_id, "question": question}
    if collection:
        message["collection"] = collection
    sqs.send_message(
        QueueUrl=QUEUE_URL,
        MessageBody=json.dumps(message),
    )
    _emit_job_event(
        user_id,
        job_id,
        "job.queued",
        "질문 답변 작업이 대기열에 들어갔습니다.",
        {"questionPreview": question[:120], "collection": collection or "ALL"},
    )
    return {"jobId": job_id, "status": "QUEUED"}


def _create_note(user_id: str, body: dict[str, Any]) -> dict[str, Any]:
    note_id = f"note-{uuid.uuid4().hex[:12]}"
    now = _now()
    item = {
        "pk": f"USER#{user_id}",
        "sk": f"NOTE#{note_id}",
        "type": "NOTE",
        "noteId": note_id,
        "userId": user_id,
        "documentId": body.get("documentId"),
        "chunkId": body.get("chunkId"),
        "selectedText": body.get("selectedText", ""),
        "body": body.get("body", ""),
        "tags": body.get("tags", []),
        "createdAt": now,
        "updatedAt": now,
    }
    table.put_item(Item=item)
    return {"note": _clean_item(item)}


def _list_notes(user_id: str, document_id: str | None) -> list[dict[str, Any]]:
    response = table.query(
        KeyConditionExpression="pk = :pk AND begins_with(sk, :sk)",
        ExpressionAttributeValues={":pk": f"USER#{user_id}", ":sk": "NOTE#"},
        ScanIndexForward=False,
    )
    notes = [_clean_item(item) for item in response.get("Items", [])]
    if document_id:
        notes = [note for note in notes if note.get("documentId") == document_id]
    return notes


def _set_document_status(user_id: str, document_id: str, status: str) -> None:
    table.update_item(
        Key={"pk": f"USER#{user_id}", "sk": f"DOC#{document_id}"},
        UpdateExpression="SET #status = :status, updatedAt = :updatedAt",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={":status": status, ":updatedAt": _now()},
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


def _json(payload: dict[str, Any], status: int = 200) -> dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Content-Type, Authorization, x-cloudshelf-user",
        },
        "body": json.dumps(payload, ensure_ascii=False, default=_json_default),
    }


def _json_default(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def _clean_item(item: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in item.items() if key not in {"pk", "sk"}}


def _now() -> int:
    return int(time.time())


def _now_ms() -> int:
    return int(time.time() * 1000)


def _log(event_name: str, payload: dict[str, Any]) -> None:
    print(json.dumps({"event": event_name, **payload}, ensure_ascii=False, default=str))
