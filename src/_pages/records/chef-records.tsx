"use client";

import Image from "next/image";
import Link from "next/link";
import {
  BookOpen, Bullseye, CalendarDays, Chart, ChefHat, ChevronLeft, ChevronRight, CupTrophy, Refresh, Star,
} from "reicon-react";
import { useEffect, useRef, useState } from "react";

import { useArchiveRefresh } from "@/features/browse-puzzle-archive";
import { recordStats, useChefHistory } from "@/features/chef-history";
import { Card } from "@/shared/ui/card";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { ScoreMark } from "@/shared/ui/score-mark";
import { Skeleton } from "@/shared/ui/skeleton";
import { HistoryHeader } from "@/widgets/foodle-navigation";

import { ArchiveDialog } from "./archive-dialog";

const monthLabel = new Intl.DateTimeFormat("ko-KR", { timeZone: "UTC", year: "numeric", month: "long" });
const dateLabel = new Intl.DateTimeFormat("ko-KR", { timeZone: "UTC", dateStyle: "long" });
const percent = new Intl.NumberFormat("ko-KR", { style: "percent", maximumFractionDigits: 1 });

function offsetMonth(month: string, offset: number) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function SuccessCalendar({ dates, today, publishedDates, retry, loading }: {
  dates: Map<string, "success" | "failure">;
  today: string;
  publishedDates: string[] | null;
  retry: () => void;
  loading: boolean;
}) {
  const [view, setView] = useState<string>();
  const [selection, setSelection] = useState<{ date: string; visit: number }>();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const archiveTrigger = useRef<HTMLButtonElement>(null);
  const published = new Set(publishedDates);
  const currentMonth = today.slice(0, 7);
  const month = view ?? currentMonth;
  const first = new Date(month + "-01T00:00:00Z");
  const firstDay = first.getUTCDay();
  const last = new Date(offsetMonth(month, 1) + "-01T00:00:00Z");
  last.setUTCDate(0);
  const days = last.getUTCDate();
  const caption = monthLabel.format(first);
  const weeks = Math.ceil((days + firstDay) / 7);

  return (
    <Card className="foodle-journal-card foodle-calendar">
      <section aria-labelledby="calendar-title">
        <div className="foodle-calendar-header">
          <h2 id="calendar-title"><CalendarDays weight="Filled" aria-hidden="true" /> 연속 성공 달력</h2>
          <div className="foodle-calendar-switch">
            <FoodleButton appearance="icon" aria-label="이전 달" onClick={() => setView(offsetMonth(month, -1))}>
              <ChevronLeft weight="Filled" aria-hidden="true" />
            </FoodleButton>
            <p aria-live="polite">{caption}</p>
            <FoodleButton appearance="icon" aria-label="다음 달" disabled={month >= currentMonth} onClick={() => setView(offsetMonth(month, 1))}>
              <ChevronRight weight="Filled" aria-hidden="true" />
            </FoodleButton>
          </div>
        </div>
        <table aria-label={caption + " 연속 성공 달력"}>
          <thead>
            <tr>{["일", "월", "화", "수", "목", "금", "토"].map((day) => <th key={day} scope="col">{day}</th>)}</tr>
          </thead>
          <tbody>
            {Array.from({ length: weeks }, (_, week) => (
              <tr key={week}>
                {Array.from({ length: 7 }, (_, column) => {
                  const day = week * 7 + column + 1 - firstDay;
                  if (day < 1 || day > days) return <td key={column} />;
                  const date = month + "-" + String(day).padStart(2, "0");
                  const outcome = dates.get(date);
                  const statusLabel = outcome === "success" ? "성공" : "실패";
                  const markers = (
                    <>
                      {outcome && <span className="sr-only">일 {statusLabel}</span>}
                      {outcome === "success" && <Star weight="Filled" aria-hidden="true" />}
                      {outcome === "failure" && <ScoreMark correct={false} />}
                    </>
                  );
                  const current = date === today ? "date" : undefined;
                  return (
                    <td key={column}>
                      {date <= today && published.has(date) ? (
                        <FoodleButton
                          appearance="day" className="foodle-calendar-day"
                          aria-haspopup="dialog"
                          aria-current={current}
                          aria-label={`${dateLabel.format(new Date(date + "T00:00:00Z"))}${outcome ? ", " + statusLabel : ""} 요리와 순위 보기`}
                          data-outcome={outcome}
                          onClick={(event) => {
                            archiveTrigger.current = event.currentTarget;
                            setSelection((previous) => ({ date, visit: (previous?.visit ?? 0) + 1 }));
                            setArchiveOpen(true);
                          }}
                        >
                          <time dateTime={date}>{day}</time>
                          {markers}
                        </FoodleButton>
                      ) : (
                        <time dateTime={date} className="foodle-calendar-day" aria-current={current} data-outcome={outcome} data-future={date > today}>
                          {day}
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
          <div className="foodle-archive-retry">
            <p role="status">공개 요리 날짜를 불러오지 못했어요.</p>
            <FoodleButton appearance="cream" aria-disabled={loading || undefined}
              aria-busy={loading || undefined} onClick={() => { if (!loading) retry(); }}>
              <Refresh weight="Filled" aria-hidden="true" /> 공개 날짜 다시 불러오기
            </FoodleButton>
          </div>
        )}
      </section>
      {selection && (
        <ArchiveDialog
          key={selection.visit}
          date={selection.date}
          label={dateLabel.format(new Date(selection.date + "T00:00:00Z"))}
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          returnFocus={archiveTrigger}
        />
      )}
    </Card>
  );
}

function RecordsContent({ history, publishedDates, retry, loading }: {
  history: NonNullable<ReturnType<typeof useChefHistory>>;
  publishedDates: string[] | null;
  retry: () => void;
  loading: boolean;
}) {
  const { today, legacyClears, records } = history;
  const { dates, total, wins, distribution, current, best, averageAttempts, successRate } = recordStats(records, legacyClears, today);
  const metrics = [
    { label: "총 플레이", value: total + "회", Icon: Chart },
    { label: "성공 횟수", value: wins + "회", Icon: CupTrophy },
    { label: "성공률", value: percent.format(successRate), Icon: Bullseye },
    { label: "평균 시도", value: averageAttempts === null ? "—" : averageAttempts.toFixed(1) + "회", Icon: Star },
  ];

  return (
    <>
      <section className="foodle-records-cheer" aria-label="현재 연속 성공">
        <Image src="/foodle-art/chef-cheer.webp" width={400} height={362} alt="" priority />
        <p><strong>푸들 셰프님!</strong><br />{current ? `${current}일 연속 요리 성공 중이에요!` : "오늘의 요리로 연속 성공에 도전해 보세요!"}</p>
      </section>

      <dl className="foodle-record-metrics">
        {metrics.map(({ label, value, Icon }) => (
          <Card key={label} className="foodle-journal-card foodle-record-metric">
            <Icon weight="Filled" aria-hidden="true" />
            <div><dt>{label}</dt><dd>{value}</dd></div>
          </Card>
        ))}
      </dl>

      <div className="foodle-record-panels">
        <SuccessCalendar dates={dates} today={today} publishedDates={publishedDates} retry={retry} loading={loading} />
        <Card className="foodle-journal-card foodle-distribution">
          <section aria-labelledby="distribution-title">
            <h2 id="distribution-title"><Chart weight="Filled" aria-hidden="true" /> <span>시도 횟수 분포 <small>(성공 기준)</small></span></h2>
            <ul>
              {distribution.map((count, index) => (
                <li key={index}>
                  <span>{index + 1}회</span>
                  <progress aria-label={(index + 1) + "회차 성공 비율"} value={count} max={wins || 1} />
                  <span>{percent.format(wins ? count / wins : 0)} ({count}회)</span>
                </li>
              ))}
            </ul>
          </section>
        </Card>
        <p className="foodle-best-streak"><Star weight="Filled" aria-hidden="true" /> 최고 연속 성공 기록 <strong>{best}일</strong></p>
        <FoodleButton appearance="cream" asChild>
          <Link href="/cookbook">
            <BookOpen weight="Filled" aria-hidden="true" /> 나의 요리 도감 보기 <ChevronRight weight="Filled" aria-hidden="true" />
          </Link>
        </FoodleButton>
      </div>
    </>
  );
}

export function ChefRecords({ publishedDates, snapshotDate }: {
  publishedDates: string[] | null;
  snapshotDate: string;
}) {
  const history = useChefHistory();
  const { loading, refresh } = useArchiveRefresh(snapshotDate, history?.today);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="foodle-shell">
      <div className="foodle-page foodle-journal">
        <HistoryHeader current="records">
          <h1 id="records-title" ref={heading} tabIndex={-1} className="foodle-page-title">
            <ChefHat weight="Filled" aria-hidden="true" /> 나의 셰프 기록
          </h1>
        </HistoryHeader>
        <main className="foodle-journal-body" aria-labelledby="records-title">
          {history ? <RecordsContent history={history} publishedDates={publishedDates} retry={refresh} loading={loading} /> : <Skeleton className="foodle-journal-loading" aria-label="기록을 불러오는 중" role="status" />}
        </main>
      </div>
    </div>
  );
}
