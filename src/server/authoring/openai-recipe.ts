import { z } from "zod";

import {
  authoredRecipeSchema,
  canonicalAuthoredRecipeSchema,
  parseAuthoredRecipe,
  pixelAuthoredRecipeSchema,
  threeSlotAuthoredRecipeSchema,
} from "./recipe-contract";
import type { CatalogIngredient } from "./ingredient-catalog";
import type { GroundedRecipeSource } from "./recipe-sources";

export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";

function responseSchema(schema: z.ZodType) {
  const { $schema: _schemaVersion, ...format } = z.toJSONSchema(schema, { target: "draft-7" });
  return format;
}

const recipeSchema = responseSchema(authoredRecipeSchema);
const threeSlotRecipeSchema = responseSchema(threeSlotAuthoredRecipeSchema);
const pixelRecipeSchema = responseSchema(pixelAuthoredRecipeSchema);

function instructions(isThreeSlot: boolean, isIngredientPool: boolean, pixel: boolean) {
  const [slots, options, distractors, otherSlots] = isThreeSlot
    ? ["three", "four", "three", "two"]
    : ["five", "five", "four", "four"];
  const fixedCueRule = pixel
    ? `
The two fixedFoodTagsEn phrases stay present in every photo. Do not reuse either as a choice's foodTag.
Keep the twelve photo tags distinct and specific about how each ingredient appears in the finished dish.
Different ingredients can look alike, including when their icons have similar silhouettes.`
    : isThreeSlot
    ? `
The two fixedFoodTagsEn phrases stay present in every image.
Never use either as an option, rephrase it as an option, or include it inside another tag.
Keep all option tags distinct across slots. Exclude seasonings or components that cannot be pointed to in the finished dish.
Reject obvious synonyms and near-synonyms in either language even when their labels differ.

For an egg-state slot, build four visibly different silhouettes.
One example set uses an intact central yolk, a halved hard-boiled egg, thin egg ribbons, and cut omelette strips.
Make the ribbons wispy and curled and the strips thick and straight.
Keep the fixed answer verbatim and pick three alternatives with their own visible shapes or cuts.
Exclude doneness or subjective differences without a distinct visible shape or cut.
Soft and fully cooked yolks with the same intact silhouette count as one clue.
Treat yolk dissolved into broth and yolk broken and spread into broth as the same clue.

For green garnishes, choose distinct silhouettes or cuts.
Examples include hollow scallion rings, long chive batons, whole lobed cilantro leaves, and broad perilla ribbons.
Exclude two finely chopped green garnishes that would have the same outline in the photo.`
    : "";
  const publicReview = pixel
    ? `For each of the twelve choices, including the fixed answers, supply a shortLabel and a pixelPrompt in addition to label and foodTag.
shortLabel is the Korean ingredient name shown on reveal. Use a plain ingredient noun of at most 16 characters, such as 부추, 쪽파, 대파, or 달걀.
Do not include cut, cooking state, placement, or descriptive adjectives in shortLabel. Keep those details in foodTag.
Use twelve different ingredient names and twelve distinct pixelPrompt values. Do not make different cuts or preparations of the same ingredient separate choices.
For each fixed answer, copy shortLabel and pixelPrompt exactly from its answer.pixel input.
The twelve shortLabel values must refer to different ingredients, including after removing spacing and punctuation.
Do not list synonyms such as 달걀 and 계란 as separate choices.
pixelPrompt is a singular English noun phrase of at most 60 characters describing this choice on its own, such as "black mussel" or "green scallion".
Use the singular form, for example thin green onion instead of thin green onions.
Keep pixelPrompt focused on the ingredient, without text, art style, background, plates, or the rest of the dish.
Keep foodTag separate and specific to the dish photo, including how the clue sits in the dish when relevant.
Give the blind reviewer only the target photo and the twelve shuffled pixel icons.`
    : isIngredientPool
    ? `Every Korean choice label must be distinct across all twelve options, including labels that differ only by spacing or punctuation.
Write each choice label so it makes sense when shown alone, without its slot label.
Before publication, give the blind reviewer only the target photo and the twelve shuffled Korean choice labels.
Accept any three distinct choices per guess, including choices from the same internal role, and give correctness feedback per choice.`
    : `Before publication, an independent blind reviewer should get only the target photo and public Korean slot labels and choices.
Give per-slot correctness feedback after each guess.`;
  const visibleDifference = pixel
    ? "The options can resemble each other. Preserve the real answer and use plausible replacements."
    : "Avoid near-identical choices such as white sandwich bread and milk bread or two similar brown sauces.";
  const substitutionCheck = pixel
    ? "Keep all other parts of the dish coherent, even for replacements with subtle visible differences."
    : "If the difference is ambiguous, revise the distractors in that slot and recheck the substitution.";
  return `Complete one Korean daily food puzzle using the fixed recipe in the input.
Copy menuName and the ${slots} food-specific slot roles exactly, preserving their order.
For each slot, copy its fixed answer label and foodTag exactly into one option and point answerIndex to it.
Return exactly ${options} distinct choices per slot: one correct choice and ${distractors} plausible distractors, with one 0-based answerIndex.
Vary answer positions across slots.

Each distractor must plausibly replace the correct choice in the same visible role and still belong in that dish.
For a pasta noodle-shape slot, rigatoni tubes, fusilli spirals, farfalle bows, spaghetti strands, and conchiglie shells are interchangeable but visibly distinct.
The fixed answer is the clue the player can point to in the target photo, such as the food's color, shape, surface texture, or visible cooking result.
${visibleDifference}${fixedCueRule}

Use Korean for menuName, slot labels, and choice labels. Keep the menu name out of the public labels.
Use one short English food phrase per foodTag describing the visible ingredient, cooking result, sauce, or topping.
Good phrases include black squid-ink bun, green pesto coating, red strawberry slices, toasted almond flakes, and milky white broth.
Exclude taste, aroma, hidden ingredients, and quality claims such as delicious, smoky aroma, hidden pinch of salt, and premium quality.
Exclude non-food details such as overhead shot, soft daylight, wooden tabletop, rustic mood, and white ceramic bowl.

Before returning the draft, substitute each distractor into just its own slot and keep the other ${otherSlots} choices fixed.
The substitution should change only that slot's visible clue and leave a coherent dish.
For image review, compare with the same model, seed, and output settings.
${substitutionCheck}

${publicReview} Keep the answer key, menu name, English tags, and prompt hidden.
The reviewer must solve the puzzle in at most three guesses and identify the visible clues.
${pixel ? "" : "Repeat the review after replacing ambiguous distractors."}`.trimEnd();
}

