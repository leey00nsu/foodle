import { useLocale, useTranslations } from "next-intl";
import { displayName } from "@/shared/i18n/display-name";
import { useId } from "react";
import { ChefHat } from "reicon-react/icons/ChefHat";

import { cn } from "@/shared/lib/utils";
import { foodleResultPanelClassName } from "@/shared/ui/foodle-layout";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { ScoreMark } from "@/shared/ui/score-mark";

import type { DailyPuzzle, RecipeAnswer } from "../model/contracts";
import { slotIcon } from "./recipe-slot-icon";

const answerListClassName = "m-0 grid list-none gap-[.17rem] p-0";
const answerRowClassName = "grid items-center gap-2 rounded-[.48rem] bg-[#f8ecd9] px-[.6rem] py-[.38rem] wrap-anywhere text-[clamp(.79rem,2.25vw,.98rem)]/[1.3]";
const answerIngredientRowClassName = "grid-cols-[minmax(0,1fr)_auto] font-[780]";
const ingredientNameClassName = "flex min-w-0 items-center gap-[.35rem]";

type RecipeResultProps = {
  recipe: RecipeAnswer;
  options: Pick<DailyPuzzle, "ingredients" | "slots">;
  matched?: ReadonlyMap<string, string>;
};

const koreanCopy = {
  recipe: "오늘의 요리 레시피",
  distractors: "정답이 아닌 재료",
  answer: "정답",
  correct: "맞힘",
  incorrect: "틀림",
};

export function PublicRecipeResult({ archived, ...props }: RecipeResultProps & { archived?: boolean }) {
  const t = useTranslations("Result");
  const common = useTranslations("Common");
  const archive = useTranslations("Archive");
  const locale = useLocale();
  const copy = {
    recipe: archived ? archive("recipe") : t("recipe"), distractors: t("distractors"), answer: t("answer"),
    correct: common("correct"), incorrect: common("incorrect"),
  };
  return <RecipeResult {...props} locale={locale} copy={copy} />;
}

export function RecipeResult({
  recipe, options: { ingredients, slots }, matched, locale = "ko", copy = koreanCopy,
}: RecipeResultProps & { locale?: string; copy?: typeof koreanCopy }) {
  const recipeTitleId = useId();
  const distractorsTitleId = useId();
  function answerMark(slotId: string, optionId: string) {
    if (!matched) return <ScoreMark correct label={copy.answer} />;
    const correct = matched.get(slotId) === optionId;
    return <ScoreMark correct={correct} label={correct ? copy.correct : copy.incorrect} />;
  }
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
      .map((option) => ({ ...option, id: slot.id + "/" + option.id }))));

  return (
    <section className={foodleResultPanelClassName} aria-labelledby={recipeTitleId}>
      <h2 id={recipeTitleId} className="m-0 mb-[.45rem] flex items-center gap-[.4em] text-[clamp(1rem,2.65vw,1.28rem)] font-[850]">
        <ChefHat className="size-[1.3em] text-[#8e4130]" weight="Filled" aria-hidden="true" /> {copy.recipe}
      </h2>
      {ingredients ? (
        <ul className={answerListClassName}>
          {recipe.slots.map(({ slotId, optionId, optionLabel, optionLabelEn }) => {
            const iconUrl = icons.get(optionId);
            return (
              <li className={cn(answerRowClassName, answerIngredientRowClassName)} key={optionId}>
                <span className={ingredientNameClassName}>
                  {iconUrl && <IngredientSprite className="size-8" url={iconUrl} />}
                  <span>{displayName(locale, optionLabel, optionLabelEn)}</span>
                </span>
                {answerMark(slotId, optionId)}
              </li>
            );
          })}
        </ul>
      ) : (
        <dl className={answerListClassName}>
          {recipe.slots.map(({ slotId, slotLabel, slotLabelEn, optionId, optionLabel, optionLabelEn }) => {
            const Icon = slotIcon(slotLabel);
            return (
              <div className={cn(answerRowClassName, "grid-cols-[minmax(0,.95fr)_minmax(0,1.05fr)]")} key={slotId}>
                <dt className={cn(ingredientNameClassName, "m-0 font-[690] text-[#6e4736]")}>
                  <Icon className="size-[1.15em] flex-none text-[#a45b2c]" weight="Filled" aria-hidden="true" /> <span>{displayName(locale, slotLabel, slotLabelEn)}</span>
                </dt>
                <dd className={cn(ingredientNameClassName, "m-0 justify-between font-[780]")}>
                  <span>{displayName(locale, optionLabel, optionLabelEn)}</span> {answerMark(slotId, optionId)}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {distractors.length > 0 && (
        <section className="mt-[.8rem] border-t border-(--foodle-line) pt-[.6rem]" aria-labelledby={distractorsTitleId}>
          <h3 id={distractorsTitleId} className="m-0 mb-[.35rem] text-[.95rem] font-[760]">{copy.distractors}</h3>
          <ul className={cn(answerListClassName, "grid-cols-2 gap-[.28rem]")} role="list">
            {distractors.map(({ id, label, labelEn }) => {
              const iconUrl = icons.get(id);
              return (
                <li className={cn(answerRowClassName, answerIngredientRowClassName, "bg-[#f9ede5]")} key={id}>
                  <span className={ingredientNameClassName}>
                    {iconUrl && <IngredientSprite className="size-8" url={iconUrl} />}
                    <span>{displayName(locale, label, labelEn)}</span>
                  </span>
                  <ScoreMark correct={false} label={copy.incorrect} />
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </section>
  );
}
