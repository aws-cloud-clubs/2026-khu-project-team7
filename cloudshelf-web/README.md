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
CLOUDSHELF_API_URL=https://example.execute-api.ap-northeast-2.amazonaws.com
CLOUDSHELF_API_SECRET=use-the-same-value-as-apiSharedSecret
CLOUDSHELF_USER_ID=your-email@example.com
CLOUDSHELF_LOGIN_EMAIL=your-email@example.com
CLOUDSHELF_LOGIN_PASSWORD=use-a-private-password
CLOUDSHELF_SESSION_TOKEN=use-a-long-random-token
```

The upload flow requests a presigned S3 URL, uploads the file, starts the
indexing job, and polls its status until the document is ready.

The login gate is intentionally single-user for the MVP. It validates the
server-side login environment variables and stores only an httpOnly session
cookie in the browser.

Vercel serves deployments over HTTPS by default. Browser requests go to the
same-origin `/api/cloudshelf/*` proxy first; the proxy then calls the AWS API
Gateway URL over HTTPS. The login password and AWS API URL are server-only
environment variables, so do not prefix them with `NEXT_PUBLIC_`.

To block direct API Gateway calls, deploy the backend with the same secret:

```bash
npm run deploy -- --profile cloudshelf -c budgetEmail=you@example.com -c apiSharedSecret=use-the-same-value-as-api-secret
```
