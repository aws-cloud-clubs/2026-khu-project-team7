import importlib.util
import io
import json
import os
import sys
import unittest
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests" / "fixtures" / "cloud_computing.md"


class FakeBatchWriter:
    def __init__(self, table):
        self.table = table

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def delete_item(self, Key):
        self.table.delete_item(Key=Key)


class FakeTable:
    def __init__(self):
        self.items = {}

    def batch_writer(self):
        return FakeBatchWriter(self)

    def delete_item(self, Key):
        self.items.pop((Key["pk"], Key["sk"]), None)

    def get_item(self, Key):
        item = self.items.get((Key["pk"], Key["sk"]))
        return {"Item": deepcopy(item)} if item else {}

    def put_item(self, Item):
        self.items[(Item["pk"], Item["sk"])] = deepcopy(Item)

    def query(self, **request):
        values = request["ExpressionAttributeValues"]
        pk = values[":pk"]
        prefix = values[":sk"]
        items = [
            deepcopy(item)
            for (item_pk, item_sk), item in self.items.items()
            if item_pk == pk and item_sk.startswith(prefix)
        ]
        items.sort(key=lambda item: item["sk"], reverse=not request.get("ScanIndexForward", True))
        if start := request.get("ExclusiveStartKey"):
            start_key = start["sk"]
            items = [item for item in items if item["sk"] > start_key]
        limit = request.get("Limit")
        page = items[:limit] if limit else items
        response = {"Items": page}
        if limit and len(items) > len(page):
            response["LastEvaluatedKey"] = {"pk": page[-1]["pk"], "sk": page[-1]["sk"]}
        return response

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues, ExpressionAttributeNames=None):
        item = self.items[(Key["pk"], Key["sk"])]
        names = ExpressionAttributeNames or {}
        set_expression, _, remove_expression = UpdateExpression.partition(" REMOVE ")
        assignments = set_expression.removeprefix("SET ").split(", ")
        for assignment in assignments:
            field, value_key = assignment.split(" = ")
            item[names.get(field, field)] = deepcopy(ExpressionAttributeValues[value_key])
        if remove_expression:
            for field in remove_expression.split(", "):
                item.pop(names.get(field, field), None)


