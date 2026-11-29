"use client";

import { Copy, Download, Share } from "reicon-react";
import { useState } from "react";

import { MotionButton } from "@/shared/ui/motion-button";
import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { resultShareText } from "../lib/result-share";

import { downloadResult, ShareImageUnavailable } from "../lib/download-result";

export function ResultShareActions({ puzzle, progress }: { puzzle: DailyPuzzle; progress: PuzzleProgress }) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "denied">("idle");
  const [imageStatus, setImageStatus] = useState<"idle" | "saving" | "downloaded" | "failed" | "unavailable">("idle");
  const hasComparisonImages = Boolean(puzzle.targetImageUrl && progress.attempts.at(-1)?.imageUrl);
  const text = resultShareText(puzzle, progress);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("denied");
    }
  }

  async function saveImage() {
    setImageStatus("saving");
    try {
      await downloadResult(puzzle, progress);
      setImageStatus("downloaded");
    } catch (error) {
      setImageStatus(error instanceof ShareImageUnavailable ? "unavailable" : "failed");
    }
  }

  const imageMessage = !hasComparisonImages || imageStatus === "unavailable"
    ? "비교할 이미지가 없어 이 결과는 이미지로 저장할 수 없어요."
    : {
      idle: "",
      saving: "비교 이미지를 만들고 있어요.",
      downloaded: "비교 이미지 다운로드를 시작했어요.",
      failed: "이미지를 저장하지 못했어요. 다시 시도해 주세요.",
    }[imageStatus];
  return (
    <div className="foodle-result-share">
      <div className="foodle-share-title"><Share weight="Filled" aria-hidden="true" /> <span>결과 공유하기</span></div>
      <div className="foodle-share-actions">
        <MotionButton variant="outline" onClick={copy}>
          <Copy weight="Filled" aria-hidden="true" /> 결과 텍스트 복사
        </MotionButton>
        <MotionButton
          variant="outline"
          disabled={!hasComparisonImages || imageStatus === "saving" || imageStatus === "unavailable"}
          onClick={saveImage}
        >
          <Download weight="Filled" aria-hidden="true" /> 비교 이미지 저장
        </MotionButton>
      </div>
      <p className="foodle-share-preview">{text}</p>
      <div role="status">
        {copyStatus === "copied" && <p>결과를 복사했어요.</p>}
        {copyStatus === "denied" && <p>자동 복사가 막혔어요. 아래 결과를 선택해 복사해 주세요.</p>}
        {imageMessage && <p>{imageMessage}</p>}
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
  );
}
