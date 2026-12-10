"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { Camera } from "reicon-react/icons/Camera";
import { Check } from "reicon-react/icons/Check";
import { PauseCircle } from "reicon-react/icons/PauseCircle";
import { Refresh } from "reicon-react/icons/Refresh";

import { INGREDIENT_COMBINATION_COUNT, INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import {
  BLUEPRINT_BASE_PROMPT_MAX_LENGTH, BLUEPRINT_INGREDIENT_PROMPT_MAX_LENGTH, BLUEPRINT_SCENE_PROMPT_MAX_LENGTH,
  MAX_REGENERATION_SEED, type DailyPuzzleBlueprint,
} from "@/entities/puzzle/model/blueprint";
import type { PuzzleReviewDetail, ReviewCombination } from "@/entities/puzzle/model/puzzle-review";
import { RecipeResult } from "@/entities/puzzle/ui/recipe-result";
import { JsonHttpError, postJson } from "@/shared/api/request-json";
import { ADMIN_PUZZLE_REVIEW_API_PATH } from "@/shared/lib/admin-routes";
import { koreanKstTimestamp } from "@/shared/lib/kst-timestamp";
import { adminFieldClassName, adminLabelClassName, adminSectionTitleClassName } from "@/shared/ui/admin-styles";
import { cn } from "@/shared/lib/utils";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleResultPanelClassName } from "@/shared/ui/foodle-layout";
import { Spinner } from "@/shared/ui/spinner";

import { menuReason } from "@/entities/puzzle/ui/menu-status";
import { ConfirmAction } from "@/shared/ui/admin-confirm-action";

type ReviewEdit =
  | { action: "hold" | "confirm" | "restore" | "repairMissing" | "resume" }
  | { action: "replaceImage"; comboKey: string }
  | { action: "regenerate"; blueprint: DailyPuzzleBlueprint; seed: number };
type ConfirmedReviewEdit = ReviewEdit & { version: PuzzleReviewDetail["version"] };
type ReviewAction = ConfirmedReviewEdit | { action: "checkAssets"; comboKey?: string };
type ReviewResult = { checked: number } | { ok: true };
type Confirmation = { label: string; message: string; request: ConfirmedReviewEdit; appearance: "gold" | "cocoa" };
const phases: Record<PuzzleReviewDetail["phase"], string> = {
  waiting: "출제 대기", blueprint: "설계도 작성 중", blueprintReady: "설계도 준비", queued: "이미지 요청 준비",
  generating: "조합 이미지 생성 중", complete: "출제 완료", failed: "출제 실패",
  repairing: "이미지 교체·보충 중", repairFailed: "이미지 작업 실패",
};
const states: Record<ReviewCombination["status"], string> = {
  ready: "준비", waiting: "대기", failed: "실패", missing: "확정 누락", replacing: "교체·보충 중",
};
const assetStates = { reachable: "접근 가능", missing: "파일 없음", unverified: "확인 불가" };
const historyLabels: Record<string, string> = {
  hold: "검수 보류", confirm: "공개 확정", restore: "원본 복구 후 공개", repairMissing: "누락 조합 보충",
  resume: "기존 요청 재시도", replaceImage: "단건 교체", regenerate: "전체 재생성", switchMenu: "메뉴 교체",
  replaceImageCompleted: "단건 교체 완료", repairMissingCompleted: "누락 보충 완료", imageRepairFailed: "이미지 작업",
  checkAssets: "자산 접근 점검",
};
const errors: Partial<Record<string, string>> = {
  invalid_request: "요청 값을 확인해 주세요.", invalid_blueprint: "설계도와 시드가 기존 검증 조건을 충족하지 않습니다.",
  date_started: "공개가 시작된 문제는 변경할 수 없습니다.",
  review_conflict: "다른 작업 결과가 반영됐습니다. 상태를 확인한 뒤 다시 시도해 주세요.",
  draft_unavailable: `출제 상태와 유효한 조합 ${INGREDIENT_COMBINATION_COUNT}장을 확인해 주세요.`,
  review_required: "검수 보류부터 진행해 주세요.",
  repair_in_progress: "진행 중인 이미지 작업이 있습니다.",
  nothing_to_repair: "이 요청으로 교체할 수 있는 조합을 찾지 못했습니다.",
  backup_unavailable: "복구할 준비본이 없습니다.",
  ADMIN_SESSION_REQUIRED: "관리자 로그인 세션이 만료됐습니다.",
};
const COMBINATIONS_PER_PAGE = 24;

