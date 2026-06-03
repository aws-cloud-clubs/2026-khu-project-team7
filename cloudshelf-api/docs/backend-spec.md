# CloudShelf Backend Specification

## Purpose

CloudShelf indexes study documents once and answers later questions from a
small set of relevant chunks. A full document is not sent to Bedrock for every
question.

## AWS Architecture

```mermaid
flowchart LR
    Web["Next.js on Vercel"] --> API["API Gateway HTTP API"]
    API --> ApiLambda["API Lambda"]
    ApiLambda --> S3["S3 documents"]
    ApiLambda --> DDB["DynamoDB library"]
    ApiLambda --> Queue["SQS agent queue"]
    Queue --> Worker["Worker Lambda"]
    Queue --> DLQ["SQS dead-letter queue"]
    Worker --> S3
    Worker --> DDB
    Worker --> Bedrock["Amazon Bedrock"]
    ApiLambda --> CW["CloudWatch logs"]
    Worker --> CW
    Queue --> CW
    Budget["AWS Budgets"] -. cost guardrail .-> CW
```

Deployed AWS services:

1. API Gateway HTTP API
2. Lambda: API and Worker functions
3. S3
4. DynamoDB
5. SQS: work queue and dead-letter queue
6. Amazon Bedrock
7. CloudWatch: logs, dashboard, and alarms
8. AWS Budgets

The Worker uses `amazon.titan-embed-text-v2:0` for embeddings and
`anthropic.claude-3-haiku-20240307-v1:0` for answers. Both model cards list
in-region availability in `ap-northeast-2`:

- [Titan Text Embeddings V2](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-titan-text-embeddings-v2.html)
- [Claude 3 Haiku](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-3-haiku.html)

## Runtime Flows

### Document ingestion

```text
POST /documents/upload-url
  -> API stores DOCUMENT row
  -> browser uploads original file to presigned S3 PUT URL
POST /documents/{documentId}/process
  -> API verifies S3 object exists
  -> API stores JOB row and sends DOCUMENT_INGEST to SQS
  -> Worker extracts text, chunks it, embeds each chunk, stores CHUNK rows
  -> Worker marks DOCUMENT and JOB as DONE
GET /jobs/{jobId}
  -> frontend polls status and event history
```

### Question answering

```text
POST /questions
  -> API stores JOB row and sends QUESTION_ANSWER to SQS
  -> Worker loads chunks from the selected collection, or the whole library
  -> Worker embeds the question and ranks chunks by cosine similarity
  -> Worker sends only the top five diverse chunks to Bedrock
  -> Worker stores the answer and source excerpts in the JOB row
GET /jobs/{jobId}
  -> frontend polls until DONE or FAILED
```

## API Contract

All requests may send `x-cloudshelf-user`. The MVP defaults to `demo-user`
when the header is absent. Production authentication is intentionally not part
of the current backend.

Set `API_SHARED_SECRET` on the API Lambda to require the
`x-cloudshelf-api-secret` header for all data routes. `/health` and CORS
preflight remain public so deployment checks and browsers can still work.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | API health check |
| `GET` | `/documents` | List user documents |
| `POST` | `/documents/upload-url` | Create document row and S3 upload URL |
| `POST` | `/documents/{documentId}/process` | Queue ingestion after upload |
| `GET` | `/documents/{documentId}` | Read document status |
| `GET` | `/jobs/{jobId}` | Read job, progress events, answer, and sources |
| `GET` | `/search?q=...&collection=...` | Keyword search for indexed chunks |
| `POST` | `/questions` | Queue a source-grounded question |
| `POST` | `/notes` | Store a user note |
| `GET` | `/notes?documentId=...` | List notes, optionally for one document |

### Upload request

```json
{
  "collection": "클라우드컴퓨팅",
  "contentType": "application/pdf",
  "fileName": "week-07.pdf"
}
```

### Question request

```json
{
  "collection": "클라우드컴퓨팅",
  "question": "SQS를 사용한 이유는 무엇인가요?"
}
```

Omit `collection` to search all indexed documents.

## Job State Model

| Status | Meaning |
| --- | --- |
| `QUEUED` | API stored the job and sent it to SQS |
| `PROCESSING` | Worker is processing the job |
| `DONE` | Result is stored in DynamoDB |
| `FAILED` | Error is stored in the job and, for ingestion, document row |

Progress phases:

```text
STARTED
FETCHING_DOCUMENT
EXTRACTING_TEXT
EMBEDDING_CHUNKS
LOADING_MEMORY
RETRIEVING_SOURCES
GENERATING_ANSWER
```

Every transition also writes a `JOB_EVENT` row and a structured CloudWatch log.

## DynamoDB Rows

All records use `pk = USER#{userId}`.

| Row type | Sort key |
| --- | --- |
| Document | `DOC#{documentId}` |
| Chunk | `CHUNK#{documentId}#{chunkId}` |
| Job | `JOB#{jobId}` |
| Job event | `EVENT#{jobId}#{createdAtMs}#{suffix}` |
| Note | `NOTE#{noteId}` |

## Operational Guardrails

