# CloudShelf Web

Next.js frontend for the CloudShelf document study assistant.

## Local development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

Without API environment variables, uploads run in a local demo mode so the
document indexing UI can be tested before deploying AWS resources.

## AWS API connection

Copy `.env.example` to `.env.local` and set the deployed API Gateway URL.

```bash
NEXT_PUBLIC_CLOUDSHELF_API_URL=https://example.execute-api.ap-northeast-2.amazonaws.com
NEXT_PUBLIC_CLOUDSHELF_USER_ID=demo-user
```

The upload flow requests a presigned S3 URL, uploads the file, starts the
indexing job, and polls its status until the document is ready.
