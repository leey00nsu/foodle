import { menuReason } from "@/entities/puzzle/ui/menu-status";
import type { getDateMenuPlanning } from "@/server/authoring/menu-planning";
import type { QualitySummary } from "@/server/authoring/publication-diagnostics";
import { koreanKstTimestamp } from "@/shared/lib/kst-timestamp";
import { adminSectionTitleClassName } from "@/shared/ui/admin-styles";
import { foodleResultPanelClassName } from "@/shared/ui/foodle-layout";

type Day = Awaited<ReturnType<typeof getDateMenuPlanning>>;
type Summary = Day["summary"];

const grades = { PASS: "통과", WARNING: "경고", REWORK: "재작업", PENDING: "검수 대기" };
const comparison = { selected: "후보 선택", unresolved: "결함 미해소", missing_evidence: "검수 증빙 부족" };

function reserveLabel(day: Summary, today: string) {
  const { fallback } = day;
  if (!fallback) return null;
  if (fallback.assignedAt) return "예비 대체";
  if (day.held || day.puzzleStatus === "published" || day.date < today) return "대체 미적용";
  if (fallback.reserved) return "예비 예약";
  return fallback.shortageAt ? "예비 부족" : "대체 대기";
}

export function publicationLabels(day: Summary, today: string) {
  const grade = day.quality && grades[day.quality.grade];
  return [grade && `품질 ${grade}`, reserveLabel(day, today)].filter(Boolean).join(" · ");
}

export function ReserveStock({ stock }: Pick<Day, "stock">) {
  return (
    <section aria-label="현재 예비 재고" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
      <strong>현재 예비 재고</strong>
      <span>사용 가능 {stock.available}</span>
      <span>예약 {stock.reserved}</span>
      <span>생성 중 {stock.preparing}</span>
      <span>빈 슬롯 {stock.empty}</span>
      {stock.issues.map(({ failures, failure, retryAt }, index) => (
        <p key={index} className="w-full text-destructive">
          보충 연속 실패 {failures}회 · {failure && menuReason(failure)}
          {retryAt && ` · 재시도 ${koreanKstTimestamp.format(retryAt)} KST`}
        </p>
      ))}
    </section>
  );
}

function QualityHistory({ review, label }: { review: QualitySummary; label: string }) {
  return (
    <div className="grid gap-1">
      <h3 className="font-bold">{label} · {grades[review.grade]}</h3>
      {review.grade !== "REWORK" && review.reason && <p>{review.reason}</p>}
      <ol className="grid gap-1 text-muted-foreground">
        {review.rejections.map(({ attempt, reason, correction }, index) => (
          <li key={index}>
            {attempt ? "보정본" : "원본"} 재작업 · {reason}
            {correction && correction !== reason && <p>보정 요청 · {correction}</p>}
          </li>
        ))}
      </ol>
      {review.reassessment && <p>비교 재평가 · {comparison[review.reassessment]}</p>}
      {review.candidates.map(({ selected, defectsResolved, resolution, total, visibility }, index) => (
        <p key={index}>
          {review.candidates.length === 2 && (index === 0 ? "원본 " : "보정본 ")}
          {selected ? "선택" : "제외"}{!defectsResolved && " · 결함 미해소"}
          {total !== null && ` · ${total}점`}{visibility !== null && ` (가시성 ${visibility}점)`} · {resolution}
        </p>
      ))}
      {(review.grade === "PASS" || review.grade === "WARNING") && (
        <p>{review.attempt ? "보정본" : "원본"} 선택 · {review.reassessment ? "비교 재평가 통과" : "대표 이미지 검수 통과"}</p>
      )}
      {review.grade === "PENDING" && review.attempt === 1 && <p>보정본 검수 대기</p>}
    </div>
  );
}

export function PublicationDiagnostics({ summary, stock, today }: Pick<Day, "summary" | "stock"> & { today: string }) {
  const { quality, fallback } = summary;
  return (
    <section aria-labelledby="diagnostics-heading" className={foodleResultPanelClassName}>
      <h2 id="diagnostics-heading" className={adminSectionTitleClassName}>품질 검수와 예비 대체</h2>
      <div className="mt-2 grid gap-3 text-sm wrap-anywhere">
        {quality ? <QualityHistory review={quality} label={fallback?.assignedAt ? "대체 문제 품질" : "대표 이미지 품질"} />
          : <p>품질 검수 기록 없음</p>}
        {fallback && (
          <div className="grid gap-1 border-t border-(--foodle-line) pt-3">
            <h3 className="font-bold">{reserveLabel(summary, today)}</h3>
            <p>원래 메뉴 · {fallback.originalMenu ?? "미편성"}</p>
            <p>최종 메뉴 · {fallback.finalMenu ?? (summary.puzzleStatus === "published" ? summary.menuName : "미확정")}</p>
            <p>최초 사유 · {menuReason(fallback.reason)}</p>
            {fallback.originalFailure && fallback.originalFailure !== fallback.reason && (
              <p>원래 출제 실패 · {menuReason(fallback.originalFailure)}</p>
            )}
            {fallback.originalQuality && <QualityHistory review={fallback.originalQuality} label="원래 문제 품질" />}
            <ul className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
              {([["감지", fallback.detectedAt], ["예비 부족", fallback.shortageAt],
                ["예약", fallback.reservedAt], ["대체 확정", fallback.assignedAt]] as const).map(([label, at]) =>
                at && <li key={label}>{label} · <time dateTime={at.toISOString()}>{koreanKstTimestamp.format(at)} KST</time></li>)}
            </ul>
          </div>
        )}
        <ReserveStock stock={stock} />
      </div>
    </section>
  );
}
