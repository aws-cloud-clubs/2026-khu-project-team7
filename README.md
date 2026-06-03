# CloudShelf Agent

맥미니 없이 만드는 서버리스 개인 RAG 도서관.

CloudShelf Agent는 수업자료, 필기, 실습 문서, 전공 원서처럼 사용자가 신뢰할 수 있는 학습 자료를 업로드하면, AWS 서버리스 Agent가 이를 비동기로 처리하고 필요할 때 다시 꺼내볼 수 있도록 돕는 개인 AI 학습 아카이브입니다.

지난 학기에 들었던 수업, 실습하며 작성했던 코드와 문서, 시험을 준비하며 정리했던 필기는 시간이 지나면 흩어지고 잊히기 쉽습니다. CloudShelf는 이런 학습의 흔적이 단순한 저장 파일로 사라지지 않고, 다음 공부와 프로젝트에서 다시 활용되는 나만의 지식 자산이 되도록 만드는 것을 목표로 합니다.

## 서비스 소개

사용자는 자료를 개인 자료함에 업로드하고, 이후 질문, 요약, 번역, 연결 설명을 요청할 수 있습니다. AI는 전체 인터넷이 아니라 사용자가 직접 올린 신뢰 자료를 먼저 검색하고, 관련 chunk만 Bedrock에 전달해 출처 기반 답변을 생성합니다.

예를 들어 지난 학기 네트워크 보안 PDF와 이번 학기 OSI 아키텍처 강의자료를 함께 업로드해두면, “두 자료에서 네트워크 7계층을 어떻게 다르게 설명하는지 비교해줘”처럼 과거 학습 자료와 새 자료를 연결해 복습할 수 있습니다.

## AWS 아키텍처

```mermaid
flowchart LR
    User["사용자"] --> Vercel["Vercel / Next.js"]
    Vercel --> ApiGateway["API Gateway HTTP API"]
    ApiGateway --> ApiLambda["API Lambda"]
    ApiLambda --> S3["S3 자료 원본 저장"]
    ApiLambda --> DynamoDB["DynamoDB Agent State"]
    ApiLambda --> SQS["SQS Agent Queue"]
    SQS --> WorkerLambda["Worker Lambda / Agent Loop"]
    WorkerLambda --> S3
    WorkerLambda --> DynamoDB
    WorkerLambda --> Bedrock["Bedrock<br/>Titan Embedding + Claude Haiku"]
    SQS --> DLQ["SQS DLQ"]
    ApiLambda --> CloudWatch["CloudWatch Logs / Dashboard / Alarms"]
    WorkerLambda --> CloudWatch
    Budget["AWS Budget"] --> CloudWatch
```

## 구성

- `cloudshelf-web`: Vercel에 배포하는 Next.js 프론트엔드
- `cloudshelf-api`: CDK, API Gateway, Lambda, S3, DynamoDB, SQS, Bedrock 기반 백엔드

## 핵심 흐름

1. 사용자가 PDF, TXT, MD 자료를 업로드합니다.
2. API Lambda가 업로드 URL을 발급하고 처리 작업을 SQS에 넣습니다.
3. Worker Lambda가 자료를 추출, chunking, embedding하여 DynamoDB에 저장합니다.
4. 질문이 들어오면 관련 chunk를 검색하고 Claude Haiku가 출처 기반 답변을 생성합니다.
5. CloudWatch Dashboard와 Alarm으로 API, Worker, Queue 상태를 관찰합니다.

## 보안 메모

Vercel 프론트는 같은 출처의 `/api/cloudshelf/*` 프록시를 통해 AWS API Gateway와 HTTPS로 통신합니다. API Gateway 직접 호출은 공유 secret이 없으면 차단되며, 실제 `.env.local`, Vercel 프로젝트 링크, 개인 운영 문서는 Git에 올리지 않습니다.
