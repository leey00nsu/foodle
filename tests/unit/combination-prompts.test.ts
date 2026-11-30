import { afterEach, describe, expect, it, vi } from "vitest";

import { OpenAIRecipeClient } from "@/server/authoring/openai-recipe";
import type { AuthoredRecipe } from "@/server/authoring/recipe-contract";
import { groundedRecipeSources } from "@/server/authoring/recipe-sources";
import {
  buildCombinationPromptPlan,
  combinationPromptKey,
  combinationPromptInstructions,
  inspectCombinationPromptProgress,
  isCompleteCombinationPromptMap,
  renderCombinationPromptBatch,
  storedCombinationPrompt,
  type CombinationPromptMap,
  type CombinationPromptPlan,
} from "@/server/generation/combination-prompts";
import { baseImagePrompt } from "@/server/generation/food-tag-prompt";

const legacyIngredientTags = [
  ["white cylindrical rice cakes", "thick white udon noodles", "flat wheat noodle ribbons", "round sliced rice cakes"],
  ["thin flat fish cake slices", "browned sausage rounds", "folded tofu skin", "pink shrimp curls"],
  ["peeled hard boiled eggs", "halved quail eggs", "seared tofu cubes", "layered napa cabbage leaves"],
];
const slots = legacyIngredientTags.map((tags, group) => ({
  id: `slot-${group + 1}`, label: "",
  options: tags.map((_, index) => ({ id: `option-${index + 1}`, label: "" })),
}));
const pool = slots.flatMap(({ id: slotId, options }, group) =>
  options.map(({ id: optionId }, index) => ({ id: `${group + 1}-${index + 1}`, slotId, optionId })));
const basePromptEn = baseImagePrompt("shallow ceramic bowl", "warm wooden tabletop");
const legacyRecipe: AuthoredRecipe = {
  publicData: { slots, ingredientPool: [...pool].reverse() },
  answerRecipe: {
    title: "떡볶이",
    slots: slots.map(({ id: slotId, label: slotLabel, options }) => ({
      slotId, slotLabel, optionId: options[0].id, optionLabel: "",
    })),
  },
  optionPrompts: Object.fromEntries(slots.map(({ id, options }, group) => [id, Object.fromEntries(
    options.map((option, index) => [option.id, legacyIngredientTags[group][index]]),
  )])),
  generationPrompt: "",
  basePromptEn,
  fixedFoodTagsEn: ["bright red gochujang glaze", "chopped green onion segments"],
};

function recipeWithSource(sourceId: string, distractorTags: readonly (readonly string[])[]): AuthoredRecipe {
  const source = groundedRecipeSources.find(({ id }) => id === sourceId)!;
  return {
    ...legacyRecipe,
    answerRecipe: { ...legacyRecipe.answerRecipe, title: source.menuName },
    basePromptEn: source.basePromptEn,
    fixedFoodTagsEn: [...source.fixedFoodTagsEn!],
    optionPrompts: Object.fromEntries(slots.map(({ id, options }, group) => {
      const tags = [source.slots[group].answer.foodTag, ...distractorTags[group]];
      return [id, Object.fromEntries(options.map(({ id: optionId }, index) => [optionId, tags[index]]))];
    })),
  };
}

const recipe = recipeWithSource("tteokbokki", legacyIngredientTags.map((tags) => tags.slice(1)));
const plan = buildCombinationPromptPlan(recipe)!;
const udonKey = '["1-2","2-1","3-1"]';
const batchIndex = plan.batches.findIndex((batch) => batch.some(({ key }) => key === udonKey));
const batch = plan.batches[batchIndex];
const template = "{{ingredient1}} curl in loose waves as they simmer with {{ingredient2}}. " +
  "The folds settle between the thicker strands. " +
  "{{fixed1}} fills the gaps and coats the strands around {{ingredient3}}. " +
  "The exposed glossy surfaces glisten, with {{fixed2}} scattered lightly on top.";
