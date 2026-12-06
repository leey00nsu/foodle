import { describe, expect, it } from "vitest";

import { fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";
import type { CookResult, DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import {
  applyCookError,
  applyCookResponse,
  chooseIngredients,
  correctSelections,
  dismissAttemptResult,
  isCookResult,
  missedIngredientIds,
  parseDraft,
  restorePlay,
  retryMissingSubmission,
  retryStatus,
  startCook,
} from "@/features/play-puzzle/model/play-state";
import { clearDates, consecutiveClears, msUntilNextKstDay, toKstDate } from "@/shared/lib/kst-date";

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

describe("play draft", () => {
  it("keeps the submission recoverable when a legacy server responds with a 202 pending body", () => {
    const submitting = startCook(puzzle, restorePlay(today, { selections }), submissionId);
    const legacyBody: unknown = JSON.parse(JSON.stringify(pending));
    expect(isCookResult(legacyBody)).toBe(false);
    expect(isCookResult({ ...firstAttempt, slots: undefined })).toBe(false);

    const uncertain = applyCookError(submitting, { kind: "uncertain", messageKey: "uncertain" });
    expect(uncertain.progress.attemptsUsed).toBe(0);
    expect(uncertain.recovery).toEqual({ submissionId, selections });

    const retry = retryStatus(uncertain);
    expect(retry.request?.method).toBe("GET");
    expect(retry.recovery).toBe(uncertain.recovery);
    expect(isCookResult(firstAttempt)).toBe(true);
    expect(applyCookResponse(puzzle, retry, firstAttempt).progress.attemptsUsed).toBe(1);
  });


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
});

describe("flat ingredient play", () => {
  const ingredients = Array.from({ length: 12 }, (_, index) => ({
    id: "pick-" + index, label: "재료 " + (index + 1),
  }));
  const currentPuzzle = { ...puzzle, slots: [], ingredients };
  const currentToday = { ...today, puzzle: currentPuzzle };
  const choices = (...indices: number[]) => indices.map((index) => {
    const { id } = ingredients[index];
    return { slotId: id, optionId: id };
  });
  const ids = (...indices: number[]) => choices(...indices).map(({ optionId }) => optionId);
  const first: CookResult = {
    ...firstAttempt,
    slots: choices(0, 1, 2).map((selection, index) => ({ ...selection, correct: index === 1 })),
  };

  it("caps the flat group at three and submits exactly three distinct paired public IDs", () => {
    const empty = restorePlay(currentToday, { selections: [] });
    const triple = chooseIngredients(currentPuzzle, empty, ids(0, 3, 10));
    expect(triple.selections).toEqual(choices(0, 3, 10));
    expect(chooseIngredients(currentPuzzle, triple, ids(0, 3, 5, 10))).toBe(triple);
    const reduced = chooseIngredients(currentPuzzle, triple, ids(0, 10));
    expect(reduced.selections).toEqual(choices(0, 10));
    expect(startCook(currentPuzzle, reduced, submissionId)).toBe(reduced);
    expect(startCook(currentPuzzle, triple, submissionId).recovery?.selections).toEqual(choices(0, 3, 10));

    for (const invalid of [
      choices(0, 0, 3),
      [...choices(0, 3), { slotId: ingredients[7].id, optionId: ingredients[8].id }],
      [...choices(0, 3), { slotId: "retired", optionId: "retired" }],
    ]) {
      const draft = { ...empty, selections: invalid };
      expect(startCook(currentPuzzle, draft, submissionId)).toBe(draft);
    }
  });

  it("restores and resends the original request, then keeps only accumulated correct selections", () => {
    const before = restorePlay(currentToday, { selections: choices(0, 1, 2) });
    const submitting = startCook(currentPuzzle, before, submissionId);
    const restored = restorePlay(currentToday, parseDraft(currentPuzzle, submitting));
    expect(restored.request?.method).toBe("GET");
    expect(retryMissingSubmission(restored)?.recovery).toEqual(submitting.recovery);

    const invalidDraft = parseDraft(currentPuzzle, {
      ...submitting,
      recovery: { submissionId, selections: choices(0, 1, 2, 2) },
    });
    expect(invalidDraft.recovery).toEqual({ submissionId, selections: undefined });
    expect(retryMissingSubmission(restorePlay(currentToday, invalidDraft))).toBeUndefined();

    const scored = applyCookResponse(currentPuzzle, restored, first);
    expect(scored.selections).toEqual(choices(1));
    expect(scored.attemptResultId).toBe(submissionId);
    const pendingWithoutDraft = restorePlay(
      { ...currentToday, progress: { ...progress, pending } },
      { selections: [] },
    );
    expect(applyCookResponse(currentPuzzle, pendingWithoutDraft, first).selections).toEqual(choices(1));
    expect(chooseIngredients(currentPuzzle, scored, ids(1, 3, 4))).toBe(scored);
    expect(restorePlay(
      { ...currentToday, progress: scored.progress },
      { selections: choices(0, 2, 3), recovery: submitting.recovery },
    )).toMatchObject({ selections: choices(1, 3), recovery: undefined });

    const next = chooseIngredients(currentPuzzle, dismissAttemptResult(scored), ids(0, 3, 4));
    expect(next.selections).toEqual(choices(1, 3, 4));
    for (const invalid of [choices(1, 2, 3), choices(3, 4, 5)]) {
      const tampered = { ...next, selections: invalid };
      expect(startCook(currentPuzzle, tampered, earlierId)).toBe(tampered);
    }
    const remaining = startCook(currentPuzzle, next, earlierId);
    expect(remaining.recovery?.selections).toEqual(choices(1, 3, 4));
    const second = applyCookResponse(currentPuzzle, remaining, {
      ...first,
      submissionId: earlierId,
      attemptNumber: 2,
      remainingAttempts: 1,
      slots: choices(1, 3, 4).map((selection, index) => ({ ...selection, correct: index !== 1 })),
    });
    expect(second.selections).toEqual(choices(1, 4));
    expect(missedIngredientIds(second.progress)).toEqual(new Set(ids(0, 2, 3)));

    const finalId = "70a34df8-ebeb-4e70-bccb-49ab7a556e0d";
    const draft = chooseIngredients(currentPuzzle, dismissAttemptResult(second), ids(1, 4, 8));
    const final = applyCookResponse(currentPuzzle, startCook(currentPuzzle, draft, finalId), {
      ...first,
      submissionId: finalId,
      attemptNumber: 3,
      remainingAttempts: 0,
      completed: true,
      stars: 0,
      slots: choices(1, 4, 8).map((selection, index) => ({ ...selection, correct: index !== 2 })),
    });
    expect(final.progress).toMatchObject({ attemptsUsed: 3, remainingAttempts: 0, completed: true });
    expect(final.selections).toEqual(choices(1, 4));
    expect(startCook(currentPuzzle, final, submissionId)).toBe(final);
  });
});

describe.each([
  { format: "3×4", slotCount: 3, optionCount: 4 },
  { format: "5×5", slotCount: 5, optionCount: 5 },
])("cook recovery for a $format puzzle", ({ slotCount, optionCount }) => {
  const currentPuzzle = {
    ...puzzle,
    slots: puzzle.slots.slice(0, slotCount).map((slot) => ({
      ...slot,
      options: slot.options.slice(0, optionCount),
    })),
  };
  const currentToday = { ...today, puzzle: currentPuzzle };
  const choices = selections.slice(0, slotCount);
  const currentDraft = { selections: choices };
  const attempt = { ...firstAttempt, slots: firstAttempt.slots.slice(0, slotCount) };
  const recipe = { ...fixtureRecipe, slots: fixtureRecipe.slots.slice(0, slotCount) };

  it("keeps a valid ID for lookup even when its original options can no longer be posted", () => {
    const parsed = parseDraft(currentPuzzle, {
      selections: [],
      recovery: {
        submissionId,
        selections: [...choices.slice(1), { slotId: choices[0].slotId, optionId: "retired" }],
      },
    });
    const state = restorePlay(currentToday, parsed);
    expect(state.request?.method).toBe("GET");
    expect(state.recovery?.submissionId).toBe(submissionId);
    expect(retryMissingSubmission(state)).toBeUndefined();
  });

  it("requires one valid choice from each puzzle slot", () => {
    const base = restorePlay(currentToday, currentDraft);
    const incomplete = { ...base, selections: choices.slice(1) };
    const duplicated = { ...base, selections: [choices[1], ...choices.slice(1)] };
    const wrongSlot = {
      ...base,
      selections: [{ ...choices[0], optionId: choices[1].optionId }, ...choices.slice(1)],
    };
    const extra = { ...base, selections: [choices[0], ...choices] };
    for (const state of [incomplete, duplicated, wrongSlot, extra]) {
      expect(startCook(currentPuzzle, state, submissionId)).toBe(state);
    }
  });

  it("looks up a lost response on reload and only resends the original ID and choices", () => {
    const base = restorePlay(currentToday, currentDraft);
    const submitting = startCook(currentPuzzle, base, submissionId);
    expect(startCook(currentPuzzle, submitting, earlierId)).toBe(submitting);
    expect(submitting.request?.method).toBe("POST");

    const restored = restorePlay(currentToday, parseDraft(currentPuzzle, submitting));
    expect(restored.request?.method).toBe("GET");
    const replay = retryMissingSubmission(restored);
    expect(replay?.request?.method).toBe("POST");
    expect(replay?.recovery).toEqual({ submissionId, selections: choices });
    expect(retryStatus({ ...restored, request: undefined }).recovery?.submissionId).toBe(submissionId);

    expect(replay?.progress.remainingAttempts).toBe(3);
    expect(replay?.attemptResultId).toBeUndefined();
    const scored = applyCookResponse(currentPuzzle, replay!, attempt);
    expect(scored.progress.remainingAttempts).toBe(2);
    expect(scored.recovery).toBeUndefined();
    expect(scored.attemptResultId).toBe(submissionId);
    expect(restorePlay({ ...currentToday, progress: scored.progress }, restored)).toMatchObject({
      request: undefined,
      progress: scored.progress,
    });
    expect(restorePlay({ ...currentToday, progress: scored.progress }, restored).attemptResultId).toBeUndefined();
  });

  it("shows intermediate results once and closes play after three attempts", () => {
    const submitting = startCook(currentPuzzle, restorePlay(currentToday, currentDraft), submissionId);
    const scored = applyCookResponse(currentPuzzle, submitting, attempt);
    expect(scored.attemptResultId).toBe(submissionId);
    expect(scored.progress.attempts).toEqual([attempt]);
    expect(startCook(currentPuzzle, scored, earlierId)).toBe(scored);

    const dismissed = dismissAttemptResult(scored);
    expect(dismissed.attemptResultId).toBeUndefined();
    expect(dismissed.progress).toBe(scored.progress);
    expect(applyCookResponse(currentPuzzle, dismissed, attempt)).toBe(dismissed);

    const next = startCook(currentPuzzle, dismissed, earlierId);
    expect(next.recovery?.submissionId).toBe(earlierId);
    expect(next.attemptResultId).toBeUndefined();
    expect(applyCookResponse(currentPuzzle, next, attempt)).toBe(next);
    const second = { ...attempt, submissionId: earlierId, attemptNumber: 2, remainingAttempts: 1 };
    const secondResult = applyCookResponse(currentPuzzle, next, second);
    expect(secondResult.attemptResultId).toBe(earlierId);

    const finalId = "70a34df8-ebeb-4e70-bccb-49ab7a556e0d";
    const last = startCook(currentPuzzle, dismissAttemptResult(secondResult), finalId);
    const ended = applyCookResponse(currentPuzzle, last, {
      ...attempt, submissionId: finalId, attemptNumber: 3, remainingAttempts: 0, completed: true, recipe,
    });
    expect(ended.progress).toMatchObject({ attemptsUsed: 3, remainingAttempts: 0, completed: true });
    expect(ended.attemptResultId).toBeUndefined();
    expect(startCook(currentPuzzle, ended, submissionId)).toBe(ended);
  });

  it("keeps result feedback closed after a request error", () => {
    const waiting = restorePlay({ ...currentToday, progress: { ...progress, pending } }, currentDraft);
    const uncertain = applyCookError(waiting, { kind: "uncertain", messageKey: "uncertain" });
    expect(uncertain.attemptResultId).toBeUndefined();
    expect(uncertain.recovery).toBe(waiting.recovery);
    expect(applyCookResponse(currentPuzzle, uncertain, attempt)).toBe(uncertain);
    expect(applyCookResponse(currentPuzzle, retryStatus(uncertain), attempt).attemptResultId).toBe(submissionId);

    const failed = applyCookError(waiting, { kind: "image-unavailable", messageKey: "imageUnavailable", retryWithSelections: true });
    expect(failed.attemptResultId).toBeUndefined();
    expect(failed.recovery).toBeUndefined();
    expect(failed.progress.pending).toBeUndefined();
    expect(failed.progress.remainingAttempts).toBe(3);
    expect(applyCookResponse(currentPuzzle, failed, attempt)).toBe(failed);
  });

  it("prioritizes server pending and ignores responses for a different day or submission", () => {
    const restored = restorePlay(
      { ...currentToday, progress: { ...progress, pending } },
      { ...currentDraft, recovery: { submissionId: earlierId, selections: choices } },
    );
    expect(restored.recovery).toEqual({ submissionId });
    expect(applyCookResponse(currentPuzzle, restored, { ...attempt, submissionId: earlierId })).toBe(restored);
    expect(applyCookResponse(currentPuzzle, restored, { ...attempt, puzzleId: "yesterday" })).toBe(restored);
    expect(applyCookResponse(currentPuzzle, restored, { ...attempt, attemptNumber: 0 })).toBe(restored);
  });

  it("restores submitted choices from the score when no local draft exists", () => {
    const restored = restorePlay({ ...currentToday, progress: { ...progress, pending } }, { selections: [] });
    expect(restored.selections).toEqual([]);
    const scored = applyCookResponse(currentPuzzle, restored, attempt);
    expect(scored.attemptResultId).toBe(submissionId);
    expect(scored.selections).toEqual(choices);
    expect(startCook(currentPuzzle, dismissAttemptResult(scored), earlierId).recovery?.selections).toEqual(choices);

    const changedDraft = { selections: [{ slotId: "protein", optionId: "chicken" }] };
    const reloaded = restorePlay({ ...currentToday, progress: scored.progress }, changedDraft);
    expect(reloaded.selections).toEqual(
      attempt.slots.filter(({ correct }) => correct).map(({ slotId, optionId }) => ({ slotId, optionId })),
    );
  });

  it("discards any in-progress recipe and exposes the server recipe after a terminal result", () => {
    const state = startCook(currentPuzzle, restorePlay(currentToday, currentDraft), submissionId);
    expect(applyCookResponse(currentPuzzle, state, { ...attempt, recipe }).progress.recipe).toBeUndefined();
    const ended = applyCookResponse(currentPuzzle, state, {
      ...attempt, completed: true, success: true, stars: 3, recipe,
    });
    expect(ended.progress).toMatchObject({ completed: true, success: true, stars: 3, recipe });
    expect(ended.attemptResultId).toBeUndefined();
    expect(restorePlay({ ...currentToday, progress: ended.progress }, state).request).toBeUndefined();
    expect(startCook(currentPuzzle, ended, earlierId)).toBe(ended);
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
