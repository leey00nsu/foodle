import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import type { CookSelection } from "@/entities/puzzle/model/contracts";
import { blueprintRecipeSources } from "@/server/authoring/blueprint-recipe-sources";
import { decodeVisualEvidence, selectBlueprintReviewCombinations, selectVisualWinner } from "@/server/authoring/blueprint-visual-quality";
import {
  buildBlueprintRecipe, diagnoseDailyBlueprintResponse, diagnoseDailyPuzzleBlueprint, resolvePuzzleIngredientCatalogVersion,
  validateDailyPuzzleBlueprint,
  type DailyBlueprintDiagnostic,
} from "@/server/authoring/daily-puzzle-blueprint";
import { assembleBlueprintPrompt } from "@/server/generation/blueprint-prompt";
import { ingredientIconKey } from "@/server/authoring/ingredient-icon-key";
import { createLlmMenuSource } from "@/server/authoring/llm-menu-source";
import { authoringDateSchema, defaultAuthoringDate, parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import {
  OpenAIBlueprintImageUnavailableError, OpenAIBlueprintValidationError, OpenAIRecipeClient, OpenAIRecipeError, readOpenAIRecipe,
} from "@/server/authoring/openai-recipe";
import { groundedRecipeSources } from "@/server/authoring/recipe-sources";
import officialCatalog from "@/server/authoring/static-ingredient-manifest.json";
import {
  STATIC_INGREDIENT_CATALOG_VERSION, STATIC_INGREDIENT_CATALOG_V2_VERSION,
} from "@/server/authoring/static-ingredient-catalog";
import { scoreSelections } from "@/server/play/scoring";
import {
  baseImagePrompt, composeFoodTagPrompt, composePuzzleFoodTagPrompt, normalizeFoodTag,
} from "@/server/generation/food-tag-prompt";
import { imageComboKey } from "@/server/play/image-cache";
import { publicPuzzleOptions, publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import {
  authoredAnswerPrompt,
  authoredPayload,
  authoredSource,
  blueprintResponsePayload,
  canonicalKimchiPayload,
  chineseBlueprint,
  placementEvidence,
  completedRecipe,
  threeSlotPayload,
  threeSlotSource,
} from "../fixtures/authored-puzzle";

describe("authored daily puzzle", () => {
  it("shares a cache identity for spelling variants while keeping distinct ingredients separate", () => {
    expect(ingredientIconKey(" 계 란 ")).toBe(ingredientIconKey("달걀"));
    expect(ingredientIconKey("표고 버섯")).toBe(ingredientIconKey("표고"));
    expect(ingredientIconKey("대파".normalize("NFD"))).toBe(ingredientIconKey("대파"));
    expect(new Set(["대파", "쪽파", "부추"].map(ingredientIconKey)).size).toBe(3);
  });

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
      expect(body.instructions).not.toContain("egg-state slot");
      expect(body.instructions).not.toContain("For green garnishes");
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

  it("gives all 37 catalog recipes three answer clues and two fixed food cues in a shared scene", () => {
    expect(groundedRecipeSources).toHaveLength(37);
    for (const source of groundedRecipeSources) {
      const slots = source.slots.map((_, index) => ({ id: String(index) }));
      const choices = slots.map(({ id }) => ({ slotId: id, optionId: "answer" }));
      const tags = Object.fromEntries(source.slots.map(({ answer }, index) => [index, { answer: answer.foodTag }]));
      expect(source.mode, source.id).toBe("ingredient-pool");
      expect(source.slots, source.id).toHaveLength(3);
      const ingredientKeys = source.slots.map(({ answer }) => answer.ingredientKey);
      expect(ingredientKeys, source.id).toEqual(Array(3).fill(expect.stringMatching(/^[a-z]+(-[a-z0-9]+)*$/)));
      expect(new Set(ingredientKeys).size, source.id).toBe(3);
      expect(source.fixedFoodTagsEn, source.id).toHaveLength(2);
      expect(source.basePromptEn, source.id).toMatch(/, warm wooden tabletop, even neutral lighting$/);
      expect(composeFoodTagPrompt(slots, choices, tags, source.basePromptEn, source.fixedFoodTagsEn), source.id)
        .toBe([...source.slots.map(({ answer }) => answer.foodTag), ...source.fixedFoodTagsEn!, source.basePromptEn]
          .join(", "));
    }
  });

  it("requires twelve registered keys and preserves the fixed keys, photo tags and roles", () => {
    const source = groundedRecipeSources.find(({ id }) => id === "kimchi-jjigae")!;
    const input = canonicalKimchiPayload(source);
    const catalog = [
      ["napa-cabbage-kimchi", "배추김치", "red napa kimchi leaf"],
      ["napa-cabbage", "배추", "pale napa cabbage head"],
      ["mustard-leaf-kimchi", "갓김치", "red mustard kimchi leaf"],
      ["cabbage", "양배추", "round green cabbage head"],
      ["pork-belly", "삼겹살", "pork belly slice"],
      ["pork-shoulder", "돼지목살", "marbled pork shoulder steak"],
      ["fish-cake", "어묵", "folded fish cake sheet"],
      ["sausage", "소시지", "curved pork sausage"],
      ["tofu", "두부", "firm white tofu block"],
      ["egg", "계란", "fried egg"],
      ["fried-tofu", "유부", "golden fried tofu pocket"],
      ["soft-tofu", "순두부", "silky tofu curd"],
    ].map(([key, label, pixelPrompt]) => ({ key, label, pixelPrompt, legacyAliases: [] }));
    const recipe = parseAuthoredRecipe(input, source, true, catalog)!;
    const eggId = Object.keys(recipe.ingredientKeys!).find((id) => recipe.ingredientKeys![id] === "egg")!;
    expect(recipe.ingredientPixelPrompts?.[eggId]).toBe("fried egg");
    expect(recipe.publicData.slots[2].options[0].label).toBe("계란");
    expect(recipe.optionPrompts["slot-3"]["option-1"]).toBe("halved egg with golden yolk");
    expect(recipe.answerRecipe.slots.map(({ optionLabel }) => optionLabel)).toEqual(["배추김치", "삼겹살", "두부"]);

    const duplicate = structuredClone(input);
    duplicate.slots[1].options[0].ingredientKey = input.slots[0].options[0].ingredientKey;
    const alias = structuredClone(input);
    alias.slots[2].options[0].ingredientKey = "달걀";
    const wrongKey = structuredClone(input);
    const fixed = wrongKey.slots[0].options[0];
    [fixed.ingredientKey, wrongKey.slots[0].options[1].ingredientKey] =
      [wrongKey.slots[0].options[1].ingredientKey, fixed.ingredientKey];
    const wrongTag = structuredClone(input);
    wrongTag.slots[0].options[0].foodTag += " on top";
    const wrongRole = structuredClone(input);
    wrongRole.slots[0].label = "다른 역할";
    const extraField = structuredClone(input);
    Object.assign(extraField.slots[0].options[1], { label: "다른 재료", pixelPrompt: "other ingredient" });

    for (const invalid of [duplicate, alias, wrongKey, wrongTag, wrongRole, extraField]) {
      expect(parseAuthoredRecipe(invalid, source, true, catalog)).toBeUndefined();
    }
  });

  it("requests strict 3×4 output and keeps one grounded answer among four distinct choices", async () => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const request = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Response.json(completedRecipe(threeSlotPayload)));
      const recipe = await new OpenAIRecipeClient(request)
        .create("gpt-6-luna", "2032-06-11", threeSlotSource, new AbortController().signal);
      const body = JSON.parse(String(request.mock.calls[0][1]?.body));
      expect(body.text.format).toMatchObject({
        type: "json_schema",
        strict: true,
        schema: { additionalProperties: false, required: ["menuName", "slots"], properties: {
          slots: { minItems: 3, maxItems: 3, items: {
            additionalProperties: false,
            required: ["label", "options", "answerIndex"],
            properties: {
              options: { minItems: 4, maxItems: 4, items: {
                additionalProperties: false, required: ["label", "foodTag"],
              } },
              answerIndex: { type: "integer", minimum: 0, maximum: 3 },
            },
          } },
        } },
      });
      expect(JSON.parse(body.input).recipe).toEqual({
        menuName: threeSlotSource.menuName, slots: threeSlotSource.slots, fixedFoodTagsEn: threeSlotSource.fixedFoodTagsEn,
      });
      expect(body.instructions).toContain("same visible role");
      expect(body.instructions).toContain("Reject obvious synonyms and near-synonyms");
      for (const rule of [
        "four visibly different silhouettes",
        "an intact central yolk, a halved hard-boiled egg, thin egg ribbons, and cut omelette strips",
        "Exclude doneness or subjective differences without a distinct visible shape or cut",
        "Soft and fully cooked yolks with the same intact silhouette count as one clue",
        "yolk dissolved into broth and yolk broken and spread into broth as the same clue",
        "For green garnishes, choose distinct silhouettes or cuts",
        "Exclude two finely chopped green garnishes that would have the same outline",
      ]) {
        expect(body.instructions).toContain(rule);
      }
      expect(body.instructions).toContain("keep the other two choices fixed");
      expect(recipe.fixedFoodTagsEn).toEqual(threeSlotSource.fixedFoodTagsEn);
      expect(recipe.generationPrompt).toBe(`${authoredAnswerPrompt}, ${threeSlotSource.basePromptEn}`);
      expect(recipe.publicData.slots).toHaveLength(3);
      for (const [index, slot] of recipe.publicData.slots.entries()) {
        expect(new Set(slot.options.map(({ label }) => label)).size).toBe(4);
        const fixedAnswer = threeSlotSource.slots[index].answer;
        const answer = recipe.answerRecipe.slots[index];
        expect(slot.options.filter(({ label }) => label === fixedAnswer.label)).toEqual([
          { id: answer.optionId, label: answer.optionLabel },
        ]);
        expect(recipe.optionPrompts[slot.id][answer.optionId]).toBe(fixedAnswer.foodTag);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(["흰밥", "  흰 밥  ", "흰－밥"])("rejects duplicate pool labels across internal roles: %s", (label) => {
    const payload = structuredClone(threeSlotPayload);
    const secondGroup = payload.slots[1];
    secondGroup.options[(secondGroup.answerIndex + 1) % secondGroup.options.length].label = label;

    expect(parseAuthoredRecipe(payload, threeSlotSource)).toBeDefined();
    expect(parseAuthoredRecipe(payload, { ...threeSlotSource, mode: "ingredient-pool" })).toBeUndefined();
  });

  it("projects stable opaque ingredients and composes prompts in original group and option order", () => {
    const { publicData, answerRecipe, basePromptEn, fixedFoodTagsEn, optionPrompts, generationPrompt } =
      parseAuthoredRecipe(threeSlotPayload, { ...threeSlotSource, mode: "ingredient-pool" })!;
    const { ingredients, slots } = publicPuzzleOptions(publicData);
    const pool = publicData.ingredientPool!;
    expect(slots).toEqual([]);
    expect(ingredients).toHaveLength(12);
    expect(new Set(ingredients!.map(({ id }) => id)).size).toBe(12);
    expect(new Set(ingredients!.map((ingredient) => "label" in ingredient && ingredient.label)).size).toBe(12);
    expect(ingredients).toEqual(pool.map(({ slotId, optionId }) => ({
      id: expect.stringMatching(/^[a-f0-9-]{36}$/),
      label: publicData.slots.find((slot) => slot.id === slotId)!.options.find((option) => option.id === optionId)!.label,
    })));
    expect(ingredients!.map(({ id }) => id)).toEqual(pool.map(({ id }) => id));

    const correct = publicPuzzleRecipe(publicData, answerRecipe).slots;
    const prompt = (choices: CookSelection[]) =>
      composePuzzleFoodTagPrompt(publicData, choices, optionPrompts, basePromptEn, fixedFoodTagsEn);
    expect(prompt([...correct].reverse())).toBe(generationPrompt);

    const first = publicData.slots[0];
    const sameRole = first.options.slice(0, 3).reverse().map(({ id }) => {
      const ingredient = pool.find(({ slotId, optionId }) => slotId === first.id && optionId === id)!;
      return { slotId: ingredient.id, optionId: ingredient.id };
    });
    expect(prompt(sameRole)).toBe([
      ...first.options.slice(0, 3).map(({ id }) => optionPrompts[first.id][id]), ...fixedFoodTagsEn!, basePromptEn,
    ].join(", "));
    expect(prompt([{ ...sameRole[0], slotId: first.id }, ...sameRole.slice(1)])).toBeUndefined();
    expect(prompt([sameRole[0], sameRole[0], sameRole[1]])).toBeUndefined();
    expect(imageComboKey(sameRole, basePromptEn, fixedFoodTagsEn, true))
      .toBe(imageComboKey([...sameRole].reverse(), basePromptEn, fixedFoodTagsEn, true));
    expect(imageComboKey(sameRole, basePromptEn, fixedFoodTagsEn, true))
      .not.toBe(imageComboKey(sameRole, basePromptEn, fixedFoodTagsEn));
  });

  it("gives every wrong selection its own key and includes the ordered fixed cues and scene", () => {
    const { publicData, answerRecipe, basePromptEn, fixedFoodTagsEn, optionPrompts } =
      parseAuthoredRecipe(threeSlotPayload, threeSlotSource)!;
    const selectionsBySlot = publicData.slots.map(({ id, options }) =>
      options.map(({ id: optionId }) => ({ slotId: id, optionId })));
    const [first, second, third] = selectionsBySlot;
    const answerKey = imageComboKey(answerRecipe.slots, basePromptEn, fixedFoodTagsEn);
    const keys = new Set<string>();
    for (const firstChoice of first) {
      for (const secondChoice of second) {
        for (const thirdChoice of third) {
          const choices = [firstChoice, secondChoice, thirdChoice];
          expect(composeFoodTagPrompt(publicData.slots, choices, optionPrompts, basePromptEn, fixedFoodTagsEn))
            .toBeDefined();
          const key = imageComboKey(choices, basePromptEn, fixedFoodTagsEn);
          if (!choices.every(({ optionId }, index) => optionId === answerRecipe.slots[index].optionId)) keys.add(key);
        }
      }
    }
    expect(keys.size).toBe(63);
    expect(keys.has(answerKey)).toBe(false);
    const reversedAnswers = [...answerRecipe.slots].reverse();
    expect(imageComboKey(reversedAnswers, basePromptEn, fixedFoodTagsEn)).toBe(answerKey);
    expect(imageComboKey(reversedAnswers, basePromptEn, [...fixedFoodTagsEn!].reverse())).not.toBe(answerKey);
    expect(imageComboKey(reversedAnswers, baseImagePrompt("white ceramic plate", "warm wooden tabletop"), fixedFoodTagsEn))
      .not.toBe(answerKey);
  });

  it("rejects a three-slot source without exactly two visible fixed cues and the shared tabletop", () => {
    for (const source of [
      { ...threeSlotSource, fixedFoodTagsEn: undefined },
      { ...threeSlotSource, fixedFoodTagsEn: ["a fried egg"] },
      { ...threeSlotSource, fixedFoodTagsEn: ["a fried egg", "A  FRIED EGG"] },
      { ...threeSlotSource, fixedFoodTagsEn: ["a fried egg", "white ceramic bowl"] },
      { ...threeSlotSource, basePromptEn: baseImagePrompt("white ceramic bowl") },
      { ...threeSlotSource, basePromptEn: undefined },
    ]) {
      expect(parseAuthoredRecipe(threeSlotPayload, source)).toBeUndefined();
    }
  });

  it("rejects 5×5 output, duplicate tags, and nonvisible options for three-slot sources", () => {
    expect(parseAuthoredRecipe(authoredPayload, threeSlotSource)).toBeUndefined();
    expect(parseAuthoredRecipe(threeSlotPayload, authoredSource)).toBeUndefined();
    for (const foodTag of [
      "A  FRIED EGG", "sliced beef", "steamed white-rice", "red gochujang sauce with purple rice",
      "fried egg", "soft studio lighting", "hidden fish sauce", "a pinch of salt",
    ]) {
      const payload = structuredClone(threeSlotPayload);
      const first = payload.slots[0];
      first.options[(first.answerIndex + 1) % first.options.length].foodTag = foodTag;
      expect(parseAuthoredRecipe(payload, threeSlotSource), foodTag).toBeUndefined();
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

describe("daily puzzle blueprint", () => {
  const date = "2032-06-11";
  const source = blueprintRecipeSources.find(({ id }) => id === "young-chow-fried-rice")!;
  const privateMarker = "private-provider-output";

  function messageResponse(...parts: unknown[]) {
    return { status: "completed", output: [{ type: "message", content: parts }] };
  }

  it("includes the legacy source pool and the four cited cuisine candidates", () => {
    expect(blueprintRecipeSources.filter(({ category }) => category === "korean")).toHaveLength(37);
    expect(blueprintRecipeSources.filter(({ category }) => category !== "korean")
      .map(({ category, id, sourceUrl }) => [category, id, sourceUrl])).toEqual([
      ["chinese", "young-chow-fried-rice", "https://thewoksoflife.com/young-chow-fried-rice/"],
      ["western", "blt-pizza", "https://www.kingarthurbaking.com/recipes/blt-pizza-recipe"],
      ["japanese", "kitsune-udon", "https://www.justonecookbook.com/kitsune-udon/"],
      ["dessert", "strawberry-parfait", "https://www.justonecookbook.com/parfait/"],
    ]);
    for (const candidate of blueprintRecipeSources) {
      expect(new Set(candidate.ingredientEvidence.map(({ canonicalKey }) => canonicalKey)).size).toBeGreaterThanOrEqual(3);
      for (const { canonicalKey } of candidate.ingredientEvidence) {
        expect(officialCatalog.some(({ key }) => key === canonicalKey)).toBe(true);
      }
    }
  });

  it("sends the exact 120 catalog names and keys with the same strict enum in every ingredient field", async () => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const blueprint = chineseBlueprint(date);
      const request = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Response.json(completedRecipe({ ...blueprintResponsePayload(blueprint), sourceId: source.id })));
      const client = new OpenAIRecipeClient(request);
      const [shrimp, scallion, carrot, lettuce, ...remaining] = blueprint.ingredients;
      await expect(client.createDailyBlueprint("test-model", date, blueprintRecipeSources, AbortSignal.timeout(5000)))
        .resolves.toEqual({ ...blueprint, ingredients: [shrimp, scallion, lettuce, carrot, ...remaining] });
      expect(request).toHaveBeenCalledOnce();
      const [, init] = request.mock.calls[0];
      const body = JSON.parse(String(init?.body));
      const input = JSON.parse(body.input);
      expect(input).not.toHaveProperty("correction");
      expect(input.ingredientCatalog).toHaveLength(120);
      expect(input.ingredientCatalog).toEqual(officialCatalog.map(({ id, key, label, nameEn }) => ({
        id, canonicalKey: key, label, nameEn,
      })));
      expect(input.menuCandidates).toContainEqual({
        sourceId: source.id, dishNameKo: source.menuName, sourceUrl: source.sourceUrl,
        baseDetailsEn: source.baseDetailsEn, ingredientEvidence: source.ingredientEvidence,
      });
      const keys = officialCatalog.map(({ key }) => key);
      const { schema } = body.text.format;
      expect(body.text.format).toMatchObject({ name: "daily_food_puzzle_blueprint", strict: true });
      expect(schema).toMatchObject({
        additionalProperties: false,
        required: ["basePromptEn", "scenePromptEn", "answerIngredients", "distractorIngredients", "sourceId"],
        properties: {
          sourceId: { enum: blueprintRecipeSources.map(({ id }) => id) },
          answerIngredients: { minItems: 3, maxItems: 3, items: {
            additionalProperties: false, required: ["canonicalKey", "dishPromptEn"],
            properties: { canonicalKey: { enum: keys }, dishPromptEn: { type: "string" } },
          } },
          distractorIngredients: { minItems: 9, maxItems: 9, items: {
            additionalProperties: false, required: ["canonicalKey", "dishPromptEn"],
            properties: { canonicalKey: { enum: keys }, dishPromptEn: { type: "string" } },
          } },
        },
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each<[string, () => Response, DailyBlueprintDiagnostic]>([
    ["malformed HTTP JSON", () => new Response(privateMarker), { stage: "decode", code: "response_json" }],
    ["invalid envelope", () => Response.json({ output: privateMarker }),
      { stage: "decode", code: "response_envelope" }],
    ["invalid message content", () => Response.json(messageResponse({ type: privateMarker })),
      { stage: "decode", code: "message_content" }],
    ["missing output text", () => Response.json(messageResponse()), { stage: "decode", code: "missing_output_text" }],
    ["multiple output texts", () => Response.json(messageResponse(
      { type: "output_text", text: "{}" }, { type: "output_text", text: "{}" },
    )), { stage: "decode", code: "multiple_output_texts" }],
    ["empty output text", () => Response.json(messageResponse({ type: "output_text", text: " " })),
      { stage: "decode", code: "empty_output_text" }],
    ["malformed output JSON", () => Response.json(messageResponse({ type: "output_text", text: privateMarker })),
      { stage: "decode", code: "output_json" }],
    ["invalid schema value", () => {
      const payload = blueprintResponsePayload(chineseBlueprint(date));
      payload.answerIngredients[2].canonicalKey = privateMarker;
      return Response.json(completedRecipe(payload));
    }, { stage: "schema", code: "invalid_value", fieldPath: ["answerIngredients", 2, "canonicalKey"] }],
    ["unexpected property", () => {
      const payload = blueprintResponsePayload(chineseBlueprint(date));
      Object.assign(payload.distractorIngredients[2], { [privateMarker]: "private" });
      return Response.json(completedRecipe(payload));
    }, { stage: "schema", code: "unrecognized_keys", fieldPath: ["distractorIngredients", 2] }],
    ["unknown menu in a fixed response", () => {
      const payload = blueprintResponsePayload(chineseBlueprint(date));
      return Response.json(completedRecipe({ ...payload, sourceId: privateMarker }));
    }, { stage: "schema", code: "unrecognized_keys" }],
  ])("returns a safe retryable blueprint diagnostic for %s", async (_case, response, diagnostic) => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const client = new OpenAIRecipeClient(async () => response());
      const error = await client.createDailyBlueprint("test-model", date, [source], AbortSignal.timeout(5000))
        .catch((error: unknown) => error);
      expect(error).toBeInstanceOf(OpenAIBlueprintValidationError);
      expect(error).toBeInstanceOf(OpenAIRecipeError);
      expect(error).toMatchObject({ message: "openai_invalid", reason: "openai_invalid", retryable: true });
      expect((error as OpenAIBlueprintValidationError).diagnostic).toEqual(diagnostic);
      expect(JSON.stringify(error)).not.toContain(privateMarker);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each<[string, () => Response, string, boolean]>([
    ["HTTP 429", () => new Response(null, { status: 429 }), "openai_request", true],
    ["HTTP 503", () => new Response(null, { status: 503 }), "openai_request", true],
    ["HTTP 401", () => new Response(null, { status: 401 }), "openai_request", false],
    ["a dropped body", () => new Response(new ReadableStream({
      start(controller) { controller.error(new Error("connection dropped")); },
    })), "openai_request", true],
    ["incomplete output", () => Response.json({ status: "incomplete", output: [] }), "openai_incomplete", true],
    ["failed output", () => Response.json({ status: "failed", output: [] }), "openai_incomplete", false],
    ["a refusal", () => Response.json(messageResponse({ type: "refusal", refusal: privateMarker })),
      "openai_refused", false],
  ])("keeps the provider contract for %s", async (_case, response, reason, retryable) => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const client = new OpenAIRecipeClient(async () => response());
      const error = await client.createDailyBlueprint("test-model", date, [source], AbortSignal.timeout(5000))
        .catch((error: unknown) => error);
      expect(error).toBeInstanceOf(OpenAIRecipeError);
      expect(error).toMatchObject({ reason, retryable });
      expect(error).not.toHaveProperty("diagnostic");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each<[string, () => Response, DailyBlueprintDiagnostic]>([
    ["unreadable draft", () => Response.json(messageResponse({ type: "output_text", text: privateMarker })),
      { stage: "decode", code: "output_json" }],
    ["invalid ingredient description", () => {
      const payload = blueprintResponsePayload(chineseBlueprint(date));
      payload.answerIngredients[0].dishPromptEn = "  ";
      return Response.json(completedRecipe(payload));
    }, { stage: "schema", code: "invalid_format", fieldPath: ["answerIngredients", 0, "dishPromptEn"] }],
  ])("requests a complete replacement for the same menu after an %s", async (_case, response, diagnostic) => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const blueprint = chineseBlueprint(date);
      const payload = blueprintResponsePayload(blueprint);
      const request = vi.fn<typeof fetch>()
        .mockImplementationOnce(async () => response())
        .mockImplementationOnce(async () => Response.json(completedRecipe({ ...payload, sourceId: privateMarker })))
        .mockImplementationOnce(async () => Response.json(completedRecipe(payload)));
      const client = new OpenAIRecipeClient(request);
      const signal = AbortSignal.timeout(5000);
      const error = await client.createDailyBlueprint("test-model", date, [source], signal)
        .catch((error: unknown) => error);
      if (!(error instanceof OpenAIBlueprintValidationError)) throw new Error("Expected a blueprint diagnostic");
      expect(error.diagnostic).toEqual(diagnostic);
      const correction = { ...error.diagnostic, rawOutput: privateMarker };
      await expect(client.correctDailyBlueprint("test-model", date, source, correction, signal)).rejects.toMatchObject({
        diagnostic: { stage: "schema", code: "unrecognized_keys" },
      });
      await expect(client.correctDailyBlueprint("test-model", date, source, correction, signal)).resolves.toEqual({
        ...blueprint, ingredients: [...payload.answerIngredients, ...payload.distractorIngredients],
      });
      expect(request).toHaveBeenCalledTimes(3);
      const initial = JSON.parse(String(request.mock.calls[0][1]?.body));
      const body = JSON.parse(String(request.mock.calls[1][1]?.body));
      const originalInput = JSON.parse(initial.input);
      expect(originalInput.puzzleDate).toBe(date);
      expect(originalInput.menuCandidates).toEqual([{
        sourceId: source.id, dishNameKo: source.menuName, sourceUrl: source.sourceUrl,
        baseDetailsEn: source.baseDetailsEn, ingredientEvidence: source.ingredientEvidence,
      }]);
      expect(JSON.parse(body.input)).toEqual({ ...originalInput, correction: diagnostic });
      expect(body.text.format).toEqual(initial.text.format);
      expect(body.text.format.schema.required).toEqual([
        "basePromptEn", "scenePromptEn", "answerIngredients", "distractorIngredients",
      ]);
      expect(body.instructions).toContain(initial.instructions);
      expect(body.instructions).toContain("The single supplied menu is fixed");
      expect(JSON.stringify(body)).not.toContain(privateMarker);
      expect(body.store).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each<[
    string, (blueprint: ReturnType<typeof chineseBlueprint>) => void, Exclude<DailyBlueprintDiagnostic, { stage: "decode" }>,
  ]>([
    ["unknown choice key", (b) => { b.ingredients[2].canonicalKey = "unregistered_carrot"; },
      { stage: "schema", code: "invalid_value", fieldPath: ["ingredients", 2, "canonicalKey"] }],
    ["duplicate choice", (b) => { b.ingredients[2] = b.ingredients[0]; },
      { stage: "content", code: "duplicate_ingredient", fieldPath: ["ingredients", 2, "canonicalKey"] }],
    ["missing correct choice", (b) => { b.ingredients.splice(3, 1, { canonicalKey: "potato", dishPromptEn: "Diced potato." }); },
      { stage: "content", code: "correct_key_not_candidate", fieldPath: ["correctKeys", 2] }],
    ["duplicate correct key", (b) => { b.correctKeys[2] = b.correctKeys[0]; },
      { stage: "content", code: "duplicate_correct_key", fieldPath: ["correctKeys", 2] }],
    ["ungrounded correct key", (b) => { b.correctKeys[2] = "carrot"; },
      { stage: "content", code: "correct_key_not_grounded", fieldPath: ["correctKeys", 2] }],
    ["date mismatch", (b) => { b.puzzleDate = "2032-06-12"; },
      { stage: "schema", code: "invalid_value", fieldPath: ["puzzleDate"] }],
    ["unknown source", (b) => { b.sourceId = "unoffered-source"; },
      { stage: "schema", code: "invalid_value", fieldPath: ["sourceId"] }],
    ["differently named dish", (b) => { b.dishNameKo = "다른 볶음밥"; },
      { stage: "content", code: "menu_name_mismatch", fieldPath: ["dishNameKo"] }],
    ["base includes a declared choice", (b) => { b.baseIngredientKeys = ["green_onion"]; b.basePromptEn += " Scallion rings."; },
      { stage: "content", code: "base_key_is_candidate", fieldPath: ["baseIngredientKeys", 0] }],
    ["duplicate base key", (b) => { b.baseIngredientKeys = ["butter_pat", "butter_pat"]; },
      { stage: "content", code: "duplicate_base_key", fieldPath: ["baseIngredientKeys", 1] }],
  ])("rejects %s with a rule and field path", (_case, mutate, diagnostic) => {
    const blueprint = chineseBlueprint(date);
    mutate(blueprint);
    expect(diagnoseDailyPuzzleBlueprint(blueprint, date, [source])).toEqual({ success: false, diagnostic });
    expect(validateDailyPuzzleBlueprint(blueprint, date, [source])).toBeUndefined();
  });

  it.each<[
    string, (payload: ReturnType<typeof blueprintResponsePayload>) => void, DailyBlueprintDiagnostic,
  ]>([
    ["too few answers", (payload) => { payload.answerIngredients.pop(); },
      { stage: "schema", code: "too_small", fieldPath: ["answerIngredients"] }],
    ["too many distractors", (payload) => { payload.distractorIngredients.push(payload.distractorIngredients[0]); },
      { stage: "schema", code: "too_big", fieldPath: ["distractorIngredients"] }],
    ["duplicate answers", (payload) => { payload.answerIngredients[1] = payload.answerIngredients[0]; },
      { stage: "content", code: "duplicate_ingredient", fieldPath: ["answerIngredients", 1, "canonicalKey"] }],
    ["duplicate distractors", (payload) => { payload.distractorIngredients[1] = payload.distractorIngredients[0]; },
      { stage: "content", code: "duplicate_ingredient", fieldPath: ["distractorIngredients", 1, "canonicalKey"] }],
    ["a key shared by both arrays", (payload) => { payload.distractorIngredients[0] = payload.answerIngredients[2]; },
      { stage: "content", code: "duplicate_ingredient", fieldPath: ["distractorIngredients", 0, "canonicalKey"] }],
    ["a registered answer outside the recipe evidence", (payload) => { payload.answerIngredients[0].canonicalKey = "pork_cutlet"; },
      { stage: "content", code: "correct_key_not_grounded", fieldPath: ["answerIngredients", 0, "canonicalKey"] }],
    ["an empty common description", (payload) => { payload.basePromptEn = ""; },
      { stage: "schema", code: "too_small", fieldPath: ["basePromptEn"] }],
    ["an overlong description", (payload) => { payload.scenePromptEn = "a".repeat(401); },
      { stage: "schema", code: "too_big", fieldPath: ["scenePromptEn"] }],
    ["a NUL character", (payload) => { payload.basePromptEn += "\u0000"; },
      { stage: "schema", code: "invalid_format", fieldPath: ["basePromptEn"] }],
    ["an unpaired surrogate", (payload) => { payload.distractorIngredients[0].dishPromptEn += "\uD800"; },
      { stage: "schema", code: "invalid_format", fieldPath: ["distractorIngredients", 0, "dishPromptEn"] }],
  ])("rejects %s in a provider response", (_case, mutate, diagnostic) => {
    const payload = blueprintResponsePayload(chineseBlueprint(date));
    mutate(payload);
    expect(diagnoseDailyBlueprintResponse(payload, date, [source])).toEqual({ success: false, diagnostic });
  });

  it("allows a grounded menu variation after setting aside the ingredients required by its title", async () => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    const blt = blueprintRecipeSources.find(({ id }) => id === "blt-pizza")!;
    const version = STATIC_INGREDIENT_CATALOG_V2_VERSION;
    const keys = ["mozzarella_cheese", "parmesan_cheese", "shiitake_mushroom", "carrot", "spinach", "beef",
      "cucumber", "zucchini", "onion", "nori", "tofu_block", "daikon_radish"];
    const blueprint: DailyPuzzleBlueprint = {
      ...chineseBlueprint(date), dishNameKo: blt.menuName, sourceId: blt.id, ingredientCatalogVersion: version,
      basePromptEn: "Baked pizza crust topped with crisp bacon, baked tomato slices and shredded lettuce.",
      correctKeys: keys.slice(0, 3),
      ingredients: keys.map(canonicalKey => ({ canonicalKey, dishPromptEn: canonicalKey.replaceAll("_", " ") })),
    };
    const payload = blueprintResponsePayload(blueprint);
    const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(completedRecipe(payload)));
    const client = new OpenAIRecipeClient(request);
    const signal = AbortSignal.timeout(5000);
    await expect(client.createDailyBlueprint("test-model", date, [blt], signal, version)).rejects.toMatchObject({
      diagnostic: { code: "correct_key_not_grounded" },
    });
    const accepted = await client.createDailyBlueprint("test-model", date, [blt], signal, version, { visualQuality: true });
    expect(accepted.correctKeys).toEqual(keys.slice(0, 3));
    expect(validateDailyPuzzleBlueprint(accepted, date, [blt], version)).toBeUndefined();
    expect(validateDailyPuzzleBlueprint(accepted, date, [blt], version, { visualQuality: true })).toEqual(accepted);
    expect(JSON.parse(String(request.mock.calls[1][1]?.body)).instructions).toContain("supplied recipe evidence as a reference");
    vi.unstubAllEnvs();
  });

  it("accepts ordinary prose and preserves descriptions in both blueprint contracts", () => {
    const blueprint = chineseBlueprint(date);
    blueprint.basePromptEn = "  Japanese rice bowl with sautéed aromatics.  ";
    blueprint.scenePromptEn = "A rice-paper backdrop.";
    blueprint.ingredients[0].dishPromptEn = "Tender curls dot the surface. 🦐";
    const payload = blueprintResponsePayload(blueprint);
    expect(diagnoseDailyBlueprintResponse(payload, date, [source])).toEqual({
      success: true, blueprint: { ...blueprint, ingredients: [...payload.answerIngredients, ...payload.distractorIngredients] },
    });
    blueprint.baseIngredientKeys = ["butter_pat"];
    expect(validateDailyPuzzleBlueprint(blueprint, date, [source])).toEqual(blueprint);
  });

  it("corrects v2 against its own keys and requires its stored version in both seals", async () => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    try {
      const version = STATIC_INGREDIENT_CATALOG_V2_VERSION;
      const legacy = chineseBlueprint(date);
      const payload = blueprintResponsePayload(legacy);
      const retired = structuredClone(payload);
      const eggIndex = payload.distractorIngredients.findIndex(({ canonicalKey }) => canonicalKey === "soft_boiled_egg");
      payload.distractorIngredients[eggIndex] = {
        canonicalKey: "celery", dishPromptEn: "Pale green celery crescents peek through the rice.",
      };
      const request = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(completedRecipe(retired)))
        .mockResolvedValueOnce(Response.json(completedRecipe(payload)));
      const client = new OpenAIRecipeClient(request);
      const signal = AbortSignal.timeout(5000);
      const diagnostic = { stage: "schema", code: "invalid_value", fieldPath: ["distractorIngredients", eggIndex, "canonicalKey"] } as const;
      await expect(client.createDailyBlueprint("test-model", date, [source], signal, version)).rejects.toMatchObject({ diagnostic });
      const blueprint = await client.correctDailyBlueprint("test-model", date, source, diagnostic, signal, version);
      expect(blueprint).toMatchObject({ ingredientCatalogVersion: version });
      const [initial, corrected] = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
      expect(corrected.store).toBe(false);
      expect(initial.instructions).toContain("Use the egg key for yolks, fried eggs, or boiled eggs.");
      expect(corrected.text.format).toEqual(initial.text.format);
      expect(JSON.parse(corrected.input)).toEqual({ ...JSON.parse(initial.input), correction: diagnostic });
      expect(diagnoseDailyBlueprintResponse(payload, date, [source])).toEqual({ success: false, diagnostic });
      expect(validateDailyPuzzleBlueprint(blueprint, date, [source], version)).toEqual(blueprint);
      expect(validateDailyPuzzleBlueprint({ ...blueprint, ingredientCatalogVersion: undefined }, date, [source], version))
        .toBeUndefined();
      expect(resolvePuzzleIngredientCatalogVersion({ ingredientCatalogVersion: version, blueprint })).toBe(version);
      expect(resolvePuzzleIngredientCatalogVersion({ ingredientCatalogVersion: null, blueprint })).toBeUndefined();
      expect(resolvePuzzleIngredientCatalogVersion({ ingredientCatalogVersion: version, blueprint: legacy })).toBeUndefined();
      expect(resolvePuzzleIngredientCatalogVersion({ ingredientCatalogVersion: null, blueprint: legacy }))
        .toBe(STATIC_INGREDIENT_CATALOG_VERSION);
      expect(resolvePuzzleIngredientCatalogVersion({ ingredientCatalogVersion: null, blueprint: null })).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("uses canonical key, Korean name and fixed icon relationships in the existing ingredient-pool representation", () => {
    const blueprint = chineseBlueprint(date);
    const recipe = buildBlueprintRecipe(blueprint)!;
    const { slots, ingredients } = publicPuzzleOptions(recipe.publicData);
    expect(slots).toEqual([]);
    expect(ingredients).toHaveLength(12);
    expect(new Set(ingredients!.map(({ id }) => id)).size).toBe(12);
    const [slot] = recipe.publicData.slots;
    expect(slot.options.map(({ id }) => id)).toEqual(Array.from({ length: 12 }, (_, index) => `option-${index + 1}`));
    expect(buildBlueprintRecipe(blueprint, recipe.publicData)).toEqual(recipe);
    const canonicalData = {
      ...recipe.publicData,
      slots: [{ ...slot, options: slot.options.map((option, index) =>
        ({ ...option, id: blueprint.ingredients[index].canonicalKey })) }],
      ingredientPool: recipe.publicData.ingredientPool!.map((entry) =>
        ({ ...entry, optionId: recipe.ingredientKeys![entry.id] })),
    };
    const canonicalRecipe = buildBlueprintRecipe(blueprint, canonicalData)!;
    expect(canonicalRecipe.publicData).toEqual(canonicalData);
    expect(canonicalRecipe.ingredientKeys).toEqual(recipe.ingredientKeys);
    expect(publicPuzzleRecipe(canonicalRecipe.publicData, canonicalRecipe.answerRecipe))
      .toEqual(publicPuzzleRecipe(recipe.publicData, recipe.answerRecipe));
    for (const item of ingredients!) {
      const entry = officialCatalog.find(({ key }) => key === recipe.ingredientKeys![item.id])!;
      expect(item).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        iconUrl: entry.iconUrl,
        labelLength: entry.label.replaceAll(" ", "").length,
      });
    }
    const answer = publicPuzzleRecipe(recipe.publicData, recipe.answerRecipe);
    expect(answer.slots.map(({ optionId }) => recipe.ingredientKeys![optionId])).toEqual(blueprint.correctKeys);
    expect(answer.slots.map(({ optionLabel }) => optionLabel)).toEqual(["통새우", "대파", "양상추"]);
    const wrong = ingredients!.find(({ id }) => recipe.ingredientKeys![id] === "carrot")!;
    const selected = [...answer.slots.slice(0, 2).map(({ slotId, optionId }) => ({ slotId, optionId })),
      { slotId: wrong.id, optionId: wrong.id }];
    expect(scoreSelections(selected, answer).map(({ correct }) => correct)).toEqual([true, true, false]);
  });

  it("assembles all 220 distinct combinations in canonical order using only selected descriptions", () => {
    const blueprint = chineseBlueprint(date);
    const combinations = new Set<string>();
    for (const [first, a] of blueprint.ingredients.entries()) {
      for (const [second, b] of blueprint.ingredients.entries()) {
        for (const [third, c] of blueprint.ingredients.entries()) {
          if (first >= second || second >= third) continue;
          const selected = [a.canonicalKey, b.canonicalKey, c.canonicalKey];
          const result = assembleBlueprintPrompt(blueprint, selected)!;
          expect(assembleBlueprintPrompt(blueprint, [...selected].reverse())).toEqual(result);
          const lines = result.prompt.split("\n");
          expect(lines).toHaveLength(5);
          expect(lines[0]).toBe(blueprint.basePromptEn);
          expect(lines.slice(1, 4).sort()).toEqual([a.dishPromptEn, b.dishPromptEn, c.dishPromptEn].sort());
          expect(lines[4]).toBe(blueprint.scenePromptEn);
          combinations.add(result.key);
        }
      }
    }
    expect(combinations.size).toBe(220);
    expect(assembleBlueprintPrompt(blueprint, ["carrot", "carrot", "lettuce"])).toBeUndefined();
    expect(assembleBlueprintPrompt(blueprint, ["carrot", "basil", "lettuce"])).toBeUndefined();
  });
});

describe("blueprint visual quality", () => {
  const date = "2032-06-11";
  const rice = chineseBlueprint(date);
  const riceSource = blueprintRecipeSources.find(({ id }) => id === rice.sourceId)!;
  const dessertSource = createLlmMenuSource({
    menuName: "과일 파르페", menuNameEn: "Fruit parfait", category: "dessert",
  })!;
  const dessert = {
    ...rice, sourceId: dessertSource.id, dishNameKo: dessertSource.menuName,
    basePromptEn: "Layers of vanilla yogurt and toasted oats.",
    correctKeys: ["strawberry", "banana", "almond"],
    ingredients: [
      "strawberry", "banana", "almond", "cherry", "apple", "walnut",
      "blueberry", "peach", "kiwi_slice", "mango", "pineapple", "marshmallow",
    ].map((canonicalKey) => ({ canonicalKey, dishPromptEn: `Small pieces of ${canonicalKey} between the layers.` })),
  };
  const selected = [
    ["green_onion", "lettuce", "whole_shrimp"],
    ["carrot", "green_onion", "lettuce"],
    ["carrot", "corn", "lettuce"],
    ["carrot", "corn", "mussel"],
  ];
  const images = selected.map((keys, index) => ({
    comboKey: createHash("sha256").update(JSON.stringify(["daily-blueprint-v1", keys.join("+")])).digest("hex"),
    imageUrl: `https://assets.example.test/generated/photo-${index}.webp`,
  }));
  const passedReview = {
    passed: true,
    reason: "The base stays stable across all three substitutions.",
    correction: null,
    images: images.map(({ comboKey }) => ({ comboKey, passed: true, reason: "The chosen ingredients remain visible." })),
  };
  const failedReview = {
    ...passedReview, passed: false as const,
    reason: "The scallions vanish when the shrimp is replaced.",
    correction: "Specify that the scallions stay in the same part of the dish.",
    images: passedReview.images.map((verdict, index) => index === 1
      ? { ...verdict, passed: false, reason: "The expected scallions are absent." } : verdict),
  };

  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "unit-test-only");
    vi.stubEnv("LEESFIELD_ASSET_HOST", "assets.example.test");
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it.each([
    [rice, riceSource],
    [dessert, dessertSource],
  ] as const)("opts into structure-first design while preserving the request catalog and schema", async (blueprint, source) => {
    const payload = blueprintResponsePayload(blueprint);
    const request = vi.fn<typeof fetch>(async () => Response.json(completedRecipe(payload)));
    const client = new OpenAIRecipeClient(request);
    const signal = AbortSignal.timeout(5000);
    const version = STATIC_INGREDIENT_CATALOG_VERSION;
    const options = { visualQuality: true };
    const legacy = await client.createDailyBlueprint("pinned", date, [source], signal, version);
    await expect(client.createDailyBlueprint("pinned", date, [source], signal, version, options)).resolves.toEqual(legacy);
    const diagnostic = { stage: "schema", code: "invalid_shape" } as const;
    await expect(client.correctDailyBlueprint("pinned", date, source, diagnostic, signal, version, options))
      .resolves.toEqual(legacy);
    const [original, optIn, corrected] = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect({ ...optIn, instructions: original.instructions }).toEqual(original);
    expect(original.instructions).not.toContain("First plan a complete, recognizable, ready-to-serve dish");
    const legacyScene = /Write scenePromptEn as the fixed camera angle, framing, vessel, lighting\s+and background/;
    expect(original.instructions).toMatch(legacyScene);
    expect(original.instructions).not.toContain("Start the first sentence of basePromptEn");
    for (const { instructions } of [optIn, corrected]) {
      expect(instructions).toContain("For the exact selected menu, choose one authentic, commonly served version");
      expect(instructions).toMatch(/First plan a complete, recognizable, ready-to-serve dish before dividing it into fixed and variable parts[\s\S]*Only after planning the complete serving, choose three actual visible ingredients from it as the answers/);
      expect(instructions).toMatch(/Keep the full foundation in every photo:[\s\S]*vegetables and garnishes even if they have catalog keys/);
      expect(instructions).toMatch(/Mentally remove\s+the three answers from the planned serving\. The remaining visible food must still look like a recognizable real serving of the\s+exact dish/);
      expect(instructions).toContain("Keep enough customary visible supporting foods in the fixed base for the serving to look complete");
      expect(instructions).toMatch(/Start the first sentence of basePromptEn with the exact dish's conventional English name or widely used Latin-script\s+transliteration, including all defining qualifiers\. In that same sentence, describe a concrete, characteristic serving vessel\s+or serving style authentic to that dish/);
      expect(instructions).toMatch(/cohesive, positive description of the fixed food as served: its overall shape, characteristic components,\s+contrasting colors, cooked textures, realistic relative amounts and typical arrangement/);
      expect(instructions).toMatch(/Favor familiar, visually recognizable\s+ingredients typical of the dish over fine decorative details/);
      expect(instructions).toMatch(/Write two to four short, complete sentences totaling at most\s+540 characters/);
      expect(instructions).toContain("Shorten the wording as needed to finish the last sentence");
      expect(instructions).toContain("Write scenePromptEn as the fixed camera angle, framing, lighting and background");
      expect(instructions).toContain("Keep food and serving details out of the scene");
      expect(instructions).not.toMatch(legacyScene);
      expect(instructions).toContain("The three answer parts are the only food that varies across combinations");
      expect(instructions).toMatch(/Reserve all references to variable food, including\s+portion counts and placement, for the individual dishPromptEn fields/);
      expect(instructions).toMatch(/give the ingredient's visible\s+prepared form, relative amount and placement within the finished dish/);
      expect(instructions).toContain("defining protein, named topping, or named cooking method");
      expect(instructions).toContain("part of the fixed food base");
      expect(instructions).toContain("including synonyms and different preparations");
      expect(instructions).toContain("answerIngredients[0] first, for answerIngredients[1] second");
      expect(instructions).toContain("answerIngredients[2] third");
    }
    expect(JSON.parse(corrected.input)).toEqual({ ...JSON.parse(original.input), correction: diagnostic });
    expect(corrected.text).toEqual(original.text);
  });

  it.each([
    [rice, riceSource, ["the left edge of the rice mound", "the top of the mound", "the right edge of the mound"]],
    [dessert, dessertSource, ["the near side of the top yogurt layer", "the left rim", "the far side of the top layer"]],
  ] as const)("requires three reusable position phrases for each structured layout", async (blueprint, source, positions) => {
    const payload = blueprintResponsePayload(blueprint);
    const request = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => Response.json(completedRecipe(payload)))
      .mockImplementationOnce(async () => Response.json(completedRecipe({ ...payload, placementPositionsEn: positions })));
    const client = new OpenAIRecipeClient(request);
    const options = { visualQuality: true, placementLayout: true };
    const signal = AbortSignal.timeout(5000);
    const version = STATIC_INGREDIENT_CATALOG_VERSION;
    await expect(client.createDailyBlueprint("pinned", date, [source], signal, version, options)).rejects.toMatchObject({
      diagnostic: { stage: "schema", fieldPath: ["placementPositionsEn"] },
    });
    const diagnostic = { stage: "schema", code: "invalid_type", fieldPath: ["placementPositionsEn"] } as const;
    const designed = await client.correctDailyBlueprint("pinned", date, source, diagnostic, signal, version, options);
    expect(designed.placementPositionsEn).toEqual(positions);
    expect(designed.basePromptEn).toBe(blueprint.basePromptEn);
    const [first, correction] = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(first.instructions).toContain("Leave position, direction, and relationships to other");
    expect(first.instructions).toContain("Repeat the same role order twice");
    expect(first.instructions).toMatch(/Avoid candidates that would look the same as a fixed food\s+after cooking/);
    expect(JSON.parse(correction.input)).toEqual({ ...JSON.parse(first.input), correction: diagnostic });
    expect(correction.text).toEqual(first.text);
    expect(first.text.format.schema.properties.placementPositionsEn).toEqual({
      type: "array", minItems: 3, maxItems: 3, items: { type: "string", minLength: 1, maxLength: 120, pattern: "\\S" },
    });
    expect(validateDailyPuzzleBlueprint(designed, date, [source], version, options)).toEqual(designed);
    for (const invalid of [[positions[0], positions[1]], [positions[0], " " + positions[0].toUpperCase(), positions[2]],
      [positions[0] + "\n" + positions[1], positions[1], positions[2]]]) {
      expect(validateDailyPuzzleBlueprint({ ...designed, placementPositionsEn: invalid }, date, [source], version, options))
        .toBeUndefined();
    }
  });

  it("preserves distinct preferred positions before assigning a colliding candidate", () => {
    const placementPositionsEn: [string, string, string] = ["the left edge", "the center", "the right edge"];
    const layout = { ...rice, placementPositionsEn };
    const [first, second, third] = placementPositionsEn;
    // Carrot and whole shrimp prefer the first position. Green onion keeps the second.
    expect(assembleBlueprintPrompt(layout, ["whole_shrimp", "green_onion", "carrot"])?.positions)
      .toEqual([first, second, third]);
    // Bacon, bell pepper and corn prefer the center, so the three separate in canonical key order.
    expect(assembleBlueprintPrompt(layout, ["corn", "bell_pepper", "bacon"])?.positions)
      .toEqual([second, first, third]);
    const review = selectBlueprintReviewCombinations(layout)!;
    expect(review.slice(0, 4)).toEqual(selectBlueprintReviewCombinations(rice));
    expect(review[4]).toMatchObject({ ingredientKeys: ["bacon", "bell_pepper", "corn"], correctCount: 0, sameRoleCheck: true });
    expect(new Set(review.map(({ comboKey }) => comboKey)).size).toBe(5);
  });

  const layout: DailyPuzzleBlueprint = {
    ...rice, placementPositionsEn: ["the left edge", "the center", "the right edge"],
  };
  const layoutKeys = [...images.map(({ comboKey }) => comboKey), createHash("sha256")
    .update(JSON.stringify(["daily-blueprint-v1", "bacon+bell_pepper+corn"])).digest("hex")];

  it("keeps recognisable 깐풍기 with faint fixed garlic and scallions, but rejects a misleading garnish", () => {
    const keys = [
      "bell_pepper", "carrot", "zucchini", "corn", "lettuce", "mussel",
      "bacon", "whole_shrimp", "enoki_mushroom", "soft_boiled_egg", "bean_sprouts", "cabbage",
    ];
    const dish = {
      ...layout, dishNameKo: "깐풍기", basePromptEn: "Fried chicken in spicy sauce with garlic and scallions.",
      correctKeys: keys.slice(0, 3), ingredients: keys.map((canonicalKey) => ({ canonicalKey, dishPromptEn: canonicalKey })),
    };
    const selections = [
      ["bell_pepper", "carrot", "zucchini"], ["carrot", "corn", "zucchini"], ["corn", "lettuce", "zucchini"],
      ["corn", "lettuce", "mussel"], ["bacon", "bell_pepper", "corn"],
    ];
    const evidence = placementEvidence(selections.map((set) => createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", set.join("+")])).digest("hex")), selections);
    evidence.reason = "닭고기와 소스, 세 교체와 같은 역할의 단서는 유지되고 고정 마늘과 파만 흐릿합니다.";
    evidence.images[3].garnish = "incidental";
    expect(decodeVisualEvidence(evidence, dish)).toMatchObject({
      review: { passed: true, assessment: { grade: "WARNING", total: 81 } },
    });
    evidence.images[3].garnish = "none";
    evidence.images[4].ingredients[0].visibility = "missing";
    evidence.replacements[0].distinction = "uncertain";
    expect(decodeVisualEvidence(evidence, dish)).toMatchObject({ review: { assessment: { grade: "WARNING" } } });
    evidence.images[3].garnish = "misleading";
    expect(decodeVisualEvidence(evidence, dish)).toMatchObject({ review: { passed: false, assessment: { grade: "REWORK" } } });
  });

  it("orders eligible sets by points, visibility and original, excluding even perfect unresolved sets", () => {
    function candidate(generationId: string, visibility: number, distinction: number, missing = false) {
      const evidence = placementEvidence(layoutKeys);
      evidence.scores = { visibility, distinction, consistency: 20, finish: 10 };
      if (missing) evidence.images[0].ingredients[0].visibility = "substituted";
      const decoded = decodeVisualEvidence(evidence, layout);
      if (decoded?.status !== "reviewed") throw new Error("Expected review");
      return { generationId, defectsResolved: true, resolution: "확인", verdict: decoded.review };
    }
    const original = candidate("original", 30, 20);
    const moreVisible = candidate("revised", 31, 19);
    const better = candidate("revised", 26, 25);
    const broken = candidate("revised", 40, 30, true);
    expect(original.verdict.assessment).toMatchObject({ grade: "PASS", total: 80 });
    expect(selectVisualWinner([original, better])).toBe(better);
    expect(selectVisualWinner([original, moreVisible])).toBe(moreVisible);
    expect(selectVisualWinner([original, candidate("revised", 30, 20)])).toBe(original);
    expect(selectVisualWinner([original, broken])).toBe(original);
    expect(selectVisualWinner([{ ...original, defectsResolved: false }, broken])).toBeUndefined();
    expect(selectVisualWinner([candidate("low", 0, 0)])?.generationId).toBe("low");
  });

  it("retries malformed five-photo evidence instead of turning it into a warning", async () => {
    const photos = layoutKeys.map((comboKey, index) => ({ comboKey, imageUrl: `https://assets.example.test/${index}.webp` }));
    for (const corrupt of [
      (set: ReturnType<typeof placementEvidence>) => { set.images[4].comboKey = layoutKeys[0]; },
      (set: ReturnType<typeof placementEvidence>) => { set.images[0].ingredients[0].canonicalKey = "corn"; },
      (set: ReturnType<typeof placementEvidence>) => { set.images[1].ingredients.pop(); },
      (set: ReturnType<typeof placementEvidence>) => { set.replacements[1].fromComboKey = layoutKeys[0]; },
      (set: ReturnType<typeof placementEvidence>) => { set.scores.visibility = 41; },
      (set: ReturnType<typeof placementEvidence>) => { set.images[3].ingredients[1].observation = " "; },
    ]) {
      const evidence = placementEvidence(layoutKeys);
      corrupt(evidence);
      const client = new OpenAIRecipeClient(async () => Response.json(completedRecipe(evidence)));
      await expect(client.reviewBlueprintImages("pinned", layout, photos, AbortSignal.timeout(5000)))
        .rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
    }
  });

  it("selects and hashes four nested combinations without changing the existing ordering", () => {
    const combinations = selectBlueprintReviewCombinations(rice)!;
    expect(combinations.map(({ comboKey }) => comboKey)).toEqual(images.map(({ comboKey }) => comboKey));
    expect(combinations.map(({ ingredientKeys }) => ingredientKeys)).toEqual(selected);
    expect(combinations.map(({ correctCount }) => correctCount)).toEqual([3, 2, 1, 0]);
    for (const [index, keys] of selected.entries()) {
      expect(keys.filter((key) => rice.correctKeys.includes(key))).toHaveLength(3 - index);
      if (index > 0) expect(keys.filter((key) => selected[index - 1].includes(key))).toHaveLength(2);
    }
    expect(selectBlueprintReviewCombinations({ ...rice, correctKeys: ["invalid", ...rice.correctKeys.slice(1)] }))
      .toBeUndefined();
  });

  it("sends the actual photos in key order and accepts grounded verdicts in any response order", async () => {
    const request = vi.fn<typeof fetch>(async () =>
      Response.json(completedRecipe({ ...passedReview, images: [...passedReview.images].reverse() })));
    const client = new OpenAIRecipeClient(request);
    const signal = AbortSignal.timeout(5000);
    await expect(client.reviewBlueprintImages("pinned", rice, [...images].reverse(), signal)).resolves.toEqual(passedReview);
    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init?.signal).toBe(signal);
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: "pinned", store: false,
      text: { format: { name: "daily_food_blueprint_image_review", strict: true, schema: { additionalProperties: false } } },
    });
    expect(body.instructions).toContain("including correctCount 0");
    expect(body.instructions).toContain("the exact dish named by the full menu title");
    expect(body.instructions).toMatch(/First judge the first photo, the target \(correctCount 3\), on its own[\s\S]*title alone, before\s+consulting the intended composition or comparing photos[\s\S]*Assess clue visibility separately from dish recognition[\s\S]*Compare adjacent photos/);
    expect(body.instructions).toMatch(/Fail the target if missing familiar fixed cues,[\s\S]*an unsuitable vessel or presentation undermine recognition/);
    expect(body.instructions).toContain("Accept customary variations, natural sections and traditional plating");
    expect(body.instructions).toMatch(/Note an easy clue as advice[\s\S]*makes the serving implausible or the comparison\s+misleading/);
    expect(body.instructions).toContain("Each intentionally replaces one ingredient");
    expect(body.instructions).toContain("the fixed base and the two unchanged ingredients remain recognizable");
    expect(body.instructions).toContain("report the serving judgment and the clue assessment separately");
    const [{ role, content: [caption, ...photos] }] = body.input;
    expect(role).toBe("user");
    expect(caption.type).toBe("input_text");
    expect(photos).toEqual(images.map(({ imageUrl }) => ({ type: "input_image", image_url: imageUrl, detail: "high" })));
    const { combinations, ...metadata } = JSON.parse(caption.text);
    expect(metadata).toEqual({
      puzzleDate: date, dishNameKo: rice.dishNameKo, basePromptEn: rice.basePromptEn, scenePromptEn: rice.scenePromptEn,
    });
    expect(combinations).toEqual(selected.map((keys, index) => ({
      comboKey: images[index].comboKey, correctCount: 3 - index,
      ingredients: keys.map((key) => ({
        ...rice.ingredients.find(({ canonicalKey }) => canonicalKey === key),
        nameEn: officialCatalog.find((item) => item.key === key)?.nameEn,
      })),
    })));
  });

  it.each([
    ["missing photo", images.slice(1)],
    ["wrong combination", [{ ...images[0], comboKey: "unexpected" }, ...images.slice(1)]],
    ["duplicate URL", [{ ...images[0], imageUrl: images[1].imageUrl }, ...images.slice(1)]],
    ["untrusted host", [{ ...images[0], imageUrl: "https://elsewhere.example.test/fake.webp" }, ...images.slice(1)]],
    ["signed URL", [{ ...images[0], imageUrl: `${images[0].imageUrl}?signature=secret` }, ...images.slice(1)]],
  ] as const)("rejects %s before contacting the provider", async (_case, candidates) => {
    const request = vi.fn<typeof fetch>();
    const client = new OpenAIRecipeClient(request);
    await expect(client.reviewBlueprintImages("pinned", rice, candidates, AbortSignal.timeout(5000)))
      .rejects.toMatchObject({ reason: "openai_invalid", retryable: false });
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ["duplicate verdict", { ...passedReview, images: [passedReview.images[1], ...passedReview.images.slice(1)] }],
    ["conflicting verdicts", { ...failedReview, passed: true, correction: null }],
    ["no correction", { ...failedReview, correction: null }],
    ["blank reason", { ...passedReview, reason: "  " }],
    ["foreign combination", { ...passedReview, images: [
      { ...passedReview.images[0], comboKey: "foreign" }, ...passedReview.images.slice(1),
    ] }],
  ])("treats %s as retryable invalid output", async (_case, result) => {
    const client = new OpenAIRecipeClient(async () => Response.json(completedRecipe(result)));
    await expect(client.reviewBlueprintImages("pinned", rice, images, AbortSignal.timeout(5000)))
      .rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
  });

  it.each([
    () => Response.json(completedRecipe({
      ...failedReview, images: [{ ...failedReview.images[0], passed: null }, ...failedReview.images.slice(1)],
    })),
    () => Response.json({ error: { code: "failed_to_download_image" } }, { status: 400 }),
  ])("treats an inaccessible or unreadable photo as a retryable availability error", async (response) => {
    const client = new OpenAIRecipeClient(async () => response());
    const attempt = client.reviewBlueprintImages("pinned", rice, images, AbortSignal.timeout(5000));
    await expect(attempt).rejects.toBeInstanceOf(OpenAIBlueprintImageUnavailableError);
    await expect(attempt).rejects.toMatchObject({ reason: "openai_request", retryable: true });
  });

  it("keeps an interrupted image review retryable", async () => {
    const signal = AbortSignal.abort(new DOMException("Timed out", "TimeoutError"));
    const client = new OpenAIRecipeClient(async (_input, init) => {
      init?.signal?.throwIfAborted();
      throw new Error("Expected the caller's abort signal");
    });
    await expect(client.reviewBlueprintImages("pinned", rice, images, signal))
      .rejects.toMatchObject({ reason: "openai_request", retryable: true });
  });

  it("uses the failed review and all four photos to revise the same menu under existing validation", async () => {
    const opening = "Yangzhou fried rice is served in a low mound on a wide porcelain plate.";
    const payload = {
      ...blueprintResponsePayload(rice),
      basePromptEn: `${opening} Loose, glossy golden grains are tossed with bright green peas.`,
      scenePromptEn: "Frame the whole dish from a three-quarter angle in soft daylight against a plain background.",
    };
    const request = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => Response.json(completedRecipe(failedReview)))
      .mockImplementationOnce(async () => Response.json(completedRecipe({ ...payload, sourceId: dessertSource.id })))
      .mockImplementationOnce(async () => Response.json(completedRecipe(payload)));
    const client = new OpenAIRecipeClient(request);
    const signal = AbortSignal.timeout(5000);
    const review = await client.reviewBlueprintImages("pinned", rice, images, signal);
    expect(review).toEqual(failedReview);
    await expect(client.reviseBlueprintAfterVisualReview("pinned", dessertSource, rice, images, review, signal))
      .rejects.toMatchObject({ reason: "openai_invalid", retryable: false });
    await expect(client.reviseBlueprintAfterVisualReview("pinned", riceSource, rice, images,
      { ...passedReview, passed: true }, signal)).rejects.toMatchObject({ reason: "openai_invalid", retryable: false });
    await expect(client.reviseBlueprintAfterVisualReview("pinned", riceSource, rice, images, review, signal))
      .rejects.toBeInstanceOf(OpenAIBlueprintValidationError);
    const revised = await client.reviseBlueprintAfterVisualReview("pinned", riceSource, rice, images, review, signal);
    expect(revised).toEqual({
      ...rice, basePromptEn: payload.basePromptEn, scenePromptEn: payload.scenePromptEn,
      ingredients: [...payload.answerIngredients, ...payload.distractorIngredients],
    });
    expect(assembleBlueprintPrompt(revised, revised.correctKeys)?.prompt.split("\n")).toEqual([
      payload.basePromptEn,
      ...selected[0].map((key) => payload.answerIngredients.find(({ canonicalKey }) => canonicalKey === key)!.dishPromptEn),
      payload.scenePromptEn,
    ]);
    expect(request).toHaveBeenCalledTimes(3);
    const [, revision] = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    const [caption, ...photos] = revision.input[0].content;
    expect(revision.instructions).toContain("The single supplied menu is fixed");
    expect(revision.instructions).toContain("First plan a complete, recognizable, ready-to-serve dish before dividing it into fixed and variable parts");
    expect(revision.instructions).toMatch(/Mentally remove\s+the three answers from the planned serving/);
    expect(revision.instructions).toContain("Start the first sentence of basePromptEn with the exact dish's conventional English name");
    expect(revision.instructions).toMatch(/Start with the first photo \(the target\) on its own[\s\S]*If it fails\s+as a plausible serving, rebuild the complete dish before revisiting the candidates/);
    expect(revision.instructions).toMatch(/In the revised basePromptEn, keep the exact\s+dish name and its authentic serving vessel or style in the first sentence/);
    expect(revision.instructions).toContain("Use scenePromptEn for camera angle, framing, lighting and background");
    expect(revision.instructions).not.toMatch(/serving vessel[^.]* in scenePromptEn/);
    expect(revision.instructions).toContain("only those three parts vary");
    expect(revision.instructions).toContain("repair specific clue and single-change comparison failures");
    expect(revision.instructions).toContain("Re-establish the three ordered answer-to-distractor pairings");
    expect(JSON.parse(caption.text)).toMatchObject({
      puzzleDate: date, menuCandidates: [{ sourceId: rice.sourceId, dishNameKo: rice.dishNameKo }],
      priorBlueprint: rice, visualReview: failedReview,
      combinations: images.map(({ comboKey }, index) => ({ comboKey, correctCount: 3 - index })),
    });
    expect(photos).toEqual(images.map(({ imageUrl }) => ({ type: "input_image", image_url: imageUrl, detail: "high" })));
  });
});
