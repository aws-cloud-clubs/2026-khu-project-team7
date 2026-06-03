import { NextResponse } from "next/server";

type RouteContext = {
  params: {
    path: string[];
  };
};

const METHODS_WITHOUT_BODY = new Set(["GET", "HEAD"]);

export async function GET(request: Request, context: RouteContext) {
  return proxyCloudShelf(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  return proxyCloudShelf(request, context);
}

async function proxyCloudShelf(request: Request, context: RouteContext) {
  const apiUrl = process.env.CLOUDSHELF_API_URL?.replace(/\/$/, "");
  const userId = process.env.CLOUDSHELF_USER_ID || process.env.CLOUDSHELF_LOGIN_EMAIL;

  if (!apiUrl || !userId) {
    return NextResponse.json({ error: "CloudShelf API proxy is not configured" }, { status: 500 });
  }

  const requestUrl = new URL(request.url);
  const upstreamUrl = `${apiUrl}/${context.params.path.join("/")}${requestUrl.search}`;
  const headers = new Headers({
    "x-cloudshelf-user": userId
  });
  const apiSecret = process.env.CLOUDSHELF_API_SECRET;
  if (apiSecret) {
    headers.set("x-cloudshelf-api-secret", apiSecret);
  }
  const contentType = request.headers.get("content-type");
  if (contentType) {
    headers.set("Content-Type", contentType);
  }

  const response = await fetch(upstreamUrl, {
    body: METHODS_WITHOUT_BODY.has(request.method) ? undefined : await request.text(),
    cache: "no-store",
    headers,
    method: request.method
  });

  const responseHeaders = new Headers();
  const upstreamContentType = response.headers.get("content-type");
  if (upstreamContentType) {
    responseHeaders.set("Content-Type", upstreamContentType);
  }

  return new NextResponse(await response.arrayBuffer(), {
    headers: responseHeaders,
    status: response.status
  });
}
