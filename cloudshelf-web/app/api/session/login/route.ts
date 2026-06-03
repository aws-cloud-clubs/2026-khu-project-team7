import { NextResponse } from "next/server";

const SESSION_COOKIE = "cloudshelf_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14;

export async function POST(request: Request) {
  const configuredEmail = process.env.CLOUDSHELF_LOGIN_EMAIL;
  const configuredPassword = process.env.CLOUDSHELF_LOGIN_PASSWORD;
  const sessionToken = process.env.CLOUDSHELF_SESSION_TOKEN;

  if (!configuredEmail || !configuredPassword || !sessionToken) {
    return NextResponse.json({ error: "login is not configured" }, { status: 500 });
  }

  const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
  const email = body?.email?.trim().toLowerCase();
  const password = body?.password ?? "";

  if (email !== configuredEmail.toLowerCase() || password !== configuredPassword) {
    return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    httpOnly: true,
    maxAge: SESSION_MAX_AGE_SECONDS,
    name: SESSION_COOKIE,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    value: sessionToken
  });

  return response;
}
