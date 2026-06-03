import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "cloudshelf_session";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/_next") || pathname === "/favicon.ico") {
    return NextResponse.next();
  }

  if (pathname === "/login" || pathname.startsWith("/api/session")) {
    return NextResponse.next();
  }

  const sessionToken = process.env.CLOUDSHELF_SESSION_TOKEN;
  const cookieToken = request.cookies.get(SESSION_COOKIE)?.value;

  if (sessionToken && cookieToken === sessionToken) {
    return NextResponse.next();
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"]
};
