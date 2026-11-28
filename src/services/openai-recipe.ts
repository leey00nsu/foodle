import { z } from "zod";

import { authoredRecipeSchema, parseAuthoredRecipe } from "@/lib/puzzle-authoring";

export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";

const { $schema: _schemaVersion, ...recipeSchema } = z.toJSONSchema(authoredRecipeSchema, {
  target: "draft-7",
});

const instructions = [
  "Author one Korean daily food puzzle. Return exactly five distinct slots, each with five distinct choices and one 0-based answerIndex.",
  "Use Korean for menuName, slot labels and choice labels. Keep the menu name out of the public labels. Use one short English food tag per foodTag containing only food, ingredient, cooking method, sauce, or topping words.",
  "Never include photographic style, camera, lighting, angle, background, or mood in any choice tag.",
  "Make all five answers visibly distinguishable in one finished dish. Choose options that differ in shape, color, or visible texture. Reject near-identical pairs such as white sandwich bread and milk bread, or two brown sauces. Leave out hidden ingredients, synonyms, and subtle flavor or recipe differences.",
  "Vary answer positions across slots. Avoid the recently used menu names in the input, including near-duplicates.",
].join(" ");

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

export function readOpenAIRecipe(response: unknown) {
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
  const recipe = parseAuthoredRecipe(payload);
  if (!recipe) throw new OpenAIRecipeError("openai_invalid");
  return recipe;
}

export class OpenAIRecipeClient {
  constructor(private readonly request: typeof fetch = fetch) {}

  async create(model: string, puzzleDate: string, recentMenuNames: string[], signal: AbortSignal) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey?.trim()) throw new OpenAIRecipeError("openai_request");

    let response: Response;
    try {
      response = await this.request("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          instructions,
          input: JSON.stringify({ puzzleDate, recentMenuNames }),
          store: false,
          text: { format: { type: "json_schema", name: "daily_food_puzzle", strict: true, schema: recipeSchema } },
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
    return readOpenAIRecipe(payload);
  }
}
