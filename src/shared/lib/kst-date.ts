const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MIDNIGHT_UTC = "T15:00:00Z";

export function toKstDate(now: Date): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function startOfKstDay(now: Date): number {
  return Math.floor((now.getTime() + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS;
}

export function msUntilNextKstDay(date: string, now: Date): number {
  return Math.max(0, Date.parse(date + KST_MIDNIGHT_UTC) - now.getTime());
}

export function parseCalendarDate(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : NaN;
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
