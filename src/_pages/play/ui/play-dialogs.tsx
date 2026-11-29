import { ArrowRight, Check, HelpCircle, Sparkles, Star, X } from "reicon-react";
import Image from "next/image";
import { motion } from "motion/react";
import { useRef, type RefObject } from "react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";

import type { CookResult, DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger,
} from "@/shared/ui/dialog";
import { MotionButton } from "@/shared/ui/motion-button";

import { AttemptComparison, IngredientFeedback } from "./attempt-history";
import { DishImage } from "./dish-image";
import { Reveal } from "./play-motion";

export function HelpDialog({ selectionCount, ingredientMode }: { selectionCount?: number; ingredientMode?: boolean }) {
  return (
    <Dialog>
      <DialogTrigger render={<MotionButton variant="outline" size="icon-sm" className="foodle-help" aria-label="게임 방법" />}>
        <HelpCircle weight="Filled" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="foodle-dialog" showCloseButton={false}>
        <DialogTitle className="foodle-dialog-title">게임 방법</DialogTitle>
        <DialogDescription>하루 한 문제를 최대 세 번 요리할 수 있어요.</DialogDescription>
        <ol className="foodle-help-steps">
          {ingredientMode ? (
            <>
              <li>목표 사진을 보고 재료 {selectionCount}개를 고르세요.</li>
              <li>요리하기를 누르면 내 요리 사진과 재료별 정오답을 확인할 수 있어요.</li>
              <li>맞힌 재료는 고정되고 틀린 재료는 다시 고를 수 없어요.</li>
            </>
          ) : (
            <>
              <li>목표 사진을 보고 {selectionCount ? `${selectionCount}가지 재료에 맞는` : "재료마다"} 태그를 하나씩 고르세요.</li>
              <li>요리하기를 누르면 내 요리와 태그별 정오답을 확인할 수 있어요.</li>
              <li>맞힌 태그는 자동으로 고정돼요. 틀린 태그를 바꿔 다시 도전하세요.</li>
            </>
          )}
        </ol>
        <DialogClose render={<MotionButton className="foodle-dialog-close" />}>닫기</DialogClose>
      </DialogContent>
    </Dialog>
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
    <DialogClose ref={buttonRef} render={<MotionButton variant="ghost" size="icon-sm" className="foodle-result-close" aria-label="닫기" />}>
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
  returnFocus: RefObject<HTMLButtonElement | null> | (() => HTMLButtonElement | true);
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
        <DialogClose render={<MotionButton className="foodle-dialog-close" />}>
          다시 도전하기 <ArrowRight weight="Filled" aria-hidden="true" />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function Stars({ count }: { count: number }) {
  return (
    <div className="foodle-stars" role="img" aria-label={"별 3개 중 " + count + "개"}>
      {[1, 2, 3].map((value) => <Star weight="Filled" key={value} data-earned={value <= count} aria-hidden="true" />)}
    </div>
  );
}

function Confetti() {
  return (
    <div className="foodle-confetti" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => <span key={i} />)}
    </div>
  );
}

export function ResultDialog({ puzzle, progress }: { puzzle: DailyPuzzle; progress: PuzzleProgress }) {
  const { success, stars, recipe } = progress;
  const latest = progress.attempts.at(-1);
  const resultButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  return (
    <Dialog defaultOpen>
      <DialogTrigger ref={resultButton} render={<MotionButton className="foodle-cta" size="lg" />}>
        결과 보기 <ArrowRight weight="Filled" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent
        className="foodle-dialog foodle-result-dialog"
        data-result={success ? "success" : "failure"}
        showCloseButton={false}
        initialFocus={closeButton}
        finalFocus={resultButton}
      >
        <ResultClose buttonRef={closeButton} />
        <Reveal className="foodle-result-banner">
          {success && <Confetti />}
          <Image src={success ? "/foodle-art/chef-cheer.webp" : "/foodle-art/chef-retry.webp"} alt="" width={160} height={145} />
          <div className="foodle-result-heading">
            <DialogTitle className="foodle-ribbon foodle-ribbon--result">{success ? "클리어!" : "도전 종료"}</DialogTitle>
            <DialogDescription>
              {latest && <AttemptScore attempt={latest} />}
              {success ? progress.attemptsUsed + "번 만에 정답을 맞혔어요!" : "오늘의 정답 레시피를 확인해 보세요."}
            </DialogDescription>
          </div>
          <Stars count={stars ?? 0} />
        </Reveal>
        <Reveal className="foodle-result-details" order={1}>
          <div className="foodle-comparison foodle-result-comparison">
            <figure>
              <figcaption>원본 요리 <small>오늘의 정답</small></figcaption>
              <DishImage src={puzzle.targetImageUrl} alt="오늘의 목표 요리" />
            </figure>
            <figure>
              <figcaption>내가 만든 요리 <small>{latest?.attemptNumber ? latest.attemptNumber + "회차" : ""}</small></figcaption>
              <DishImage src={latest?.imageUrl} alt="내가 마지막으로 만든 요리" />
            </figure>
          </div>
          {puzzle.ingredients ? (
            <div className="foodle-result-ingredients">
              {latest && <IngredientFeedback puzzle={puzzle} attempt={latest} />}
              {recipe && (
                <section className="foodle-answer" aria-label="정답 레시피">
                  <h3>정답 레시피</h3>
                  <p>{recipe.title}</p>
                  <ul>{recipe.slots.map((slot) => <li key={slot.optionId}>{slot.optionLabel}</li>)}</ul>
                </section>
              )}
            </div>
          ) : recipe && (
            <section className="foodle-answer" aria-label="정답 레시피">
              <h3>정답 레시피</h3>
              <p>{recipe.title}</p>
              <dl>
                {recipe.slots.map((slot) => (
                  <div key={slot.slotId}>
                    <dt>{slot.slotLabel}</dt>
                    <dd>{slot.optionLabel} <Check weight="Filled" aria-hidden="true" /></dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </Reveal>
        <Reveal order={2}>
          <ResultShareActions puzzle={puzzle} progress={progress} />
        </Reveal>
      </DialogContent>
    </Dialog>
  );
}