class FakeS3:
    def __init__(self):
        self.objects = {}

    def generate_presigned_url(self, _operation, Params, ExpiresIn):
        return f"https://uploads.local/{Params['Key']}?expires={ExpiresIn}"

    def get_object(self, Bucket, Key):
        return {"Body": io.BytesIO(self.objects[(Bucket, Key)])}

    def head_object(self, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            raise KeyError(Key)
        return {"ContentLength": len(self.objects[(Bucket, Key)])}


class FakeSQS:
    def __init__(self):
        self.messages = []

    def send_message(self, QueueUrl, MessageBody):
        self.messages.append({"QueueUrl": QueueUrl, "MessageBody": MessageBody})
        return {"MessageId": f"message-{len(self.messages)}"}


class LambdaHarness:
    def __init__(self):
        self.table = FakeTable()
        self.s3 = FakeS3()
        self.sqs = FakeSQS()
        self.bedrock = SimpleNamespace()
        self._load_modules()

    def _load_modules(self):
        os.environ.update(
            {
                "AGENT_QUEUE_URL": "https://sqs.local/agent",
                "ALLOW_LOCAL_MODEL_FALLBACK": "true",
                "DOCUMENTS_BUCKET": "cloudshelf-documents",
                "LIBRARY_TABLE": "cloudshelf-library",
                "MAX_DOCUMENT_BYTES": "20971520",
                "MAX_DOCUMENT_CHUNKS": "800",
                "MAX_LIBRARY_CHUNKS": "3000",
                "USE_BEDROCK": "false",
            }
        )

        fake_boto3 = SimpleNamespace(
            client=lambda service, **_kwargs: {
                "bedrock-runtime": self.bedrock,
                "s3": self.s3,
                "sqs": self.sqs,
            }[service],
            resource=lambda service: SimpleNamespace(Table=lambda _name: self.table),
        )
        sys.modules["boto3"] = fake_boto3
        self.api = self._load("cloudshelf_api_lambda", ROOT / "lambdas" / "api" / "app.py")
        self.worker = self._load("cloudshelf_worker_lambda", ROOT / "lambdas" / "worker" / "app.py")

    @staticmethod
    def _load(name, path):
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
        return module

    def request(self, method, path, body=None, query=None, headers=None):
        event = {
            "body": json.dumps(body) if body is not None else None,
            "headers": {"x-cloudshelf-user": "student-1", **(headers or {})},
            "queryStringParameters": query,
            "rawPath": path,
            "requestContext": {"http": {"method": method}},
        }
        response = self.api.handler(event, None)
        return response["statusCode"], json.loads(response["body"])

    def run_next_job(self, message_id="message-1"):
        queued = self.sqs.messages.pop(0)
        return self.worker.handler(
            {"Records": [{"body": queued["MessageBody"], "messageId": message_id}]},
            None,
        )

    def upload(self, file_name, collection, content):
        status, payload = self.request(
            "POST",
            "/documents/upload-url",
            {"collection": collection, "contentType": "text/plain", "fileName": file_name},
        )
        assert status == 201
        self.s3.objects[("cloudshelf-documents", payload["objectKey"])] = content
        status, job = self.request("POST", f"/documents/{payload['documentId']}/process")
        assert status == 202
        result = self.run_next_job(job["jobId"])
        assert result == {"batchItemFailures": []}
        return payload["documentId"]


class CloudShelfLocalFlowTest(unittest.TestCase):
    def setUp(self):
        self.harness = LambdaHarness()

    def test_shared_secret_blocks_direct_api_calls_when_configured(self):
        self.harness.api.API_SHARED_SECRET = "proxy-secret"

        status, payload = self.harness.request("GET", "/documents")
        self.assertEqual(status, 401)
        self.assertEqual(payload["message"], "unauthorized")

        status, payload = self.harness.request(
            "GET",
            "/documents",
            headers={"x-cloudshelf-api-secret": "proxy-secret"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(payload["documents"], [])

    def test_document_question_and_note_flow(self):
        cloud_document_id = self.harness.upload(
            "cloud-computing.md",
            "클라우드컴퓨팅",
            FIXTURE.read_bytes(),
        )
        self.harness.upload(
            "database.txt",
            "데이터베이스",
            "transaction index normalization isolation level ".encode() * 60,
        )

        status, document_payload = self.harness.request("GET", f"/documents/{cloud_document_id}")
        self.assertEqual(status, 200)
        self.assertEqual(document_payload["document"]["status"], "DONE")
        self.assertGreater(document_payload["document"]["chunkCount"], 1)

        status, queued = self.harness.request(
            "POST",
            "/questions",
            {"collection": "클라우드컴퓨팅", "question": "SQS를 사용하는 이유는 무엇인가요?"},
        )
        self.assertEqual(status, 202)
        self.assertEqual(self.harness.run_next_job(queued["jobId"]), {"batchItemFailures": []})

        status, job_payload = self.harness.request("GET", f"/jobs/{queued['jobId']}")
        self.assertEqual(status, 200)
        job = job_payload["job"]
        self.assertEqual(job["status"], "DONE")
        self.assertTrue(job["sources"])
        self.assertTrue(all(source["documentId"] == cloud_document_id for source in job["sources"]))
        self.assertIn("관련 자료를 찾았습니다", job["answer"])
        self.assertIn("question.sources_ranked", [event["eventName"] for event in job["events"]])

        status, note_payload = self.harness.request(
            "POST",
            "/notes",
            {"body": "발표에서 SQS의 spike 완충 역할을 설명한다.", "documentId": cloud_document_id},
        )
        self.assertEqual(status, 201)
        status, notes_payload = self.harness.request("GET", "/notes", query={"documentId": cloud_document_id})
        self.assertEqual(status, 200)
        self.assertEqual(notes_payload["notes"][0]["noteId"], note_payload["note"]["noteId"])

    def test_source_selection_keeps_multiple_documents_visible(self):
        ranked = [
            (0.99, {"documentId": "doc-a", "chunkId": "chunk-0001"}),
            (0.98, {"documentId": "doc-a", "chunkId": "chunk-0002"}),
            (0.97, {"documentId": "doc-a", "chunkId": "chunk-0003"}),
            (0.96, {"documentId": "doc-a", "chunkId": "chunk-0004"}),
            (0.80, {"documentId": "doc-b", "chunkId": "chunk-0001"}),
            (0.79, {"documentId": "doc-b", "chunkId": "chunk-0002"}),
        ]

        selected = self.harness.worker._select_sources(ranked, 5)

        self.assertEqual(len(selected), 5)
        self.assertIn("doc-b", {chunk["documentId"] for _score, chunk in selected})
        self.assertLessEqual(
            sum(1 for _score, chunk in selected if chunk["documentId"] == "doc-a"),
            self.harness.worker.MAX_SOURCES_PER_DOCUMENT,
        )

    def test_question_history_is_stored_and_queued(self):
        status, queued = self.harness.request(
            "POST",
            "/questions",
            {
                "history": [
                    {"role": "user", "content": "네트워크 7계층을 설명해줘"},
                    {"role": "assistant", "content": "OSI 계층을 자료 기준으로 정리했습니다."},
                    {"role": "system", "content": "ignored"},
                ],
                "question": "그럼 해싱과 관련해서 더 자세히 알려줘",
            },
        )

        self.assertEqual(status, 202)
        message = json.loads(self.harness.sqs.messages[-1]["MessageBody"])
        self.assertEqual(len(message["history"]), 2)
        self.assertEqual(message["history"][0]["role"], "user")
        job = self.harness.table.items[("USER#student-1", f"JOB#{queued['jobId']}")]
        self.assertEqual(message["history"], job["history"])

    def test_upload_validation_and_completion_check(self):
        status, payload = self.harness.request(
            "POST",
            "/documents/upload-url",
            {"collection": "클라우드컴퓨팅", "fileName": "slides.pptx"},
        )
        self.assertEqual(status, 400)
        self.assertIn("PDF, TXT, and MD", payload["message"])

        status, payload = self.harness.request(
            "POST",
            "/documents/upload-url",
            {"collection": "클라우드컴퓨팅", "fileName": "../notes.md"},
        )
        self.assertEqual(status, 201)
        self.assertTrue(payload["objectKey"].endswith("/notes.md"))
        status, payload = self.harness.request("POST", f"/documents/{payload['documentId']}/process")
        self.assertEqual(status, 409)
        self.assertEqual(payload["message"], "document upload has not completed")

    def test_options_request_is_accepted(self):
        status, payload = self.harness.request("OPTIONS", "/documents")
        self.assertEqual(status, 204)
        self.assertEqual(payload, {})

    def test_reprocessing_removes_stale_chunks(self):
        document_id = self.harness.upload("lecture.md", "클라우드컴퓨팅", FIXTURE.read_bytes() * 3)
        before = self._document_chunks(document_id)
        self.assertGreater(len(before), 3)

        document = self.harness.table.items[("USER#student-1", f"DOC#{document_id}")]
        self.harness.s3.objects[("cloudshelf-documents", document["objectKey"])] = b"short updated lecture"
        status, queued = self.harness.request("POST", f"/documents/{document_id}/process")
        self.assertEqual(status, 202)
        self.assertEqual(self.harness.run_next_job(queued["jobId"]), {"batchItemFailures": []})
        self.assertEqual(len(self._document_chunks(document_id)), 1)

    def test_failed_record_is_reported_without_hiding_job_status(self):
        job_id = "job-invalid"
        self.harness.table.put_item(
            Item={
                "pk": "USER#student-1",
                "sk": f"JOB#{job_id}",
                "jobId": job_id,
                "status": "QUEUED",
                "type": "JOB",
                "userId": "student-1",
            }
        )
        result = self.harness.worker.handler(
            {
                "Records": [
                    {
                        "body": json.dumps(
                            {"jobId": job_id, "jobType": "UNKNOWN", "userId": "student-1"}
                        ),
                        "messageId": "message-invalid",
                    }
                ]
            },
            None,
        )
        self.assertEqual(result, {"batchItemFailures": [{"itemIdentifier": "message-invalid"}]})
        self.assertEqual(
            self.harness.table.items[("USER#student-1", f"JOB#{job_id}")]["status"],
            "FAILED",
        )

    def test_bedrock_failure_marks_ingestion_and_document_as_failed(self):
        status, document = self.harness.request(
            "POST",
            "/documents/upload-url",
            {"collection": "클라우드컴퓨팅", "fileName": "bedrock-check.md"},
        )
        self.assertEqual(status, 201)
        self.harness.s3.objects[("cloudshelf-documents", document["objectKey"])] = b"bedrock failure check"
        status, queued = self.harness.request("POST", f"/documents/{document['documentId']}/process")
        self.assertEqual(status, 202)

        self.harness.worker.USE_BEDROCK = True
        self.harness.worker.ALLOW_LOCAL_MODEL_FALLBACK = False
        result = self.harness.run_next_job(queued["jobId"])
        self.assertEqual(result, {"batchItemFailures": [{"itemIdentifier": queued["jobId"]}]})
        self.assertEqual(
            self.harness.table.items[("USER#student-1", f"JOB#{queued['jobId']}")]["status"],
            "FAILED",
        )
        self.assertEqual(
            self.harness.table.items[("USER#student-1", f"DOC#{document['documentId']}")]["status"],
            "FAILED",
        )

    def _document_chunks(self, document_id):
        return [
            item
            for (pk, sk), item in self.harness.table.items.items()
            if pk == "USER#student-1" and sk.startswith(f"CHUNK#{document_id}#")
        ]


if __name__ == "__main__":
    unittest.main()
