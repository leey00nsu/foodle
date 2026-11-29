import Image from "next/image";
import { AlarmClock, ArrowLeft, ChefHat, CheckCircle, Star } from "reicon-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { DailyPuzzle, PuzzleProgress, RecipeAnswer } from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import { msUntilNextKstDay } from "@/shared/lib/kst-date";
import { DishImage } from "@/shared/ui/dish-image";
import { MotionButton } from "@/shared/ui/motion-button";

import { slotIcon } from "./play-icons";
import { Reveal } from "./play-motion";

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
      {Array.from({ length: 12 }, (_, index) => <span key={index} />)}
    </div>
  );
}

function NextDishCountdown({ date }: { date: string }) {
  const [seconds, setSeconds] = useState(() => Math.ceil(msUntilNextKstDay(date, new Date()) / 1000));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function sync() {
      clearTimeout(timer);
      const remaining = msUntilNextKstDay(date, new Date());
      setSeconds(Math.ceil(remaining / 1000));
      if (remaining > 0) timer = setTimeout(sync, remaining % 1000 || 1000);
    }

    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [date]);

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  const digits = (value: number) => String(value).padStart(2, "0");

  return (
    <section className="foodle-final-countdown" aria-labelledby="foodle-countdown-title">
      <h2 id="foodle-countdown-title"><AlarmClock weight="Filled" aria-hidden="true" /> 다음 요리까지</h2>
      <time
        className="foodle-countdown-digits"
        dateTime={`PT${hours}H${minutes}M${remainder}S`}
        role="timer"
        aria-label={`${hours}시간 ${minutes}분 ${remainder}초`}
      >
        <span aria-hidden="true">{digits(hours)}</span>
        <b aria-hidden="true">:</b>
        <span aria-hidden="true">{digits(minutes)}</span>
        <b aria-hidden="true">:</b>
        <span aria-hidden="true">{digits(remainder)}</span>
      </time>
      <p>매일 자정(KST)에{" "}<br />새로운 요리가 공개돼요!</p>
    </section>
  );
}

function FinalRecipe({ recipe, ingredientMode }: { recipe: RecipeAnswer; ingredientMode: boolean }) {
  return (
    <section className="foodle-final-recipe" aria-labelledby="foodle-recipe-title">
      <h2 id="foodle-recipe-title"><ChefHat weight="Filled" aria-hidden="true" /> 오늘의 요리 레시피</h2>
      {ingredientMode ? (
        <ul className="foodle-answer-rows">
          {recipe.slots.map(({ optionId, optionLabel }) => (
            <li key={optionId}>
              <span>{optionLabel}</span>
              <CheckCircle weight="Filled" aria-hidden="true" />
            </li>
          ))}
        </ul>
      ) : (
        <dl className="foodle-answer-rows">
          {recipe.slots.map(({ slotId, slotLabel, optionLabel }) => {
            const Icon = slotIcon(slotLabel);
            return (
              <div key={slotId}>
                <dt><Icon weight="Filled" aria-hidden="true" /> <span>{slotLabel}</span></dt>
                <dd><span>{optionLabel}</span> <CheckCircle weight="Filled" aria-hidden="true" /></dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}

export function FinalResult({ puzzle, progress, header, onBack }: {
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  header: ReactNode;
  onBack: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const { success, stars, attemptsUsed, recipe } = progress;
  const latest = progress.attempts.at(-1);

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, []);

  return (
    <main className="foodle-page foodle-final-page" data-result={success ? "success" : "failure"} aria-labelledby="foodle-final-title">
      {header}
      <div className="foodle-final-content">
        <Reveal className="foodle-final-hero">
          {success && <Confetti />}
          <div className="foodle-final-ribbon">
            <h1 id="foodle-final-title" className="foodle-ribbon" tabIndex={-1} ref={title}>
              {success ? "오늘의 플레이 완료!" : "오늘의 도전 종료"}
            </h1>
          </div>
          <div className="foodle-final-outcome">
            <Image
              className="foodle-final-mascot"
              src={success ? "/foodle-art/chef-cheer.webp" : "/foodle-art/chef-failure.webp"}
              alt=""
              width={success ? 400 : 480}
              height={success ? 362 : 480}
            />
            <div className="foodle-final-summary">
              <figure>
                <DishImage
                  src={success ? puzzle.targetImageUrl : latest?.imageUrl}
                  alt={success ? "오늘의 목표 요리" : "마지막 시도의 요리 사진"}
                  priority
                />
                {!success && <figcaption>내 마지막 요리</figcaption>}
              </figure>
              <div className="foodle-final-score">
                {recipe?.title && <h2>{recipe.title}</h2>}
                <Stars count={stars ?? 0} />
                <p>{success ? attemptsUsed + "번 만에 정답을 맞혔어요!" : "오늘은 정답을 맞히지 못했어요."}</p>
                {!success && <small>{attemptsUsed}회 시도</small>}
              </div>
            </div>
          </div>
        </Reveal>
        <Reveal order={1}><NextDishCountdown date={puzzle.date} /></Reveal>
        {recipe && <Reveal order={2}><FinalRecipe recipe={recipe} ingredientMode={Boolean(puzzle.ingredients)} /></Reveal>}
        <Reveal className="foodle-final-actions" order={3}>
          <ResultShareActions puzzle={puzzle} progress={progress} />
          <MotionButton variant="outline" className="foodle-result-pill" onClick={onBack}>
            <ArrowLeft weight="Filled" aria-hidden="true" /> <span>게임판으로 돌아가기</span>
          </MotionButton>
        </Reveal>
      </div>
    </main>
  );
}
