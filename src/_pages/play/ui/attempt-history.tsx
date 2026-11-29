import { History } from "reicon-react";
import { useState } from "react";

import type { CookResult, DailyPuzzle } from "@/entities/puzzle";
import { FoodleButton } from "@/shared/ui/foodle-button";

import { DishImage } from "@/shared/ui/dish-image";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { ScoreMark } from "@/shared/ui/score-mark";
import { Reveal } from "./play-motion";

function ingredientResults(puzzle: DailyPuzzle, attempt: CookResult) {
  const ingredients = new Map(puzzle.ingredients?.map((ingredient) => [ingredient.id, ingredient]));
  return attempt.slots.map(({ optionId, label, correct }) => {
    const ingredient = ingredients.get(optionId);
    return {
      id: optionId,
      label: label ?? (ingredient && "label" in ingredient ? ingredient.label : "재료"),
      iconUrl: ingredient && "iconUrl" in ingredient ? ingredient.iconUrl : undefined,
      correct,
    };
  });
}

function Marks({ attempt, puzzle }: { attempt: CookResult; puzzle: DailyPuzzle }) {
  const marks = puzzle.ingredients
    ? ingredientResults(puzzle, attempt)
    : puzzle.slots.map(({ id, label }) => ({
      id,
      label,
      correct: attempt.slots.find(({ slotId }) => slotId === id)?.correct,
    }));

  return (
    <span className="foodle-attempt-marks">
      {marks.map(({ id, label, correct }) => (
        <ScoreMark key={id} correct={Boolean(correct)} label={label + (correct ? " 맞힘" : " 틀림")} />
      ))}
    </span>
  );
}

function IngredientFeedback({ puzzle, attempt }: { puzzle: DailyPuzzle; attempt: CookResult }) {
  return (
    <ul className="foodle-feedback foodle-ingredient-feedback" aria-label="선택한 재료 채점">
      {ingredientResults(puzzle, attempt).map(({ id, label, iconUrl, correct }, index) => (
        <li key={id} data-correct={correct}>
          <Reveal className="foodle-feedback-identity" order={index}>
            {iconUrl && <IngredientSprite url={iconUrl} />}
            <span>{label}</span>
          </Reveal>
          <ScoreMark correct={correct} label={correct ? "맞힘" : "틀림"} />
        </li>
      ))}
    </ul>
  );
}

export function AttemptComparison({ attempt, puzzle, order }: { attempt: CookResult; puzzle: DailyPuzzle; order?: number }) {
  return (
    <Reveal className="foodle-attempt-detail" order={order}>
      <div className="foodle-comparison">
        <figure>
          <DishImage src={puzzle.targetImageUrl} alt="오늘의 목표 요리" />
          <figcaption>목표 요리</figcaption>
        </figure>
        <figure>
          <DishImage src={attempt.imageUrl} alt={attempt.attemptNumber + "번째 시도에서 만든 요리"} />
          <figcaption>{attempt.attemptNumber}번째 요리</figcaption>
        </figure>
      </div>
      {puzzle.ingredients ? <IngredientFeedback puzzle={puzzle} attempt={attempt} /> : (
        <dl className="foodle-feedback">
          {puzzle.slots.map((slot) => {
            const result = attempt.slots.find(({ slotId }) => slotId === slot.id);
            if (!result) return null;
            const option = slot.options.find(({ id }) => id === result.optionId);
            return (
              <div key={slot.id} data-correct={result.correct}>
                <dt>{slot.label}</dt>
                <dd>{option?.label ?? result.optionId} <ScoreMark correct={result.correct} label={result.correct ? "맞힘" : "틀림"} /></dd>
              </div>
            );
          })}
        </dl>
      )}
    </Reveal>
  );
}

export function AttemptHistory({ puzzle, attempts }: { puzzle: DailyPuzzle; attempts: CookResult[] }) {
  const [viewing, setViewing] = useState<string | null>(null);
  const attempt = attempts.find(({ submissionId }) => submissionId === viewing);

  return (
    <section className="foodle-history" aria-labelledby="foodle-history-title">
      <header className="foodle-history-head">
        <h2 id="foodle-history-title"><History weight="Filled" aria-hidden="true" /> 이전 시도</h2>
      </header>
      {attempts.length === 0 ? <p className="foodle-history-empty">요리하면 여기에 시도 기록이 쌓여요.</p> : (
        <ul className="foodle-attempts" aria-label="시도 이력">
          {attempts.map((attempt, i) => (
            <li key={attempt.submissionId}>
              <Reveal order={i}>
                <FoodleButton
                  appearance="history"
                  aria-expanded={viewing === attempt.submissionId}
                  aria-label={attempt.attemptNumber + "회차 요리 비교"}
                  aria-describedby={"marks-" + attempt.submissionId}
                  onClick={() => setViewing(viewing === attempt.submissionId ? null : attempt.submissionId)}
                >
                  <span className="foodle-attempt-image"><DishImage src={attempt.imageUrl} alt="" /></span>
                  <span className="foodle-attempt-number">{attempt.attemptNumber}회차</span>
                  <span id={"marks-" + attempt.submissionId}><Marks attempt={attempt} puzzle={puzzle} /></span>
                </FoodleButton>
              </Reveal>
            </li>
          ))}
        </ul>
      )}
      {attempt && <AttemptComparison key={attempt.submissionId} attempt={attempt} puzzle={puzzle} />}
    </section>
  );
}
