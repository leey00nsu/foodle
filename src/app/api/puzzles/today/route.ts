import { db } from "@/server/db/client";
import { handleTodayPuzzleRequest } from "@/server/play/today-http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleTodayPuzzleRequest(request, db);
}
