# Serverless Agent lecture notes

CloudShelf separates the fast HTTP API from slow document work. API Gateway
calls the API Lambda, and the API Lambda stores a job in DynamoDB before
sending a message to SQS. The request returns quickly with a job identifier.

The worker Lambda consumes the SQS message asynchronously. During document
ingestion it downloads the original file from S3, extracts text, divides the
text into overlapping chunks, creates embeddings, and stores those chunks in
DynamoDB. The frontend polls the job endpoint to show progress.

SQS is useful because Bedrock inference and PDF processing can take longer
than a normal HTTP response. It also buffers spikes when many students upload
documents or ask questions at the same time. Failed messages are retried and
eventually moved to a dead-letter queue for inspection.

CloudWatch records structured logs, Lambda errors, queue depth, and the age of
the oldest queued message. AWS Budgets adds a monthly cost guardrail. These
signals are useful during a load test and during the two-month operation
period after the class presentation.

For question answering, CloudShelf loads chunks from the selected collection,
ranks them against the question embedding, and passes only the most relevant
chunks to Bedrock. A full 300-page PDF is not sent to the model with every
question. The system performs the expensive indexing work once and retrieves
small source excerpts later.
