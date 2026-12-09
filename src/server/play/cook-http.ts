import { NextResponse } from "next/server";

import { PUZZLE_DISPLAY_NAMES_HEADER } from "@/entities/puzzle/model/contracts";
import { z } from "zod";

import type { CookResult } from "@/entities/puzzle/model/contracts";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import type { FoodleDatabase } from "@/server/db/client";
import { validArchiveDate } from "@/server/puzzle-archive/publication";
import { playScopeForSession, readSessionToken } from "@/server/session";

import { cookInputSchema } from "./cook-input";
import { GameError } from "./game-errors";
import { getCookStatus, submitCook } from "./game-service";

const headers = { "Cache-Control": "private, no-store" };
const statusQuery = z.object({ puzzleId: z.uuid(), submissionId: z.uuid() });

function errorResponse(error: GameError, responseHeaders = headers) {
  return NextResponse.json(
    {
      error: {
        code: error.code,
        message: error.message,
        ...(error.reloadToday ? { reloadToday: true } : {}),
      },
    },
    {
      status: error.status,
      headers: responseHeaders,
    },
  );
}

async function cookResponse(request: Request, handle: (token: string) => Promise<CookResult>, archive = false) {
  const sessionToken = readSessionToken(request);
  const expectedScope = request.headers.get(PLAY_SCOPE_HEADER);
  const playScope = sessionToken ? playScopeForSession(sessionToken) : undefined;
  if (!sessionToken || !playScope || (expectedScope !== null && expectedScope !== playScope)) {
    return errorResponse(
      new GameError(
        "SESSION_REQUIRED",
        archive ? "지난 문제를 다시 불러와 익명 세션을 확인해 주세요." : "오늘의 문제를 먼저 불러와 익명 세션을 시작해 주세요.",
        { reloadToday: !archive },
      ),
    );
  }

  const responseHeaders = { ...headers, [PLAY_SCOPE_HEADER]: playScope };
  try {
    const result = await handle(sessionToken);
    return NextResponse.json(result, { headers: responseHeaders });
  } catch (error) {
    if (error instanceof GameError) return errorResponse(error, responseHeaders);

    console.error("cook request failed");
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "제출을 처리하지 못했습니다." } },
      { status: 500, headers: responseHeaders },
    );
  }
}

export function handleCookRequest(
  request: Request,
  database: FoodleDatabase,
  now = new Date(),
  archiveDate?: string,
) {
  if (archiveDate !== undefined && !validArchiveDate(archiveDate)) {
    return errorResponse(new GameError("INVALID_DATE", "날짜 형식이 올바르지 않습니다."));
  }
  return cookResponse(request, async (sessionToken) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new GameError("INVALID_REQUEST", "JSON 요청이 필요합니다.");
    }

    const parsed = cookInputSchema.safeParse(body);
    if (!parsed.success) throw new GameError("INVALID_REQUEST", "제출 형식이 올바르지 않습니다.");
    return submitCook(database, sessionToken, parsed.data, now, request.headers.get(PUZZLE_DISPLAY_NAMES_HEADER) === "1", archiveDate);
  }, archiveDate !== undefined);
}

export function handleCookStatus(request: Request, database: FoodleDatabase, submissionId: string, now = new Date()) {
  const query = new URL(request.url).searchParams;
  const date = query.get("date");
  if (date !== null && (!validArchiveDate(date) || query.getAll("date").length !== 1)) {
    return errorResponse(new GameError("INVALID_DATE", "날짜 형식이 올바르지 않습니다."));
  }
  return cookResponse(request, (sessionToken) => {
    const parsed = statusQuery.safeParse({ submissionId, puzzleId: query.get("puzzleId") });
    if (!parsed.success) throw new GameError("INVALID_REQUEST", "문제와 제출 식별자가 필요합니다.");
    return getCookStatus(database, sessionToken, parsed.data.puzzleId, parsed.data.submissionId,
      request.headers.get(PUZZLE_DISPLAY_NAMES_HEADER) === "1", date === null ? undefined : { date, now });
  }, date !== null);
}
