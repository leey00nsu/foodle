import { NextResponse } from "next/server";

import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import type { FoodleDatabase } from "@/server/db/client";
import {
  createSessionToken,
  playScopeForSession,
  PLAYER_SESSION_MAX_AGE_SECONDS,
  readSessionToken,
  SESSION_COOKIE_NAME,
} from "@/server/session";

import { getTodayPuzzle } from "./game-service";

export async function handleTodayPuzzleRequest(request: Request, database: FoodleDatabase, now = new Date()) {
  const existingToken = readSessionToken(request);
  const sessionToken = existingToken || createSessionToken();
  const payload = await getTodayPuzzle(database, sessionToken, now);
  const response = NextResponse.json(payload, {
    headers: { "Cache-Control": "private, no-store", [PLAY_SCOPE_HEADER]: playScopeForSession(sessionToken) },
  });

  if (!existingToken) {
    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: PLAYER_SESSION_MAX_AGE_SECONDS,
    });
  }

  return response;
}
