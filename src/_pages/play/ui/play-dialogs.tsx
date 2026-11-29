import { ArrowRight, Sparkles, X } from "reicon-react";
import Image from "next/image";
import { motion } from "motion/react";
import { useRef, type RefObject } from "react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";

import type { CookResult, DailyPuzzle } from "@/entities/puzzle";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle,
} from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";

import { AttemptComparison } from "./attempt-history";
import { Reveal } from "./play-motion";

export function CookingDialog({
  open, returnFocus,
}: {
  open: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const reduced = useReducedMotionPreference();

  return (
    <Dialog open={open} onOpenChange={(next, details) => { if (!next && open) details.cancel(); }}>
      <DialogContent
        className="foodle-dialog foodle-cooking-dialog"
        showCloseButton={false}
        finalFocus={open ? false : returnFocus}
      >
        {open && (
          <>
            <Reveal>
              <DialogTitle className="foodle-dialog-title">요리를 만들고 있어요! <Sparkles weight="Filled" aria-hidden="true" /></DialogTitle>
              <DialogDescription>선택한 태그로 푸들 셰프가 조리 중이에요.</DialogDescription>
            </Reveal>
            <Reveal className="foodle-cooking-art" order={1}>
              <motion.div
                key={reduced ? "static" : "animated"}
                animate={reduced ? undefined : { y: [0, -4, 0], rotate: [0, -0.7, 0, 0.7, 0] }}
                transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" }}
              >
                <Image src="/foodle-art/chef-cooking.webp" alt="" width={620} height={531} />
              </motion.div>
            </Reveal>
            <Reveal className="foodle-cooking-status" order={2}>
              <div className="foodle-progress-track" aria-hidden="true">
                <motion.span
                  key={reduced ? "static" : "animated"}
                  initial={reduced ? false : { x: "-100%" }}
                  animate={reduced ? undefined : { x: ["-100%", "295%"] }}
                  transition={{ repeat: Infinity, duration: 1.72, ease: "easeInOut" }}
                />
              </div>
              <p role="status">이미지를 만들고 있어요. 잠시만 기다려 주세요.</p>
            </Reveal>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AttemptScore({ attempt }: { attempt: CookResult }) {
  const correct = attempt.slots.filter((slot) => slot.correct).length;
  return <strong className="foodle-attempt-score">{attempt.slots.length}개 중 {correct}개 맞혔어요</strong>;
}

function ResultClose({ buttonRef }: { buttonRef: RefObject<HTMLButtonElement | null> }) {
  return (
    <DialogClose ref={buttonRef} render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="닫기" />}>
      <X weight="Filled" aria-hidden="true" />
    </DialogClose>
  );
}

export function AttemptResultDialog({
  puzzle, attempt, open, onDismiss, returnFocus,
}: {
  puzzle: DailyPuzzle;
  attempt: CookResult;
  open: boolean;
  onDismiss: () => void;
  returnFocus: RefObject<HTMLButtonElement | null> | (() => HTMLElement | true);
}) {
  const closeButton = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onDismiss(); }}>
      <DialogContent
        className="foodle-dialog foodle-result-dialog foodle-attempt-dialog"
        showCloseButton={false}
        initialFocus={closeButton}
        finalFocus={returnFocus}
      >
        <ResultClose buttonRef={closeButton} />
        <Reveal className="foodle-attempt-heading">
          <DialogTitle className="foodle-dialog-title">{attempt.attemptNumber}회차 조리 결과</DialogTitle>
          <DialogDescription>
            <AttemptScore attempt={attempt} />
            남은 시도 {attempt.remainingAttempts}회
          </DialogDescription>
        </Reveal>
        <AttemptComparison attempt={attempt} puzzle={puzzle} order={1} />
        <DialogClose render={<FoodleButton appearance="cocoa" className="foodle-dialog-close" />}>
          다시 도전하기 <ArrowRight weight="Filled" aria-hidden="true" />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