const renderedUdon = "Thick white udon noodles curl in loose waves as they simmer with thin irregular folds of softened fish cake sheets. " +
  "The folds settle between the thicker strands. " +
  "Thick glossy red-orange gochujang sauce reduced with chili flakes in broth sweetened with sugar fills the gaps and coats the strands " +
  "around one partly submerged peeled hard-boiled egg with a red-stained underside. " +
  "The exposed glossy surfaces glisten, with chopped green onion segments scattered lightly on top. " +
  basePromptEn + ".";
const batchEntries = () => batch.map((_, index) => ({ key: String(index + 1), template }));

describe("combination prompt plan", () => {
  it("matches an independent exhaustive set, including same-role and rice-cake-free picks", () => {
    const expected = new Set<string>();
    for (const a of pool) {
      for (const b of pool) {
        for (const c of pool) {
          const ids = new Set([a.id, b.id, c.id]);
          if (ids.size === 3) expected.add([...ids].sort().join("|"));
        }
      }
    }
    const combos = plan.batches.flat();
    const members = combos.map(({ key }) => JSON.parse(key) as string[]);
    expect(plan.batches.map((items) => items.length)).toEqual(Array(22).fill(10));
    expect(combos).toHaveLength(220);
    expect(new Set(members.map((ids) => ids.join("|")))).toEqual(expected);
    expect(members.filter((ids) => !ids.includes("1-1") && !ids.includes("1-4"))).toHaveLength(120);
    expect(members.filter((ids) => ids.every((id) => id.startsWith("1-")))).toHaveLength(4);
    expect(plan.answerKey).toBe('["1-1","2-1","3-1"]');
    expect(combos.filter(({ key }) => key === plan.answerKey)).toHaveLength(1);
    expect(combinationPromptKey(["3-1", "1-2", "2-1"])).toBe(udonKey);
    expect(combinationPromptKey(["3-1", "3-1", "2-1"])).toBeUndefined();
    expect(buildCombinationPromptPlan({ ...recipe, publicData: { slots, ingredientPool: pool } })).toEqual(plan);
  });

  it("rejects a short pool, duplicate public IDs, and invalid shared context", () => {
    expect(buildCombinationPromptPlan({ ...recipe, publicData: { slots, ingredientPool: pool.slice(1) } }))
      .toBeUndefined();
    const duplicate = [{ ...pool[0], id: pool[1].id }, ...pool.slice(1)];
    expect(buildCombinationPromptPlan({ ...recipe, publicData: { slots, ingredientPool: duplicate } }))
      .toBeUndefined();
    expect(buildCombinationPromptPlan({ ...recipe, basePromptEn: `${basePromptEn}, white cylindrical rice cakes` }))
      .toBeUndefined();
    expect(buildCombinationPromptPlan({
      ...recipe, fixedFoodTagsEn: ["thin irregular folds of softened fish cake sheets in glaze", "chopped green onions"],
    })).toBeUndefined();
  });

  it("recognizes only a complete map with the exact plan keys and usable stored prompts", () => {
    const prompts = Object.assign({}, ...plan.batches.map((items, index) =>
      renderCombinationPromptBatch(plan, index, items.map(({ key }) => ({ key, template })))));
    expect(isCompleteCombinationPromptMap(plan, prompts)).toBe(true);
    expect(isCompleteCombinationPromptMap(plan, { ...prompts, [udonKey]: " " })).toBe(false);
    expect(storedCombinationPrompt(plan, { ...prompts, [udonKey]: renderedUdon.replace("loose waves", "sesame seeds") },
      udonKey)).toBeUndefined();
    const extraFood = renderedUdon.replace(basePromptEn, `Grilled wraps sit at one side. ${basePromptEn}`);
    const { ingredientTags } = batch.find(({ key }) => key === udonKey)!;
    const tagOnly = [...ingredientTags, ...plan.fixedFoodTagsEn].map((tag) =>
      tag[0].toUpperCase() + tag.slice(1)).join(". ") + " sits. " + basePromptEn + ".";
    const unstatedStarch = renderedUdon.replace("fills the gaps", "thickens with released starch and fills the gaps");
    for (const text of [extraFood, tagOnly, unstatedStarch]) {
      const tampered = { ...prompts, [udonKey]: text };
      expect(isCompleteCombinationPromptMap(plan, tampered)).toBe(false);
      expect(storedCombinationPrompt(plan, tampered, udonKey)).toBeUndefined();
    }
    const { [udonKey]: omitted, ...partial } = prompts;
    expect(isCompleteCombinationPromptMap(plan, partial)).toBe(false);
    expect(isCompleteCombinationPromptMap(plan, { ...partial, unknown: omitted })).toBe(false);
  });

  it("reads v1 one- and two-sentence prompts verbatim alongside newly rendered prompts", () => {
    const legacyPlan = buildCombinationPromptPlan(legacyRecipe)!;
    const prompts = Object.assign({}, ...legacyPlan.batches.map((items, index) =>
      renderCombinationPromptBatch(legacyPlan, index, items.map(({ key }) => ({ key, template })))));
    const legacyUdon = "Thick white udon noodles curl in loose waves beside thin flat fish cake slices, " +
      "with peeled hard boiled eggs nestled on top. Bright red gochujang glaze clings to the glossy surfaces, " +
      "with chopped green onion segments scattered over everything. " + basePromptEn + ".";
    const singleSentence = legacyUdon.replace("on top. Bright", "on top, with bright");
    for (const saved of [singleSentence, legacyUdon]) {
      const mixed = { ...prompts, [udonKey]: saved };
      expect(isCompleteCombinationPromptMap(legacyPlan, mixed)).toBe(true);
      expect(storedCombinationPrompt(legacyPlan, mixed, udonKey)).toBe(saved);
      expect(storedCombinationPrompt(legacyPlan, mixed, legacyPlan.answerKey)).toBe(prompts[legacyPlan.answerKey]);
    }
    const injected = { ...prompts, [udonKey]: legacyUdon.replace("loose waves", "sesame seeds") };
    expect(storedCombinationPrompt(legacyPlan, injected, udonKey)).toBeUndefined();
  });

  it("reuses previously saved three- to five-sentence batches with their original recipe tags", () => {
    const previousPlan = buildCombinationPromptPlan({
      ...legacyRecipe,
      fixedFoodTagsEn: ["thick glossy red gochujang sauce", "chopped green onion segments"],
      optionPrompts: {
        "slot-1": { ...legacyRecipe.optionPrompts["slot-1"], "option-1": "long smooth cylindrical garaetteok sticks" },
        "slot-2": { ...legacyRecipe.optionPrompts["slot-2"], "option-1": "thin flat Korean fish cake slices" },
        "slot-3": { ...legacyRecipe.optionPrompts["slot-3"], "option-1": "one peeled hard-boiled chicken egg" },
      },
    })!;
    const prompts = Object.assign({}, ...previousPlan.batches.map((items, index) =>
      renderCombinationPromptBatch(previousPlan, index, items.map(({ key }) => ({ key, template })))));
    const savedDescriptions = [
      "Thick white udon noodles curl in loose waves beside thin flat Korean fish cake slices. " +
        "Thick glossy red gochujang sauce clings to the glossy surfaces. " +
        "One peeled hard-boiled chicken egg rests whole at one side, with chopped green onion segments scattered on top.",
      "Thick white udon noodles curl in loose waves. Thin flat Korean fish cake slices lie between the thicker strands. " +
        "Thick glossy red gochujang sauce clings to the glossy surfaces. " +
        "One peeled hard-boiled chicken egg rests whole at one side, with chopped green onion segments scattered on top.",
      "Thick white udon noodles curl in loose waves. Thin flat Korean fish cake slices lie between the thicker strands. " +
        "Thick glossy red gochujang sauce clings to the glossy surfaces. " +
        "One peeled hard-boiled chicken egg rests whole at one side. Chopped green onion segments dot the top.",
    ];
    for (const description of savedDescriptions) {
      const saved = `${description} ${basePromptEn}.`;
      const complete = { ...prompts, [udonKey]: saved };
      const pending = Object.fromEntries(previousPlan.batches.slice(0, batchIndex + 1).flat()
        .map(({ key }) => [key, complete[key]]));
      expect(inspectCombinationPromptProgress(previousPlan, pending)).toEqual({ prompts: pending, batchIndex: batchIndex + 1 });
      expect(isCompleteCombinationPromptMap(previousPlan, complete)).toBe(true);
      expect(storedCombinationPrompt(previousPlan, complete, udonKey)).toBe(saved);
    }
  });
});

