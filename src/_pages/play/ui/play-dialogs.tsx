import { useTranslations } from "next-intl";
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
import { LocaleMenu } from "@/widgets/foodle-navigation/ui/locale-menu";

import { AttemptComparison } from "./attempt-history";
import { Reveal } from "./play-motion";

function CookingStatusText() {
  const t = useTranslations("Play");
  const phrase = useRef<HTMLSpanElement>(null);
  const { active } = useMotionLoop(
    phrase, { backgroundPosition: ["100% 50%", "0% 50%"] }, "cycle-brand-text",
  );

  return (
    <p className="m-0 mt-2 text-[.84rem] font-bold text-[#6d4938]" role="status">
      {t.rich("cookingStatus", { emphasis: (chunks) => <span ref={phrase} className={active ? "lm-brand-gradient-text [--lm-color-action-primary-gradient-middle:#925322]" : undefined}>{chunks}</span> })}
    </p>
  );
}

export function CookingDialog({
  open, returnFocus,
}: {
  open: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations("Play");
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
            <div className="justify-self-center"><LocaleMenu /></div>
            <Reveal>
              <DialogTitle variant="foodle" className="flex items-center justify-center gap-[.4rem]">
                {t("cookingTitle")} <Sparkles className="size-[1.2em] flex-none text-[#b36a13]" weight="Filled" aria-hidden="true" />
              </DialogTitle>
              <DialogDescription>{t("cookingDescription")}</DialogDescription>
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
  const t = useTranslations("Play");
  const correct = attempt.slots.filter((slot) => slot.correct).length;
  return <strong className="block text-[1rem] text-[#572c22]">{t("attemptScore", { correct, total: attempt.slots.length })}</strong>;
}

function ResultClose({ buttonRef }: { buttonRef: RefObject<HTMLButtonElement | null> }) {
  const t = useTranslations("Common");
  return (
    <DialogClose ref={buttonRef} render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label={t("close")} />}>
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
  const t = useTranslations("Play");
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
          <DialogTitle variant="foodle">{t(previousAttempt ? "comparisonTitle" : "attemptResult", { count: attempt.attemptNumber })}</DialogTitle>
          <DialogDescription>
            <AttemptScore attempt={attempt} />
            {t("remaining", { count: attempt.remainingAttempts })}
          </DialogDescription>
        </Reveal>
        <AttemptComparison attempt={attempt} puzzle={puzzle} order={1} className="rounded-[.78rem] border border-[#fff9ee] bg-[#ffe8d5]" />
        <DialogClose render={<FoodleButton appearance="cocoa" className="justify-self-end" />}>
          {previousAttempt ? t("closeComparison") : <>{t("tryAgain")} <ArrowRight weight="Filled" aria-hidden="true" /></>}
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
