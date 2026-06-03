# CloudShelf k6 Load Tests

These scripts cover the course load-test requirements without changing the
application code.

## Environment

```bash
export CLOUDSHELF_API_URL="https://example.execute-api.ap-northeast-2.amazonaws.com"
export CLOUDSHELF_USER_ID="your-email@example.com"
export CLOUDSHELF_API_SECRET="<same value as CLOUDSHELF_API_SECRET in Vercel>"
```

## Required Scenarios

Basic load test: 50 concurrent users for 5 minutes.

```bash
k6 run load-tests/baseline.js
```

Spike test: 10 users to 200 users, then back to 10.

```bash
k6 run load-tests/spike.js
```

Trending scenario: morning traffic after batch processing. This is the cheapest
required optional scenario because it exercises API Gateway, Lambda, and
DynamoDB reads without creating Bedrock jobs.

```bash
k6 run load-tests/morning-ramp.js
```

## Optional AI Inference Burst

This script creates real question jobs and can call Bedrock through the Worker.
Run it only when you intentionally want AI inference traffic and cost.

```bash
export CLOUDSHELF_COLLECTION="클라우드컴퓨팅"
export CLOUDSHELF_TEST_QUESTION="두 자료에서 공통적으로 설명하는 핵심 개념을 비교해줘"
k6 run load-tests/ai-inference-optional.js
```

Capture the k6 summary and CloudWatch Dashboard graphs after each run for the
submission deck.
