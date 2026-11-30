import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { isDecoyPath } from "@/server/security/honeytokens";

/**
 * Fast redirect to sign-in when there is no session cookie at all.
 * This is NOT the security check: every page and API route validates the session
 * on the server (getCurrentContext). This only saves a round trip.
 */
export function proxy(request: NextRequest) {
  // Decoy paths go to the honeypot handler, whatever the session (see honeytokens.ts).
  if (isDecoyPath(request.nextUrl.pathname)) {
    const headers = new Headers(request.headers);
    headers.set("x-honeypot-path", request.nextUrl.pathname);
    return NextResponse.rewrite(new URL("/api/honeypot", request.url), { request: { headers } });
  }
  if (!getSessionCookie(request)) {
    const url = new URL("/sign-in", request.url);
    if (request.nextUrl.pathname !== "/") url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Everything except: API, sign-in/sign-up pages, Next.js static files.
  matcher: ["/((?!api|sign-in|sign-up|robots.txt|_next/static|_next/image|favicon.ico).*)"],
};
