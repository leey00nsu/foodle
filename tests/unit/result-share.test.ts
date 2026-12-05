import { expect, it } from "vitest";

import { fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";
import type { CookResult, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { resultShareText } from "@/features/share-result/lib/result-share";

it("shares the public date, result, stars and slot order, with no recipe or selected options", () => {
  const puzzle = { date: "2026-11-28", slots: fixturePublicData.slots };
  const slots = fixtureRecipe.slots.map(({ slotId, optionId }, index) => ({
    slotId, optionId, correct: index % 2 === 0,
  })).reverse();
  const first: CookResult = {
    puzzleId: "private-puzzle-id", submissionId: "private-submission-id", attemptNumber: 1,
    remainingAttempts: 2, slots, completed: false, success: false, stars: null,
    imageUrl: "https://example.test/private-image.webp",
  };
  const second: CookResult = {
    ...first, attemptNumber: 2, completed: true, success: true, stars: 2, remainingAttempts: 1,
    slots: slots.map((slot) => ({ ...slot, correct: true })), recipe: fixtureRecipe,
  };
  const progress: PuzzleProgress = {
    attempts: [second, first], attemptsUsed: 2, remainingAttempts: 1,
    completed: true, success: true, stars: 2, recipe: fixtureRecipe,
  };
  expect(resultShareText(puzzle, progress)).toBe(
    "🍳 Foodle 2026-11-28 · 성공 · 2회 · ⭐⭐☆\n🟩🟥🟩🟥🟩\n🟩🟩🟩🟩🟩",
  );
  expect(resultShareText(puzzle, {
    ...progress, attempts: [first, first, first], attemptsUsed: 3, remainingAttempts: 0, success: false, stars: 0,
  })).toBe("🍳 Foodle 2026-11-28 · 도전 종료 · 3회 · ☆☆☆\n🟩🟥🟩🟥🟩\n🟩🟥🟩🟥🟩\n🟩🟥🟩🟥🟩");
});

it("shares three marks from each ingredient attempt in scored order", () => {
  const ingredients = Array.from({ length: 12 }, (_, index) => ({
    id: "ingredient-" + index, label: "재료 " + index,
  }));
  const puzzle = { date: "2026-11-29", slots: [], ingredients };
  const attempt = (attemptNumber: number, choices: number[], correct: number[]): CookResult => ({
    puzzleId: "puzzle",
    submissionId: "submission-" + attemptNumber,
    completed: attemptNumber === 3,
    success: false,
    stars: attemptNumber === 3 ? 0 : null,
    attemptNumber,
    remainingAttempts: 3 - attemptNumber,
    slots: choices.map((index) => ({
      slotId: ingredients[index].id,
      optionId: ingredients[index].id,
      correct: correct.includes(index),
    })),
  });

  expect(resultShareText(puzzle, {
    attempts: [attempt(2, [9, 1, 4], [9, 4]), attempt(1, [7, 9, 2], [9]), attempt(3, [4, 9, 8], [4, 9])],
    attemptsUsed: 3, remainingAttempts: 0, completed: true, success: false, stars: 0,
  })).toBe("🍳 Foodle 2026-11-29 · 도전 종료 · 3회 · ☆☆☆\n🟥🟩🟥\n🟩🟥🟩\n🟩🟩🟥");
});
