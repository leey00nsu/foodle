import { ArrowRight, Check, CircleHelp, Sparkles, Star, X } from "lucide-react";
import Image from "next/image";
import { motion } from "motion/react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";

import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger,
} from "@/shared/ui/dialog";
import { MotionButton } from "@/shared/ui/motion-button";

import { DishImage } from "./dish-image";
import { Reveal } from "./play-motion";

export function HelpDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<MotionButton variant="outline" size="icon-sm" className="foodle-help" aria-label="게임 방법" />}>
        <CircleHelp aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="foodle-dialog" showCloseButton={false}>
        <DialogTitle className="foodle-dialog-title">게임 방법</DialogTitle>
        <DialogDescription>하루 한 문제를 최대 세 번 요리할 수 있어요.</DialogDescription>
        <ol className="foodle-help-steps">
          <li>목표 사진을 보고 다섯 종류의 태그를 하나씩 고르세요.</li>
          <li>요리하기를 누르면 내 요리와 태그별 정오답을 확인할 수 있어요.</li>
          <li>맞힌 태그는 자동으로 고정돼요. 틀린 태그를 바꿔 다시 도전하세요.</li>
        </ol>
        <DialogClose render={<MotionButton className="foodle-dialog-close" />}>닫기</DialogClose>
      </DialogContent>
    </Dialog>
  );
}

export function CookingDialog({ open }: { open: boolean }) {
  const reduced = useReducedMotionPreference();

  return (
    <Dialog open={open} onOpenChange={(next, details) => { if (!next && open) details.cancel(); }}>
      <DialogContent className="foodle-dialog foodle-cooking-dialog" showCloseButton={false}>
        {open && (
          <>
            <Reveal>
              <DialogTitle className="foodle-dialog-title">요리를 만들고 있어요! <Sparkles aria-hidden="true" /></DialogTitle>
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

function Stars({ count }: { count: number }) {
  return (
    <div className="foodle-stars" role="img" aria-label={"별 3개 중 " + count + "개"}>
      {[1, 2, 3].map((value) => <Star key={value} data-earned={value <= count} aria-hidden="true" />)}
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

  return (
    <Dialog defaultOpen>
      <DialogTrigger render={<MotionButton className="foodle-cta" size="lg" />}>
        결과 보기 <ArrowRight aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="foodle-dialog foodle-result-dialog" data-result={success ? "success" : "failure"} showCloseButton={false}>
        <DialogClose render={<MotionButton variant="ghost" size="icon-sm" className="foodle-result-close" aria-label="닫기" />}>
          <X aria-hidden="true" />
        </DialogClose>
        <Reveal className="foodle-result-banner">
          {success && <Confetti />}
          <Image src={success ? "/foodle-art/chef-cheer.webp" : "/foodle-art/chef-retry.webp"} alt="" width={160} height={145} />
          <div className="foodle-result-heading">
            <DialogTitle className="foodle-ribbon foodle-ribbon--result">{success ? "클리어!" : "도전 종료"}</DialogTitle>
            <DialogDescription>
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
          {recipe && (
            <section className="foodle-answer" aria-label="정답 레시피">
              <h3>정답 레시피</h3>
              <p>{recipe.title}</p>
              <dl>
                {recipe.slots.map((slot) => (
                  <div key={slot.slotId}>
                    <dt>{slot.slotLabel}</dt>
                    <dd>{slot.optionLabel} <Check aria-hidden="true" /></dd>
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
