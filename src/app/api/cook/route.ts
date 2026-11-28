import { db } from "@/server/db/client";
import { handleCookRequest } from "@/server/play";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleCookRequest(request, db);
}
