import { DAY_MS, parseCalendarDate, toIsoCalendarDate } from "./kst-date";

const ISO_MONTH_LENGTH = "YYYY-MM".length;
const MIN_CALENDAR_YEAR = 1;
const MAX_CALENDAR_YEAR = 9999;

export const DAYS_PER_WEEK = 7;

export function calendarMonth(date: string): string {
  return date.slice(0, ISO_MONTH_LENGTH);
}

export function calendarMonthEnd(month: string): Date {
  const end = calendarMonthStart(month, 1);
  end.setUTCDate(0);
  return end;
}

export function hasSupportedCalendarYear(date: string): boolean {
  return !date.startsWith("0000-");
}

export function addCalendarDays(date: string, days: number) {
  return toIsoCalendarDate(new Date(parseCalendarDate(date) + days * DAY_MS));
}

export function calendarMonthStart(month: string, offset = 0) {
  const date = new Date(parseCalendarDate(`${month}-01`));
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date;
}

export function shiftCalendarMonth(month: string, offset: number) {
  const date = calendarMonthStart(month, offset);
  const year = date.getUTCFullYear();
  return year >= MIN_CALENDAR_YEAR && year <= MAX_CALENDAR_YEAR ? calendarMonth(date.toISOString()) : null;
}

export function validCalendarMonth(month: unknown): month is string {
  return typeof month === "string" && /^\d{4}-\d{2}$/.test(month) &&
    hasSupportedCalendarYear(month) && Number.isFinite(parseCalendarDate(`${month}-01`));
}

export function calendarWeekday(date: string) {
  return new Date(parseCalendarDate(date)).getUTCDay();
}