| Setting | Current value |
| --- | --- |
| Accepted files | `.pdf`, `.txt`, `.md` |
| Maximum file bytes | `20 MiB` |
| Chunk size | `1200` characters |
| Chunk overlap | `180` characters |
| Maximum chunks per document | `800` |
| Maximum loaded library chunks per question | `3000` |
| Answer sources | `5` chunks, up to `3` chunks per document before fill-in |
| Maximum question length | `1000` characters |
| Maximum note length | `4000` characters |
| Worker Lambda timeout | `15 minutes` |
| SQS visibility timeout | `16 minutes` |
| SQS retries before DLQ | `3` |
| Worker reserved concurrency | Account-managed by default |
| Monthly AWS budget | `$10` |
| Default data removal policy | S3 and DynamoDB deleted with the app stack |

A text-based 300-page PDF can work if it stays within the byte, chunk, and
15-minute limits. Scanned PDFs need OCR and are rejected when text extraction
fails. Very large documents should later move to a Step Functions or
chunk-fan-out pipeline.

## Failure Behavior

- Invalid file type, blank note, or invalid question: HTTP `400`
- Missing document: HTTP `404`
- Processing requested before S3 upload completes: HTTP `409`
- Duplicate ingestion while already queued or processing: HTTP `409`
- Bedrock failure in deployed AWS: job `FAILED`
- Worker failure after three SQS deliveries: message moves to DLQ
- Local tests use deterministic hash embeddings and a fallback answer only
  when `USE_BEDROCK=false`

## Observability

The CDK stack creates:

- CloudWatch log groups with seven-day retention
- Dashboard widgets for API latency/errors, Worker duration, queue depth,
  oldest message age, Worker errors, and DLQ count
- Alarms for API errors, Worker errors, queue age over five minutes, and DLQ
  messages
- Monthly `$10` AWS Budget

Pass `-c budgetEmail=you@example.com` during deployment to receive
notifications at 50 percent actual spend and 80 percent forecasted spend.

SQS partial batch failures are returned by the Worker handler. A failed job can
therefore appear in structured Worker logs and retry through SQS while the
Lambda `Errors` metric stays at zero. Inspect the Worker logs and DLQ metrics
alongside the Lambda error metric.

## Load Test Scenarios

k6 scripts live in `load-tests/`.

| Requirement | Script | Notes |
| --- | --- | --- |
| Basic load, 50 concurrent users for 5 minutes | `load-tests/baseline.js` | Uses `GET /documents`; threshold avg `< 500ms`, error rate `< 1%` |
| Spike, 10 users to 200 users then back to 10 | `load-tests/spike.js` | Uses Lambda/API Gateway scaling; threshold error rate `< 5%` |
| Trending scenario: morning traffic after batch | `load-tests/morning-ramp.js` | Low-cost ramp-up read scenario for graph capture |
| Optional AI inference burst | `load-tests/ai-inference-optional.js` | Queues real question jobs; run intentionally because Bedrock cost increases |

## MVP Teardown

The default deployment is ephemeral. End the MVP operation period and remove
the application stack, uploaded S3 objects, and DynamoDB rows with one command:

```bash
npm run teardown -- --profile cloudshelf
```

The S3 bucket uses automatic object deletion and both the S3 bucket and
DynamoDB table use the CDK `DESTROY` removal policy by default. The shared CDK
bootstrap stack is intentionally not removed by this command.

Deploy with `-c retainData=true` only when documents and rows must survive app
stack deletion:

```bash
npm run deploy -- --profile cloudshelf -c budgetEmail=you@example.com -c retainData=true
```

Resources retained in that mode must be removed manually when they are no
longer needed. A Vercel frontend deployment is also managed separately from the
AWS app stack.

The Worker uses the account concurrency pool by default so a new AWS account
with a low Lambda quota can deploy successfully. After raising the quota, add
`-c workerReservedConcurrency=20` only when a dedicated Worker reservation is
needed.

## Local Verification

```bash
npm run verify
```

The local test uses `tests/fixtures/cloud_computing.md` and verifies:

1. Presigned upload creation and upload-completion checks
2. SQS document ingestion and overlapping chunk storage
3. Collection-scoped question retrieval
4. Job events and final answer sources
5. Note creation and listing
6. Reprocessing without stale chunks
7. Failed SQS record reporting

The deployed AWS smoke test additionally verifies the presigned S3 upload,
document listing, keyword search, source-grounded Bedrock answer, and note
creation/listing routes against real services.

## Deployment

```bash
npm install
npm run verify
npm run deploy -- --profile cloudshelf -c budgetEmail=you@example.com
```

`npm run deploy` enables Python dependency bundling so `pypdf` is included in
the Worker Lambda package.

`CloudShelfStack` was deployed in `ap-northeast-2` on June 3, 2026. The real
AWS smoke test has confirmed API Gateway, regional presigned S3 upload, SQS,
Worker Lambda, DynamoDB, Titan embedding, document listing, keyword search,
Claude 3 Haiku answers, source citations, and note creation/listing.

Docker Desktop must be running during deployment because CDK builds the
Python Lambda bundle in the AWS SAM Python 3.12 image.

```bash
python3 scripts/smoke_test.py \
  --api-url https://example.execute-api.ap-northeast-2.amazonaws.com \
  --file tests/fixtures/cloud_computing.md \
  --collection smoke-test
```
