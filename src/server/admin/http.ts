import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_LOGIN_PATH, adminLoginUrl, adminReturnTo } from "@/shared/lib/admin-routes";
import { db } from "@/server/db/client";
import { checkRequestRateLimit } from "@/server/rate-limit/request-rate-limit";

import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_SECONDS,
  adminConfig,
  createAdminSession,
  matchesAdminPassword,
  readAdminSession,
  revokeAdminSession,
} from "./session";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const MAX_FORM_BYTES = 16 * 1024;

function adminError(status: number, code: string, headers?: Record<string, string>) {
  return NextResponse.json({ error: { code } }, { status, headers: { ...PRIVATE_HEADERS, ...headers } });
}

function adminRedirect(location: string, headers?: Record<string, string>) {
  return new NextResponse(null, { status: 303, headers: { ...PRIVATE_HEADERS, ...headers, Location: location } });
}

function unavailable() {
  return adminError(503, "ADMIN_UNAVAILABLE");
}

async function readLoginForm(request: Request): Promise<URLSearchParams | null> {
  const body = await readAdminBody(request, "application/x-www-form-urlencoded");
  return body === null ? null : new URLSearchParams(body);
}

export async function readAdminBody(request: Request, contentType: string): Promise<string | null> {
  const mediaType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== contentType || !request.body) return null;

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return body + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_FORM_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function loginAdmin(request: NextRequest) {
  const config = adminConfig();
  if (!config) return unavailable();
  if (request.headers.get("origin") !== config.origin) return adminError(403, "ADMIN_ORIGIN_FORBIDDEN");

  const acceptsHtml = request.headers.get("accept")?.split(",")
    .some((type) => type.split(";", 1)[0].trim() === "text/html");
  try {
    const admission = await checkRequestRateLimit(db, request.headers, "admin-login");
    if (admission.status === "forbidden") return adminError(403, "ADMIN_EDGE_FORBIDDEN");
    if (admission.status === "unavailable") return unavailable();
    if (admission.status === "limited") {
      const headers = { "Retry-After": String(admission.retryAfter) };
      return acceptsHtml
        ? adminRedirect(adminLoginUrl(request.nextUrl.searchParams.get("next"), "rate"), headers)
        : adminError(429, "ADMIN_LOGIN_LIMIT", headers);
    }

    const form = await readLoginForm(request);
    const passwords = form?.getAll("password");
    const next = form?.get("next");
    if (passwords?.length !== 1 || !matchesAdminPassword(passwords[0], config)) {
      return acceptsHtml
        ? adminRedirect(adminLoginUrl(next, "invalid"))
        : adminError(401, "ADMIN_INVALID_PASSWORD");
    }

    const { token, expiresAt } = await createAdminSession(db, config);
    const response = adminRedirect(adminReturnTo(next));
    response.cookies.set(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: config.production,
      path: "/",
      expires: expiresAt,
      maxAge: ADMIN_SESSION_SECONDS,
    });
    return response;
  } catch {
    console.error("admin_login_unavailable");
    return unavailable();
  }
}

type AdminSession = NonNullable<Awaited<ReturnType<typeof readAdminSession>>>;

export async function withAdminSession(
  request: NextRequest,
  handler: (session: AdminSession) => Response | Promise<Response>,
): Promise<Response> {
  const config = adminConfig();
  if (!config) return unavailable();

  try {
    const session = await readAdminSession(db, config, request.cookies.get(ADMIN_SESSION_COOKIE)?.value);
    if (!session) return adminError(401, "ADMIN_SESSION_REQUIRED");
    if (request.method !== "GET" && request.method !== "HEAD" && request.headers.get("origin") !== config.origin) {
      return adminError(403, "ADMIN_ORIGIN_FORBIDDEN");
    }

    const response = await handler(session);
    for (const [name, value] of Object.entries(PRIVATE_HEADERS)) response.headers.set(name, value);
    return response;
  } catch {
    console.error("admin_request_unavailable");
    return unavailable();
  }
}

export function logoutAdmin(request: NextRequest) {
  return withAdminSession(request, async (session) => {
    await revokeAdminSession(db, session.id);
    const response = adminRedirect(ADMIN_LOGIN_PATH);
    response.cookies.set(ADMIN_SESSION_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires: new Date(0),
      maxAge: 0,
    });
    return response;
  });
}
