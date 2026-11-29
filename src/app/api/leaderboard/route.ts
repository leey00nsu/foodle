import { db } from "@/server/db/client";
import { handleGetLeaderboard, handleRegisterLeaderboard } from "@/server/leaderboard/leaderboard-http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleGetLeaderboard(request, db);
}

export function POST(request: Request) {
  return handleRegisterLeaderboard(request, db);
}
