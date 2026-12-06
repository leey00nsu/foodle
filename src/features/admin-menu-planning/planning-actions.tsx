"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { CalendarPlus } from "reicon-react/icons/CalendarPlus";
import { Check } from "reicon-react/icons/Check";
import { MagicWand } from "reicon-react/icons/MagicWand";
import { Refresh } from "reicon-react/icons/Refresh";

import { MENU_NAME_MAX_LENGTH } from "@/entities/puzzle/model/menu-calendar";
import { MENU_PLANNING_DAYS } from "@/entities/puzzle/model/authoring-schedule";
import { JsonHttpError, postJson } from "@/shared/api/request-json";
import { INGREDIENT_COMBINATION_COUNT } from "@/entities/puzzle/model/game-rules";
import { ConfirmAction } from "@/shared/ui/admin-confirm-action";
import { adminFieldClassName, adminLabelClassName, adminSectionTitleClassName } from "@/shared/ui/admin-styles";
import { ADMIN_MENU_PLANNING_API_PATH } from "@/shared/lib/admin-routes";
import { blueprintCuisineLabels, type BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";
import { cn } from "@/shared/lib/utils";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleResultPanelClassName } from "@/shared/ui/foodle-layout";
import { Spinner } from "@/shared/ui/spinner";

const errors: Partial<Record<string, string>> = {
  invalid_request: "입력값을 확인해 주세요.",
  date_started: "이미 시작된 날짜의 메뉴는 변경할 수 없습니다.",
  authoring_started: "출제 작업이 시작된 날짜입니다. 여기서 메뉴를 변경할 수 없습니다.",
  revision_conflict: "편성이 변경됐습니다. 화면을 새로고침한 뒤 다시 시도해 주세요.",
  duplicate_menu: "한 달 이내에 이 메뉴나 같은 메뉴의 별칭이 사용됐습니다.",
  menu_unavailable: "중복 조건을 충족하는 메뉴가 없습니다.",
  recommendation_failed: "AI 추천을 받지 못했습니다. 다시 시도해 주세요.",
  recipe_not_eligible: "이 이름으로 출제할 수 있는 요리를 확인하지 못했습니다. 요리명을 확인해 주세요.",
  preview_invalid: "추천이 만료됐거나 편성이 변경됐습니다. 다시 추천을 받아 주세요.",
  ADMIN_SESSION_REQUIRED: "관리자 로그인 세션이 만료됐습니다.",
};

type Suggestion = { preview: string; name: string; nameEn: string; category: BlueprintCuisine };
type PlanningEdit = { date: string; revision: number; replaceStarted?: boolean; reviewVersion?: string | null };
type PlanningSave =
  | ({ action: "saveRecommendation"; preview: string } & PlanningEdit)
  | ({ action: "saveDirect"; menuName: string } & PlanningEdit);
type PlanningRequest =
  | { action: "fill" }
  | { action: "fillDate" | "retryAuthoring"; date: string }
  | ({ action: "recommend" } & PlanningEdit)
  | PlanningSave;
type PlanningResult = { filled: number } | { recommendation: Suggestion; revision: number } | { ok: true };

async function requestPlanning(body: PlanningRequest) {
  const { data } = await postJson<PlanningResult>(ADMIN_MENU_PLANNING_API_PATH, body);
  return data;
}

function usePlanningActions() {
  const router = useRouter();
  const planning = useMutation({ mutationFn: requestPlanning });
  const inFlight = useRef(false);
  const busy = planning.isPending ? planning.variables.action : undefined;
  const [message, setMessage] = useState("");
  const error = planning.error instanceof JsonHttpError
    ? errors[planning.error.code ?? ""] ?? "편성을 처리하지 못했습니다."
    : planning.error?.message;

  async function submit(input: PlanningRequest, onSuccess?: (result: PlanningResult) => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setMessage("");
    try {
      const result = await planning.mutateAsync(input);
      onSuccess?.(result);
      const { action } = input;
      if (action !== "recommend") {
        if (action !== "fill") {
          setMessage(action === "retryAuthoring" ? "출제 재시도를 등록했습니다." : "편성을 저장했습니다.");
        }
        router.refresh();
      }
    } catch {
      // The mutation exposes request errors to the feedback region.
    } finally {
      inFlight.current = false;
    }
  }

  const feedback = <>
    <p role="status" className={message ? "text-sm text-muted-foreground" : "sr-only"}>{message}</p>
    <p role="alert" className={error ? "text-sm text-destructive" : "sr-only"}>{error}</p>
  </>;

  return { busy, feedback, submit, setMessage };
}

export function FillPlanningButton() {
  const { busy, feedback, submit, setMessage } = usePlanningActions();
  return (
    <div className="grid min-w-0 justify-items-center gap-2 sm:justify-items-end">
      <FoodleButton appearance="gold" disabled={!!busy} focusableWhenDisabled aria-busy={busy === "fill" || undefined}
        onClick={() => void submit({ action: "fill" }, (result) =>
          setMessage("filled" in result && result.filled
            ? `${result.filled}일의 메뉴를 편성했습니다.`
            : "새로 편성된 날짜가 없습니다. 미편성 날짜에서 다시 시도할 수 있습니다."))}>
        {busy === "fill" ? <Spinner /> : <CalendarPlus weight="Filled" aria-hidden="true" />}
        향후 {MENU_PLANNING_DAYS}일 빈 날짜 채우기
      </FoodleButton>
      {feedback}
    </div>
  );
}

