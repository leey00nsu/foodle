"use client";

import { Refresh, X } from "reicon-react";
import { useEffect, useRef, useState, type RefObject } from "react";

import type { ArchiveDetail } from "@/entities/puzzle";
import { cn } from "@/shared/lib/utils";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { archiveRetryClassName, foodleLoadingRegionClassName, leaderboardMessageClassName } from "@/shared/ui/foodle-layout";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { Spinner } from "@/shared/ui/spinner";
import { LeaderboardTable } from "@/widgets/leaderboard-table";

type ArchiveState =
  | { status: "loading" | "unavailable" | "error" }
  | { status: "ready"; detail: ArchiveDetail };

const archivePanelClassName = "min-w-0 rounded-2xl border border-[#ecd1b6] bg-[#fffaf1] p-[.65rem]";
const archiveHeadingClassName = "m-0 font-brand text-[1.12rem]/[1.2] font-extrabold text-[#633425]";
const archiveImageClassName = "aspect-[2/1] min-h-28 max-h-56 rounded-[.6rem]";

export function ArchiveDialog({ date, label, open, onOpenChange, returnFocus }: {
  date: string;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const [state, setState] = useState<ArchiveState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    let cancelled = false;
    const deadline = setTimeout(() => request.abort(), 8_000);

    async function load() {
      try {
        const response = await fetch(`/api/puzzles/archive/${date}`, { signal: request.signal });
        let result: ArchiveState;
        if (response.status === 404) {
          result = { status: "unavailable" };
        } else {
          if (!response.ok) throw new Error("Archive request failed");
          const detail: ArchiveDetail = await response.json();
          if (detail?.date !== date || !Array.isArray(detail.leaderboard?.entries) ||
              (detail.locked !== true && !Array.isArray(detail.ingredientLabels))) {
            throw new Error("Invalid archive detail");
          }
          result = { status: "ready", detail };
        }
        if (!cancelled) setState(result);
      } catch {
        if (!cancelled) setState({ status: "error" });
      } finally {
        clearTimeout(deadline);
      }
    }

    void load();
    return () => {
      cancelled = true;
      clearTimeout(deadline);
      request.abort();
    };
  }, [attempt, date, open]);

  const loading = state.status === "loading";
  const detail = state.status === "ready" ? state.detail : undefined;
  const dish = detail?.locked === true ? undefined : detail;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent variant="foodle" className="foodle-archive-dialog h-[min(40rem,calc(100dvh-2rem))] w-[min(calc(100%-1.35rem),37rem)] max-w-none grid-rows-[auto_minmax(0,1fr)] overflow-hidden" showCloseButton={false} initialFocus={heading} finalFocus={returnFocus}>
        <DialogClose render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="닫기" />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <DialogTitle variant="foodle" className="m-0 mr-10 block min-h-11 content-center text-[clamp(1.1rem,5vw,1.68rem)]/[1.2]" ref={heading} tabIndex={-1} aria-label={label + " 요리"}>
          <time dateTime={date}>{label}</time> 요리
        </DialogTitle>
        <div className="foodle-archive-body grid grid-cols-1 content-start gap-[.76rem] overflow-y-auto [overflow-anchor:none] [scrollbar-gutter:stable]" role="region" aria-label="요리와 순위" tabIndex={0}>
          {(loading || detail) && (
            <>
              <div className={cn("foodle-archive-dish", archivePanelClassName)}>
                {dish ? (
                  <DishImage className={archiveImageClassName} src={dish.imageUrl} alt={dish.title + " 목표 사진"} priority />
                ) : (
                  <DishImage className={archiveImageClassName} placeholder={loading ? "loading" : "locked"} />
                )}
                {dish && (
                  <>
                    <h3 className={cn(archiveHeadingClassName, "mt-[.45rem] wrap-anywhere")}>{dish.title}</h3>
                    {dish.ingredientLabels.length > 0 && (
                      <ul className="m-0 mt-[.58rem] flex list-none flex-wrap gap-[.36rem] p-0" role="list" aria-label="정답 재료">
                        {dish.ingredientLabels.map((label, index) => {
                          const url = dish.ingredientIconUrls?.[index];
                          return (
                            <li className="flex min-w-0 max-w-full items-center gap-[.24rem] rounded-[999px] border border-[#e8ccad] bg-[#ffefda] px-[.59rem] py-[.31rem] wrap-anywhere text-[.78rem] font-[750] text-[#67372a]" key={index}>
                              {url && <IngredientSprite className="size-6" url={url} />}
                              <span>{label}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </>
                )}
                {detail?.locked === true && (
                  <p className="sr-only">오늘의 요리를 완료하면 볼 수 있어요.</p>
                )}
              </div>
              <section className={cn(archivePanelClassName, "min-h-[8.5rem]")} aria-labelledby="foodle-archive-rank-title">
                <h3 className={cn(archiveHeadingClassName, "mb-[.45rem]")} id="foodle-archive-rank-title">셰프 순위</h3>
                {detail ? (
                  detail.leaderboard.entries.length ? (
                    <LeaderboardTable data={detail.leaderboard} caption={`${label} 셰프 순위`} />
                  ) : (
                    <p className={leaderboardMessageClassName} role="status">이날 순위에 등록한 셰프가 없어요.</p>
                  )
                ) : (
                  <div className={foodleLoadingRegionClassName}>
                    <Spinner label="요리와 순위를 불러오는 중이에요." size="lg" />
                  </div>
                )}
              </section>
            </>
          )}
          {state.status === "unavailable" && (
            <p className={leaderboardMessageClassName} role="status">이날은 공개된 요리가 없어요.</p>
          )}
          {state.status === "error" && (
            <div className={archiveRetryClassName}>
              <p role="status">요리와 순위를 불러오지 못했어요.</p>
              <FoodleButton appearance="cream" onClick={() => {
                heading.current?.focus({ preventScroll: true });
                setState({ status: "loading" });
                setAttempt((previous) => previous + 1);
              }}>
                <Refresh weight="Filled" aria-hidden="true" /> 다시 불러오기
              </FoodleButton>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
