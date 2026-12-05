import { db } from "@/server/db/client";
import { handlePuzzleAuthoringRequest } from "@/server/authoring/authoring-http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handlePuzzleAuthoringRequest(request, db);
}
