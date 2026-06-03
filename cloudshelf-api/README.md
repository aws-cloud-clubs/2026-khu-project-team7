# CloudShelf API

Serverless backend for CloudShelf.

## Stack

- AWS CDK with TypeScript for infrastructure
- Python Lambda for API and asynchronous agent jobs
- S3 for document storage
- DynamoDB single-table storage for documents, chunks, notes, and jobs
- SQS for async agent work
- Bedrock for embeddings and source-grounded answers
- CloudWatch dashboard and alarm for observability

## Local Commands

```bash
npm install
npm run verify
```

By default, `cdk synth` skips Docker-based Python dependency bundling so the stack can be synthesized on machines without Docker. To include `pypdf` in the worker Lambda package during deploy, run:

```bash
npm run cdk -- synth -c bundlePythonDeps=true
npm run cdk -- deploy -c bundlePythonDeps=true
```

`npm run deploy` includes the Python dependency bundle automatically. Add a
budget notification email when deploying:

```bash
npm run deploy -- --profile cloudshelf -c budgetEmail=you@example.com
```

When direct API calls are protected, pass the same shared secret used by the
Vercel proxy:

```bash
npm run deploy -- \
  --profile cloudshelf \
  -c budgetEmail=you@example.com \
  -c apiSharedSecret="$CLOUDSHELF_API_SECRET"
```

Docker Desktop must be running during deployment so CDK can bundle `pypdf`.
The Worker uses account-managed Lambda concurrency by default. After raising a
new account's Lambda quota, add `-c workerReservedConcurrency=20` only when a
dedicated Worker reservation is needed.

## MVP teardown

The default stack is ephemeral. When the MVP operation period ends, remove the
application stack, uploaded S3 objects, and DynamoDB rows with one command:

```bash
npm run teardown -- --profile cloudshelf
```

Deploy with `-c retainData=true` only when S3 documents and DynamoDB rows must
survive stack deletion. The shared CDK bootstrap stack and a Vercel frontend
deployment are managed separately.

## Backend Contract

See [docs/backend-spec.md](docs/backend-spec.md) for the architecture diagram,
API contract, DynamoDB row model, failure behavior, operational limits, and
post-deployment smoke-test boundary.

After deployment, run the real AWS smoke test once:

```bash
python3 scripts/smoke_test.py \
  --api-url https://example.execute-api.ap-northeast-2.amazonaws.com \
  --file tests/fixtures/cloud_computing.md \
  --api-secret "$CLOUDSHELF_API_SECRET"
```

Run the required k6 scenarios from this directory after deployment:

```bash
k6 run load-tests/baseline.js
k6 run load-tests/spike.js
k6 run load-tests/morning-ramp.js
```

Before uploading large PDFs, estimate their chunk count and rough Worker time:

```bash
python3 scripts/estimate_document.py ~/Downloads/week-07.pdf
```

## Runtime Flow

```text
Frontend
 -> HTTP API
 -> API Lambda
 -> DynamoDB / S3 / SQS
 -> Worker Lambda
 -> Bedrock
 -> DynamoDB
```

## Serverless Agent Pattern

CloudShelf borrows the small useful part of the serverless-agent reference architecture: fast API work is separated from slow agent work.

```text
1. API Lambda validates the request, creates a JOB row, emits job.queued, and returns a jobId.
2. SQS buffers the work so document ingestion and Bedrock calls do not block the user request.
3. Worker Lambda consumes the job, updates the JOB phase, and writes JOB_EVENT trace rows.
4. The frontend polls GET /jobs/{jobId} to render progress like document.extracted or question.sources_ranked.
5. CloudWatch receives the same event names as structured JSON logs for Logs Insights queries.
```

The reference repo uses realtime MQTT events for a chat agent. CloudShelf keeps the idea but simplifies it for an MVP: progress events are stored in DynamoDB and returned with the job status.

## Job Event Rows

```text
pk = USER#{userId}
sk = EVENT#{jobId}#{createdAtMs}#{suffix}
```

Example events:

```text
job.queued
job.started
document.fetching
document.extracted
document.embedded
question.memory_loaded
question.sources_ranked
job.done
```
