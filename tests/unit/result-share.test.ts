import { createFormatter, createTranslator } from "next-intl";
import { expect, it } from "vitest";

import { fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";
import type { CookResult, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import en from "@/shared/i18n/messages/en.json";
import ko from "@/shared/i18n/messages/ko.json";
import { resultShareText } from "@/features/share-result/lib/result-share";

function share(puzzle: Parameters<typeof resultShareText>[0], progress: PuzzleProgress, locale = "ko") {
  const format = createFormatter({ locale });
  const t = createTranslator({ locale, messages: locale === "en" ? en : ko, namespace: "Share" });
  return resultShareText(puzzle, progress,
    (date) => format.dateTime(date, { dateStyle: "medium", timeZone: "UTC" }),
    (values) => t("summary", values),
  );
}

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
  expect(share(puzzle, progress)).toBe(
    "🍳 Foodle 2026. 11. 28. · 성공 · 2회 · ⭐⭐☆\n🟩🟥🟩🟥🟩\n🟩🟩🟩🟩🟩",
  );
  expect(share(puzzle, progress, "en")).toBe(
    "🍳 Foodle Nov 28, 2026 · Solved · 2 tries · ⭐⭐☆\n🟩🟥🟩🟥🟩\n🟩🟩🟩🟩🟩",
  );
  expect(share(puzzle, {
    ...progress, attempts: [first, first, first], attemptsUsed: 3, remainingAttempts: 0, success: false, stars: 0,
  })).toBe("🍳 Foodle 2026. 11. 28. · 도전 종료 · 3회 · ☆☆☆\n🟩🟥🟩🟥🟩\n🟩🟥🟩🟥🟩\n🟩🟥🟩🟥🟩");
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

  expect(share(puzzle, {
    attempts: [attempt(2, [9, 1, 4], [9, 4]), attempt(1, [7, 9, 2], [9]), attempt(3, [4, 9, 8], [4, 9])],
    attemptsUsed: 3, remainingAttempts: 0, completed: true, success: false, stars: 0,
  })).toBe("🍳 Foodle 2026. 11. 29. · 도전 종료 · 3회 · ☆☆☆\n🟥🟩🟥\n🟩🟥🟩\n🟩🟩🟥");
});
