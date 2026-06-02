import argparse
import json
import mimetypes
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urljoin
from urllib.request import Request, urlopen


def request_json(api_url, method, path, user_id, body=None):
    payload = json.dumps(body).encode("utf-8") if body is not None else None
    request = Request(
        urljoin(api_url.rstrip("/") + "/", path.lstrip("/")),
        data=payload,
        headers={
            "Content-Type": "application/json",
            "x-cloudshelf-user": user_id,
        },
        method=method,
    )
    try:
        with urlopen(request, timeout=30) as response:
            return json.loads(response.read())
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"{method} {path} failed with {exc.code}: {detail}") from exc


def upload_file(upload_url, file_path, content_type):
    request = Request(
        upload_url,
        data=file_path.read_bytes(),
        headers={"Content-Type": content_type},
        method="PUT",
    )
    with urlopen(request, timeout=120):
        return


def wait_for_job(api_url, job_id, user_id, timeout_seconds):
    deadline = time.time() + timeout_seconds
    previous = None
    while time.time() < deadline:
        job = request_json(api_url, "GET", f"/jobs/{job_id}", user_id)["job"]
        if not job:
            raise RuntimeError(f"job not found: {job_id}")
        snapshot = (job["status"], job.get("phase"))
        if snapshot != previous:
            print(f"job {job_id}: status={snapshot[0]} phase={snapshot[1]}")
            previous = snapshot
        if job["status"] == "DONE":
            return job
        if job["status"] == "FAILED":
            raise RuntimeError(f"job failed: {job.get('error', 'unknown error')}")
        time.sleep(2)
    raise TimeoutError(f"job timed out after {timeout_seconds} seconds: {job_id}")


def main():
    parser = argparse.ArgumentParser(description="Run a deployed CloudShelf backend smoke test.")
    parser.add_argument("--api-url", required=True)
    parser.add_argument("--file", required=True, type=Path)
    parser.add_argument("--collection", default="smoke-test")
    parser.add_argument("--question", default="이 자료의 핵심 내용을 짧게 설명해줘")
    parser.add_argument("--timeout", default=900, type=int)
    parser.add_argument("--user-id", default="smoke-test-user")
    args = parser.parse_args()

    content_type = mimetypes.guess_type(args.file.name)[0] or "text/plain"
    upload = request_json(
        args.api_url,
        "POST",
        "/documents/upload-url",
        args.user_id,
        {
            "collection": args.collection,
            "contentType": content_type,
            "fileName": args.file.name,
        },
    )
    print(f"created document: {upload['documentId']}")
    upload_file(upload["uploadUrl"], args.file, content_type)
    print("uploaded original document to S3")

    ingest = request_json(
        args.api_url,
        "POST",
        f"/documents/{upload['documentId']}/process",
        args.user_id,
    )
    wait_for_job(args.api_url, ingest["jobId"], args.user_id, args.timeout)
    document = request_json(
        args.api_url,
        "GET",
        f"/documents/{upload['documentId']}",
        args.user_id,
    )["document"]
    print(f"indexed document chunks: {document['chunkCount']}")

    question = request_json(
        args.api_url,
        "POST",
        "/questions",
        args.user_id,
        {"collection": args.collection, "question": args.question},
    )
    answer_job = wait_for_job(args.api_url, question["jobId"], args.user_id, args.timeout)
    if not answer_job.get("sources"):
        raise RuntimeError("question completed without sources")
    print("\nanswer:")
    print(answer_job["answer"])
    print("\nsources:")
    for source in answer_job["sources"]:
        print(f"- {source['title']} / {source['chunkId']}")


if __name__ == "__main__":
    main()
