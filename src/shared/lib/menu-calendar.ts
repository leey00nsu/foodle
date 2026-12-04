import { parseCalendarDate } from "./kst-date";

const dayMs = 86_400_000;

export function addCalendarDays(date: string, days: number) {
  return new Date(parseCalendarDate(date) + days * dayMs).toISOString().slice(0, 10);
}

export function shiftCalendarMonth(month: string, offset: number) {
  const date = new Date(parseCalendarDate(`${month}-01`));
  date.setUTCMonth(date.getUTCMonth() + offset);
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999 ? date.toISOString().slice(0, 7) : null;
}

export function validCalendarMonth(month: unknown): month is string {
  return typeof month === "string" && /^\d{4}-\d{2}$/.test(month) &&
    !month.startsWith("0000-") && Number.isFinite(parseCalendarDate(`${month}-01`));
}

export function calendarWeekday(date: string) {
  return new Date(parseCalendarDate(date)).getUTCDay();
}
