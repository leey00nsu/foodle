import { NextResponse } from "next/server";

import type { FoodleDatabase } from "@/db/client";
import { cookInputSchema } from "@/lib/cook-input";
import { GameError } from "@/lib/game-errors";
import { SESSION_COOKIE_NAME } from "@/lib/session";
import { submitCook } from "@/services/game-service";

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
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}

export async function handleCookRequest(
  request: Request,
  database: FoodleDatabase,
  now = new Date(),
) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const sessionToken = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.slice(SESSION_COOKIE_NAME.length + 1);

  if (!sessionToken) {
    return errorResponse(
      new GameError(
        "SESSION_REQUIRED",
        "오늘의 문제를 먼저 불러와 익명 세션을 시작해 주세요.",
        { reloadToday: true },
      ),
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(new GameError("INVALID_REQUEST", "JSON 요청이 필요합니다."));
  }

  const parsed = cookInputSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      new GameError("INVALID_REQUEST", "제출 형식이 올바르지 않습니다."),
    );
  }

  try {
    const result = await submitCook(database, sessionToken, parsed.data, now);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof GameError) {
      return errorResponse(error);
    }
    console.error("cook submission failed");
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "제출을 저장하지 못했습니다." } },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
