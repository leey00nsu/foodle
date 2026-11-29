"use client";

import { Refresh, X } from "reicon-react";
import { useEffect, useRef, useState, type RefObject } from "react";

import type { ArchiveDetail } from "@/entities/puzzle";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { LeaderboardTable } from "@/widgets/leaderboard-table";

type ArchiveState =
  | { status: "loading" | "completion-required" | "unavailable" | "error" }
  | { status: "ready"; detail: ArchiveDetail };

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
        if (response.status === 403) {
          result = { status: "completion-required" };
        } else if (response.status === 404) {
          result = { status: "unavailable" };
        } else {
          if (!response.ok) throw new Error("Archive request failed");
          const detail: ArchiveDetail = await response.json();
          if (detail.date !== date || !detail.leaderboard || !Array.isArray(detail.ingredientLabels)) {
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="foodle-dialog foodle-archive-dialog" showCloseButton={false} initialFocus={heading} finalFocus={returnFocus}>
        <DialogClose render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="닫기" />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <DialogTitle className="foodle-dialog-title" ref={heading} tabIndex={-1} aria-label={label + " 요리"}>
          <time dateTime={date}>{label}</time> 요리
        </DialogTitle>
        {state.status === "ready" && (
          <>
            <div className="foodle-archive-dish">
              <h3 className="foodle-archive-dish-title">{state.detail.title}</h3>
              <DishImage src={state.detail.imageUrl} alt={state.detail.title + " 목표 사진"} priority />
              {state.detail.ingredientLabels.length > 0 && (
                <ul className="archive-dialog-ingredients" role="list" aria-label="정답 재료">
                  {state.detail.ingredientLabels.map((label, index) => {
                    const url = state.detail.ingredientIconUrls?.[index];
                    return (
                      <li className="archive-dialog-ingredient" key={index}>
                        {url && <IngredientSprite url={url} />}
                        <span>{label}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <section className="foodle-archive-rank" aria-labelledby="foodle-archive-rank-title">
              <h3 className="foodle-archive-rank-title" id="foodle-archive-rank-title">셰프 순위</h3>
              {state.detail.leaderboard.entries.length ? (
                <LeaderboardTable data={state.detail.leaderboard} caption={`${label} 셰프 순위`} />
              ) : (
                <p className="foodle-leaderboard-message" role="status">이날 순위에 등록한 셰프가 없어요.</p>
              )}
            </section>
          </>
        )}
        {state.status === "loading" && (
          <p className="foodle-leaderboard-message" role="status">요리와 순위를 불러오는 중이에요.</p>
        )}
        {state.status === "completion-required" && (
          <p className="foodle-leaderboard-message" role="status">오늘의 요리를 완료하면 볼 수 있어요.</p>
        )}
        {state.status === "unavailable" && (
          <p className="foodle-leaderboard-message" role="status">이날은 공개된 요리가 없어요.</p>
        )}
        {state.status === "error" && (
          <div className="foodle-leaderboard-message">
            <p role="status">요리와 순위를 불러오지 못했어요.</p>
            <FoodleButton appearance="cream" onClick={() => {
              heading.current?.focus();
              setState({ status: "loading" });
              setAttempt((previous) => previous + 1);
            }}>
              <Refresh weight="Filled" aria-hidden="true" /> 다시 불러오기
            </FoodleButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
