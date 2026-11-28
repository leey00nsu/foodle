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
