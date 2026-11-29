import { z } from "zod";

import { authoredRecipeSchema, parseAuthoredRecipe, threeSlotAuthoredRecipeSchema } from "./recipe-contract";
import type { GroundedRecipeSource } from "./recipe-sources";

export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";

function responseSchema(schema: typeof authoredRecipeSchema) {
  const { $schema: _schemaVersion, ...format } = z.toJSONSchema(schema, { target: "draft-7" });
  return format;
}

const recipeSchema = responseSchema(authoredRecipeSchema);
const threeSlotRecipeSchema = responseSchema(threeSlotAuthoredRecipeSchema);

function instructions(isThreeSlot: boolean, isIngredientPool: boolean) {
  const [slots, options, distractors, otherSlots] = isThreeSlot
    ? ["three", "four", "three", "two"]
    : ["five", "five", "four", "four"];
  const fixedCueRule = isThreeSlot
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
  const publicReview = isIngredientPool
    ? `Every Korean choice label must be distinct across all twelve options, including labels that differ only by spacing or punctuation.
Write each choice label so it makes sense when shown alone, without its slot label.
Before publication, give the blind reviewer only the target photo and the twelve shuffled Korean choice labels.
Accept any three distinct choices per guess, including choices from the same internal role, and give correctness feedback per choice.`
    : `Before publication, an independent blind reviewer should get only the target photo and public Korean slot labels and choices.
Give per-slot correctness feedback after each guess.`;
  return `Complete one Korean daily food puzzle using the fixed recipe in the input.
Copy menuName and the ${slots} food-specific slot roles exactly, preserving their order.
For each slot, copy its fixed answer label and foodTag exactly into one option and point answerIndex to it.
Return exactly ${options} distinct choices per slot: one correct choice and ${distractors} plausible distractors, with one 0-based answerIndex.
Vary answer positions across slots.

Each distractor must plausibly replace the correct choice in the same visible role and still belong in that dish.
For a pasta noodle-shape slot, rigatoni tubes, fusilli spirals, farfalle bows, spaghetti strands, and conchiglie shells are interchangeable but visibly distinct.
The fixed answer is the clue the player can point to in the target photo, such as the food's color, shape, surface texture, or visible cooking result.
Avoid near-identical choices such as white sandwich bread and milk bread or two similar brown sauces.${fixedCueRule}

Use Korean for menuName, slot labels, and choice labels. Keep the menu name out of the public labels.
Use one short English food phrase per foodTag describing the visible ingredient, cooking result, sauce, or topping.
Good phrases include black squid-ink bun, green pesto coating, red strawberry slices, toasted almond flakes, and milky white broth.
Exclude taste, aroma, hidden ingredients, and quality claims such as delicious, smoky aroma, hidden pinch of salt, and premium quality.
Exclude non-food details such as overhead shot, soft daylight, wooden tabletop, rustic mood, and white ceramic bowl.

Before returning the draft, substitute each distractor into just its own slot and keep the other ${otherSlots} choices fixed.
The substitution should change only that slot's visible clue and leave a coherent dish.
For image review, compare with the same model, seed, and output settings.
If the difference is ambiguous, revise the distractors in that slot and recheck the substitution.

${publicReview} Keep the answer key, menu name, English tags, and prompt hidden.
The reviewer must solve the puzzle in at most three guesses and identify the visible clues.
Repeat the review after replacing ambiguous distractors.`;
}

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

export function readOpenAIRecipe(response: unknown, source: GroundedRecipeSource) {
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
  const recipe = parseAuthoredRecipe(payload, source);
  if (!recipe) throw new OpenAIRecipeError("openai_invalid");
  return recipe;
}

export class OpenAIRecipeClient {
  constructor(private readonly request: typeof fetch = fetch) {}

  async create(model: string, puzzleDate: string, source: GroundedRecipeSource, signal: AbortSignal) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey?.trim()) throw new OpenAIRecipeError("openai_request");
    const isThreeSlot = source.slots.length === 3;
    const recipe = {
      menuName: source.menuName,
      slots: source.slots,
      ...(isThreeSlot ? { fixedFoodTagsEn: source.fixedFoodTagsEn } : {}),
    };

    let response: Response;
    try {
      response = await this.request("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          instructions: instructions(isThreeSlot, source.mode === "ingredient-pool"),
          input: JSON.stringify({ puzzleDate, recipe }),
          store: false,
          text: { format: {
            type: "json_schema",
            name: "daily_food_puzzle",
            strict: true,
            schema: isThreeSlot ? threeSlotRecipeSchema : recipeSchema,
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
    return readOpenAIRecipe(payload, source);
  }
}
