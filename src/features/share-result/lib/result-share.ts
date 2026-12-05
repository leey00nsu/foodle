import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { MAX_STARS } from "@/entities/puzzle/model/game-rules";

function shareResultSummary(date: string, progress: PuzzleProgress): string {
  const stars = progress.stars ?? 0;
  return date + " · " + (progress.success ? "성공" : "도전 종료")
    + " · " + progress.attemptsUsed + "회 · " + "⭐".repeat(stars) + "☆".repeat(MAX_STARS - stars);
}

export function resultShareText(
  puzzle: Pick<DailyPuzzle, "date" | "slots" | "ingredients">,
  progress: PuzzleProgress,
): string {
  const rows = [...progress.attempts]
    .sort((left, right) => left.attemptNumber - right.attemptNumber)
    .map((attempt) => {
      const results = puzzle.ingredients
        ? attempt.slots
        : puzzle.slots.map(({ id }) => attempt.slots.find(({ slotId }) => slotId === id));
      return results.map((result) => result?.correct ? "🟩" : "🟥").join("");
    });
  return ["🍳 Foodle " + shareResultSummary(puzzle.date, progress), ...rows].join("\n");
}
