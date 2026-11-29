import { Check, History, X } from "reicon-react";
import { useState } from "react";

import type { CookResult, DailyPuzzle } from "@/entities/puzzle";
import { MotionButton } from "@/shared/ui/motion-button";

import { DishImage } from "@/shared/ui/dish-image";
import { Reveal } from "./play-motion";

function ingredientResults(puzzle: DailyPuzzle, attempt: CookResult) {
  return attempt.slots.map(({ optionId, correct }) => ({
    id: optionId,
    label: puzzle.ingredients?.find(({ id }) => id === optionId)?.label ?? "재료",
    correct,
  }));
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
        <span className="foodle-mark" key={id} data-correct={correct}>
          {correct ? <Check weight="Filled" aria-hidden="true" /> : <X weight="Filled" aria-hidden="true" />}
          <span className="sr-only">{label} {correct ? "맞힘" : "틀림"}</span>
        </span>
      ))}
    </span>
  );
}

export function IngredientFeedback({ puzzle, attempt }: { puzzle: DailyPuzzle; attempt: CookResult }) {
  return (
    <ul className="foodle-feedback foodle-ingredient-feedback" aria-label="선택한 재료 채점">
      {ingredientResults(puzzle, attempt).map(({ id, label, correct }) => (
        <li key={id} data-correct={correct}>
          <span>{label}</span>
          <small>{correct ? "맞힘" : "틀림"}</small>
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
                <dd>{option?.label ?? result.optionId} <small>{result.correct ? "맞힘" : "틀림"}</small></dd>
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
        <h2 id="foodle-history-title"><History weight="Filled" aria-hidden="true" /> 이전 시도 히스토리</h2>
        <span>{puzzle.ingredients ? "맞힌 재료 자동 고정" : "맞힌 태그 자동 고정"}</span>
      </header>
      {attempts.length === 0 ? <p className="foodle-history-empty">요리하면 여기에 시도 기록이 쌓여요.</p> : (
        <ul className="foodle-attempts" aria-label="시도 이력">
          {attempts.map((attempt, i) => (
            <li key={attempt.submissionId}>
              <Reveal order={i}>
                <MotionButton
                  variant="outline"
                  className="foodle-attempt"
                  aria-expanded={viewing === attempt.submissionId}
                  aria-label={attempt.attemptNumber + "회차 요리 비교"}
                  aria-describedby={"marks-" + attempt.submissionId}
                  onClick={() => setViewing(viewing === attempt.submissionId ? null : attempt.submissionId)}
                >
                  <span className="foodle-attempt-image"><DishImage src={attempt.imageUrl} alt="" /></span>
                  <span className="foodle-attempt-number">{attempt.attemptNumber}회차</span>
                  <span id={"marks-" + attempt.submissionId}><Marks attempt={attempt} puzzle={puzzle} /></span>
                </MotionButton>
              </Reveal>
            </li>
          ))}
        </ul>
      )}
      {attempt && <AttemptComparison key={attempt.submissionId} attempt={attempt} puzzle={puzzle} />}
    </section>
  );
}
