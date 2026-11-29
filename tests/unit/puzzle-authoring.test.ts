import { describe, expect, it, vi } from "vitest";

import { authoringDateSchema, defaultAuthoringDate, parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import { OpenAIRecipeClient, readOpenAIRecipe } from "@/server/authoring/openai-recipe";
import { groundedRecipeSources } from "@/server/authoring/recipe-sources";
import { baseImagePrompt, composeFoodTagPrompt, normalizeFoodTag } from "@/server/generation/food-tag-prompt";
import { authoredAnswerPrompt, authoredPayload, authoredSource, completedRecipe } from "../fixtures/authored-puzzle";

describe("authored daily puzzle", () => {
  it("normalizes tags and derives public IDs independently of the answers", () => {
    const input = structuredClone(authoredPayload);
    const firstAnswer = input.slots[0].answerIndex;
    input.slots[0].options[firstAnswer].foodTag = "  steamed  white\t rice  ";
    const parsed = parseAuthoredRecipe(input)!;

    expect(parsed.generationPrompt).toBe(authoredAnswerPrompt);
    expect(parsed.answerRecipe.slots.map((slot) => slot.optionId)).toEqual(
      input.slots.map((slot) => `option-${slot.answerIndex + 1}`),
    );
    expect(parsed.publicData.slots[0].options[0]).toEqual({ id: "option-1", label: "흰밥" });
    expect(parsed.optionPrompts["slot-1"]["option-1"]).toBe("steamed white rice");
    expect(JSON.stringify(parsed.publicData)).not.toContain("steamed white rice");
  });

  it("sends the food-specific authoring and review instructions with the strict 5×5 response schema", async () => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const request = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Response.json(completedRecipe()));
      const client = new OpenAIRecipeClient(request);
      const recipe = await client.create("gpt-6-luna", "2032-06-11", authoredSource, new AbortController().signal);

      expect(request).toHaveBeenCalledOnce();
      const [url, init] = request.mock.calls[0];
      expect(url).toBe("https://api.openai.com/v1/responses");
      const body = JSON.parse(String(init?.body));
      expect(JSON.parse(body.input)).toEqual({
        puzzleDate: "2032-06-11",
        recipe: { menuName: authoredSource.menuName, slots: authoredSource.slots },
      });
      expect(body.text.format).toMatchObject({
        type: "json_schema",
        strict: true,
        schema: {
          required: ["menuName", "slots"],
          properties: {
            slots: {
              minItems: 5,
              maxItems: 5,
              items: {
                required: ["label", "options", "answerIndex"],
                properties: {
                  options: {
                    minItems: 5,
                    maxItems: 5,
                    items: { required: ["label", "foodTag"] },
                  },
                  answerIndex: { type: "integer", minimum: 0, maximum: 4 },
                },
              },
            },
          },
        },
      });
      for (const rule of [
        "food-specific slot roles exactly, preserving their order", "one correct choice and four plausible distractors",
        "copy its fixed answer label and foodTag exactly",
        "same visible role", "fusilli spirals", "clue the player can point to in the target photo",
        "short English food phrase", "black squid-ink bun", "toasted almond flakes",
        "smoky aroma", "premium quality", "soft daylight", "wooden tabletop", "white ceramic bowl",
        "just its own slot", "keep the other four choices fixed", "same model, seed, and output settings",
        "revise the distractors in that slot", "independent blind reviewer",
        "only the target photo and public Korean slot labels and choices",
        "Keep the answer key, menu name, English tags, and prompt hidden", "at most three guesses",
      ]) {
        expect(body.instructions).toContain(rule);
      }
      expect(recipe.generationPrompt).toBe(authoredAnswerPrompt);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("uses the shared slot-ordered food prompt when one choice changes", () => {
    const basePromptEn = baseImagePrompt("white ceramic bowl");
    const recipe = readOpenAIRecipe(completedRecipe(), { ...authoredSource, basePromptEn });
    const { generationPrompt, publicData, answerRecipe, optionPrompts } = recipe;
    const choices = answerRecipe.slots.map(({ slotId, optionId }) => ({
      slotId,
      optionId: slotId === "slot-4" ? "option-4" : optionId,
    }));

    expect(recipe.basePromptEn).toBe(basePromptEn);
    expect(generationPrompt).toBe(`${authoredAnswerPrompt}, ${basePromptEn}`);
    expect(composeFoodTagPrompt(publicData.slots, choices.reverse(), optionPrompts, basePromptEn))
      .toBe(`steamed white rice, sliced beef, blanched spinach, dark soy sauce, a fried egg, ${basePromptEn}`);
    expect(composeFoodTagPrompt(publicData.slots, choices, optionPrompts, null))
      .toBe("steamed white rice, sliced beef, blanched spinach, dark soy sauce, a fried egg");
  });

  it("gives all 37 catalog recipes valid fixed context and keeps their original answer tags", () => {
    expect(groundedRecipeSources).toHaveLength(37);
    for (const source of groundedRecipeSources) {
      const slots = source.slots.map((_, index) => ({ id: String(index) }));
      const choices = slots.map(({ id }) => ({ slotId: id, optionId: "answer" }));
      const tags = Object.fromEntries(source.slots.map(({ answer }, index) => [index, { answer: answer.foodTag }]));
      expect(source.basePromptEn, source.id).toMatch(/, even neutral lighting$/);
      expect(composeFoodTagPrompt(slots, choices, tags, source.basePromptEn), source.id)
        .toBe([...source.slots.map(({ answer }) => answer.foodTag), source.basePromptEn].join(", "));
    }
  });

  it.each(["", "wooden tabletop, even neutral lighting", "white ceramic bowl, cinematic lighting",
    "white ceramic bowl, even neutral lighting, red pepper"])("rejects an invalid base prompt %j", (basePromptEn) => {
    const { publicData, answerRecipe, optionPrompts } = parseAuthoredRecipe(authoredPayload)!;
    expect(composeFoodTagPrompt(publicData.slots, answerRecipe.slots, optionPrompts, basePromptEn)).toBeUndefined();
    expect(parseAuthoredRecipe(authoredPayload, { ...authoredSource, basePromptEn })).toBeUndefined();
  });

  it.each(["black earthenware pot", "shallow metal pot", "brass bowl", "earthenware pot", "warm studio lights"])(
    "rejects %s as a contextual option while preserving its legacy validation",
    (foodTag) => {
      const basePromptEn = baseImagePrompt("white ceramic bowl");
      const input = structuredClone(authoredPayload);
      const slot = input.slots[0];
      const distractorIndex = (slot.answerIndex + 1) % slot.options.length;
      slot.options[distractorIndex].foodTag = foodTag;
      expect(normalizeFoodTag(foodTag)).toBe(foodTag);
      const legacy = readOpenAIRecipe(completedRecipe(input), authoredSource);
      expect(() => readOpenAIRecipe(completedRecipe(input), { ...authoredSource, basePromptEn }))
        .toThrow("openai_invalid");
      const choices = legacy.answerRecipe.slots.map(({ slotId, optionId }) => ({
        slotId,
        optionId: slotId === "slot-1" ? `option-${distractorIndex + 1}` : optionId,
      }));
      expect(composeFoodTagPrompt(legacy.publicData.slots, choices, legacy.optionPrompts)).toContain(foodTag);
      expect(composeFoodTagPrompt(legacy.publicData.slots, choices, legacy.optionPrompts, basePromptEn))
        .toBeUndefined();
    },
  );

  it.each(["light soy sauce", "smoked paprika flakes", "golden-brown seared crust", "white rice bowl"])(
    "accepts the food phrase %s",
    (foodTag) => {
      const input = structuredClone(authoredPayload);
      input.slots[0].options[0].foodTag = foodTag;
      expect(parseAuthoredRecipe(input)?.optionPrompts["slot-1"]["option-1"]).toBe(foodTag);
    },
  );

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
    ["serving vessel", (input) => { input.slots[0].options[0].foodTag = "white ceramic bowl"; }],
    ["quality descriptor", (input) => { input.slots[0].options[0].foodTag = "premium quality rice"; }],
    ["studio illumination", (input) => { input.slots[0].options[0].foodTag = "bright studio illumination"; }],
    ["numeric tag", (input) => { input.slots[0].options[0].foodTag = "85"; }],
    ["separated tags", (input) => { input.slots[0].options[0].foodTag = "rice, beans"; }],
    ["English label", (input) => { input.slots[0].options[0].label = "rice"; }],
    ["bilingual label", (input) => { input.slots[0].options[0].label = "흰밥 (steamed white rice)"; }],
    ["label exposing the menu name", (input) => { input.slots[0].options[0].label = input.menuName; }],
  ] satisfies [string, (input: typeof authoredPayload) => void][])("rejects %s", (_name, change) => {
    const input = structuredClone(authoredPayload);
    change(input);
    expect(parseAuthoredRecipe(input)).toBeUndefined();
    expect(() => readOpenAIRecipe(completedRecipe(input), authoredSource)).toThrow("openai_invalid");
  });

  it.each([
    ["renamed menu", (input) => { input.menuName = "돌솥 비빔밥"; }],
    ["changed slot role", (input) => { input.slots[0].label = "기본 재료"; }],
    ["reordered slots", (input) => { input.slots.reverse(); }],
    ["changed Korean answer", (input) => { input.slots[0].options[input.slots[0].answerIndex].label = "갓 지은 밥"; }],
    ["changed answer tag", (input) => { input.slots[0].options[input.slots[0].answerIndex].foodTag = "freshly steamed white rice"; }],
    ["wrong answer index", (input) => { input.slots[0].answerIndex = 1; }],
  ] satisfies [string, (input: typeof authoredPayload) => void][])("rejects a grounded response with %s", (_name, change) => {
    const input = structuredClone(authoredPayload);
    change(input);
    expect(parseAuthoredRecipe(input)).toBeDefined();
    expect(() => readOpenAIRecipe(completedRecipe(input), authoredSource)).toThrow("openai_invalid");
  });

  it("rejects non-food tags when composing a stored recipe", () => {
    const recipe = parseAuthoredRecipe(authoredPayload)!;
    const choices = recipe.answerRecipe.slots.map(({ slotId, optionId }) => ({ slotId, optionId }));
    const { slotId, optionId } = choices[0];
    for (const nonFood of ["white ceramic bowl", "premium quality", "bright studio illumination"]) {
      recipe.optionPrompts[slotId][optionId] = nonFood;
      expect(composeFoodTagPrompt(recipe.publicData.slots, choices, recipe.optionPrompts)).toBeUndefined();
    }
  });

  it("requires one completed output text and rejects refusal and malformed output", () => {
    const response = completedRecipe();
    expect(() => readOpenAIRecipe({ ...response, status: "incomplete" }, authoredSource)).toThrow("openai_incomplete");
    expect(() => readOpenAIRecipe({ ...response, output: [] }, authoredSource)).toThrow("openai_invalid");
    expect(() => readOpenAIRecipe({ ...response, output: [...response.output, ...response.output] }, authoredSource))
      .toThrow("openai_invalid");
    expect(() => readOpenAIRecipe({
      ...response,
      output: [{ type: "message", content: [{ type: "refusal", refusal: "test refusal" }] }],
    }, authoredSource)).toThrow("openai_refused");
    expect(() => readOpenAIRecipe({
      ...response,
      output: [{ type: "message", content: [{ type: "output_text", text: "" }] }],
    }, authoredSource)).toThrow("openai_invalid");
  });

  it("retries a dropped transport after HTTP 200 and rejects fully received invalid JSON", async () => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const dropped = new OpenAIRecipeClient(async () => new Response(new ReadableStream({
        start(controller) { controller.error(new Error("connection dropped")); },
      })));
      const malformed = new OpenAIRecipeClient(async () => new Response("{"));
      const signal = new AbortController().signal;
      await expect(dropped.create("gpt-6-luna", "2032-06-11", authoredSource, signal))
        .rejects.toMatchObject({ reason: "openai_request", retryable: true });
      await expect(malformed.create("gpt-6-luna", "2032-06-11", authoredSource, signal))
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
