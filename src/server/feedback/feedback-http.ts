import { NextResponse } from "next/server";
import { z } from "zod";

import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import {
  RESULT_FEEDBACK_MAX_LENGTH,
  type ResultFeedbackErrorCode,
  type ResultFeedbackReceipt,
} from "@/entities/puzzle/model/result-feedback";
import type { FoodleDatabase } from "@/server/db/client";
import { hashSessionToken, playScopeForSession, readSessionToken } from "@/server/session";

import { saveResultFeedback } from "./feedback-service";

const feedbackInput = z.strictObject({
  puzzleId: z.uuid(),
  requestId: z.uuid(),
  message: z.string().refine((message) => message.length <= RESULT_FEEDBACK_MAX_LENGTH)
    .trim().min(1)
    // PostgreSQL text cannot hold NUL, and UTF-8 conversion would replace lone surrogates.
    .refine((message) => !/[\u0000\uD800-\uDFFF]/u.test(message)),
});
const headers = { "Cache-Control": "private, no-store" };

function error(code: ResultFeedbackErrorCode, status: number) {
  return NextResponse.json({ error: { code } }, { status, headers });
}

export async function handleSubmitResultFeedback(request: Request, database: FoodleDatabase, now = new Date()) {
  const mediaType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") return error("INVALID_FEEDBACK", 400);

  const input = feedbackInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return error("INVALID_FEEDBACK", 400);

  const token = readSessionToken(request);
  const expectedScope = request.headers.get(PLAY_SCOPE_HEADER);
  if (!token || (expectedScope !== null && expectedScope !== playScopeForSession(token))) {
    return error("SESSION_REQUIRED", 401);
  }

  try {
    const accepted = await saveResultFeedback(database, hashSessionToken(token), input.data, now);
    if (!accepted) return error("FEEDBACK_INELIGIBLE", 403);
    return NextResponse.json({ ok: true } satisfies ResultFeedbackReceipt, { headers });
  } catch {
    console.error("result_feedback_unavailable");
    return error("FEEDBACK_UNAVAILABLE", 503);
  }
}
