import Image from "next/image";
import { AlarmClock, ArrowLeft, ChefHat } from "reicon-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { CookResult, DailyPuzzle, PuzzleProgress, RecipeAnswer } from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import { msUntilNextKstDay } from "@/shared/lib/kst-date";
import { cn } from "@/shared/lib/utils";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodlePageClassName, foodleResultPanelClassName } from "@/shared/ui/foodle-layout";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { ScoreMark } from "@/shared/ui/score-mark";

import { DailyLeaderboardResult } from "./daily-leaderboard";
import { Stars } from "@/shared/ui/result-stars";
import { slotIcon } from "./play-icons";
import { Reveal } from "./play-motion";
import { resultRibbonClassName, resultRibbonTitleClassName } from "./result-ribbon";

const countdownDigitClassName = "min-w-[1.65em] rounded-[.36em] bg-[#fffbeb] pt-[.18em] pb-[.23em] [box-shadow:0_.1rem_.15rem_#9e572028]";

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
    <section className={cn(
      "grid grid-cols-[1fr_auto_1fr] items-center gap-[clamp(.42rem,2vw,1.3rem)] rounded-2xl border-2 border-[#fffbef] px-[clamp(.55rem,2vw,1.2rem)] py-[.65rem] text-center",
      "bg-[linear-gradient(110deg,#fff0ba,#ffe19a_52%,#ffedc8)] [box-shadow:0_.13rem_.3rem_#9e572016]",
      "[@media(max-width:520px)]:grid-cols-[auto_auto] [@media(max-width:520px)]:justify-center [@media(max-width:520px)]:gap-x-[.6rem]",
    )} aria-labelledby="foodle-countdown-title">
      <h2 id="foodle-countdown-title" className="m-0 flex items-center justify-center gap-[.4em] text-[clamp(.87rem,2.6vw,1.26rem)] font-[850]">
        <AlarmClock className="size-[1.55em] flex-none text-[#b84428]" weight="Filled" aria-hidden="true" /> 다음 요리까지
      </h2>
      <time
        className="flex items-center gap-[clamp(.11rem,.55vw,.31rem)] font-[family-name:var(--lm-typography-family-sans)] text-[clamp(1.28rem,4.25vw,2.15rem)]/none font-extrabold text-[#713728] tabular-nums"
        dateTime={`PT${hours}H${minutes}M${remainder}S`}
        role="timer"
        aria-label={`${hours}시간 ${minutes}분 ${remainder}초`}
      >
        <span className={countdownDigitClassName} aria-hidden="true">{digits(hours)}</span>
        <b className="text-[#a5442b]" aria-hidden="true">:</b>
        <span className={countdownDigitClassName} aria-hidden="true">{digits(minutes)}</span>
        <b className="text-[#a5442b]" aria-hidden="true">:</b>
        <span className={countdownDigitClassName} aria-hidden="true">{digits(remainder)}</span>
      </time>
      <p className="m-0 text-[clamp(.71rem,1.85vw,.92rem)]/[1.3] font-[720] [@media(max-width:520px)]:col-span-full">
        매일 자정(KST)에{" "}<br className="[@media(max-width:520px)]:hidden" />새로운 요리가 공개돼요!
      </p>
    </section>
  );
}