const canonicalInstructions = `Complete one Korean daily food puzzle using the pinned recipe and ingredient catalog.
Copy menuName and the three slot labels exactly, in order. Each slot has four options and a zero-based answerIndex.
In each slot, copy the fixed answer's ingredientKey and foodTag verbatim, then choose three plausible substitutes for that visible role.
Vary the position of the fixed answer. Across all slots use twelve different registered ingredientKey values and twelve distinct foodTag values.
Choose only ingredients from the supplied catalog. Use each key exactly as listed.
For each option, return only ingredientKey and foodTag. The server attaches the catalog's Korean name and icon.

For each substitute, write a short English foodTag describing how that ingredient appears in this dish photo.
Keep the tag faithful to the chosen ingredient, using visible shape, color, cut, or surface texture where relevant.
Imagine replacing only that ingredient while the other two clues stay fixed. The dish should still look coherent and the changed clue should be visible.
The fixedFoodTagsEn phrases remain in every photo. Keep them and their close equivalents out of the choices.
Exclude taste, aroma, hidden seasonings, camera, lighting, background, props, and dishware from foodTag.`;

const responseEnvelope = z.object({
  status: z.string(),
  output: z.array(z.object({
    type: z.string(),
    status: z.string().optional(),
    content: z.unknown().optional(),
  })),
});
const messageContent = z.array(z.discriminatedUnion("type", [
  z.object({ type: z.literal("output_text"), text: z.string() }),
  z.object({ type: z.literal("refusal") }),
]));

