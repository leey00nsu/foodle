import { describe, expect, it } from "vitest";

import { fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";
import type { CookResult, DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { msUntilNextKstDay, toKstDate } from "@/shared/lib/kst-date";
import {
  applyCookResponse,
  clearDates,
  consecutiveClears,
  correctSelections,
  parseDraft,
  restorePlay,
  retryMissingSubmission,
  retryStatus,
  startCook,
} from "@/features/play-puzzle/model/play-state";

const puzzle: DailyPuzzle = {
  id: "5a4a98cf-8fdc-4ad7-8178-26168f193eb7",
  date: "2026-11-28",
  targetImageUrl: "/fixture-target.svg",
  slots: fixturePublicData.slots,
};
const submissionId = "48b75ce9-7b78-45a5-a2f1-bdbc8c2daa83";
const earlierId = "daf2f89f-777b-433d-a545-0395c38b38b9";
const progress: PuzzleProgress = {
  attemptsUsed: 0,
  remainingAttempts: 3,
  completed: false,
  success: false,
  stars: null,
  attempts: [],
};
const selections = [
  { slotId: "base", optionId: "noodle" },
  { slotId: "protein", optionId: "beef" },
  { slotId: "vegetable", optionId: "carrot" },
  { slotId: "sauce", optionId: "soy-sauce" },
  { slotId: "topping", optionId: "egg" },
];
const firstAttempt: CookResult = {
  puzzleId: puzzle.id,
  submissionId,
  attemptNumber: 1,
  slots: selections.map((choice) => ({
    ...choice,
    correct: choice.optionId === "beef" || choice.optionId === "egg",
  })),
  remainingAttempts: 2,
  completed: false,
  success: false,
  stars: null,
};
const pending = { status: "pending" as const, puzzleId: puzzle.id, submissionId };
const today = { status: "available" as const, puzzle, progress };
const draft = { selections };

describe("play draft", () => {
  it("leaves a slot unlocked when its formerly correct candidate has been retired", () => {
    const revisedPuzzle = {
      ...puzzle,
      slots: puzzle.slots.map((slot) => ({
        ...slot,
        options: slot.options.filter(({ id }) => id !== "beef"),
      })),
    };
    const revisedProgress = {
      ...progress, attempts: [firstAttempt], attemptsUsed: 1, remainingAttempts: 2,
    };
    const replacement = { slotId: "protein", optionId: "chicken" };
    expect(correctSelections(revisedPuzzle, revisedProgress)).toEqual([
      { slotId: "topping", optionId: "egg" },
    ]);
    expect(restorePlay(
      { ...today, puzzle: revisedPuzzle, progress: revisedProgress },
      { selections: [replacement] },
    ).selections).toContainEqual(replacement);
  });

  it("drops retired and cross-slot tags, ignores broken entries and prefers locked server choices", () => {
    const restored = parseDraft(puzzle, {
      selections: [
        null,
        { slotId: "base", optionId: "retired" },
        { slotId: "base", optionId: "noodle" },
        { slotId: "base", optionId: "rice" },
        { slotId: "protein", optionId: "chicken" },
        { slotId: "vegetable", optionId: "egg" },
        { slotId: "unknown", optionId: "egg" },
      ],
      recovery: { submissionId: "not-a-uuid", selections },
    });
    expect(restored).toEqual({
      selections: [
        { slotId: "base", optionId: "noodle" },
        { slotId: "protein", optionId: "chicken" },
      ],
    });
    expect(restorePlay({
      ...today,
      progress: { ...progress, attempts: [firstAttempt], attemptsUsed: 1, remainingAttempts: 2 },
    }, restored).selections).toEqual([
      { slotId: "base", optionId: "noodle" },
      { slotId: "protein", optionId: "beef" },
      { slotId: "topping", optionId: "egg" },
    ]);
    expect(parseDraft(puzzle, "bad storage")).toEqual({ selections: [] });
  });

  it("keeps a valid ID for lookup even when its original options can no longer be posted", () => {
    const parsed = parseDraft(puzzle, {
      selections: [],
      recovery: { submissionId, selections: [...selections.slice(0, 4), { slotId: "topping", optionId: "retired" }] },
    });
    const state = restorePlay(today, parsed);
    expect(state.request?.method).toBe("GET");
    expect(state.recovery?.submissionId).toBe(submissionId);
    expect(retryMissingSubmission(state)).toBeUndefined();
  });
});

describe("cook recovery", () => {
  it("looks up a lost response on reload and only resends the original ID and choices", () => {
    const base = restorePlay(today, draft);
    const submitting = startCook(base, submissionId);
    expect(startCook({ ...base, selections: selections.slice(0, 4) }, submissionId).request).toBeUndefined();
    expect(startCook(submitting, earlierId)).toBe(submitting);
    expect(submitting.request?.method).toBe("POST");

    const restored = restorePlay(today, parseDraft(puzzle, submitting));
    expect(restored.request?.method).toBe("GET");
    const replay = retryMissingSubmission(restored);
    expect(replay?.request?.method).toBe("POST");
    expect(replay?.recovery).toEqual({ submissionId, selections });
    expect(retryStatus({ ...restored, request: undefined }).recovery?.submissionId).toBe(submissionId);

    const waiting = applyCookResponse(puzzle, replay!, pending);
    expect(waiting.request).toEqual({ method: "GET", delay: 2000 });
    expect(waiting.progress.remainingAttempts).toBe(3);
    const scored = applyCookResponse(puzzle, waiting, firstAttempt);
    expect(scored.progress.remainingAttempts).toBe(2);
    expect(scored.recovery).toBeUndefined();
    expect(restorePlay({ ...today, progress: scored.progress }, restored).request).toBeUndefined();
  });

  it("prioritizes server pending and ignores responses for a different day or submission", () => {
    const restored = restorePlay(
      { ...today, progress: { ...progress, pending } },
      { ...draft, recovery: { submissionId: earlierId, selections } },
    );
    expect(restored.recovery).toEqual({ submissionId });
    expect(applyCookResponse(puzzle, restored, { ...pending, submissionId: earlierId })).toBe(restored);
    expect(applyCookResponse(puzzle, restored, { ...pending, puzzleId: "yesterday" })).toBe(restored);
    expect(applyCookResponse(puzzle, restored, { ...firstAttempt, attemptNumber: 0 })).toBe(restored);
  });

  it("discards any in-progress recipe and exposes the server recipe after a terminal result", () => {
    const state = startCook(restorePlay(today, draft), submissionId);
    expect(applyCookResponse(puzzle, state, { ...firstAttempt, recipe: fixtureRecipe }).progress.recipe).toBeUndefined();
    const ended = applyCookResponse(puzzle, state, {
      ...firstAttempt, completed: true, success: true, stars: 3, recipe: fixtureRecipe,
    });
    expect(ended.progress).toMatchObject({ completed: true, success: true, stars: 3, recipe: fixtureRecipe });
    expect(restorePlay({ ...today, progress: ended.progress }, state).request).toBeUndefined();
  });
});

describe("KST play dates", () => {
  it("crosses KST midnight and counts consecutive clears once per valid calendar date", () => {
    const now = new Date("2026-11-28T14:59:59.900Z");
    const before = toKstDate(now);
    const after = toKstDate(new Date("2026-11-28T15:00:00.000Z"));
    expect(before).toBe("2026-11-28");
    expect(after).toBe("2026-11-29");
    expect(msUntilNextKstDay(before, now)).toBe(100);

    const clears = clearDates(["2026-11-28", "2026-11-27", "2026-11-28", "2026-11-25", "2026-02-30", null]);
    expect(clears).toEqual(["2026-11-25", "2026-11-27", "2026-11-28"]);
    expect(consecutiveClears(clears, before)).toBe(2);
    expect(consecutiveClears(clears, after)).toBe(2);
    expect(consecutiveClears(clears, "2026-11-30")).toBe(0);
  });
});