export function DatePlanningActions({ date, revision, canEdit, canRetry, replaceStarted, reviewVersion }: {
  date: string;
  revision: number;
  canEdit: boolean;
  canRetry: boolean;
  replaceStarted?: boolean;
  reviewVersion?: string | null;
}) {
  const { busy, feedback, submit } = usePlanningActions();
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [name, setName] = useState("");
  const editing = { date, revision, ...(replaceStarted ? { replaceStarted, reviewVersion } : {}) };
  const returnFocus = useRef<HTMLElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const pendingSave = useRef<() => void>(null);

  function save(input: PlanningSave, onSuccess: () => void) {
    const submitSave = () => void submit(input, onSuccess);
    if (!replaceStarted) {
      submitSave();
      return;
    }
    pendingSave.current = submitSave;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialogOpen(true);
  }

  function saveDirect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save({ action: "saveDirect", ...editing, menuName: name }, () => {
      setName("");
      setSuggestion(undefined);
    });
  }

  return (
    <section aria-labelledby="menu-actions-heading" className={cn(foodleResultPanelClassName, "grid min-w-0 gap-4")}>
      <h2 id="menu-actions-heading" className={adminSectionTitleClassName}>{replaceStarted ? "출제 메뉴 교체" : "편성 작업"}</h2>
      {canEdit && (
        <>
          <div className="flex flex-wrap gap-2">
            {revision === 0 && !replaceStarted && (
              <FoodleButton appearance="gold" disabled={!!busy} focusableWhenDisabled aria-busy={busy === "fillDate" || undefined}
                onClick={() => void submit({ action: "fillDate", date })}>
                {busy === "fillDate" ? <Spinner /> : <CalendarPlus weight="Filled" aria-hidden="true" />} 빈 날짜 채우기
              </FoodleButton>
            )}
            <FoodleButton appearance="cocoa" disabled={!!busy} focusableWhenDisabled aria-busy={busy === "recommend" || undefined}
              onClick={() => {
                setSuggestion(undefined);
                void submit({ action: "recommend", ...editing }, (result) => {
                  if ("recommendation" in result) setSuggestion(result.recommendation);
                });
              }}>
              {busy === "recommend" ? <Spinner /> : <MagicWand weight="Filled" aria-hidden="true" />} AI로 다른 요리 추천
            </FoodleButton>
          </div>
          {suggestion && (
            <div className="grid min-w-0 gap-3 rounded-[.75rem] border border-(--foodle-line) bg-(--lm-color-surface-muted) p-3">
              <div role="status">
                <p className={adminSectionTitleClassName}>{suggestion.name} <span lang="en">{suggestion.nameEn}</span></p>
                <p className="text-sm text-muted-foreground">{blueprintCuisineLabels[suggestion.category]}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <FoodleButton appearance="gold" disabled={!!busy} focusableWhenDisabled aria-busy={busy === "saveRecommendation" || undefined}
                  onClick={() => save({ action: "saveRecommendation", ...editing, preview: suggestion.preview },
                    () => setSuggestion(undefined))}>
                  {busy === "saveRecommendation" ? <Spinner /> : <Check weight="Filled" aria-hidden="true" />} 추천 저장
                </FoodleButton>
                <FoodleButton appearance="cream" disabled={!!busy} onClick={() => setSuggestion(undefined)}>취소</FoodleButton>
              </div>
            </div>
          )}
          <form onSubmit={saveDirect} className="grid min-w-0 max-w-xl gap-3 border-t border-(--foodle-line) pt-4">
            <div className="grid gap-2">
              <label htmlFor="planning-menu" className={adminLabelClassName}>요리명</label>
              <input id="planning-menu" className={adminFieldClassName} name="menuName"
                autoComplete="off" value={name} onChange={(event) => setName(event.target.value)}
                required maxLength={MENU_NAME_MAX_LENGTH} />
            </div>
            <FoodleButton type="submit" appearance="gold" className="justify-self-start" disabled={!!busy}
              focusableWhenDisabled aria-busy={busy === "saveDirect" || undefined}>
              {busy === "saveDirect" ? <Spinner /> : <Check weight="Filled" aria-hidden="true" />}
              {replaceStarted ? "교체 검토" : "직접 편성 저장"}
            </FoodleButton>
          </form>
        </>
      )}
      {canRetry && (
        <FoodleButton appearance="cocoa" className="justify-self-start" disabled={!!busy} focusableWhenDisabled
          aria-busy={busy === "retryAuthoring" || undefined} onClick={() => void submit({ action: "retryAuthoring", date })}>
          {busy === "retryAuthoring" ? <Spinner /> : <Refresh weight="Filled" aria-hidden="true" />} 지정 메뉴 출제 재시도
        </FoodleButton>
      )}
      {feedback}
      {replaceStarted && <ConfirmAction open={dialogOpen} onOpenChange={setDialogOpen} returnFocus={returnFocus} label="메뉴 교체" appearance="cocoa"
        message={`${date} 문제를 보류하고 새 메뉴 조합 이미지 ${INGREDIENT_COMBINATION_COUNT}장을 생성할까요?`}
        onConfirm={() => pendingSave.current?.()} />}
    </section>
  );
}