export class OpenAIRecipeError extends Error {
  constructor(readonly reason: "openai_invalid" | "openai_refused" | "openai_incomplete" | "openai_request",
    readonly retryable = false) {
    super(reason);
  }
}

export function readOpenAIRecipe(response: unknown, source: GroundedRecipeSource, pixel = false,
  catalog?: readonly CatalogIngredient[],
) {
  const envelope = responseEnvelope.safeParse(response);
  if (!envelope.success) throw new OpenAIRecipeError("openai_invalid");
  if (envelope.data.status !== "completed") throw new OpenAIRecipeError("openai_incomplete");

  const texts: string[] = [];
  for (const item of envelope.data.output) {
    if (item.type !== "message") continue;
    if (item.status && item.status !== "completed") throw new OpenAIRecipeError("openai_incomplete");
    const content = messageContent.safeParse(item.content);
    if (!content.success) throw new OpenAIRecipeError("openai_invalid");
    for (const part of content.data) {
      if (part.type === "refusal") throw new OpenAIRecipeError("openai_refused");
      texts.push(part.text);
    }
  }

  if (texts.length !== 1) throw new OpenAIRecipeError("openai_invalid");
  let payload: unknown;
  try {
    payload = JSON.parse(texts[0]);
  } catch {
    throw new OpenAIRecipeError("openai_invalid");
  }
  const recipe = parseAuthoredRecipe(payload, source, pixel, catalog);
  if (!recipe) throw new OpenAIRecipeError("openai_invalid");
  return recipe;
}

export class OpenAIRecipeClient {
  constructor(private readonly request: typeof fetch = fetch) {}

  async create(
    model: string, puzzleDate: string, source: GroundedRecipeSource, signal: AbortSignal,
    pixel = false, catalog?: readonly CatalogIngredient[],
  ) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey?.trim()) throw new OpenAIRecipeError("openai_request");
    const isThreeSlot = source.slots.length === 3;
    const ingredientKeys = catalog?.map(({ key }) => key);
    if (ingredientKeys && (ingredientKeys.length < 12 ||
      source.slots.some(({ answer }) => !answer.ingredientKey || !ingredientKeys.includes(answer.ingredientKey)))) {
      throw new OpenAIRecipeError("openai_invalid");
    }
    const recipe = {
      menuName: source.menuName,
      slots: catalog ? source.slots.map(({ label, answer }) => ({
        label, answer: { ingredientKey: answer.ingredientKey, foodTag: answer.foodTag },
      })) : source.slots,
      ...(isThreeSlot ? { fixedFoodTagsEn: source.fixedFoodTagsEn } : {}),
    };

    const ingredientCatalog = catalog?.map(({ key, label, pixelPrompt }) => ({ ingredientKey: key, label, pixelPrompt }));
    const schema = ingredientKeys
      ? responseSchema(canonicalAuthoredRecipeSchema(ingredientKeys))
      : pixel ? pixelRecipeSchema : isThreeSlot ? threeSlotRecipeSchema : recipeSchema;

    let response: Response;
    try {
      response = await this.request("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          instructions: catalog ? canonicalInstructions : instructions(isThreeSlot, source.mode === "ingredient-pool", pixel),
          input: JSON.stringify({ puzzleDate, recipe, ingredientCatalog }),
          store: false,
          text: { format: {
            type: "json_schema",
            name: "daily_food_puzzle",
            strict: true,
            schema,
          } },
        }),
        signal,
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw new OpenAIRecipeError("openai_request", true);
    }
    if (!response.ok) {
      throw new OpenAIRecipeError("openai_request",
        response.status === 408 || response.status === 429 || response.status >= 500);
    }

    let body: string;
    try {
      body = await response.text();
    } catch {
      throw new OpenAIRecipeError("openai_request", true);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      throw new OpenAIRecipeError("openai_invalid");
    }
    return readOpenAIRecipe(payload, source, pixel, catalog);
  }
}
