import { db } from "@/db/client";
import { handlePuzzleAuthoringRequest } from "@/services/authoring-http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handlePuzzleAuthoringRequest(request, db);
}
