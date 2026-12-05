import { SECOND_MS, SECONDS_PER_DAY, SECONDS_PER_HOUR } from "./time-units";

export const HOUR_MS = SECONDS_PER_HOUR * SECOND_MS;
export const DAY_MS = SECONDS_PER_DAY * SECOND_MS;
const KST_OFFSET_MS = 9 * HOUR_MS;
const ISO_DATE_LENGTH = "YYYY-MM-DD".length;
const UTC_MIDNIGHT_SUFFIX = "T00:00:00Z";

export function toIsoCalendarDate(date: Date): string {
  return date.toISOString().slice(0, ISO_DATE_LENGTH);
}

export function toKstDate(now: Date): string {
  return toIsoCalendarDate(new Date(now.getTime() + KST_OFFSET_MS));
}

export function startOfKstDay(now: Date): number {
  return Math.floor((now.getTime() + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS;
}

export function msUntilNextKstDay(date: string, now: Date): number {
  return Math.max(0, Date.parse(date + UTC_MIDNIGHT_SUFFIX) + DAY_MS - KST_OFFSET_MS - now.getTime());
}

export function parseCalendarDate(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(date + UTC_MIDNIGHT_SUFFIX);
  return Number.isFinite(time) && toIsoCalendarDate(new Date(time)) === date ? time : NaN;
}

export function clearDates(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((date): date is string =>
    typeof date === "string" && Number.isFinite(parseCalendarDate(date)),
  ))].sort();
}

export function consecutiveClears(dates: string[], today: string): number {
  const days = new Set(dates.map(parseCalendarDate));
  let day = parseCalendarDate(today);
  if (!days.has(day)) day -= DAY_MS;

  let count = 0;
  while (days.has(day) && Number.isFinite(day)) {
    count += 1;
    day -= DAY_MS;
  }
  return count;
}
