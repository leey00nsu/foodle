import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { MAX_STARS } from "@/entities/puzzle/model/game-rules";

type ShareSummary = {
  date: string;
  outcome: "solved" | "finished";
  tries: number;
  stars: string;
};

export function resultShareText(
  puzzle: Pick<DailyPuzzle, "date" | "slots" | "ingredients">,
  progress: PuzzleProgress,
  formatDate: (date: Date) => string,
  summary: (values: ShareSummary) => string,
): string {
  const rows = [...progress.attempts]
    .sort((left, right) => left.attemptNumber - right.attemptNumber)
    .map((attempt) => {
      const results = puzzle.ingredients
        ? attempt.slots
        : puzzle.slots.map(({ id }) => attempt.slots.find(({ slotId }) => slotId === id));
      return results.map((result) => result?.correct ? "🟩" : "🟥").join("");
    });
  const stars = progress.stars ?? 0;
  const heading = summary({
    date: formatDate(new Date(puzzle.date + "T00:00:00Z")),
    outcome: progress.success ? "solved" : "finished",
    tries: progress.attemptsUsed,
    stars: "⭐".repeat(stars) + "☆".repeat(MAX_STARS - stars),
  });
  return [heading, ...rows].join("\n");
}