async function requestReview(body: ReviewAction & { date: string }) {
  const { data } = await postJson<ReviewResult>(ADMIN_PUZZLE_REVIEW_API_PATH, body);
  return data;
}

function BlueprintEditor({ blueprint, seed, onSubmit }: {
  blueprint: DailyPuzzleBlueprint;
  seed: number;
  onSubmit: (blueprint: DailyPuzzleBlueprint, seed: number) => void;
}) {
  const formId = useId();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const keys = (key: string) => value(key).split(",").map((item) => item.trim()).filter(Boolean);
    onSubmit({
      ...blueprint,
      basePromptEn: value("base"), baseIngredientKeys: keys("baseKeys"), scenePromptEn: value("scene"),
      correctKeys: keys("correctKeys"),
      ingredients: blueprint.ingredients.map((ingredient, index) => ({
        ...ingredient,
        canonicalKey: value(`key-${index}`), dishPromptEn: value(`prompt-${index}`),
      })),
    }, Number(value("seed")));
  }
  return (
    <details className="border-t border-(--foodle-line) pt-3">
      <summary className="cursor-pointer rounded-[.65rem] border border-(--foodle-line) bg-(--foodle-cream) px-3 py-2 font-brand font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)">설계도 편집 및 전체 재생성</summary>
      <form onSubmit={submit} className="mt-3 grid gap-3">
        <label className={cn(adminLabelClassName, "grid gap-1")}>음식 베이스
          <textarea name="base" rows={3} required maxLength={BLUEPRINT_BASE_PROMPT_MAX_LENGTH} defaultValue={blueprint.basePromptEn} className={adminFieldClassName} />
        </label>
        <label className={cn(adminLabelClassName, "grid gap-1")}>베이스 재료 키 (쉼표로 구분)
          <input name="baseKeys" defaultValue={blueprint.baseIngredientKeys.join(", ")} className={adminFieldClassName} />
        </label>
        <label className={cn(adminLabelClassName, "grid gap-1")}>촬영 조건
          <textarea name="scene" rows={2} required maxLength={BLUEPRINT_SCENE_PROMPT_MAX_LENGTH} defaultValue={blueprint.scenePromptEn} className={adminFieldClassName} />
        </label>
        <label className={cn(adminLabelClassName, "grid gap-1")}>시드
          <input name="seed" type="number" min={0} max={MAX_REGENERATION_SEED} required defaultValue={seed} className={adminFieldClassName} />
        </label>
        <label className={cn(adminLabelClassName, "grid gap-1")}>정답 재료 키 {INGREDIENT_SELECTION_COUNT}개 (쉼표로 구분)
          <input name="correctKeys" required list={formId} defaultValue={blueprint.correctKeys.join(", ")} className={adminFieldClassName} />
        </label>
        <datalist id={formId}>{blueprint.ingredients.map(({ canonicalKey }) => <option key={canonicalKey} value={canonicalKey} />)}</datalist>
        <fieldset className="grid gap-3">
          <legend className={cn(adminLabelClassName, "mb-2")}>후보 재료와 영문 묘사</legend>
          {blueprint.ingredients.map(({ canonicalKey, dishPromptEn }, index) => (
            <div key={canonicalKey} className="grid min-w-0 gap-2 sm:grid-cols-[10rem_1fr]">
              <input aria-label={`후보 ${index + 1} 재료 키`} name={`key-${index}`} list={formId}
                required defaultValue={canonicalKey} className={adminFieldClassName} />
              <input aria-label={`후보 ${index + 1} 묘사`} name={`prompt-${index}`}
                required maxLength={BLUEPRINT_INGREDIENT_PROMPT_MAX_LENGTH} defaultValue={dishPromptEn} className={adminFieldClassName} />
            </div>
          ))}
        </fieldset>
        <FoodleButton type="submit" appearance="cocoa" className="justify-self-start">
          <Refresh weight="Filled" aria-hidden="true" /> 전체 재생성 검토
        </FoodleButton>
      </form>
    </details>
  );
}

