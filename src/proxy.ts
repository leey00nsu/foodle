import createIntlMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { routing } from "@/shared/i18n/routing";
import { ADMIN_RETURN_TO_HEADER } from "@/shared/lib/admin-routes";

const localizePublicRoute = createIntlMiddleware(routing);

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname !== "/admin" && !pathname.startsWith("/admin/")
    && pathname !== "/api/admin" && !pathname.startsWith("/api/admin/")) {
    return localizePublicRoute(request);
  }

  const headers = new Headers(request.headers);
  headers.set(ADMIN_RETURN_TO_HEADER, request.nextUrl.pathname + request.nextUrl.search);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

export const config = {
  matcher: [
    "/admin/:path*", "/api/admin/:path*",
    "/", "/play", "/play/result", "/play/archive/:date", "/play/archive/:date/result", "/records", "/cookbook",
    "/(en|ko)", "/(en|ko)/play", "/(en|ko)/play/result", "/(en|ko)/play/archive/:date", "/(en|ko)/play/archive/:date/result", "/(en|ko)/records", "/(en|ko)/cookbook",
  ],
};
