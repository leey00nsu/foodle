import { NextResponse } from "next/server";

import type { FoodleDatabase } from "@/server/db/client";
import { hashSessionToken, readSessionToken } from "@/server/session";
import { parseCalendarDate } from "@/shared/lib/kst-date";

import { getArchiveDetail } from "./archive-service";

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function handleGetArchiveDetail(request: Request, database: FoodleDatabase, date: string, now = new Date()) {
  if (!Number.isFinite(parseCalendarDate(date)) || date.startsWith("0000-")) {
    return reply({ error: { code: "INVALID_DATE" } }, 400);
  }
  try {
    const token = readSessionToken(request);
    const detail = await getArchiveDetail(database, date, token ? hashSessionToken(token) : undefined, now);
    if (!detail) return reply({ error: { code: "PUZZLE_UNAVAILABLE" } }, 404);
    if (detail === "completion-required") return reply({ error: { code: "PUZZLE_COMPLETION_REQUIRED" } }, 403);
    return reply(detail);
  } catch {
    return reply({ error: { code: "ARCHIVE_UNAVAILABLE" } }, 503);
  }
}
