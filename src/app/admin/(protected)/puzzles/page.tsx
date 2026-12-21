import { CalendarDays } from "reicon-react/icons/CalendarDays";
import { ChevronLeft } from "reicon-react/icons/ChevronLeft";
import { ChevronRight } from "reicon-react/icons/ChevronRight";

import { FillPlanningButton } from "@/features/admin-menu-planning/planning-actions";
import { KST_READINESS_CHECK_HOUR, MENU_PLANNING_DAYS } from "@/entities/puzzle/model/authoring-schedule";
import { menuDayStatus, menuReason } from "@/entities/puzzle/ui/menu-status";
import { publicationLabels, ReserveStock } from "@/features/admin-puzzle-review/publication-diagnostics";
import { AdminPageHeader } from "@/features/admin-shell/admin-page-header";
import { adminSectionTitleClassName } from "@/shared/ui/admin-styles";
import { requireAdminPageSession } from "@/server/admin/page-auth";
import { getMenuCalendar } from "@/server/authoring/menu-planning";
import { getReserveStock } from "@/server/authoring/publication-diagnostics";
import { db } from "@/server/db/client";
import { adminCalendarPath } from "@/shared/lib/admin-routes";
import { toKstDate } from "@/shared/lib/kst-date";
import { addCalendarDays, calendarMonth, calendarMonthEnd, calendarWeekday, DAYS_PER_WEEK, shiftCalendarMonth, validCalendarMonth } from "@/shared/lib/calendar-date";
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
  const planningEnd = addCalendarDays(today, MENU_PLANNING_DAYS);
  const { month: requestedMonth } = await searchParams;
  const month = validCalendarMonth(requestedMonth) ? requestedMonth : calendarMonth(today);
  const previous = shiftCalendarMonth(month, -1);
  const next = shiftCalendarMonth(month, 1);
  const [days, stock] = await db.transaction(async (tx) => [
    await getMenuCalendar(tx, month, today), await getReserveStock(tx),
  ] as const, { isolationLevel: "repeatable read", accessMode: "read only" });
  const byDate = new Map(days.map((day) => [day.date, day]));
  const monthStart = `${month}-01`;
  const daysInMonth = calendarMonthEnd(month).getUTCDate();
  const leading = calendarWeekday(monthStart);
  const weekCount = Math.ceil((leading + daysInMonth) / DAYS_PER_WEEK);
  const [year, monthNumber] = month.split("-");
  const monthLabel = `${Number(year)}년 ${Number(monthNumber)}월`;

  return (
    <>
      <AdminPageHeader title="월간 편성" icon={<CalendarDays weight="Filled" aria-hidden="true" />} actions={<FillPlanningButton />} />
      <ReserveStock stock={stock} />
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {[[today, "오늘"], [tomorrow, "내일"]].map(([date, label]) => {
          const day = byDate.get(date)!;
          return (
            <a key={date} href={adminCalendarPath(month, date)}
              className="group min-w-0 rounded-[1.15rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)">
              <Card className={cn(journalCardClassName, "h-full gap-1 group-hover:bg-(--lm-color-surface-muted)")}>
                <span className="text-sm font-semibold text-muted-foreground">{label} <time dateTime={date}>{date.slice(5)}</time></span>
                <span className="font-brand text-base font-extrabold wrap-anywhere">{day.menuName ?? "메뉴 없음"}</span>
                <span className="text-sm text-muted-foreground">{menuDayStatus(day, today)}</span>
                <span className="text-xs font-semibold">{publicationLabels(day, today)}</span>
                {day.quality?.reason && <span className="line-clamp-2 text-xs wrap-anywhere">{day.quality.reason}</span>}
                {day.fallback && <span className="text-xs wrap-anywhere">최초 사유 · {menuReason(day.fallback.reason)}</span>}
                {day.failure && <span className="text-xs wrap-anywhere text-destructive">{menuReason(day.failure)}</span>}
                {day.readiness && (
                  <span className="text-xs text-muted-foreground">
                    {KST_READINESS_CHECK_HOUR}시 점검 {day.readiness.status === "published" ? "준비 완료" : "준비 미완료"}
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
                <a href={adminCalendarPath(previous)} aria-label="이전 달"><ChevronLeft weight="Filled" aria-hidden="true" /></a>
              </FoodleButton>
            )}
            <h2 id="calendar-title" className={cn(adminSectionTitleClassName, "col-start-2 row-start-1 text-center")}>{monthLabel}</h2>
            {next && (
              <FoodleButton asChild appearance="icon" className="col-start-3 row-start-1">
                <a href={adminCalendarPath(next)} aria-label="다음 달"><ChevronRight weight="Filled" aria-hidden="true" /></a>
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
                    const dayNumber = week * DAYS_PER_WEEK + index - leading + 1;
                    const inMonth = dayNumber > 0 && dayNumber <= daysInMonth;
                    const date = inMonth && addCalendarDays(monthStart, dayNumber - 1);
                    const day = date && byDate.get(date);
                    const status = day && menuDayStatus(day, today);
                    const labels = day && publicationLabels(day, today);
                    const reasons = day && [day.quality?.reason, day.fallback && menuReason(day.fallback.reason)]
                      .filter(Boolean).join(" · ");
                    return (
                      <td key={weekday} className="align-top">
                        {day && date && (
                          <FoodleButton asChild appearance="day" className={cn(
                            "min-h-20 flex-col items-start justify-start gap-1 px-[.2rem] py-1.5 text-left sm:min-h-24 sm:px-2 sm:py-2",
                            date === today && "border-(--lm-color-focus-ring) ring-1 ring-inset ring-(--lm-color-focus-ring)",
                            !day.menuName && !day.puzzleStatus && !day.failure && "[--foodle-button-surface:var(--foodle-cream)]",
                          )}>
                            <a href={adminCalendarPath(month, date)} aria-current={date === today ? "date" : undefined}
                              title={reasons || undefined}
                              aria-label={`${date} ${day.menuName ?? "메뉴 없음"} ${status} ${labels}`.trim()}>
                              <span className="flex w-full items-center justify-between text-xs">
                                <time dateTime={date}>{dayNumber}</time>
                                {(day.failure || day.menuName || day.puzzleStatus) && (
                                  <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full sm:hidden", day.failure ? "bg-destructive" : "bg-primary")} />
                                )}
                              </span>
                              <span className="font-sans text-[11px] leading-tight font-semibold sm:text-sm">
                                {day.menuName ?? (day.date > today && day.date <= planningEnd ? "미편성" : "–")}
                              </span>
                              <span className={cn("font-sans text-xs font-medium", !labels && "hidden sm:block", day.failure ? "text-destructive" : "text-muted-foreground")}>
                                {status === "미편성" && !day.failure ? "" : status}
                              </span>
                              {labels && <span className="font-sans text-[11px] leading-tight">{labels}</span>}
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
