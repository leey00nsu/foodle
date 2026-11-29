import type { DailyPuzzle, PuzzleProgress, ShareImageRole } from "@/entities/puzzle";

export function shareImagePath(puzzleId: string, role: ShareImageRole): string {
  return "/api/share-image?" + new URLSearchParams({ puzzleId, role });
}

export function shareResultSummary(date: string, progress: PuzzleProgress): string {
  const stars = progress.stars ?? 0;
  return date + " · " + (progress.success ? "성공" : "도전 종료")
    + " · " + progress.attemptsUsed + "회 · " + "⭐".repeat(stars) + "☆".repeat(3 - stars);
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
