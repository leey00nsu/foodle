import type { NextRequest } from "next/server";

import { withAdminSession } from "@/server/admin/http";

export function GET(request: NextRequest) {
  return withAdminSession(request, () => new Response(null, { status: 204 }));
}