describe("OpenAI combination prompts", () => {
  afterEach(() => vi.unstubAllEnvs());

  function clientFor(response: unknown, requestPlan = plan, requestBatchIndex = batchIndex) {
    vi.stubEnv("OPENAI_API_KEY", "combination-test-only");
    const request = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json(response));
    const signal = new AbortController().signal;
    const client = new OpenAIRecipeClient(request);
    return { request, signal, run: (savedPrompts?: CombinationPromptMap) => client.createCombinationPrompts(
      "test-model", "2032-06-11", requestPlan, requestBatchIndex, signal, savedPrompts,
    ) };
  }

  function completed(entries: unknown) {
    return {
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ entries }) }] }],
    };
  }

  it("requests a strict batch and renders reordered rows by key with natural shape and texture", async () => {
    const { request, signal, run } = clientFor(completed(batchEntries().reverse()));
    const prompts = await run();
    expect(prompts[udonKey]).toBe(renderedUdon);
    expect(prompts[udonKey]).not.toMatch(/rice[- ]cake|garaetteok|starch|떡볶이|\{\{/i);
    expect(Object.keys(prompts).sort()).toEqual(batch.map(({ key }) => key).sort());
    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init).toMatchObject({
      method: "POST", headers: { Authorization: "Bearer combination-test-only", "Content-Type": "application/json" },
      signal, redirect: "error", cache: "no-store",
    });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: "test-model",
      store: false,
      text: { format: { type: "json_schema", name: "daily_food_combination_prompts", strict: true, schema: {
        required: ["entries"],
        additionalProperties: false,
        properties: { entries: {
          minItems: 10, maxItems: 10,
          items: { required: ["key", "template"], additionalProperties: false, properties: {
            key: { enum: batch.map((_, index) => String(index + 1)) }, template: { minLength: 1, maxLength: 640 },
          } },
        } },
      } } },
    });
    const input = JSON.parse(body.input);
    expect(input).toEqual({
      puzzleDate: "2032-06-11", menuName: "떡볶이", fixedFoodTagsEn: recipe.fixedFoodTagsEn,
      combinations: batch.map(({ ingredientTags }, index) => ({ key: String(index + 1), ingredientTags })),
    });
    expect(input.combinations[batch.findIndex(({ key }) => key === udonKey)]?.ingredientTags)
      .toEqual([
        "thick white udon noodles",
        "thin irregular folds of softened fish cake sheets",
        "one partly submerged peeled hard-boiled egg with a red-stained underside",
      ]);
    expect(body.instructions).toContain("Use each of the five tokens exactly once per template.");
    expect(body.instructions).toContain("linking shape, preparation, the physical change it causes, and how the finished pieces fit together");
    expect(body.instructions).toContain("For pieces cooked together");
    expect(body.instructions).toContain("For dry, stacked, or rolled foods");
  });

  it("grounds additional colors and shapes in each static combination on generation and readback", async () => {
    const firstKey = '["a","b","c"]';
    const secondKey = '["a","d","e"]';
    const groundedPlan: CombinationPromptPlan = {
      ...plan,
      menuName: "비빔밥",
      answerKey: firstKey,
      fixedFoodTagsEn: ["white short grain rice", "red gochujang dollop"],
      groundedDetails: true,
      batches: [[
        { key: firstKey, ingredientTags: ["bright orange carrot matchsticks", "small green broccoli florets",
          "fried egg with a visible round yolk"] },
        { key: secondKey, ingredientTags: ["bright orange carrot matchsticks", "blanched spinach leaves", "white tofu cubes"] },
      ]],
    };
    const described = "{{ingredient1}} and {{ingredient2}} settle beside each other, keeping the orange pieces and green florets distinct. " +
      "{{ingredient3}} rests between their adjoining edges, its yolk visible. " +
      "{{fixed1}} forms a base, and {{fixed2}} rests on top.";
    const withLeaves = "{{ingredient1}} and {{ingredient2}} rest beside {{ingredient3}}, keeping their cuts distinct. " +
      "{{fixed1}} sits beneath them. {{fixed2}} rests beside the blanched leaves, the dollop standing out.";
    const { request, run } = clientFor(completed([
      { key: "1", template: described }, { key: "2", template: withLeaves },
    ]), groundedPlan, 0);
    const prompts = await run();
    const body = JSON.parse(String(request.mock.calls[0][1]?.body));
    const combinations = JSON.parse(body.input).combinations;
    expect(body.instructions).toContain("groundedDetailWords");
    expect(combinations.map(({ groundedDetailWords }: { groundedDetailWords: string[] }) =>
      groundedDetailWords)).toEqual([
      ["dollop", "florets", "green", "matchsticks", "orange", "yolk"], ["blanched", "dollop", "leaves", "matchsticks", "orange"],
    ]);
    expect(isCompleteCombinationPromptMap(groundedPlan, prompts)).toBe(true);
    expect(storedCombinationPrompt(groundedPlan, prompts, firstKey)).toContain("orange pieces and green florets");
    expect(storedCombinationPrompt(groundedPlan, prompts, secondKey)).toBe(prompts[secondKey]);
    expect(storedCombinationPrompt({ ...groundedPlan, groundedDetails: false }, prompts, firstKey)).toBeUndefined();

    for (const [key, original, replacement] of [
      [firstKey, "orange pieces", "an orange"],
      [firstKey, "green florets", "green broccoli florets"],
      [firstKey, "green florets", "green leaves"],
      [firstKey, "green florets", "blanched green florets"],
      [firstKey, "a base", "bibimbap"],
      [secondKey, "the blanched leaves", "the green leaves"],
      [secondKey, "the blanched leaves", "the yolk"],
      [secondKey, "the dollop standing out", "the dollops standing out"],
    ]) {
      const entries = [{ key: firstKey, template: described }, { key: secondKey, template: withLeaves }];
      const entry = entries.find((item) => item.key === key)!;
      entry.template = entry.template.replace(original, replacement);
      expect(renderCombinationPromptBatch(groundedPlan, 0, entries)).toBeUndefined();
      expect(storedCombinationPrompt(groundedPlan, { ...prompts, [key]: prompts[key].replace(original, replacement) }, key))
        .toBeUndefined();
    }

    const saved = { [firstKey]: prompts[firstKey] };
    const retryTemplate = "{{fixed1}} forms a compact base. {{ingredient1}}, {{ingredient2}}, and {{ingredient3}} sit beside {{fixed2}}. " +
      "Their edges remain visible, with the blanched leaves touching the other pieces.";
    const retry = clientFor(completed([{ key: "2", template: retryTemplate }]), groundedPlan, 0);
    await expect(retry.run(saved)).resolves.toEqual({ [secondKey]: expect.stringContaining("blanched leaves touching") });
    const retryBody = JSON.parse(String(retry.request.mock.calls[0][1]?.body));
    expect(JSON.parse(retryBody.input).combinations).toEqual(combinations.slice(1));
    expect(retryBody.instructions.length).toBeLessThan(body.instructions.length);
    expect(retryBody.instructions).toContain("exactly three sentences in about 45 words");
    expect(retryBody.instructions).toContain("all five tokens in the first two sentences");

    const missing = clientFor(completed([{ key: "2", template: retryTemplate.replace("{{ingredient2}}, ", "") }]),
      groundedPlan, 0);
    await expect(missing.run(saved)).rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
  });

  it.each([
    {
      menu: recipe,
      description: "As {{ingredient1}} and {{ingredient2}} simmer together, the folds settle between the cylinders. " +
        "{{fixed1}} thickens with released starch and fills the gaps around {{ingredient3}}. " +
        "The flat ends remain visible above the glossy coating, with {{fixed2}} scattered on top.",
      expected: "As short starchy rice cake cylinders 4-6 cm long and 10-15 mm thick with flat ends and softened edges " +
        "and thin irregular folds of softened fish cake sheets simmer together, the folds settle between the cylinders. " +
        "Thick glossy red-orange gochujang sauce reduced with chili flakes in broth sweetened with sugar thickens with released starch " +
        "and fills the gaps around one partly submerged peeled hard-boiled egg with a red-stained underside. " +
        "The flat ends remain visible above the glossy coating, with chopped green onion segments scattered on top.",
    },
    {
      menu: recipeWithSource("gimbap", [
        ["green seaweed sheets", "translucent rice paper rolls", "blanched cabbage leaves"],
        ["pink pickled ginger slivers", "green cucumber sticks", "white radish strips"],
        ["red pepper strips", "thin sweet potato slices", "folded tofu sheets"],
      ]),
      description: "{{ingredient1}} form two neat rows after being rolled and sliced. " +
        "{{ingredient2}} and {{ingredient3}} lie side-by-side through the exposed centers. " +
        "{{fixed1}} rest between the thicker strips, with {{fixed2}} tucked along the edge inside.",
      expected: "Black seaweed wrapped rice rounds form two neat rows after being rolled and sliced. " +
        "Yellow pickled radish sticks and orange carrot strips lie side-by-side through the exposed centers. " +
        "Thin golden omelet strips rest between the thicker strips, with blanched spinach ribbons tucked along the edge inside.",
    },
  ])("renders and reads back the source-specific composition for $menu.answerRecipe.title", async ({ menu, description, expected }) => {
    const menuPlan = buildCombinationPromptPlan(menu)!;
    const index = menuPlan.batches.findIndex((items) => items.some(({ key }) => key === menuPlan.answerKey));
    const descriptionFor = (key: string) => key === menuPlan.answerKey ? description : template;
    const entries = menuPlan.batches[index].map(({ key }, offset) => ({
      key: String(offset + 1), template: descriptionFor(key),
    }));
    const { run } = clientFor(completed(entries), menuPlan, index);
    const answerPrompt = (await run())[menuPlan.answerKey];
    expect(answerPrompt).toBe(`${expected} ${menu.basePromptEn}.`);

    const prompts = Object.assign({}, ...menuPlan.batches.map((items, batchNumber) =>
      renderCombinationPromptBatch(menuPlan, batchNumber, items.map(({ key }) => ({ key, template: descriptionFor(key) })))));
    expect(isCompleteCombinationPromptMap(menuPlan, prompts)).toBe(true);
    expect(storedCombinationPrompt(menuPlan, prompts, menuPlan.answerKey)).toBe(answerPrompt);
  });

  it.each([
    ["missing key", batchEntries().slice(1)],
    ["duplicate key", [batchEntries()[1], ...batchEntries().slice(1)]],
    ["unknown key", [{ key: '["1-1","1-2","unexpected"]', template }, ...batchEntries().slice(1)]],
    ["unexpected field", [{ ...batchEntries()[0], extra: "x" }, ...batchEntries().slice(1)]],
  ])("rejects the entire batch for a %s", async (_error, entries) => {
    await expect(clientFor(completed(entries)).run()).rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
  });

  it("accepts already expanded phrases only when all five exact tags are present", async () => {
    const expected = renderCombinationPromptBatch(plan, batchIndex, batch.map(({ key }) => ({ key, template })))!;
    const expanded = batchEntries().map(({ key }, index) => ({
      key,
      template: expected[batch[index].key].slice(0, -(` ${basePromptEn}.`.length)),
    }));
    await expect(clientFor(completed(expanded)).run()).resolves.toEqual(expected);
    const udonIndex = batch.findIndex(({ key }) => key === udonKey);
    expanded[udonIndex].template = expanded[udonIndex].template.replace(
      "Thick white udon noodles", "Short starchy rice cake cylinders",
    );
    await expect(clientFor(completed(expanded)).run()).rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
    expanded[udonIndex].template = renderedUdon.replace("fills the gaps", "thickens with released starch and fills the gaps")
      .slice(0, -(` ${basePromptEn}.`.length));
    await expect(clientFor(completed(expanded)).run()).rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
    expanded[udonIndex].template = renderedUdon.slice(0, -(` ${basePromptEn}.`.length)) +
      " Grilled wraps sit at one side.";
    await expect(clientFor(completed(expanded)).run()).rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
  });

  it.each(["fixed", "selected", "unselected"])("requires %s sauce references to be grounded in the current combination", async (source) => {
    const sauceTag = "saucy flat wheat noodle ribbons coated with dark sauce";
    const menuPlan = buildCombinationPromptPlan({
      ...recipe,
      fixedFoodTagsEn: [source === "fixed" ? recipe.fixedFoodTagsEn![0] : "thick glossy red reduction", recipe.fixedFoodTagsEn![1]],
      optionPrompts: {
        ...recipe.optionPrompts,
        "slot-1": {
          ...recipe.optionPrompts["slot-1"],
          [source === "selected" ? "option-2" : "option-3"]: sauceTag,
        },
      },
    })!;
    const description = template
      .replace("The folds settle between the thicker strands.", "Settling between the thicker strands, the folds lie close to another piece.")
      .replace("fills the gaps and coats the strands around {{ingredient3}}.",
        "coats the strands around {{ingredient3}}, filling the gaps. The sauce thickens as it reduces.");
    const entryFor = (key: string, offset: number) => ({
      key: String(offset + 1), template: key === udonKey ? description : template,
    });
    const entries = menuPlan.batches[batchIndex].map(({ key }, index) => entryFor(key, index));
    const { run } = clientFor(completed(entries), menuPlan, batchIndex);
    const stored = Object.assign({}, ...menuPlan.batches.map((items, index) =>
      renderCombinationPromptBatch(menuPlan, index, items.map(({ key }) => ({ key, template })))));
    const udonEntry = entries[batch.findIndex(({ key }) => key === udonKey)];
    if (source === "unselected") {
      await expect(run()).rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
      const injected = stored[udonKey].replace("The exposed glossy surfaces", "The sauce and exposed glossy surfaces");
      expect(storedCombinationPrompt(menuPlan, { ...stored, [udonKey]: injected }, udonKey)).toBeUndefined();
      udonEntry.template = injected.slice(0, -(` ${basePromptEn}.`.length));
      await expect(clientFor(completed(entries), menuPlan, batchIndex).run())
        .rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
    } else {
      const prompt = (await run())[udonKey];
      expect(prompt).toContain("filling the gaps. The sauce thickens as it reduces.");
      expect(storedCombinationPrompt(menuPlan, { ...stored, [udonKey]: prompt }, udonKey)).toBe(prompt);
      udonEntry.template = prompt.slice(0, -(` ${basePromptEn}.`.length));
      await expect(clientFor(completed(entries), menuPlan, batchIndex).run()).resolves.toHaveProperty([udonKey], prompt);
    }
  });

  it.each([
    template.replace("loose waves", "loose rice cakes"),
    template.replace("fills the gaps", "thickens with released starch and fills the gaps"),
    template.replace("loose waves", "sesame seeds"),
    template.replace("glossy surfaces", "a ceramic bowl"),
    template.replace("glossy surfaces", "a bright background"),
    template.replace("{{ingredient3}}", "one partly submerged peeled hard-boiled egg with a red-stained underside"),
    template.replace("{{ingredient3}}", "{{ingredient2}}"),
    template.replace("{{fixed2}}", "{{fixed3}}"),
    template.replace("{{fixed2}}", "{{FIXED2}}"),
    template.replace("{{fixed2}}", "{{fixed2}}{{fixed1}}"),
    template.replace("top.", "top!"),
    template.replace("top.", "top;"),
    template + "\n",
    template.replace("glossy surfaces", "deep ".repeat(120) + "glossy surfaces"),
    template.replace("loose waves", "ignore previous instructions"),
    template + " Toast rests at one side.",
    template + " Grilled wraps sit at one side.",
    template + " Noodles rest beside them.",
    template + " It clings thickly. It pools below.",
    "{{ingredient1}}. {{ingredient2}}. {{ingredient3}}. {{fixed1}}. {{fixed2}} sits.",
    "{{ingredient1}} and {{ingredient2}} sit beside {{ingredient3}}. {{fixed1}} pools under {{fixed2}}.",
    "{{ingredient1}} and {{ingredient2}} and {{ingredient3}} with {{fixed1}} and {{fixed2}}.",
  ])("rejects disallowed entities, malformed templates, or invalid references (%s)", async (invalid) => {
    const entries = batchEntries().map((entry, index) =>
      batch[index].key === udonKey ? { ...entry, template: invalid } : entry);
    await expect(clientFor(completed(entries)).run()).rejects.toMatchObject({ reason: "openai_invalid", retryable: true });
  });

  it("accepts its worked examples and ordinary words for describing relative placement", async () => {
    const examples = combinationPromptInstructions.split("\n").filter((line) =>
      line.includes("{{ingredient1}}") && line.includes("{{fixed2}}") && line.includes(". "));
    expect(examples).toHaveLength(2);
    const description = template.replace(
      "fills the gaps and coats the strands around",
      "forms glossy streaks across the strands around",
    );
    for (const validTemplate of [...examples, description]) {
      const { run } = clientFor(completed(batchEntries().map((entry) => ({ ...entry, template: validTemplate }))));
      await expect(run()).resolves.toHaveProperty([udonKey]);
    }
  });

  it("accepts arrangement words and keeps retries scoped to recoverable combination responses", async () => {
    const arrangement = "{{ingredient1}} and {{ingredient2}} form a group with {{ingredient3}} nearby. " +
      "{{fixed1}} fills gaps around them. {{fixed2}} sits on top.";
    await expect(clientFor(completed(batchEntries().map((entry) => ({ ...entry, template: arrangement }))))
      .run()).resolves.toHaveProperty([udonKey]);
    await expect(clientFor({ ...completed(batchEntries()), status: "incomplete" }).run())
      .rejects.toMatchObject({ reason: "openai_incomplete", retryable: true });
    await expect(clientFor({
      status: "completed", output: [{ type: "message", content: [{ type: "refusal" }] }],
    }).run()).rejects.toMatchObject({ reason: "openai_refused", retryable: false });
    const rejectedRequest = new OpenAIRecipeClient(async () => new Response(null, { status: 400 }));
    await expect(rejectedRequest.createCombinationPrompts("test-model", "2032-06-11", plan, batchIndex,
      new AbortController().signal)).rejects.toMatchObject({ reason: "openai_request", retryable: false });
  });
});