const answerListClassName = "m-0 grid list-none gap-[.17rem] p-0";
const answerRowClassName = "grid items-center gap-2 rounded-[.48rem] bg-[#f8ecd9] px-[.6rem] py-[.38rem] wrap-anywhere text-[clamp(.79rem,2.25vw,.98rem)]/[1.3]";
const answerIngredientRowClassName = "grid-cols-[minmax(0,1fr)_auto] font-[780]";
const ingredientNameClassName = "flex min-w-0 items-center gap-[.35rem]";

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
    <section className={foodleResultPanelClassName} aria-labelledby="foodle-recipe-title">
      <h2 id="foodle-recipe-title" className="m-0 mb-[.45rem] flex items-center gap-[.4em] text-[clamp(1rem,2.65vw,1.28rem)] font-[850]">
        <ChefHat className="size-[1.3em] text-[#8e4130]" weight="Filled" aria-hidden="true" /> 오늘의 요리 레시피
      </h2>
      {ingredients ? (
        <ul className={answerListClassName}>
          {recipe.slots.map(({ slotId, optionId, optionLabel }) => {
            const iconUrl = icons.get(optionId);
            const correct = matched.get(slotId) === optionId;
            return (
              <li className={cn(answerRowClassName, answerIngredientRowClassName)} key={optionId}>
                <span className={ingredientNameClassName}>
                  {iconUrl && <IngredientSprite className="size-8" url={iconUrl} />}
                  <span>{optionLabel}</span>
                </span>
                <ScoreMark correct={correct} label={correct ? "맞힘" : "틀림"} />
              </li>
            );
          })}
        </ul>
      ) : (
        <dl className={answerListClassName}>
          {recipe.slots.map(({ slotId, slotLabel, optionId, optionLabel }) => {
            const Icon = slotIcon(slotLabel);
            const correct = matched.get(slotId) === optionId;
            return (
              <div className={cn(answerRowClassName, "grid-cols-[minmax(0,.95fr)_minmax(0,1.05fr)]")} key={slotId}>
                <dt className={cn(ingredientNameClassName, "m-0 font-[690] text-[#6e4736]")}>
                  <Icon className="size-[1.15em] flex-none text-[#a45b2c]" weight="Filled" aria-hidden="true" /> <span>{slotLabel}</span>
                </dt>
                <dd className={cn(ingredientNameClassName, "m-0 justify-between font-[780]")}>
                  <span>{optionLabel}</span> <ScoreMark correct={correct} label={correct ? "맞힘" : "틀림"} />
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {distractors.length > 0 && (
        <section className="mt-[.8rem] border-t border-(--foodle-line) pt-[.6rem]" aria-labelledby="foodle-distractors-title">
          <h3 id="foodle-distractors-title" className="m-0 mb-[.35rem] text-[.95rem] font-[760]">정답이 아닌 재료</h3>
          <ul className={cn(answerListClassName, "grid-cols-2 gap-[.28rem]")} role="list">
            {distractors.map(({ id, label }) => {
              const iconUrl = icons.get(id);
              return (
                <li className={cn(answerRowClassName, answerIngredientRowClassName, "bg-[#f9ede5]")} key={id}>
                  <span className={ingredientNameClassName}>
                    {iconUrl && <IngredientSprite className="size-8" url={iconUrl} />}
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
    <main className={cn(foodlePageClassName, "min-h-[calc(100svh-2*clamp(.75rem,2.4vw,2rem))] bg-transparent bg-[radial-gradient(ellipse_at_50%_0%,#ffeddb,#fff8ed_60%)] [@media(max-width:520px)]:min-h-[calc(100svh-.8rem)]")} data-result={success ? "success" : "failure"} aria-labelledby="foodle-final-title">
      {header}
      <div className="grid gap-[clamp(.7rem,2vw,1rem)] p-[clamp(.65rem,2.25vw,1.3rem)]">
        <Reveal>
          <div className={cn(resultRibbonClassName, "mx-auto mb-[.4rem] [@media(max-width:520px)]:mb-[.7rem]", !success && "[--ribbon-tail:linear-gradient(#6e3d2e,#a3684d)]")}>
            <h1 id="foodle-final-title" className={cn(resultRibbonTitleClassName, !success && "border-[#c99378] bg-[linear-gradient(#9a6247,#663a2b)]")} tabIndex={-1} ref={title}>
              {success ? "오늘의 플레이 완료!" : "오늘의 도전 종료"}
            </h1>
          </div>
          <div className="relative grid grid-cols-[minmax(4rem,.85fr)_minmax(0,2.4fr)] items-center gap-[clamp(.25rem,1.5vw,.8rem)]">
            <Image
              className="h-auto w-[min(100%,12.4rem)] self-end justify-self-center drop-shadow-[0_.2rem_.2rem_#733c261c]"
              src={success ? "/foodle-art/chef-cheer.webp" : "/foodle-art/chef-failure.webp"}
              alt=""
              width={success ? 400 : 480}
              height={success ? 362 : 480}
            />
            <div className={cn(
              "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.42fr)] items-center gap-[clamp(.45rem,2vw,1.35rem)] rounded-[clamp(.9rem,2.5vw,1.65rem)] border border-[#ecd2ba] p-[clamp(.45rem,1.6vw,.85rem)]",
              "bg-[linear-gradient(#fffdf6,#fff5e8)] [box-shadow:inset_0_0_0_2px_#fffaf3,0_.2rem_.48rem_#94502119] [@media(max-width:520px)]:grid-cols-[minmax(0,.9fr)_minmax(0,1.3fr)]",
            )}>
              <figure className="relative m-0 min-w-0">
                <DishImage
                  className="aspect-[1.23] rounded-[clamp(.54rem,1.65vw,.95rem)] [@media(max-width:520px)]:aspect-square"
                  emptyClassName="[@media(max-width:520px)]:px-[.2rem] [@media(max-width:520px)]:text-[.59rem]"
                  src={success ? puzzle.targetImageUrl : latest?.imageUrl}
                  alt={success ? "오늘의 목표 요리" : "마지막 시도의 요리 사진"}
                  priority
                />
                {!success && <figcaption className="absolute inset-x-0 bottom-0 rounded-b-[clamp(.54rem,1.65vw,.95rem)] bg-[#492c21e8] px-[.12rem] py-[.23rem] text-center text-[clamp(.59rem,1.9vw,.8rem)] font-bold text-[#fffaf1]">내 마지막 요리</figcaption>}
              </figure>
              <div className="grid min-w-0 justify-items-start gap-[clamp(.19rem,.65vw,.4rem)]">
                {recipe?.title && <h2 className="m-0 wrap-anywhere font-brand text-[clamp(1rem,3.7vw,1.72rem)]/[1.23] font-bold text-[#723425]">{recipe.title}</h2>}
                <Stars count={stars ?? 0} />
                <p className="m-0 wrap-anywhere text-[clamp(.76rem,2.5vw,1.15rem)]/[1.35] font-[750] text-[#57362a]">{success ? attemptsUsed + "번 만에 정답을 맞혔어요!" : "오늘은 정답을 맞히지 못했어요."}</p>
                {!success && <small className="text-[clamp(.68rem,1.9vw,.88rem)] font-bold text-[#725243]">{attemptsUsed}회 시도</small>}
              </div>
            </div>
          </div>
        </Reveal>
        <DailyLeaderboardResult key={puzzle.id} puzzle={puzzle} progress={progress}
          countdown={<Reveal order={2}><NextDishCountdown date={puzzle.date} /></Reveal>}
        />
        {recipe && <Reveal order={3}><FinalRecipe recipe={recipe} puzzle={puzzle} attempts={progress.attempts} /></Reveal>}
        <Reveal className="grid justify-items-center gap-[.72rem]" order={4}>
          <ResultShareActions puzzle={puzzle} progress={progress} />
          <FoodleButton appearance="cream" onClick={onBack}>
            <ArrowLeft weight="Filled" aria-hidden="true" /> <span>게임판으로 돌아가기</span>
          </FoodleButton>
        </Reveal>
      </div>
    </main>
  );
}
