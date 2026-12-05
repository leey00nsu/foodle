import { describe, expect, it } from "vitest";

import { starsForSuccess } from "@/entities/puzzle/model/game-rules";
import { cookInputSchema, normalizeSelections } from "@/server/play/cook-input";
import { toKstDate } from "@/shared/lib/kst-date";
import { scoreSelections } from "@/server/play/scoring";
import { fixtureRecipe } from "../../scripts/seed-data";

const validSelections = fixtureRecipe.slots.map((slot) => ({
  slotId: slot.slotId,
  optionId: slot.optionId,
}));

describe("KST puzzle date", () => {
  it("changes exactly at 15:00 UTC", () => {
    expect(toKstDate(new Date("2026-11-28T14:59:59.999Z"))).toBe("2026-11-28");
    expect(toKstDate(new Date("2026-11-28T15:00:00.000Z"))).toBe("2026-11-29");
  });
});

describe("cook input and scoring", () => {
  it("rejects missing and duplicate slots", () => {
    const base = {
      puzzleId: "11111111-1111-4111-8111-111111111111",
      submissionId: "22222222-2222-4222-8222-222222222222",
    };
    expect(cookInputSchema.safeParse({ ...base, selections: validSelections.slice(0, 4) }).success).toBe(false);
    expect(
      cookInputSchema.safeParse({
        ...base,
        selections: [validSelections[0], validSelections[0], ...validSelections.slice(2)],
      }).success,
    ).toBe(false);
  });

  it("normalizes selection order and scores per slot", () => {
    const normalized = normalizeSelections([...validSelections].reverse());
    expect(normalized.map((selection) => selection.slotId)).toEqual([
      "base",
      "protein",
      "sauce",
      "topping",
      "vegetable",
    ]);
    const results = scoreSelections(
      normalized.map((selection, index) =>
        index === 0 ? { ...selection, optionId: "noodle" } : selection,
      ),
      fixtureRecipe,
    );
    expect(results.filter((result) => result.correct)).toHaveLength(4);
  });

  it("awards 3, 2, and 1 stars by successful attempt", () => {
    expect([1, 2, 3].map(starsForSuccess)).toEqual([3, 2, 1]);
  });
});
