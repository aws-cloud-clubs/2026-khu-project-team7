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
npm run build
npm run synth
```

By default, `cdk synth` skips Docker-based Python dependency bundling so the stack can be synthesized on machines without Docker. To include `pypdf` in the worker Lambda package during deploy, run:

```bash
npm run cdk -- synth -c bundlePythonDeps=true
npm run cdk -- deploy -c bundlePythonDeps=true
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
