"use client";

import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import {
  BookOpen, Bullseye, CalendarDays, Chart, ChefHat, ChevronLeft, ChevronRight, CupTrophy, Refresh, Star,
} from "reicon-react";
import { useEffect, useRef, useState } from "react";

import type { EligiblePublication } from "@/entities/puzzle/model/archive";
import { LEADERBOARD_NICKNAME_LIMIT } from "@/entities/puzzle/model/leaderboard";
import { readLeaderboardNickname } from "@/entities/puzzle/lib/leaderboard-nickname-storage";
import { useArchiveRefresh } from "@/features/browse-puzzle-archive/use-archive-refresh";
import { recordStats, type CalendarDayResult } from "@/features/chef-history/model/history";
import { useChefHistory } from "@/features/chef-history/model/use-chef-history";
import { Link } from "@/shared/i18n/navigation";
import { FOODLE_COOKBOOK_PATH } from "@/shared/lib/foodle-routes";
import { calendarMonth, calendarMonthEnd, calendarMonthStart, DAYS_PER_WEEK } from "@/shared/lib/calendar-date";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { FoodleButton } from "@/shared/ui/foodle-button";
import {
  archiveRetryClassName, foodleLoadingRegionClassName, foodlePageClassName, foodleShellClassName,
  journalBodyClassName, journalCardClassName, journalPageClassName, journalTitleClassName,
} from "@/shared/ui/foodle-layout";
import { ScoreMark } from "@/shared/ui/score-mark";
import { Skeleton } from "@/shared/ui/skeleton";
import { Spinner } from "@/shared/ui/spinner";
import { HistoryHeader } from "@/widgets/foodle-navigation/ui/foodle-navigation";

import { ArchiveDialog } from "./archive-dialog";

const dateFormat = { timeZone: "UTC", dateStyle: "long" } as const;
const percentFormat = { style: "percent", maximumFractionDigits: 1 } as const;
const panelHeadingClassName = "flex items-center gap-[.4rem] font-brand text-[clamp(.94rem,2.65vw,1.15rem)]/[1.25] font-extrabold [&>svg]:size-[1.4rem] [&>svg]:flex-none [&>svg]:text-[#963e2c]";
const emptyCalendarDates: ReadonlyMap<string, CalendarDayResult> = new Map();

const calendarDayClassName = [
  "foodle-calendar-day grid min-h-10 grid-cols-[minmax(0,1fr)] content-center justify-items-center gap-[.1rem] rounded-[.55rem] border border-transparent py-[.16rem] text-[.92rem]/[1.15] font-[750]",
  "data-[outcome=success]:[--foodle-button-surface:#fff0ab] data-[outcome=success]:text-[#653910]",
  "data-[outcome=failure]:[--foodle-button-surface:#f9dfda] data-[outcome=failure]:text-[#943328]",
  "aria-[current=date]:border-[#603226] aria-[current=date]:[box-shadow:inset_0_0_0_1px_#603226]",
].join(" ");
const calendarMarkersClassName = [
  "flex h-[.95rem] w-full min-w-0 items-center justify-center gap-px",
  "[&>svg.foodle-star-glow]:h-auto [&>svg.foodle-star-glow]:min-w-0 [&>svg.foodle-star-glow]:flex-[0_1_.625rem]",
  "[&_.foodle-mark>svg]:size-[.6rem]",
].join(" ");

const metricLoadingClassName = "inline-block h-[.72em] align-middle";
const progressTrackClassName = "block h-[.95rem] w-full appearance-none overflow-hidden rounded-[999px] bg-[#f0e0d1] text-[#c76518] [border:0]";
const progressBarClassName = cn(
  progressTrackClassName,
  "[background:#f0e0d1]",
  "[&::-webkit-progress-bar]:rounded-[999px] [&::-webkit-progress-bar]:[background:#f0e0d1]",
  "[&::-webkit-progress-value]:rounded-[999px] [&::-webkit-progress-value]:[background:linear-gradient(#ffa948,#d77721)]",
  "[&::-moz-progress-bar]:rounded-[999px] [&::-moz-progress-bar]:[background:linear-gradient(#ffa948,#d77721)]",
);

function offsetMonth(month: string, offset: number) {
  return calendarMonth(calendarMonthStart(month, offset).toISOString());
}

