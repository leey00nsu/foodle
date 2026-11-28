import { Check, Utensils, X } from "lucide-react";
import { useState } from "react";

import type { CookResult, DailyPuzzle } from "@/entities/puzzle";
import { Button } from "@/shared/ui/button";

import { DishImage } from "./dish-image";

export function AttemptHistory({ puzzle, attempts }: { puzzle: DailyPuzzle; attempts: CookResult[] }) {
  const [viewing, setViewing] = useState<string>();
  const attempt = attempts.find(({ submissionId }) => submissionId === viewing) ?? attempts.at(-1);

  return (
    <section className="foodle-history" aria-labelledby="foodle-history-title">
      <div className="foodle-section-head">
        <h2 id="foodle-history-title">나의 요리</h2>
        {attempt && (
          <div className="foodle-attempts" role="group" aria-label="시도 이력">
            {attempts.map(({ submissionId, attemptNumber }) => (
              <Button
                key={submissionId}
                variant="outline"
                size="sm"
                aria-pressed={attempt.submissionId === submissionId}
                onClick={() => setViewing(submissionId)}
              >
                {attemptNumber}회차
              </Button>
            ))}
          </div>
        )}
      </div>
      {!attempt ? (
        <div className="foodle-history-empty">
          <Utensils size={17} aria-hidden="true" />
          <p>시도하면 이곳에서 내 요리와 목표를 비교할 수 있어요.</p>
        </div>
      ) : (
        <>
          <div className="foodle-comparison">
            <figure>
              <DishImage src={puzzle.targetImageUrl} alt="오늘의 목표 요리" />
              <figcaption>목표 요리</figcaption>
            </figure>
            <figure>
              <DishImage key={attempt.imageUrl} src={attempt.imageUrl} alt={attempt.attemptNumber + "번째 시도에서 만든 요리"} />
              <figcaption>{attempt.attemptNumber}번째 요리</figcaption>
            </figure>
          </div>
          <dl className="foodle-feedback">
            {puzzle.slots.map((slot) => {
              const result = attempt.slots.find(({ slotId }) => slotId === slot.id);
              if (!result) return null;
              const option = slot.options.find(({ id }) => id === result.optionId);
              return (
                <div key={slot.id} data-correct={result.correct}>
                  <dt>{slot.label}</dt>
                  <dd>
                    <span>{option?.label ?? result.optionId}</span>
                    <small>{result.correct ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}{result.correct ? "맞힘" : "틀림"}</small>
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      )}
    </section>
  );
}
