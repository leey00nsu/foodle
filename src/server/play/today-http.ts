import { NextResponse } from "next/server";

import { PUZZLE_DISPLAY_NAMES_HEADER, type ArchivePlayResponse, type TodayPuzzleResponse } from "@/entities/puzzle/model/contracts";

import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import type { FoodleDatabase } from "@/server/db/client";
import {
  createSessionToken,
  playScopeForSession,
  PLAYER_SESSION_MAX_AGE_SECONDS,
  readSessionToken,
  SESSION_COOKIE_NAME,
} from "@/server/session";

import { validArchiveDate } from "@/server/puzzle-archive/publication";

import { getArchivePuzzle, getTodayPuzzle } from "./game-service";

export function handleTodayPuzzleRequest(request: Request, database: FoodleDatabase, now = new Date()) {
  return puzzleResponse(request, (token, displayNames) => getTodayPuzzle(database, token, now, displayNames));
}

export async function handleArchivePlayRequest(request: Request, database: FoodleDatabase, date: string, now = new Date()) {
  if (!validArchiveDate(date)) {
    return NextResponse.json({ error: { code: "INVALID_DATE" } }, {
      status: 400, headers: { "Cache-Control": "private, no-store" },
    });
  }
  try {
    return await puzzleResponse(request, (token, displayNames) => getArchivePuzzle(database, token, date, now, displayNames), 404);
  } catch {
    return NextResponse.json({ error: { code: "ARCHIVE_UNAVAILABLE" } }, {
      status: 503, headers: { "Cache-Control": "private, no-store" },
    });
  }
}

async function puzzleResponse(
  request: Request,
  getPuzzle: (token: string, displayNames: boolean) => Promise<TodayPuzzleResponse | ArchivePlayResponse>,
  unavailableStatus = 200,
) {
  const existingToken = readSessionToken(request);
  const sessionToken = existingToken || createSessionToken();
  const payload = await getPuzzle(sessionToken, request.headers.get(PUZZLE_DISPLAY_NAMES_HEADER) === "1");
  const response = NextResponse.json(payload, {
    status: payload.status === "unavailable" ? unavailableStatus : 200,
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
