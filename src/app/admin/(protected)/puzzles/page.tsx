import { CalendarDays } from "reicon-react/icons/CalendarDays";
import { ChevronLeft } from "reicon-react/icons/ChevronLeft";
import { ChevronRight } from "reicon-react/icons/ChevronRight";

import { FillPlanningButton } from "@/features/admin-menu-planning/planning-actions";
import { menuDayStatus, menuReason } from "@/features/admin-menu-planning/menu-status";
import { AdminPageHeader } from "@/features/admin-shell";
import { adminSectionTitleClassName } from "@/features/admin-shell/admin-styles";
import { requireAdminPageSession } from "@/server/admin/page-auth";
import { getMenuCalendar } from "@/server/authoring/menu-planning";
import { db } from "@/server/db/client";
import { toKstDate } from "@/shared/lib/kst-date";
import { addCalendarDays, calendarWeekday, shiftCalendarMonth, validCalendarMonth } from "@/shared/lib/menu-calendar";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { journalCardClassName } from "@/shared/ui/foodle-layout";

export const metadata = { title: "월간 편성" };
const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

export default async function AdminPuzzlesPage({ searchParams }: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  await requireAdminPageSession();

  const today = toKstDate(new Date());
  const tomorrow = addCalendarDays(today, 1);
  const planningEnd = addCalendarDays(today, 30);
  const { month: requestedMonth } = await searchParams;
  const month = validCalendarMonth(requestedMonth) ? requestedMonth : today.slice(0, 7);
  const previous = shiftCalendarMonth(month, -1);
  const next = shiftCalendarMonth(month, 1);
  const byDate = new Map((await getMenuCalendar(db, month, today)).map((day) => [day.date, day]));
  const monthStart = `${month}-01`;
  const daysInMonth = next ? Number(addCalendarDays(`${next}-01`, -1).slice(-2)) : 31;
  const leading = calendarWeekday(monthStart);
  const weekCount = Math.ceil((leading + daysInMonth) / 7);
  const [year, monthNumber] = month.split("-");
  const monthLabel = `${Number(year)}년 ${Number(monthNumber)}월`;
  const monthHref = (target: string) => `/admin/puzzles?month=${target}`;

  return (
    <>
      <AdminPageHeader title="월간 편성" icon={<CalendarDays weight="Filled" aria-hidden="true" />} actions={<FillPlanningButton />} />
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {[[today, "오늘"], [tomorrow, "내일"]].map(([date, label]) => {
          const day = byDate.get(date)!;
          return (
            <a key={date} href={`/admin/puzzles/${date}?month=${month}`}
              className="group min-w-0 rounded-[1.15rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)">
              <Card className={cn(journalCardClassName, "h-full gap-1 group-hover:bg-(--lm-color-surface-muted)")}>
                <span className="text-sm font-semibold text-muted-foreground">{label} <time dateTime={date}>{date.slice(5)}</time></span>
                <span className="font-brand text-base font-extrabold wrap-anywhere">{day.menuName ?? "메뉴 없음"}</span>
                <span className="text-sm text-muted-foreground">{menuDayStatus(day, today)}</span>
                {day.failure && <span className="text-xs wrap-anywhere text-destructive">{menuReason(day.failure)}</span>}
                {day.readiness && (
                  <span className="text-xs text-muted-foreground">
                    22시 점검 {day.readiness.status === "published" ? "준비 완료" : "준비 미완료"}
                  </span>
                )}
              </Card>
            </a>
          );
        })}
      </div>
      <section aria-labelledby="calendar-title">
        <Card className={journalCardClassName}>
          <nav aria-label="달력 월 이동" className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 sm:mx-auto">
            {previous && (
              <FoodleButton asChild appearance="icon" className="col-start-1 row-start-1">
                <a href={monthHref(previous)} aria-label="이전 달"><ChevronLeft weight="Filled" aria-hidden="true" /></a>
              </FoodleButton>
            )}
            <h2 id="calendar-title" className={cn(adminSectionTitleClassName, "col-start-2 row-start-1 text-center")}>{monthLabel}</h2>
            {next && (
              <FoodleButton asChild appearance="icon" className="col-start-3 row-start-1">
                <a href={monthHref(next)} aria-label="다음 달"><ChevronRight weight="Filled" aria-hidden="true" /></a>
              </FoodleButton>
            )}
          </nav>
          <table aria-labelledby="calendar-title" className="mt-2 w-full table-fixed border-separate border-spacing-[.15rem] sm:border-spacing-[.25rem]">
            <thead>
              <tr>{weekdays.map((day) => (
                <th key={day} scope="col" className="pb-1 text-center text-xs font-semibold text-muted-foreground">{day}</th>
              ))}</tr>
            </thead>
            <tbody>
              {Array.from({ length: weekCount }, (_, week) => (
                <tr key={week}>
                  {weekdays.map((weekday, index) => {
                    const dayNumber = week * 7 + index - leading + 1;
                    const inMonth = dayNumber > 0 && dayNumber <= daysInMonth;
                    const date = inMonth && addCalendarDays(monthStart, dayNumber - 1);
                    const day = date && byDate.get(date);
                    const status = day && menuDayStatus(day, today);
                    return (
                      <td key={weekday} className="align-top">
                        {day && date && (
                          <FoodleButton asChild appearance="day" className={cn(
                            "min-h-20 flex-col items-start justify-start gap-1 px-[.2rem] py-1.5 text-left sm:min-h-24 sm:px-2 sm:py-2",
                            date === today && "border-(--lm-color-focus-ring) ring-1 ring-inset ring-(--lm-color-focus-ring)",
                            !day.menuName && !day.puzzleStatus && !day.failure && "[--foodle-button-surface:var(--foodle-cream)]",
                          )}>
                            <a href={`/admin/puzzles/${date}?month=${month}`} aria-current={date === today ? "date" : undefined}
                              aria-label={`${date} ${day.menuName ?? "메뉴 없음"} ${status}`}>
                              <span className="flex w-full items-center justify-between text-xs">
                                <time dateTime={date}>{dayNumber}</time>
                                {(day.failure || day.menuName || day.puzzleStatus) && (
                                  <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full sm:hidden", day.failure ? "bg-destructive" : "bg-primary")} />
                                )}
                              </span>
                              <span className="font-sans text-[11px] leading-tight font-semibold sm:text-sm">
                                {day.menuName ?? (day.date > today && day.date <= planningEnd ? "미편성" : "–")}
                              </span>
                              <span className={cn("hidden font-sans text-xs font-medium sm:block", day.failure ? "text-destructive" : "text-muted-foreground")}>
                                {status === "미편성" && !day.failure ? "" : status}
                              </span>
                            </a>
                          </FoodleButton>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </>
  );
}
