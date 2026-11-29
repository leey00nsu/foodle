import { Check, X } from "reicon-react";

export function ScoreMark({ correct, label }: { correct: boolean; label?: string }) {
  return (
    <span className="foodle-mark" data-correct={correct} aria-hidden={label === undefined || undefined}>
      {correct ? <Check weight="Filled" aria-hidden="true" /> : <X weight="Filled" aria-hidden="true" />}
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
