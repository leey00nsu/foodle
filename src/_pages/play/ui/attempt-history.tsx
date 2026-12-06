import { useLocale, useTranslations } from "next-intl";
import { displayName } from "@/shared/i18n/display-name";
import { History } from "reicon-react";

import type { CookResult, DailyPuzzle } from "@/entities/puzzle/model/contracts";
import { cn } from "@/shared/lib/utils";
import { FoodleButton } from "@/shared/ui/foodle-button";

import { PublicDishImage } from "@/shared/ui/dish-image";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { ScoreMark } from "@/shared/ui/score-mark";
import { Reveal } from "./play-motion";

function ingredientResults(puzzle: DailyPuzzle, attempt: CookResult, locale: string, fallback: string) {
  const ingredients = new Map(puzzle.ingredients?.map((ingredient) => [ingredient.id, ingredient]));
  return attempt.slots.map(({ optionId, label, labelEn, correct }) => {
    const ingredient = ingredients.get(optionId);
    return {
      id: optionId,
      label: displayName(locale, label ?? (ingredient && "label" in ingredient ? ingredient.label : fallback),
        labelEn ?? (ingredient && "label" in ingredient ? ingredient.labelEn : undefined)),
      iconUrl: ingredient && "iconUrl" in ingredient ? ingredient.iconUrl : undefined,
      correct,
    };
  });
}

function Marks({ attempt, puzzle }: { attempt: CookResult; puzzle: DailyPuzzle }) {
  const t = useTranslations("Play");
  const locale = useLocale();
  const marks = puzzle.ingredients
    ? ingredientResults(puzzle, attempt, locale, t("ingredient"))
    : puzzle.slots.map(({ id, label, labelEn }) => ({
      id,
      label: displayName(locale, label, labelEn),
      correct: attempt.slots.find(({ slotId }) => slotId === id)?.correct,
    }));

  return (
    <span className="flex flex-wrap gap-[.3rem]">
      {marks.map(({ id, label, correct }) => (
        <ScoreMark key={id} correct={Boolean(correct)} label={t(correct ? "correctName" : "wrongName", { name: label })} />
      ))}
    </span>
  );
}

const feedbackListClassName = "m-0 grid gap-[.21rem]";
const comparedPhotoClassName = "m-0 min-w-0 text-center";
const comparedCaptionClassName = "py-[.24rem] text-xs/[1.2] font-[770]";

function IngredientFeedback({ puzzle, attempt }: { puzzle: DailyPuzzle; attempt: CookResult }) {
  const t = useTranslations("Play");
  const locale = useLocale();
  const common = useTranslations("Common");
  return (
    <ul className={cn(feedbackListClassName, "list-none content-start p-0")} aria-label={t("feedback")}>
      {ingredientResults(puzzle, attempt, locale, t("ingredient")).map(({ id, label, iconUrl, correct }, index) => (
        <li key={id} data-correct={correct} className="flex items-center justify-between gap-[.4rem] rounded-[.38rem] bg-[#fff8ee] px-[.45rem] py-[.31rem] wrap-anywhere text-[.78rem]">
          <Reveal className="flex min-w-0 items-center gap-[.35rem]" order={index}>
            {iconUrl && <IngredientSprite className="size-8" url={iconUrl} />}
            <span>{label}</span>
          </Reveal>
          <ScoreMark correct={correct} label={common(correct ? "correct" : "incorrect")} />
        </li>
      ))}
    </ul>
  );
}

export function AttemptComparison({ attempt, puzzle, order, className }: {
  attempt: CookResult;
  puzzle: DailyPuzzle;
  order?: number;
  className?: string;
}) {
  const t = useTranslations("Play");
  const locale = useLocale();
  const common = useTranslations("Common");
  return (
    <Reveal className={cn("grid grid-cols-[1.15fr_1fr] gap-[.55rem] p-[.42rem] [@media(max-width:520px)]:grid-cols-1", className)} order={order}>
      <div className="grid min-w-0 grid-cols-2 gap-[.45rem]">
        <figure className={comparedPhotoClassName}>
          <PublicDishImage src={puzzle.targetImageUrl} alt={t("target")} />
          <figcaption className={comparedCaptionClassName}>{t("targetShort")}</figcaption>
        </figure>
        <figure className={comparedPhotoClassName}>
          <PublicDishImage src={attempt.imageUrl} alt={t("attemptPhoto", { count: attempt.attemptNumber })} />
          <figcaption className={comparedCaptionClassName}>{t("attemptDish", { count: attempt.attemptNumber })}</figcaption>
        </figure>
      </div>
      {puzzle.ingredients ? <IngredientFeedback puzzle={puzzle} attempt={attempt} /> : (
        <dl className={feedbackListClassName}>
          {puzzle.slots.map((slot) => {
            const result = attempt.slots.find(({ slotId }) => slotId === slot.id);
            if (!result) return null;
            const option = slot.options.find(({ id }) => id === result.optionId);
            return (
              <div className="flex items-center justify-between gap-[.3rem] text-[.72rem]" key={slot.id} data-correct={result.correct}>
                <dt className="m-0">{displayName(locale, slot.label, slot.labelEn)}</dt>
                <dd className="m-0 flex items-center gap-1 text-right">{displayName(locale, option?.label ?? t("ingredient"), option?.labelEn)} <ScoreMark correct={result.correct} label={common(result.correct ? "correct" : "incorrect")} /></dd>
              </div>
            );
          })}
        </dl>
      )}
    </Reveal>
  );
}

export function AttemptHistory({ puzzle, attempts, onCompare }: {
  puzzle: DailyPuzzle;
  attempts: CookResult[];
  onCompare: (attempt: CookResult, trigger: HTMLButtonElement) => void;
}) {
  const t = useTranslations("Play");
  return (
    <section className="grid gap-[.45rem] rounded-[.9rem] border border-[#ebd6c1] bg-[#fff8efa8] p-2" aria-labelledby="foodle-history-title">
      <header className="flex items-center justify-between gap-[.45rem] px-[.28rem] py-[.04rem]">
        <h2 id="foodle-history-title" className="m-0 flex items-center gap-[.3rem] text-[.9rem] font-extrabold"><History className="size-[1.15rem]" weight="Filled" aria-hidden="true" /> {t("attemptHistory")}</h2>
      </header>
      {attempts.length === 0 ? <p className="m-0 rounded-[.57rem] border border-dashed border-(--foodle-line) px-[.7rem] py-[.56rem] text-[.79rem] text-[#795444]">{t("noAttempts")}</p> : (
        <ul className="m-0 grid list-none gap-[.32rem] p-0" aria-label={t("attemptHistory")}>
          {attempts.map((attempt, i) => (
            <li key={attempt.submissionId}>
              <Reveal order={i}>
                <FoodleButton
                  appearance="history"
                  aria-haspopup="dialog"
                  aria-label={t("compareAttempt", { count: attempt.attemptNumber })}
                  aria-describedby={"marks-" + attempt.submissionId}
                  onClick={(event) => onCompare(attempt, event.currentTarget)}
                >
                  <span className="block w-18 flex-none">
                    <PublicDishImage className="rounded-[.4rem]" emptyClassName="text-[0px]" src={attempt.imageUrl} alt="" />
                  </span>
                  <span className="flex-none rounded-[999px] bg-[#65352a] px-[.4rem] py-[.12rem] text-[.7rem] font-extrabold text-[#fff8ed]">{t("attemptNumber", { count: attempt.attemptNumber })}</span>
                  <span id={"marks-" + attempt.submissionId}><Marks attempt={attempt} puzzle={puzzle} /></span>
                </FoodleButton>
              </Reveal>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
