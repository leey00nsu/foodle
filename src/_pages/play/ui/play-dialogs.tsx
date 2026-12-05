import { ArrowRight, Sparkles, X } from "reicon-react";
import Image from "next/image";
import { motion } from "motion/react";
import { useRef, type RefObject } from "react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";

import type { CookResult, DailyPuzzle } from "@/entities/puzzle/model/contracts";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle,
} from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { useMotionLoop } from "@/shared/ui/leement-motion";

import { AttemptComparison } from "./attempt-history";
import { Reveal } from "./play-motion";

function CookingStatusText() {
  const phrase = useRef<HTMLSpanElement>(null);
  const { active } = useMotionLoop(
    phrase, { backgroundPosition: ["100% 50%", "0% 50%"] }, "cycle-brand-text",
  );

  return (
    <p className="m-0 mt-2 text-[.84rem] font-bold text-[#6d4938]" role="status">
      <span ref={phrase} className={active ? "lm-brand-gradient-text [--lm-color-action-primary-gradient-middle:#925322]" : undefined}>요리를 만들고 있어요</span>. 잠시만 기다려 주세요.
    </p>
  );
}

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
        variant="foodle" className="w-[min(100%-1.6rem,34rem)] max-w-none text-center"
        showCloseButton={false}
        finalFocus={open ? false : returnFocus}
      >
        {open && (
          <>
            <Reveal>
              <DialogTitle variant="foodle" className="flex items-center justify-center gap-[.4rem]">
                요리를 만들고 있어요! <Sparkles className="size-[1.2em] flex-none text-[#b36a13]" weight="Filled" aria-hidden="true" />
              </DialogTitle>
              <DialogDescription>선택한 태그로 푸들 셰프가 조리 중이에요.</DialogDescription>
            </Reveal>
            <Reveal className="mx-auto my-0 w-[min(100%,27rem)]" order={1}>
              <motion.div
                key={reduced ? "static" : "animated"}
                animate={reduced ? undefined : { y: [0, -4, 0], rotate: [0, -0.7, 0, 0.7, 0] }}
                transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" }}
              >
                <Image className="max-h-[min(41dvh,21rem)] w-full object-contain" src="/foodle-art/chef-cooking.webp" alt="" width={620} height={531} />
              </motion.div>
            </Reveal>
            <Reveal className="w-[min(84%,24rem)] justify-self-center" order={2}>
              <div className="h-[.91rem] overflow-hidden rounded-[999px] bg-[#dec8c3] [box-shadow:inset_0_1px_4px_#56250f22]" aria-hidden="true">
                <motion.span
                  className="block h-full w-[36%] rounded-[inherit] bg-[linear-gradient(#ffdc65,#ffb934)] motion-reduce:mx-auto"
                  key={reduced ? "static" : "animated"}
                  initial={reduced ? false : { x: "-100%" }}
                  animate={reduced ? undefined : { x: ["-100%", "295%"] }}
                  transition={{ repeat: Infinity, duration: 1.72, ease: "easeInOut" }}
                />
              </div>
              <CookingStatusText />
            </Reveal>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AttemptScore({ attempt }: { attempt: CookResult }) {
  const correct = attempt.slots.filter((slot) => slot.correct).length;
  return <strong className="block text-[1rem] text-[#572c22]">{attempt.slots.length}개 중 {correct}개 맞혔어요</strong>;
}

function ResultClose({ buttonRef }: { buttonRef: RefObject<HTMLButtonElement | null> }) {
  return (
    <DialogClose ref={buttonRef} render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="닫기" />}>
      <X weight="Filled" aria-hidden="true" />
    </DialogClose>
  );
}

export function AttemptResultDialog({
  puzzle, attempt, open, onDismiss, returnFocus, previousAttempt = false,
}: {
  puzzle: DailyPuzzle;
  attempt: CookResult;
  previousAttempt?: boolean;
  open: boolean;
  onDismiss: () => void;
  returnFocus: RefObject<HTMLButtonElement | null> | (() => HTMLElement | true);
}) {
  const closeButton = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onDismiss(); }}>
      <DialogContent
        variant="foodle" className="w-[min(100%-1.6rem,44rem)] max-w-none"
        showCloseButton={false}
        initialFocus={closeButton}
        finalFocus={returnFocus}
      >
        <ResultClose buttonRef={closeButton} />
        <Reveal className="pe-9">
          <DialogTitle variant="foodle">{attempt.attemptNumber}회차 {previousAttempt ? "요리 비교" : "조리 결과"}</DialogTitle>
          <DialogDescription>
            <AttemptScore attempt={attempt} />
            남은 시도 {attempt.remainingAttempts}회
          </DialogDescription>
        </Reveal>
        <AttemptComparison attempt={attempt} puzzle={puzzle} order={1} className="rounded-[.78rem] border border-[#fff9ee] bg-[#ffe8d5]" />
        <DialogClose render={<FoodleButton appearance="cocoa" className="justify-self-end" />}>
          {previousAttempt ? "비교 닫기" : <>다시 도전하기 <ArrowRight weight="Filled" aria-hidden="true" /></>}
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
