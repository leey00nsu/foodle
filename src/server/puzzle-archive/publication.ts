import { and, eq, lt, sql } from "drizzle-orm";

import { dailyPuzzles } from "@/server/db/schema";
import { DAILY_IMAGE_OUTPUT } from "@/server/generation/image-profile";
import { hasSupportedCalendarYear } from "@/shared/lib/calendar-date";
import { parseCalendarDate, toKstDate } from "@/shared/lib/kst-date";

const output = dailyPuzzles.generationOutput;
const { width, height } = DAILY_IMAGE_OUTPUT;
const batchDimensions = JSON.stringify({ width, height });
const customDimensions = JSON.stringify({ custom_width: width, custom_height: height });

export const eligiblePublication = and(
  eq(dailyPuzzles.status, "published"),
  sql`(${output} @> ${batchDimensions}::jsonb
    or (not (${output} ?| array['width', 'height']) and ${output} @> ${customDimensions}::jsonb))`,
);

export function validArchiveDate(date: string): boolean {
  return hasSupportedCalendarYear(date) && Number.isFinite(parseCalendarDate(date));
}

export function archivePublication(date: string, now: Date) {
  return and(eligiblePublication, eq(dailyPuzzles.puzzleDate, date), lt(dailyPuzzles.puzzleDate, toKstDate(now)));
}
