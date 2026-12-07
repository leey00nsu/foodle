import { db } from "@/server/db/client";
import { handleSubmitResultFeedback } from "@/server/feedback/feedback-http";

export function POST(request: Request) {
  return handleSubmitResultFeedback(request, db);
}
