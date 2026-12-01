import { Check, X } from "reicon-react";
import { cn } from "../lib/utils";

export function ScoreMark({ correct, label, size = "default", className }: {
  correct: boolean;
  label?: string;
  size?: "default" | "small";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "foodle-mark inline-grid flex-none place-items-center rounded-[50%] border-[#fff1e8] bg-[#c53540] text-white data-[correct=true]:border-[#e7f2dc] data-[correct=true]:bg-[#3f8b3b]",
        size === "small" ? "size-[.95rem] border [&>svg]:size-[.6rem]" : "size-[1.35rem] border-2 [&[data-correct]>svg]:size-[.83rem]",
        className,
      )}
      data-correct={correct}
      aria-hidden={label === undefined || undefined}
    >
      {correct ? <Check weight="Filled" aria-hidden="true" /> : <X weight="Filled" aria-hidden="true" />}
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
