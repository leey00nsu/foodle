"use client";

import { useFormatter, useTranslations } from "next-intl";
import { ChevronDown, Copy, Share } from "reicon-react";
import { useId, useState } from "react";

import { cn } from "@/shared/lib/utils";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleResultPanelClassName } from "@/shared/ui/foodle-layout";
import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { resultShareText } from "../lib/result-share";

const SHARE_TEXT_MIN_ROWS = 2;

export function ResultShareActions({ puzzle, progress, layout = "default", className }: {
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  layout?: "default" | "footer";
  className?: string;
}) {
  const t = useTranslations("Share");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "denied">("idle");
  const text = resultShareText(puzzle, progress,
    (date) => format.dateTime(date, { dateStyle: "medium", timeZone: "UTC" }),
    (values) => t("summary", values),
  );
  const inFooter = layout === "footer";

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("denied");
    }
  }

  return (
    <div className={cn(
      "foodle-result-share text-center",
      inFooter ? "grid w-full min-w-0 grid-cols-1 gap-[.65rem]" : "w-[min(100%,34rem)]",
      className,
    )}>
      <FoodleButton
        appearance="gold"
        className={cn(
          "foodle-share-toggle group/share w-full",
          !inFooter && "mb-[.55rem] text-[clamp(1rem,3.4vw,1.35rem)]/[1.25]",
        )}
        size={inFooter ? "default" : "large"}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Share weight="Filled" aria-hidden="true" />
        <span className="min-w-0">{t("open")}</span>
        <ChevronDown className="group-aria-expanded/share:rotate-180" weight="Filled" aria-hidden="true" />
      </FoodleButton>
      <div className="foodle-share-content" id={panelId} hidden={!open}>
        <div className={foodleResultPanelClassName}>
          <div className="flex justify-center">
            <FoodleButton appearance="cream" onClick={copy}>
              <Copy weight="Filled" aria-hidden="true" /> <span>{t("copy")}</span>
            </FoodleButton>
          </div>
          <p className="m-0 mt-[.55rem] rounded-[.49rem] border border-[#efddcd] bg-[#fff7e9] px-[.55rem] py-[.4rem] text-left wrap-anywhere text-[.8rem]/[1.41] whitespace-pre-wrap text-[#644131]">{text}</p>
          <div className="text-[.8rem] text-[#755039]" role="status">
            {copyStatus === "copied" && <p className="m-0 mt-[.35rem]">{t("copied")}</p>}
            {copyStatus === "denied" && <p className="m-0 mt-[.35rem]">{t("denied")}</p>}
          </div>
          {copyStatus === "denied" && (
            <textarea
              className="mt-[.35rem] w-full rounded-[.4rem] border border-[#d9bba5] bg-[#fffcf9] p-[.4rem]"
              aria-label={t("text")}
              readOnly
              rows={Math.max(SHARE_TEXT_MIN_ROWS, progress.attempts.length + 1)}
              value={text}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </div>
      </div>
    </div>
  );
}
