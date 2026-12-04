import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_RETURN_TO_HEADER } from "@/features/admin-shell/routes";

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(ADMIN_RETURN_TO_HEADER, request.nextUrl.pathname + request.nextUrl.search);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
