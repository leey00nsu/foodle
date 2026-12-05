import { NextResponse } from "next/server";
import { z } from "zod";

import { LEADERBOARD_NICKNAME_LIMIT, type LeaderboardErrorCode } from "@/entities/puzzle/model/leaderboard";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import type { FoodleDatabase } from "@/server/db/client";
import { checkRequestRateLimit } from "@/server/rate-limit/request-rate-limit";
import { hashSessionToken, playScopeForSession, readSessionToken } from "@/server/session";
import { toKstDate } from "@/shared/lib/kst-date";

import { getLeaderboard, registerForLeaderboard } from "./leaderboard-service";

const RAW_NICKNAME_MAX_LENGTH = 80;

const registration = z.strictObject({
  puzzleId: z.uuid(),
  nickname: z.string().max(RAW_NICKNAME_MAX_LENGTH).normalize().trim().min(1).max(LEADERBOARD_NICKNAME_LIMIT)
    .regex(/^[\p{L}\p{M}\p{N} _#.-]+$/u)
    .regex(/[\p{L}\p{N}]/u),
});

function reply(body: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

function error(code: LeaderboardErrorCode, status: number, headers?: Record<string, string>) {
  return reply({ error: { code } }, status, headers);
}

export async function handleGetLeaderboard(request: Request, database: FoodleDatabase, now = new Date()) {
  try {
    const token = readSessionToken(request);
    const scope = token ? playScopeForSession(token) : "";
    const expected = request.headers.get(PLAY_SCOPE_HEADER);
    if (expected !== null && expected !== scope) return error("SESSION_REQUIRED", 401);
    const data = await getLeaderboard(database, toKstDate(now), token ? hashSessionToken(token) : undefined);
    return data ? reply(data, 200, { [PLAY_SCOPE_HEADER]: scope }) : error("PUZZLE_UNAVAILABLE", 404);
  } catch {
    return error("LEADERBOARD_UNAVAILABLE", 503);
  }
}

export async function handleRegisterLeaderboard(request: Request, database: FoodleDatabase, now = new Date()) {
  const admission = await checkRequestRateLimit(database, request.headers, "leaderboard-submit");
  if (admission.status === "forbidden") return error("REGISTRATION_EDGE_FORBIDDEN", 403);
  if (admission.status === "unavailable") return error("LEADERBOARD_UNAVAILABLE", 503);
  if (admission.status === "limited") {
    return error("REGISTRATION_LIMIT", 429, { "Retry-After": String(admission.retryAfter) });
  }

  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return error("INVALID_REGISTRATION", 400);
  }
  const input = registration.safeParse(await request.json().catch(() => null));
  if (!input.success) return error("INVALID_REGISTRATION", 400);

  const token = readSessionToken(request);
  if (!token) return error("SESSION_REQUIRED", 401);
  const scope = playScopeForSession(token);
  const expected = request.headers.get(PLAY_SCOPE_HEADER);
  if (expected !== null && expected !== scope) return error("SESSION_REQUIRED", 401);

  try {
    const date = toKstDate(now);
    const tokenHash = hashSessionToken(token);
    const { puzzleId, nickname } = input.data;
    const outcome = await registerForLeaderboard(database, date, puzzleId, tokenHash, nickname);
    if (outcome === "REGISTRATION_CLOSED") return error(outcome, 409);
    if (outcome === "REGISTRATION_INELIGIBLE") return error(outcome, 403);

    return reply(outcome, 200, { [PLAY_SCOPE_HEADER]: scope });
  } catch {
    return error("LEADERBOARD_UNAVAILABLE", 503);
  }
}