export function PuzzleReviewPanel({ date, detail, recipeUrl }: { date: string; detail: PuzzleReviewDetail; recipeUrl: string | null }) {
  const router = useRouter();
  const review = useMutation({ mutationFn: requestReview });
  const inFlight = useRef(false);
  const returnFocus = useRef<HTMLElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [message, setMessage] = useState("");
  const busy = review.isPending;
  const error = review.error instanceof JsonHttpError
    ? errors[review.error.code ?? ""] ?? "검수 작업을 처리하지 못했습니다."
    : review.error?.message;
  const [filter, setFilter] = useState<"all" | ReviewCombination["status"]>("all");
  const [page, setPage] = useState(0);
  const { combinations, resultRecipe } = detail;
  const visible = filter === "all" ? combinations : combinations.filter(({ status }) => status === filter);
  const pageCount = Math.ceil(visible.length / COMBINATIONS_PER_PAGE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));

  async function run(request: ReviewAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setMessage("");
    try {
      const result = await review.mutateAsync({ date, ...request });
      setMessage("checked" in result ? `자산 ${result.checked}개를 점검했습니다.` : "검수 작업을 반영했습니다.");
    } catch {
      // The mutation exposes request errors to the feedback region.
    } finally {
      inFlight.current = false;
      router.refresh();
    }
  }

  function confirm(label: string, message: string, request: ReviewEdit, appearance: Confirmation["appearance"] = "cocoa") {
    if (inFlight.current) return;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmation({ label, message, appearance, request: { version: detail.version, ...request } });
    setDialogOpen(true);
  }

  const showTarget = !!(detail.targetImageUrl || resultRecipe || detail.native);
  const recipeLink = recipeUrl && (
    <FoodleButton asChild appearance="text" className="justify-self-start">
      <a href={recipeUrl} rel="noreferrer" target="_blank">레시피 출처</a>
    </FoodleButton>
  );

  return (
    <div className="grid min-w-0 gap-4">
      <div className={cn("grid min-w-0 items-start gap-3",
        resultRecipe && "sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)_minmax(0,1fr)]",
        !resultRecipe && showTarget && "sm:grid-cols-2",
      )}>
        {showTarget && (
          <section aria-labelledby="review-target-heading" className={cn(foodleResultPanelClassName, "grid min-w-0 gap-2")}>
            <h2 id="review-target-heading" className={adminSectionTitleClassName}>목표 요리</h2>
            <DishImage src={detail.targetImageUrl} alt="목표 요리 이미지"
              className="mx-auto max-w-60 border border-(--foodle-line)" priority />
            {recipeLink}
          </section>
        )}
        {resultRecipe && <RecipeResult {...resultRecipe} />}
        <section aria-labelledby="review-progress-heading" className={cn(
          foodleResultPanelClassName, "grid min-w-0 gap-2", resultRecipe && "sm:col-span-2 md:col-span-1",
        )}>
          <h2 id="review-progress-heading" className={adminSectionTitleClassName}>이미지 생성 현황</h2>
          <p className="text-sm">{phases[detail.phase]}{detail.held && " · 검수 보류"}</p>
          {detail.native && (
            <>
              <p className={cn("flex flex-wrap items-center gap-1.5 font-brand text-xl font-extrabold tabular-nums",
                detail.readyCount === INGREDIENT_COMBINATION_COUNT && "text-(--lm-color-status-success-foreground)")}>
                {detail.readyCount === INGREDIENT_COMBINATION_COUNT && <Check className="size-5" weight="Filled" aria-hidden="true" />}
                {detail.readyCount} / {INGREDIENT_COMBINATION_COUNT}
              </p>
              <progress aria-label="검증된 조합" value={detail.readyCount} max={INGREDIENT_COMBINATION_COUNT}
                className="h-2 w-full overflow-hidden rounded-full bg-(--foodle-line) accent-(--lm-color-action-primary)" />
              <dl className="grid gap-1 text-sm tabular-nums">
                <div className="flex justify-between gap-2"><dt>정답 이미지</dt><dd>{detail.answerReady ? 1 : 0} / 1</dd></div>
                <div className="flex justify-between gap-2">
                  <dt>나머지 조합</dt><dd>{detail.readyCount - Number(detail.answerReady)} / {INGREDIENT_COMBINATION_COUNT - 1}</dd>
                </div>
              </dl>
            </>
          )}
          {detail.updatedAt && <p className="text-sm text-muted-foreground">
            마지막 갱신 <time dateTime={detail.updatedAt.toISOString()}>{koreanKstTimestamp.format(detail.updatedAt)} KST</time>
          </p>}
          {detail.failure && <p className="text-sm text-destructive">{menuReason(detail.failure)}</p>}
          {detail.visualReviewReason && <p className="wrap-anywhere text-sm">{detail.visualReviewReason}</p>}
          {!showTarget && recipeLink}
        </section>
      </div>
      {detail.mutable && <div className="flex flex-wrap gap-2">
        {!detail.held && <FoodleButton appearance="cream" disabled={busy} focusableWhenDisabled
          onClick={() => confirm("검수 보류", `${date} 문제의 공개를 보류할까요?`, { action: "hold" })}>
          <PauseCircle weight="Filled" aria-hidden="true" /> 검수 보류
        </FoodleButton>}
        {detail.held && <FoodleButton appearance="gold" disabled={busy || !detail.canConfirm} focusableWhenDisabled={busy}
          onClick={() => confirm("공개 확정", `${date} 문제의 조합 ${INGREDIENT_COMBINATION_COUNT}장을 공개 대상으로 확정할까요?`, { action: "confirm" }, "gold")}>
          <Check weight="Filled" aria-hidden="true" /> 공개 확정
        </FoodleButton>}
        {detail.hasBackup && <FoodleButton appearance="cocoa" disabled={busy} focusableWhenDisabled
          onClick={() => confirm("원본 복구 후 공개", `${date} 원본 준비본과 조합 ${INGREDIENT_COMBINATION_COUNT}장을 복구해 공개할까요?`, { action: "restore" })}>
          <Refresh weight="Filled" aria-hidden="true" /> 원본 복구
        </FoodleButton>}
        {detail.canRepairMissing && <FoodleButton appearance="cocoa" disabled={busy} focusableWhenDisabled
          onClick={() => confirm("누락 조합 보충", `${date} 확정 누락 조합 ${detail.missingCount}장을 보충할까요?`, { action: "repairMissing" })}>누락 조합 보충</FoodleButton>}
        {detail.canResume && <FoodleButton appearance="cocoa" disabled={busy} focusableWhenDisabled
          onClick={() => confirm("기존 요청 재시도", `${date}의 기존 이미지 요청과 진행 상태를 다시 확인할까요?`, { action: "resume" })}>기존 요청 재시도</FoodleButton>}
        {detail.phase !== "complete" && <FoodleButton appearance="cream" disabled={busy} onClick={() => router.refresh()}><Refresh weight="Filled" aria-hidden="true" /> 진행 상태 새로고침</FoodleButton>}
      </div>}
      {detail.mutable && detail.held && detail.blueprint && detail.seed !== undefined &&
        (!detail.hasRepair || detail.phase === "repairFailed") && (
        <BlueprintEditor key={detail.version} blueprint={detail.blueprint} seed={detail.seed}
          onSubmit={(blueprint, seed) => confirm(`${INGREDIENT_COMBINATION_COUNT}장 재생성`, `${date}의 조합 이미지 ${INGREDIENT_COMBINATION_COUNT}장을 새로 요청할까요?`,
            { action: "regenerate", blueprint, seed })} />
      )}
      {busy && <div className="flex justify-center"><Spinner label="검수 작업을 처리하는 중입니다." /></div>}
      <p role="status" className={message ? "text-sm" : "sr-only"}>{message}</p>
      <p role="alert" className={error ? "text-sm text-destructive" : "sr-only"}>{error}</p>
      {combinations.length > 0 && (
        <section aria-labelledby="review-combinations-heading" className={cn(foodleResultPanelClassName, "grid min-w-0 gap-3")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="review-combinations-heading" className={cn(adminSectionTitleClassName, "flex items-center gap-2")}>
              <Camera weight="Filled" aria-hidden="true" className="size-5 shrink-0" />
              전체 조합 이미지 ({combinations.length}장)
            </h2>
            {detail.readyCount > 0 && <FoodleButton appearance="cream" disabled={busy} focusableWhenDisabled
              onClick={() => void run({ action: "checkAssets" })}>저장된 자산 점검</FoodleButton>}
          </div>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <label className={cn(adminLabelClassName, "grid min-w-36 gap-1")}>조합 상태
              <select className={adminFieldClassName} value={filter} onChange={(event) => {
                setFilter(event.target.value as typeof filter);
                setPage(0);
              }}>
                <option value="all">전체</option>
                {Object.entries(states).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
              </select>
            </label>
            {pageCount > 1 && <div className="flex flex-wrap items-center gap-2">
              <FoodleButton appearance="cream" disabled={currentPage === 0} focusableWhenDisabled
                onClick={() => setPage(currentPage - 1)}>이전 조합</FoodleButton>
              <span className="text-sm tabular-nums" aria-live="polite">{currentPage + 1} / {pageCount}</span>
              <FoodleButton appearance="cream" disabled={currentPage + 1 >= pageCount} focusableWhenDisabled
                onClick={() => setPage(currentPage + 1)}>다음 조합</FoodleButton>
            </div>}
          </div>
          <p className="text-sm text-muted-foreground">{visible.length ? `${visible.length}개 조합` : "선택한 상태의 조합이 없습니다."}</p>
          {visible.length > 0 && <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {visible.slice(currentPage * COMBINATIONS_PER_PAGE, (currentPage + 1) * COMBINATIONS_PER_PAGE).map((row) => (
              <li key={row.comboKey} className="grid min-w-0 content-start gap-2 rounded-[.75rem] border border-(--foodle-line) bg-(--foodle-cream) p-2">
                <DishImage src={row.imageUrl} alt={`${row.ingredients.join(", ")} 조합 이미지`} />
                <h3 className={cn(adminLabelClassName, "wrap-anywhere")}>{row.ingredients.join(" · ")}{row.answer && " (정답)"}</h3>
                <p className="text-sm text-muted-foreground">{states[row.status]}</p>
                {row.assetCheck && <p className="text-sm">
                  {assetStates[row.assetCheck.status]}{" "}
                  <time dateTime={row.assetCheck.checkedAt}>{koreanKstTimestamp.format(new Date(row.assetCheck.checkedAt))} KST</time>
                </p>}
                <div className="flex flex-wrap gap-2">
                  {row.imageUrl && <FoodleButton appearance="cream" className="min-h-11 px-2.5" disabled={busy} focusableWhenDisabled
                    onClick={() => void run({ action: "checkAssets", comboKey: row.comboKey })}>자산 점검</FoodleButton>}
                  {row.status === "ready" && detail.canReplace && <FoodleButton appearance="cocoa" className="min-h-11 px-2.5" disabled={busy} focusableWhenDisabled
                    onClick={() => confirm("이미지 1장 교체", `${date} · ${row.ingredients.join(", ")} 이미지 1장을 교체할까요?`,
                      { action: "replaceImage", comboKey: row.comboKey })}>이미지 교체</FoodleButton>}
                </div>
              </li>
            ))}
          </ul>}
        </section>
      )}
      {detail.history.length > 0 && <section aria-labelledby="review-history-heading" className={foodleResultPanelClassName}>
        <h2 id="review-history-heading" className={adminSectionTitleClassName}>검수 작업 이력</h2>
        <ul className="divide-y divide-(--foodle-line)">
          {detail.history.map((event) => (
            <li key={event.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
              <span>{historyLabels[event.action] ?? event.action} · {event.success ? "성공" : "실패"}
                {event.reason && ` · ${errors[event.reason] ?? menuReason(event.reason)}`}</span>
              <time className="text-muted-foreground" dateTime={event.occurredAt.toISOString()}>{koreanKstTimestamp.format(event.occurredAt)} KST</time>
            </li>
          ))}
        </ul>
      </section>}
      <ConfirmAction open={dialogOpen} onOpenChange={setDialogOpen} returnFocus={returnFocus}
        label={confirmation?.label} appearance={confirmation?.appearance} message={confirmation?.message ?? ""}
        onConfirm={() => { if (confirmation) void run(confirmation.request); }} />
    </div>
  );
}
