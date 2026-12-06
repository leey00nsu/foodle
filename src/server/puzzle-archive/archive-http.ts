import { NextResponse } from "next/server";

import { PUZZLE_DISPLAY_NAMES_HEADER } from "@/entities/puzzle/model/contracts";

import type { FoodleDatabase } from "@/server/db/client";
import { hashSessionToken, readSessionToken } from "@/server/session";
import { hasSupportedCalendarYear } from "@/shared/lib/calendar-date";
import { parseCalendarDate } from "@/shared/lib/kst-date";

import { getArchiveDetail } from "./archive-service";

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function handleGetArchiveDetail(request: Request, database: FoodleDatabase, date: string, now = new Date()) {
  if (!Number.isFinite(parseCalendarDate(date)) || !hasSupportedCalendarYear(date)) {
    return reply({ error: { code: "INVALID_DATE" } }, 400);
  }
  try {
    const token = readSessionToken(request);
    const detail = await getArchiveDetail(database, date, token ? hashSessionToken(token) : undefined, now,
      request.headers.get(PUZZLE_DISPLAY_NAMES_HEADER) === "1");
    if (!detail) return reply({ error: { code: "PUZZLE_UNAVAILABLE" } }, 404);
    return reply(detail);
  } catch {
    return reply({ error: { code: "ARCHIVE_UNAVAILABLE" } }, 503);
  }
}
