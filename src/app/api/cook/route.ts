import { db } from "@/db/client";
import { handleCookRequest } from "@/services/cook-http";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleCookRequest(request, db);
}
