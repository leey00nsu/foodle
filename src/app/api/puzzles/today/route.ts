import { db } from "@/server/db/client";
import { handleTodayPuzzleRequest } from "@/server/play";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleTodayPuzzleRequest(request, db);
}
