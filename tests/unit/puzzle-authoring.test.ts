import { describe, expect, it, vi } from "vitest";

import { authoringDateSchema, defaultAuthoringDate, parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import { OpenAIRecipeClient, readOpenAIRecipe } from "@/server/authoring/openai-recipe";
import { authoredAnswerPrompt, authoredPayload, completedRecipe } from "../fixtures/authored-puzzle";

describe("authored daily puzzle", () => {
  it("normalizes tags and derives public IDs independently of the answers", () => {
    const input = structuredClone(authoredPayload);
    const firstAnswer = input.slots[0].answerIndex;
    input.slots[0].options[firstAnswer].foodTag = "  steamed  white\t rice  ";
    const parsed = readOpenAIRecipe(completedRecipe(input));

    expect(parsed.generationPrompt).toBe(authoredAnswerPrompt);
    expect(parsed.answerRecipe.slots.map((slot) => slot.optionId)).toEqual(
      input.slots.map((slot) => `option-${slot.answerIndex + 1}`),
    );
    expect(parsed.publicData.slots[0].options[0]).toEqual({ id: "option-1", label: "흰밥" });
    expect(parsed.optionPrompts["slot-1"]["option-1"]).toBe("steamed white rice");
    expect(JSON.stringify(parsed.publicData)).not.toContain("steamed white rice");
  });

  it.each([
    ["four slots", (input) => { input.slots.pop(); }],
    ["four options", (input) => { input.slots[0].options.pop(); }],
    ["six options", (input) => { input.slots[0].options.push(input.slots[0].options[0]); }],
    ["invalid index", (input) => { input.slots[0].answerIndex = 5; }],
    ["empty tag", (input) => { input.slots[0].options[0].foodTag = " "; }],
    ["duplicate labels", (input) => { input.slots[0].options[1].label = input.slots[0].options[0].label; }],
    ["duplicate tags", (input) => { input.slots[0].options[1].foodTag = " STEAMED  WHITE RICE "; }],
    ["duplicate slots", (input) => { input.slots[1].label = input.slots[0].label; }],
    ["photography", (input) => { input.slots[0].options[0].foodTag = "soft daylight"; }],
    ["golden hour", (input) => { input.slots[0].options[0].foodTag = "steamed white rice at golden hour"; }],
    ["soft focus", (input) => { input.slots[0].options[0].foodTag = "steamed white rice in soft focus"; }],
    ["camera tag", (input) => { input.slots[0].options[0].foodTag = "85mm lens"; }],
    ["numeric tag", (input) => { input.slots[0].options[0].foodTag = "85"; }],
    ["separated tags", (input) => { input.slots[0].options[0].foodTag = "rice, beans"; }],
    ["English label", (input) => { input.slots[0].options[0].label = "rice"; }],
    ["bilingual label", (input) => { input.slots[0].options[0].label = "흰밥 (steamed white rice)"; }],
    ["label exposing the menu name", (input) => { input.slots[0].options[0].label = input.menuName; }],
  ] satisfies [string, (input: typeof authoredPayload) => void][])("rejects %s", (_name, change) => {
    const input = structuredClone(authoredPayload);
    change(input);
    expect(parseAuthoredRecipe(input)).toBeUndefined();
    expect(() => readOpenAIRecipe(completedRecipe(input))).toThrow("openai_invalid");
  });

  it("requires one completed output text and rejects refusal and malformed output", () => {
    const response = completedRecipe();
    expect(() => readOpenAIRecipe({ ...response, status: "incomplete" })).toThrow("openai_incomplete");
    expect(() => readOpenAIRecipe({ ...response, output: [] })).toThrow("openai_invalid");
    expect(() => readOpenAIRecipe({ ...response, output: [...response.output, ...response.output] }))
      .toThrow("openai_invalid");
    expect(() => readOpenAIRecipe({
      ...response,
      output: [{ type: "message", content: [{ type: "refusal", refusal: "test refusal" }] }],
    })).toThrow("openai_refused");
    expect(() => readOpenAIRecipe({
      ...response,
      output: [{ type: "message", content: [{ type: "output_text", text: "" }] }],
    })).toThrow("openai_invalid");
  });

  it("retries a dropped transport after HTTP 200 and rejects fully received invalid JSON", async () => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const dropped = new OpenAIRecipeClient(async () => new Response(new ReadableStream({
        start(controller) { controller.error(new Error("connection dropped")); },
      })));
      const malformed = new OpenAIRecipeClient(async () => new Response("{"));
      const signal = new AbortController().signal;
      await expect(dropped.create("gpt-6-luna", "2032-06-11", [], signal))
        .rejects.toMatchObject({ reason: "openai_request", retryable: true });
      await expect(malformed.create("gpt-6-luna", "2032-06-11", [], signal))
        .rejects.toMatchObject({ reason: "openai_invalid", retryable: false });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("computes tomorrow by Korean calendar date and validates explicit dates", () => {
    expect(defaultAuthoringDate(new Date("2027-01-31T14:59:59.999Z"))).toBe("2027-02-01");
    expect(defaultAuthoringDate(new Date("2027-01-31T15:00:00.000Z"))).toBe("2027-02-02");
    expect(authoringDateSchema.safeParse("2027-02-29").success).toBe(false);
    expect(authoringDateSchema.safeParse("2028-02-29").success).toBe(true);
  });
});
