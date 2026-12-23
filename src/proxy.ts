import { NextResponse, type NextRequest } from "next/server";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * This app holds the keys to a real account and has no login of its own.
 * The Host check stops DNS rebinding; the Origin check stops other websites
 * open in the same browser from calling the local API.
 */
export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!LOCAL.test(host)) return deny();
  const origin = request.headers.get("origin");
  if (origin && origin !== `http://${host}`) return deny();
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" && request.nextUrl.pathname.startsWith("/api/")) return deny();
  return NextResponse.next();
}

const deny = () =>
  NextResponse.json({ error: "This app only accepts requests from this computer." }, { status: 403 });

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
