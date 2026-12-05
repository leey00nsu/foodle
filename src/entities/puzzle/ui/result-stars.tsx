import { Star } from "reicon-react";
import { MAX_STARS, STAR_VALUES } from "../model/game-rules";
import { cn } from "@/shared/lib/utils";

export function Stars({ count, variant = "default" }: { count: number; variant?: "default" | "leaderboard" }) {
  return (
    <div className={cn(
      "foodle-stars flex w-[min(100%,9.5rem)] items-center text-[#baa398]",
      variant === "leaderboard" ? "justify-center gap-[.07em]" : "gap-[.12rem]",
    )} role="img" aria-label={`별 ${MAX_STARS}개 중 ${count}개`}>
      {STAR_VALUES.map((value) => (
        <Star
          className={cn(
            "data-[earned=true]:text-[#ffc531] data-[earned=true]:drop-shadow-[0_2px_#9d5318]",
            variant === "leaderboard" ? "size-[clamp(.64rem,2.65vw,1rem)]" : "h-auto w-[min(30%,3rem)]",
          )}
          weight="Filled"
          key={value}
          data-earned={value <= count}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