function SuccessCalendar({ dates, today, publishedDates, retry, refreshing, initializing }: {
  dates: ReadonlyMap<string, CalendarDayResult>;
  today: string;
  publishedDates: string[] | null;
  retry: () => void;
  refreshing: boolean;
  initializing: boolean;
}) {
  const t = useTranslations("Records");
  const format = useFormatter();
  const [view, setView] = useState<string>();
  const [selection, setSelection] = useState<{ date: string; visit: number }>();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const archiveTrigger = useRef<HTMLButtonElement>(null);
  const archive = useTranslations("Archive");
  const published = new Set(publishedDates);
  const currentMonth = calendarMonth(today);
  const month = view ?? currentMonth;
  const first = calendarMonthStart(month);
  const firstDay = first.getUTCDay();
  const days = calendarMonthEnd(month).getUTCDate();
  const caption = format.dateTime(first, { timeZone: "UTC", year: "numeric", month: "long" });
  const weeks = Math.ceil((days + firstDay) / DAYS_PER_WEEK);

  return (
    <Card className={journalCardClassName}>
      <section className="relative flex-1" aria-labelledby="calendar-title">
        <div className="flex flex-wrap items-center justify-between gap-[.45rem]">
          <h2 id="calendar-title" className={panelHeadingClassName}><CalendarDays weight="Filled" aria-hidden="true" /> {t("calendar")}</h2>
          <div className={cn("flex items-center gap-[.38rem]", initializing && "invisible")} inert={initializing}>
            <FoodleButton appearance="icon" aria-label={t("previousMonth")} onClick={() => setView(offsetMonth(month, -1))}>
              <ChevronLeft weight="Filled" aria-hidden="true" />
            </FoodleButton>
            <p className="font-extrabold" aria-live="polite">{caption}</p>
            <FoodleButton appearance="icon" aria-label={t("nextMonth")} disabled={month >= currentMonth} onClick={() => setView(offsetMonth(month, 1))}>
              <ChevronRight weight="Filled" aria-hidden="true" />
            </FoodleButton>
          </div>
        </div>
        <table
          className={cn("mt-[.4rem] w-full table-fixed border-separate border-spacing-[.2rem] text-center", initializing && "invisible")}
          aria-label={t("calendarMonth", { month: caption })}
          inert={initializing}
        >
          <thead>
            <tr>{Array.from({ length: DAYS_PER_WEEK }, (_, index) => {
              const weekday = new Date(Date.UTC(2024, 0, 7 + index));
              const day = format.dateTime(weekday, { timeZone: "UTC", weekday: "short" });
              return <th className="pb-[.22rem] text-[.85rem]" key={index} scope="col">{day}</th>;
            })}</tr>
          </thead>
          <tbody>
            {Array.from({ length: weeks }, (_, week) => (
              <tr key={week}>
                {Array.from({ length: DAYS_PER_WEEK }, (_, column) => {
                  const day = week * DAYS_PER_WEEK + column + 1 - firstDay;
                  if (day < 1 || day > days) return <td key={column} />;
                  const date = month + "-" + String(day).padStart(2, "0");
                  const result = dates.get(date);
                  const outcome = result?.outcome;
                  const stars = result?.outcome === "success" ? result.stars : null;
                  const isArchive = result?.playMode === "archive";
                  const outcomeLabel = outcome && (stars !== null ? t("successStars", { count: stars }) : t(outcome));
                  const statusLabel = isArchive && outcomeLabel
                    ? archive("recordOutcome", { outcome: outcomeLabel }) : outcomeLabel;
                  const fullDate = format.dateTime(new Date(date + "T00:00:00Z"), dateFormat);
                  const markers = (
                    <span className={calendarMarkersClassName} aria-hidden="true">
                      {stars !== null
                        ? Array.from({ length: stars }, (_, index) => <Star key={index} className="foodle-star-glow" weight="Filled" />)
                        : outcome && <ScoreMark correct={outcome === "success"} size="small" />}
                    </span>
                  );
                  const current = date === today ? "date" : undefined;
                  return (
                    <td key={column}>
                      {date <= today && published.has(date) ? (
                        <FoodleButton
                          appearance="day"
                          className={calendarDayClassName}
                          aria-haspopup="dialog"
                          aria-current={current}
                          aria-label={statusLabel
                            ? t("openDayWithResult", { date: fullDate, result: statusLabel })
                            : t("openDay", { date: fullDate })}
                          data-outcome={outcome}
                          onClick={(event) => {
                            archiveTrigger.current = event.currentTarget;
                            setSelection((previous) => ({ date, visit: (previous?.visit ?? 0) + 1 }));
                            setArchiveOpen(true);
                          }}
                        >
                          <time dateTime={date}>{format.number(day)}</time>
                          {markers}
                        </FoodleButton>
                      ) : (
                        <time dateTime={date} className={cn(calendarDayClassName, "[background:var(--foodle-button-surface,transparent)] data-[future=true]:not-data-outcome:text-(--lm-color-foreground-muted)")} aria-current={current} data-outcome={outcome} data-future={date > today}>
                          <span>{format.number(day)}{statusLabel && <span className="sr-only"> {t("dayResult", { date: fullDate, result: statusLabel })}</span>}</span>
                          {markers}
                        </time>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {publishedDates === null && (
          <div className={cn(archiveRetryClassName, initializing && "invisible")} inert={initializing}>
            <p role="status">{t("datesError")}</p>
            <FoodleButton appearance="cream" aria-disabled={refreshing || undefined}
              aria-busy={refreshing || undefined} onClick={() => { if (!refreshing) retry(); }}>
              <Refresh weight="Filled" aria-hidden="true" /> {t("reloadDates")}
            </FoodleButton>
          </div>
        )}
        {initializing && (
          <div className={cn(foodleLoadingRegionClassName, "absolute inset-0")}>
            <Spinner label={t("loading")} size="lg" />
          </div>
        )}
      </section>
      {selection && (
        <ArchiveDialog
          key={selection.visit}
          date={selection.date}
          today={today}
          label={format.dateTime(new Date(selection.date + "T00:00:00Z"), dateFormat)}
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          returnFocus={archiveTrigger}
        />
      )}
    </Card>
  );
}

function RecordsContent({ history, nickname, publications, snapshotDate, retry, refreshing }: {
  history: ReturnType<typeof useChefHistory>;
  nickname: string | null;
  publications: EligiblePublication[] | null;
  snapshotDate: string;
  retry: () => void;
  refreshing: boolean;
}) {
  const nav = useTranslations("Navigation");
  const t = useTranslations("Records");
  const format = useFormatter();
  const stats = history && publications && recordStats(history.records, history.legacyClears, history.today, publications);
  const distribution = stats?.distribution ?? [undefined, undefined, undefined];
  const wins = stats?.wins;
  const metrics = [
    { label: t("totalPlays"), value: stats && t("plays", { count: stats.total }), Icon: Chart },
    { label: t("wins"), value: stats && t("plays", { count: stats.wins }), Icon: CupTrophy },
    { label: t("successRate"), value: stats && format.number(stats.successRate, percentFormat), Icon: Bullseye },
    { label: t("averageTries"), value: stats && (stats.averageAttempts === null ? "—" : t("averageValue", {
      count: format.number(stats.averageAttempts, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    })), Icon: Star },
  ];

  return (
    <>
      <section className="grid grid-cols-[clamp(4.2rem,17vw,8.5rem)_minmax(0,1fr)] items-center gap-[clamp(.3rem,2vw,1rem)]" aria-label={t("currentStreak")}>
        <Image className="h-auto w-full" src="/foodle-art/chef-cheer.webp" width={400} height={362} alt="" priority />
        <p className="grid rounded-[1.35rem_1.35rem_1.35rem_.35rem] border border-(--foodle-line) bg-(--foodle-cream) p-[clamp(.55rem,2vw,1rem)] wrap-anywhere text-[clamp(.83rem,2.6vw,1.3rem)]/[1.35] font-[750] [box-shadow:0_.16rem_.25rem_#a3623121]">
          {/* Size the greeting for a full-width nickname and the longer streak message. */}
          <span className="invisible [grid-area:1/1]" aria-hidden="true">
            <strong>{t("greetNickname", { nickname: "Ｍ".repeat(LEADERBOARD_NICKNAME_LIMIT) })}</strong><br />{t("streakPrompt")}
          </span>
          <span className="[grid-area:1/1]">
            <strong>{nickname ? t("greetNickname", { nickname }) : t("greet")}</strong>
            {stats && <><br />{stats.current ? t("streak", { count: stats.current }) : t("streakPrompt")}</>}
          </span>
        </p>
      </section>

      <dl className="m-0 grid grid-cols-4 gap-[.55rem] [@media(max-width:560px)]:grid-cols-2">
        {metrics.map(({ label, value, Icon }) => (
          <Card key={label} className={cn(journalCardClassName, "flex-row items-center justify-center gap-[.55rem] [@media(max-width:560px)]:justify-start [@media(max-width:560px)]:pl-[.8rem]")}>
            <Icon className="h-auto w-[clamp(1.45rem,5vw,2.65rem)] flex-none text-[#c85036] [div:nth-child(even)>&]:text-[#bf6b0e]" weight="Filled" aria-hidden="true" />
            <div>
              <dt className="text-[clamp(.73rem,1.9vw,.95rem)]/[1.15] font-[750]">{label}</dt>
              <dd className="font-brand text-[clamp(1.1rem,3.5vw,1.62rem)] font-[850]">{value ?? <Skeleton as="span" className={cn(metricLoadingClassName, "w-[3.2ch]")} aria-hidden="true" />}</dd>
            </div>
          </Card>
        ))}
      </dl>

      <div className="grid grid-cols-[minmax(0,1.28fr)_minmax(0,1fr)] items-stretch gap-[.85rem] [@media(max-width:560px)]:grid-cols-1 [@media(max-width:560px)]:gap-[.65rem]">
        <SuccessCalendar
          dates={stats?.dates ?? emptyCalendarDates}
          today={history?.today ?? snapshotDate}
          publishedDates={publications?.map(({ date }) => date) ?? null}
          retry={retry}
          refreshing={refreshing}
          initializing={!history}
        />
        <Card className={journalCardClassName}>
          <section aria-labelledby="distribution-title">
            <h2 id="distribution-title" className={panelHeadingClassName}><Chart weight="Filled" aria-hidden="true" /> <span>{t.rich("distribution", { small: (chunks) => <small className="font-sans text-[.82em] font-[650]">{chunks}</small> })}</span></h2>
            <ul className="mt-[1.1rem] grid gap-3">
              {distribution.map((count, index) => (
                <li className="grid grid-cols-[auto_minmax(1.25rem,1fr)_minmax(5.1rem,auto)] items-center gap-2 font-[750]" key={index}>
                  <span>{t("tries", { count: index + 1 })}</span>
                  {count === undefined ? (
                    <Skeleton className={progressTrackClassName} aria-hidden="true" />
                  ) : (
                    <progress className={progressBarClassName} aria-label={t("trySuccessShare", { count: index + 1 })} value={count} max={wins || 1} />
                  )}
                  <span className="text-right whitespace-nowrap">
                    {count === undefined
                      ? <Skeleton as="span" className={cn(metricLoadingClassName, "w-[4.5rem]")} aria-hidden="true" />
                      : t("distributionValue", { percent: format.number(wins ? count / wins : 0, percentFormat), count })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </Card>
        <p className="flex h-auto min-h-12 items-center justify-center gap-[.46rem] rounded-[999px] bg-[#ffe8c9] px-3 py-[.65rem] text-center font-extrabold">
          <Star className="foodle-star-glow size-[1.35rem] flex-none" weight="Filled" aria-hidden="true" /> {t("bestStreak")} {stats && <strong>{t("days", { count: stats.best })}</strong>}
        </p>
        <FoodleButton appearance="cream" asChild>
          <Link href={FOODLE_COOKBOOK_PATH}>
            <BookOpen weight="Filled" aria-hidden="true" /> {nav("viewCookbook")} <ChevronRight weight="Filled" aria-hidden="true" />
          </Link>
        </FoodleButton>
      </div>
    </>
  );
}

export function ChefRecords({ publications, snapshotDate }: {
  publications: EligiblePublication[] | null;
  snapshotDate: string;
}) {
  const nav = useTranslations("Navigation");
  const history = useChefHistory();
  const [nickname, setNickname] = useState<string | null>(null);
  const { loading, refresh } = useArchiveRefresh(snapshotDate, history?.today);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    setNickname(readLeaderboardNickname());
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className={foodleShellClassName}>
      <div className={cn(foodlePageClassName, journalPageClassName)}>
        <HistoryHeader current="records">
          <h1 id="records-title" ref={heading} tabIndex={-1} className={journalTitleClassName}>
            <ChefHat weight="Filled" aria-hidden="true" /> {nav("records")}
          </h1>
        </HistoryHeader>
        <main className={journalBodyClassName} aria-labelledby="records-title">
          <RecordsContent history={history} nickname={nickname} publications={publications} snapshotDate={snapshotDate} retry={refresh} refreshing={loading} />
        </main>
      </div>
    </div>
  );
}
