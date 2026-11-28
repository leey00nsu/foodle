import { createHash, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import type { FoodleDatabase } from "@/db/client";
import { authoringDateSchema } from "@/lib/puzzle-authoring";
import { advancePuzzleAuthoring, AuthoringInputError } from "@/services/puzzle-authoring";

const requestBody = z.strictObject({ date: authoringDateSchema.optional() });
const headers = { "Cache-Control": "private, no-store" };

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export async function handlePuzzleAuthoringRequest(
  request: Request,
  database: FoodleDatabase,
  now = new Date(),
  openai?: Parameters<typeof advancePuzzleAuthoring>[3],
) {
  const secret = process.env.FOODLE_AUTHORING_SECRET?.trim();
  if (!secret) return Response.json({ error: "unavailable" }, { status: 503, headers });
  const authorization = request.headers.get("Authorization") ?? "";
  if (!timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    body = raw.length ? JSON.parse(raw) : {};
  } catch {
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  }
  const parsed = requestBody.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid_request" }, { status: 400, headers });

  try {
    const result = await advancePuzzleAuthoring(database, parsed.data.date, now, openai);
    return Response.json(result, { status: result.status === "pending" ? 202 : 200, headers });
  } catch (error) {
    if (error instanceof AuthoringInputError) {
      return Response.json({ error: error.code }, { status: 400, headers });
    }

    console.error("daily puzzle authoring request failed");
    return Response.json({ error: "internal_error" }, { status: 500, headers });
  }
}
