import { NextResponse } from "next/server";
import { z } from "zod";

import type { FoodleDatabase } from "@/db/client";
import { cookInputSchema } from "@/lib/cook-input";
import type { CookResponse } from "@/lib/contracts";
import { GameError } from "@/lib/game-errors";
import { readSessionToken } from "@/lib/session";
import { getCookStatus, submitCook } from "@/services/game-service";

const headers = { "Cache-Control": "private, no-store" };
const statusQuery = z.object({ puzzleId: z.uuid(), submissionId: z.uuid() });

function errorResponse(error: GameError) {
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
      headers: error.retryAfterSeconds === undefined ? headers : {
        ...headers,
        "Retry-After": String(error.retryAfterSeconds),
      },
    },
  );
}

async function cookResponse(request: Request, handle: (token: string) => Promise<CookResponse>) {
  const sessionToken = readSessionToken(request);
  if (!sessionToken) {
    return errorResponse(
      new GameError(
        "SESSION_REQUIRED",
        "오늘의 문제를 먼저 불러와 익명 세션을 시작해 주세요.",
        { reloadToday: true },
      ),
    );
  }

  try {
    const result = await handle(sessionToken);
    return NextResponse.json(result, {
      status: "status" in result && result.status === "pending" ? 202 : 200,
      headers,
    });
  } catch (error) {
    if (error instanceof GameError) return errorResponse(error);

    console.error("cook request failed");
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "제출을 처리하지 못했습니다." } },
      { status: 500, headers },
    );
  }
}

export function handleCookRequest(
  request: Request,
  database: FoodleDatabase,
  now = new Date(),
) {
  return cookResponse(request, async (sessionToken) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new GameError("INVALID_REQUEST", "JSON 요청이 필요합니다.");
    }

    const parsed = cookInputSchema.safeParse(body);
    if (!parsed.success) throw new GameError("INVALID_REQUEST", "제출 형식이 올바르지 않습니다.");
    return submitCook(database, sessionToken, parsed.data, now, request.headers);
  });
}

export function handleCookStatus(request: Request, database: FoodleDatabase, submissionId: string) {
  return cookResponse(request, (sessionToken) => {
    const parsed = statusQuery.safeParse({
      submissionId,
      puzzleId: new URL(request.url).searchParams.get("puzzleId"),
    });
    if (!parsed.success) throw new GameError("INVALID_REQUEST", "문제와 제출 식별자가 필요합니다.");
    return getCookStatus(database, sessionToken, parsed.data.puzzleId, parsed.data.submissionId);
  });
}
