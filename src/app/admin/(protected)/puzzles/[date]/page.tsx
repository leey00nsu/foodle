import { notFound } from "next/navigation";
import { ArrowLeft } from "reicon-react/icons/ArrowLeft";
import { CalendarDays } from "reicon-react/icons/CalendarDays";
import { Layers } from "reicon-react/icons/Layers";

import { KST_READINESS_CHECK_HOUR } from "@/entities/puzzle/model/authoring-schedule";
import { INGREDIENT_COMBINATION_COUNT } from "@/entities/puzzle/model/game-rules";
import { DatePlanningActions } from "@/features/admin-menu-planning/planning-actions";
import { menuDayStatus, menuReason } from "@/entities/puzzle/ui/menu-status";
import { PublicationDiagnostics } from "@/features/admin-puzzle-review/publication-diagnostics";
import { PuzzleReviewPanel } from "@/features/admin-puzzle-review/review-panel";
import { adminCalendarPath } from "@/shared/lib/admin-routes";
import { koreanKstTimestamp } from "@/shared/lib/kst-timestamp";
import { adminSectionTitleClassName } from "@/shared/ui/admin-styles";
import { requireAdminPageSession } from "@/server/admin/page-auth";
import { catalogMenu, getDateMenuPlanning } from "@/server/authoring/menu-planning";
import { getPuzzleReviewDetail } from "@/server/authoring/puzzle-review-detail";
import { authoringDateSchema } from "@/server/authoring/recipe-contract";
import { db } from "@/server/db/client";
import type { MenuSelectionMethod } from "@/server/db/schema";
import { blueprintCuisineLabels } from "@/shared/lib/blueprint-cuisine";
import { toKstDate } from "@/shared/lib/kst-date";
import { calendarMonth, validCalendarMonth } from "@/shared/lib/calendar-date";
import { cn } from "@/shared/lib/utils";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleResultPanelClassName } from "@/shared/ui/foodle-layout";

export const metadata = { title: "날짜별 출제 상세" };

const selectionLabels: Record<MenuSelectionMethod, string> = {
  automatic: "자동 편성", recommended: "AI 추천", direct: "직접 입력", existing: "기존 예약",
};

function recipeLink(input: string | undefined) {
  try {
    const url = new URL(input ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export default async function DatePlanningPage({ params, searchParams }: {
  params: Promise<{ date: string }>;
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  await requireAdminPageSession();
  const { date } = await params;
  if (!authoringDateSchema.safeParse(date).success) notFound();

  const { month } = await searchParams;
  const backMonth = validCalendarMonth(month) ? month : calendarMonth(date);
  const now = new Date();
  const today = toKstDate(now);
  const [{ summary, history, stock }, detail] = await Promise.all([
    getDateMenuPlanning(db, date), getPuzzleReviewDetail(db, date, now),
  ]);
  const current = history[0];
  const source = current?.source ?? catalogMenu(current?.menuId ?? "");
  const recipeUrl = recipeLink(detail.sourceUrl ?? (source && "sourceUrl" in source ? source.sourceUrl : undefined));
  const status = menuDayStatus(summary, today);
  const replaceStarted = date > today && detail.mutable && (!detail.hasRepair || detail.phase === "repairFailed");
  const canEdit = replaceStarted || (date > today && !summary.jobStatus && !summary.puzzleStatus);
  const canRetry = date >= today && !summary.held && summary.jobStatus === "failed" && summary.jobPlanRevision !== null;

  return (
    <>
      <FoodleButton asChild appearance="text" className="justify-self-start">
        <a href={adminCalendarPath(backMonth)}>
          <ArrowLeft weight="Filled" aria-hidden="true" /> 월간 편성으로 돌아가기
        </a>
      </FoodleButton>
      <div className="grid min-w-0 gap-4">
        <header className={foodleResultPanelClassName}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="min-w-0 font-brand text-xl/[1.2] font-extrabold wrap-anywhere sm:text-2xl/[1.2]">
              {summary.menuName ?? "메뉴 미편성"}
              {summary.menuNameEn && <span lang="en" className="block text-base">{summary.menuNameEn}</span>}
            </h1>
            <span className={cn(
              "rounded-full bg-(--lm-color-action-secondary) px-2.5 py-1 text-xs font-bold",
              status === "공개" && "bg-[#e7f2dc] text-[#326728]",
              status === "출제 실패" && "bg-[#f9ede5] text-destructive",
            )}>{status}</span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <li className="flex items-center gap-1">
              <CalendarDays className="size-4" weight="Filled" aria-hidden="true" />
              <time dateTime={date}>{date}</time>
            </li>
            {detail.native && <li className="flex items-center gap-1 tabular-nums">
              <Layers className="size-4" weight="Filled" aria-hidden="true" />
              조합 준비 {detail.readyCount} / {INGREDIENT_COMBINATION_COUNT}
            </li>}
            {detail.seed !== undefined && <li className="tabular-nums">시드 {detail.seed}</li>}
            {source && "category" in source && <li>{blueprintCuisineLabels[source.category]}</li>}
            {current && <li>{selectionLabels[current.selectedBy]}</li>}
          </ul>
          {summary.failure && <p className="mt-2 text-sm text-destructive">{menuReason(summary.failure)}</p>}
          {summary.readiness && (
            <p className="mt-3 border-t border-(--foodle-line) pt-3 text-sm">
              {KST_READINESS_CHECK_HOUR}시 준비 점검 · {summary.readiness.reason ? menuReason(summary.readiness.reason) : "준비 완료"}
              <br />
              <time className="text-muted-foreground" dateTime={summary.readiness.checkedAt.toISOString()}>
                {koreanKstTimestamp.format(summary.readiness.checkedAt)} KST
              </time>
            </p>
          )}
        </header>
        <PublicationDiagnostics summary={summary} stock={stock} today={today} />
        <PuzzleReviewPanel key={`review-${date}`} date={date} detail={detail} recipeUrl={recipeUrl} />
        {(canEdit || canRetry) && (
          <DatePlanningActions key={date} date={date} revision={summary.revision}
            canEdit={canEdit} canRetry={canRetry} replaceStarted={replaceStarted} reviewVersion={detail.version} />
        )}
        {history.length > 0 && (
          <section aria-labelledby="menu-history-heading" className={foodleResultPanelClassName}>
            <h2 id="menu-history-heading" className={adminSectionTitleClassName}>편성 이력</h2>
            <ol className="mt-2 divide-y divide-(--foodle-line)">
              {history.map((item) => (
                <li key={item.revision} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3 text-sm wrap-anywhere">
                  <span>{item.menuName} · <span lang="en">{item.menuNameEn}</span> · {selectionLabels[item.selectedBy]}</span>
                  <time className="text-muted-foreground" dateTime={item.selectedAt.toISOString()}>
                    {koreanKstTimestamp.format(item.selectedAt)} KST
                  </time>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </>
  );
}
