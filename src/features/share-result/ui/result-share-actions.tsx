"use client";

import { ChevronDown, Copy, Share } from "reicon-react";
import { useId, useState } from "react";

import { FoodleButton } from "@/shared/ui/foodle-button";
import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { resultShareText } from "../lib/result-share";

export function ResultShareActions({ puzzle, progress, buttonSize = "large" }: {
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  buttonSize?: "default" | "large";
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "denied">("idle");
  const text = resultShareText(puzzle, progress);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("denied");
    }
  }

  return (
    <div className="foodle-result-share">
      <FoodleButton
        appearance="gold" className="foodle-share-toggle"
        size={buttonSize}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Share weight="Filled" aria-hidden="true" />
        <span>결과 공유하기</span>
        <ChevronDown className="foodle-share-chevron" weight="Filled" aria-hidden="true" />
      </FoodleButton>
      <div id={panelId} hidden={!open}>
        <div className="foodle-share-panel">
          <div className="foodle-share-actions">
            <FoodleButton appearance="cream" onClick={copy}>
              <Copy weight="Filled" aria-hidden="true" /> <span>결과 텍스트 복사</span>
            </FoodleButton>
          </div>
          <p className="foodle-share-preview">{text}</p>
          <div className="foodle-share-feedback" role="status">
            {copyStatus === "copied" && <p>결과를 복사했어요.</p>}
            {copyStatus === "denied" && <p>자동 복사가 막혔어요. 아래 결과를 선택해 복사해 주세요.</p>}
          </div>
          {copyStatus === "denied" && (
            <textarea
              aria-label="공유 결과 텍스트"
              readOnly
              rows={Math.max(2, progress.attempts.length + 1)}
              value={text}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </div>
      </div>
    </div>
  );
}
