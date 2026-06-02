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
