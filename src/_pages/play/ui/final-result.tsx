import Image from "next/image";
import { AlarmClock, ArrowLeft, ChefHat } from "reicon-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { CookResult, DailyPuzzle, PuzzleProgress, RecipeAnswer } from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import { msUntilNextKstDay } from "@/shared/lib/kst-date";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { ScoreMark } from "@/shared/ui/score-mark";

import { DailyLeaderboardResult } from "./daily-leaderboard";
import { Stars } from "@/shared/ui/result-stars";
import { slotIcon } from "./play-icons";
import { Reveal } from "./play-motion";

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

function FinalRecipe({ recipe, puzzle, attempts }: {
  recipe: RecipeAnswer;
  puzzle: DailyPuzzle;
  attempts: CookResult[];
}) {
  const { ingredients, slots } = puzzle;
  const matched = new Map(
    attempts.flatMap(({ slots }) => slots
      .filter(({ correct }) => correct)
      .map(({ slotId, optionId }) => [slotId, optionId])),
  );
  const icons = new Map(ingredients?.flatMap((ingredient) =>
    "iconUrl" in ingredient ? [[ingredient.id, ingredient.iconUrl]] : [],
  ));
  const correctOptions = new Map(recipe.slots.map(({ slotId, optionId }) => [slotId, optionId]));
  const distractors = recipe.distractors ?? (ingredients
    ? ingredients.flatMap((ingredient) => (
      "label" in ingredient && !correctOptions.has(ingredient.id) ? [ingredient] : []
    ))
    : slots.flatMap((slot) => slot.options
      .filter(({ id }) => correctOptions.get(slot.id) !== id)
      .map(({ id, label }) => ({ id: slot.id + "/" + id, label }))));

  return (
    <section className="foodle-final-recipe" aria-labelledby="foodle-recipe-title">
      <h2 id="foodle-recipe-title"><ChefHat weight="Filled" aria-hidden="true" /> 오늘의 요리 레시피</h2>
      {ingredients ? (
        <ul className="foodle-answer-rows">
          {recipe.slots.map(({ slotId, optionId, optionLabel }) => {
            const iconUrl = icons.get(optionId);
            const correct = matched.get(slotId) === optionId;
            return (
              <li key={optionId}>
                <span className="foodle-recipe-ingredient">
                  {iconUrl && <IngredientSprite url={iconUrl} />}
                  <span>{optionLabel}</span>
                </span>
                <ScoreMark correct={correct} label={correct ? "맞힘" : "틀림"} />
              </li>
            );
          })}
        </ul>
      ) : (
        <dl className="foodle-answer-rows">
          {recipe.slots.map(({ slotId, slotLabel, optionId, optionLabel }) => {
            const Icon = slotIcon(slotLabel);
            const correct = matched.get(slotId) === optionId;
            return (
              <div key={slotId}>
                <dt><Icon weight="Filled" aria-hidden="true" /> <span>{slotLabel}</span></dt>
                <dd><span>{optionLabel}</span> <ScoreMark correct={correct} label={correct ? "맞힘" : "틀림"} /></dd>
              </div>
            );
          })}
        </dl>
      )}
      {distractors.length > 0 && (
        <section className="foodle-recipe-distractors" aria-labelledby="foodle-distractors-title">
          <h3 id="foodle-distractors-title">정답이 아닌 재료</h3>
          <ul className="foodle-answer-rows" role="list">
            {distractors.map(({ id, label }) => {
              const iconUrl = icons.get(id);
              return (
                <li key={id}>
                  <span className="foodle-recipe-ingredient">
                    {iconUrl && <IngredientSprite url={iconUrl} />}
                    <span>{label}</span>
                  </span>
                  <ScoreMark correct={false} />
                </li>
              );
            })}
          </ul>
        </section>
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
        <DailyLeaderboardResult key={puzzle.id} puzzle={puzzle} progress={progress}
          countdown={<Reveal order={2}><NextDishCountdown date={puzzle.date} /></Reveal>}
        />
        {recipe && <Reveal order={3}><FinalRecipe recipe={recipe} puzzle={puzzle} attempts={progress.attempts} /></Reveal>}
        <Reveal className="foodle-final-actions" order={4}>
          <ResultShareActions puzzle={puzzle} progress={progress} />
          <FoodleButton appearance="cream" onClick={onBack}>
            <ArrowLeft weight="Filled" aria-hidden="true" /> <span>게임판으로 돌아가기</span>
          </FoodleButton>
        </Reveal>
      </div>
    </main>
  );
}
