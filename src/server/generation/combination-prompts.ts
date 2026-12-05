import { INGREDIENT_CANDIDATE_COUNT, INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import type { AuthoredRecipe } from "@/server/authoring/recipe-contract";

import {
  foodTagKey,
  isThreeSlotBasePrompt,
  normalizeFixedFoodTags,
  normalizeVisibleFoodTag,
  overlapsFixedFoodTag,
} from "./food-tag-prompt";

export const COMBINATION_PROMPT_VERSION = "combination-prompts-v1";
const COMBINATION_PROMPT_BATCH_SIZE = 10;
export const COMBINATION_TEMPLATE_MAX_LENGTH = 640;
const legacyTemplateMaxLength = 480;
const LEGACY_COMBINATION_MAX_SENTENCES = 2;
const LEGACY_MIN_ACTION_SENTENCES = 1;
const MIN_COMBINATION_ACTION_SENTENCES = 2;

export type CombinationPromptMap = Record<string, string>;

type Combination = {
  key: string;
  ingredientTags: readonly [string, string, string];
};

export type CombinationPromptPlan = {
  menuName: string;
  basePromptEn: string;
  fixedFoodTagsEn: readonly [string, string];
  answerKey: string;
  batches: readonly (readonly Combination[])[];
  groundedDetails: boolean;
};

export function combinationPromptKey(ids: readonly string[]): string | undefined {
  if (ids.length !== INGREDIENT_SELECTION_COUNT ||
      new Set(ids).size !== INGREDIENT_SELECTION_COUNT || ids.some((id) => !id.trim())) return undefined;
  return JSON.stringify([...ids].sort());
}

type CombinationRecipe = Pick<AuthoredRecipe,
  "publicData" | "answerRecipe"> & {
    optionPrompts: AuthoredRecipe["optionPrompts"] | null;
    basePromptEn?: string | null;
    fixedFoodTagsEn?: readonly string[] | null;
  };

export function buildCombinationPromptPlan(
  recipe: CombinationRecipe, groundedDetails = false,
): CombinationPromptPlan | undefined {
  const { answerRecipe, basePromptEn, publicData, optionPrompts } = recipe;
  const pool = publicData.ingredientPool;
  const fixedFoodTagsEn = normalizeFixedFoodTags(recipe.fixedFoodTagsEn);
  if (!pool || pool.length !== INGREDIENT_CANDIDATE_COUNT || !optionPrompts || !fixedFoodTagsEn || !isThreeSlotBasePrompt(basePromptEn)) {
    return undefined;
  }

  const optionKey = (slotId: string, optionId: string) => JSON.stringify([slotId, optionId]);
  const optionKeys = new Set(publicData.slots.flatMap(({ id, options }) =>
    options.map((option) => optionKey(id, option.id))));
  const idByOption = new Map<string, string>();
  const tagsById = new Map<string, string>();
  const tagKeys = new Set<string>();
  for (const { id, slotId, optionId } of pool) {
    const key = optionKey(slotId, optionId);
    const tag = normalizeVisibleFoodTag(optionPrompts[slotId]?.[optionId]);
    if (!id.trim() || tagsById.has(id) || !optionKeys.has(key) || idByOption.has(key) ||
        !tag || tagKeys.has(foodTagKey(tag)) || overlapsFixedFoodTag(tag, fixedFoodTagsEn)) return undefined;
    idByOption.set(key, id);
    tagsById.set(id, tag);
    tagKeys.add(foodTagKey(tag));
  }
  if (optionKeys.size !== pool.length) return undefined;

  const answerIds = answerRecipe.slots.map(({ slotId, optionId }) => idByOption.get(optionKey(slotId, optionId)));
  const resolvedAnswerIds = answerIds.filter((id) => id !== undefined);
  if (resolvedAnswerIds.length !== answerIds.length) return undefined;
  const answerKey = combinationPromptKey(resolvedAnswerIds);
  if (!answerKey) return undefined;

  const candidates = [...tagsById].sort(([left], [right]) => left < right ? -1 : 1);
  const combinations: Combination[] = [];
  for (let first = 0; first < candidates.length - 2; first++) {
    for (let second = first + 1; second < candidates.length - 1; second++) {
      for (let third = second + 1; third < candidates.length; third++) {
        const [firstId, firstTag] = candidates[first];
        const [secondId, secondTag] = candidates[second];
        const [thirdId, thirdTag] = candidates[third];
        combinations.push({
          key: JSON.stringify([firstId, secondId, thirdId]),
          ingredientTags: [firstTag, secondTag, thirdTag],
        });
      }
    }
  }
  const batches: Combination[][] = [];
  for (let index = 0; index < combinations.length; index += COMBINATION_PROMPT_BATCH_SIZE) {
    batches.push(combinations.slice(index, index + COMBINATION_PROMPT_BATCH_SIZE));
  }
  return { menuName: answerRecipe.title, basePromptEn, fixedFoodTagsEn, answerKey, batches, groundedDetails };
}

export function isCompleteCombinationPromptMap(
  plan: CombinationPromptPlan, value: unknown,
): value is CombinationPromptMap {
  return inspectCombinationPromptProgress(plan, value)?.batchIndex === -1;
}

export function storedCombinationPrompt(plan: CombinationPromptPlan, value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || !value || Array.isArray(value)) return undefined;
  const prompts = value as Record<string, unknown>;
  const combinations = plan.batches.flat();
  if (Object.keys(prompts).length !== combinations.length ||
      combinations.some(({ key }) => !Object.hasOwn(prompts, key))) return undefined;
  const combination = combinations.find((candidate) => candidate.key === key);
  const prompt = prompts[key];
  return combination && typeof prompt === "string" && isStoredCombinationPrompt(plan, combination, prompt)
    ? prompt
    : undefined;
}

export function inspectCombinationPromptProgress(
  plan: CombinationPromptPlan, value: unknown, allowPartial = false,
): { prompts: CombinationPromptMap; batchIndex: number } | undefined {
  const stored = value === null ? {} : value;
  if (typeof stored !== "object" || !stored || Array.isArray(stored)) return undefined;
  const prompts = stored as CombinationPromptMap;
  let batchIndex = -1;
  let expectedCount = 0;
  for (const [index, batch] of plan.batches.entries()) {
    const present = batch.filter(({ key }) => Object.hasOwn(prompts, key));
    if (present.length !== batch.length) {
      if (batchIndex === -1) batchIndex = index;
      if (present.length > 0 && (!allowPartial || batchIndex !== index)) return undefined;
    }
    if (!present.every((combination) => isStoredCombinationPrompt(plan, combination, prompts[combination.key]))) {
      return undefined;
    }
    expectedCount += present.length;
  }
  if (Object.keys(prompts).length !== expectedCount) return undefined;
  return { prompts, batchIndex };
}

const tokens = ["{{ingredient1}}", "{{ingredient2}}", "{{ingredient3}}", "{{fixed1}}", "{{fixed2}}"] as const;
const referencePattern = String.raw`\{\{(?:ingredient[1-3]|fixed[12])\}\}`;
const referenceSyntax = new RegExp(referencePattern, "g");
const wordPattern = "[A-Za-z]+(?:-[A-Za-z]+)*";
const wordSyntax = new RegExp(wordPattern, "g");
const termPattern = `(?:${referencePattern}|${wordPattern})`;
const sentencePattern = String.raw`${termPattern}(?:,? ${termPattern})*\.`;
const templateSyntax = new RegExp(`^${sentencePattern}(?: ${sentencePattern}){2,4}$`);
const renderedTerm = "[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*";
const renderedSentence = String.raw`${renderedTerm}(?:,? ${renderedTerm})*\.`;
const renderedSyntax = new RegExp(`^${renderedSentence}(?: ${renderedSentence}){0,4}$`);

const arrangementVerbs = `
  appear appears arc arcs arrange arranged bend bends branch branches cling clings cluster clustered clusters
  coat coated coats coil coiled coils cover covered covers cradle cradled cradles cross crossed crosses curl curled curls
  dot dotted dots drape draped drapes fan fanned fans fill filled fills float floats fold folded folds
  form formed forms gather gathered gathers glisten glistens group grouped groups interleave interleaved interleaves
  layer layered layers lie lies lift lifted line lined lines loop looped loops mingle mingles mix mixed
  nestle nestled nestles overlap overlapped overlaps peek peeks pile piled pool pooled pools
  rest rests ring ringed rings rise rises ribbon ribbons round rounds scatter scattered scatters
  separate separated separates settle settles show shows sit sits spiral spiraled spirals spoon spooned
  spread spreads stack stacked stacks stand stands sweep swept swirl swirled swirls
  tangle tangled tangles thread threaded threads tuck tucked tucks top topped trail trails
  twist twisted twists weave weaves woven wind winds wrap wrapped wraps
`.trim().split(/\s+/);

const otherDescriptionWords = `
  a above across against all along alongside amid among an and around as at away beneath beside between
  below both by each either end ends evenly every everything from gently here in inside into is are
  lightly near of on onto or out over partly so some still than that the their them then these they this
  through throughout to together toward towards under underneath up upon was were where while with
  almost alternating angular arced bent broad browned bubbly bumpy center central chewy circular clean
  compact concentrated curved deep delicate dense distinct edge edges exposed flat gap gaps
  glazed glossy golden irregular large lateral long loose loosely lumpy
  matte middle moist narrow nearby neat offset open outer outward pale plump raised ridged rippled rough
  rounded shallow shiny short side sides slender slight small smooth snug soft sparse
  speckled springy squared straight surface surfaces tender thick thin translucent uneven uniform upright
  visible visibly wavy wet wide wiry
  bands chunks columns creases curves diagonals discs disks halves hollows lengths mounds
  patches pieces ridges rows segments sheets slices specks strands streaks strips tips waves
  bite-sized full-length overlapping side-by-side tightly thinly softly softly-curled
  bright dark off-white red reddish white yellow golden-brown
  close-knit crinkled crisp craggy finely glassy lightly-coiled lacy satiny silky wrinkled
  bubbles ripples sheen gloss glints
  baked blistered caramelized charred cooked crisped fried poached roasted seared simmered steamed toasted
  coating contrast contrasts thickly partially fully
`.trim().split(/\s+/);
const cookingVerbs = `
  blend brown bubble caramelize cook poach sear simmer smear steam
  blends browns bubbles caramelizes cooks poaches sears simmers smears steams
  collect collects collected hang hangs held hold holds keep keeps remain remains remained
  soften softens softened thicken thickens thickened soak soaks soaked set sets
  absorb absorbs absorbed absorbing boil boils boiled boiling concentrate concentrates concentrated
  crisp crisps dry dries dried melt melts press presses pressed reduce reduces reduced reducing
  release releases released releasing roast roasts shrink shrinks shrunk
  filling settled settling stain stains stained staining submerge submerges submerged submerging toss tosses tossed
`.trim().split(/\s+/);
const compositionWords = `
  about after also apart back but down front has have it its just more most much next once only
  slightly there those which whose yet
  one two three few several larger largest smaller smallest thicker thinnest thinner wider longer
  mostly heavily generously completely unevenly separately
  braised cylindrical firm flaky flexible glistening grilled melted rubbed simmering sizzling
  sticky supple velvety whole intact cut sliced torn
  layers portion portions section sections serving servings base bottom corners
  folds hollow inner length interior exterior seams seam pockets pocket
  crispness thickness shape shapes streak texture textures
  another become becomes being centers close cylinders flat-ended leaving lower piece
  red-orange reduction rolled rounded-off underside upper
`.trim().split(/\s+/);
const groundedTerms = [
  { cue: /\b(?:starch|starches|starchy)\b/i, words: ["starch", "starches", "starchy"] },
  { cue: /\bsauce\b/i, words: ["sauce"] },
];
const legacyDescriptionWords = new Set([...arrangementVerbs, ...otherDescriptionWords]);
const legacyVerbs = new Set(arrangementVerbs);
// The noun forms can name a separate food. Keep the past participle and use
// references for food names in new prompts.
const ambiguousFoodWords = new Set(["wrap", "wraps"]);
const verbs = new Set([...legacyVerbs, ...cookingVerbs].filter((word) => !ambiguousFoodWords.has(word)));
const descriptionWords = new Set([...verbs, ...otherDescriptionWords, ...compositionWords]);
const relationWords = [
  "adjoining", "cuts", "keeping", "other", "parts", "remaining", "row", "standing", "staying",
  "touch", "touched", "touches", "touching",
];
const groundedColors = new Set([
  "amber", "beige", "black", "blue", "gray", "green", "grey", "orange", "pink", "purple", "tan",
]);
const groundedShapes = new Set([
  "baton", "batons", "dollop", "dollops", "fleck", "flecks", "floret", "florets", "frond", "fronds", "half-moon", "half-moons",
  "leaf", "leaves", "matchstick", "matchsticks", "petal", "petals", "sprig", "sprigs",
  "stalk", "stalks", "stem", "stems", "yolk", "yolks",
]);
const groundedPreparation = new Set([
  "blanched", "chopped", "diced", "grated", "mashed", "minced", "peeled", "pickled", "shredded", "smoked",
]);
const colorShapeWords = new Set([
  "bands", "coating", "cuts", "discs", "edges", "ends", "folds", "halves", "layers", "mounds", "patches",
  "piece", "pieces", "portions", "rings", "sections", "shapes", "sheets", "slices", "strands", "streaks", "strips", "surfaces",
]);

export function combinationGroundedDetailWords(
  plan: CombinationPromptPlan, ingredientTags: Combination["ingredientTags"],
): string[] {
  const words = [...ingredientTags, ...plan.fixedFoodTagsEn].join(" ").toLowerCase().match(wordSyntax) ?? [];
  return [...new Set([
    ...words.filter((word) => groundedShapes.has(word) || groundedPreparation.has(word)),
    ...words.flatMap((word) => word.split("-")).filter((word) => groundedColors.has(word)),
  ])].sort();
}

function groundedDescriptionWords(plan: CombinationPromptPlan, combination: Combination): Set<string> {
  const tags = [...combination.ingredientTags, ...plan.fixedFoodTagsEn];
  const words = groundedTerms.flatMap(({ cue, words }) => tags.some((tag) => cue.test(tag)) ? words : []);
  return new Set(plan.groundedDetails ? [...words, ...combinationGroundedDetailWords(plan, combination.ingredientTags)] : words);
}

function isGroundedWord(word: string, following: string, groundedWords?: ReadonlySet<string>): boolean {
  if (!groundedWords?.has(word)) return false;
  if (word !== "orange") return true;
  // "Orange" can name another ingredient, so accept it only as a shape modifier.
  const shape = /^ ([a-z]+(?:-[a-z]+)*)(?=[ ,.]|$)/i.exec(following)?.[1].toLowerCase();
  return !!shape && (colorShapeWords.has(shape) || (groundedShapes.has(shape) && groundedWords.has(shape)));
}

const groundedDetailDescriptionWords = new Set([...descriptionWords, ...relationWords]);

function isStoredCombinationPrompt(plan: CombinationPromptPlan, combination: Combination, prompt: unknown): boolean {
  const suffix = ` ${plan.basePromptEn}.`;
  const tags = [...combination.ingredientTags, ...plan.fixedFoodTagsEn];
  if (typeof prompt !== "string" || !prompt.endsWith(suffix)) return false;
  const description = prompt.slice(0, -suffix.length);
  const templateLength = tags.reduce((length, tag, index) => length + tokens[index].length - tag.length,
    description.length);
  if (templateLength > COMBINATION_TEMPLATE_MAX_LENGTH || !renderedSyntax.test(description)) return false;
  // The same stored map can contain an earlier short batch and newly generated prose.
  const isLegacy = description.split(".").length <= LEGACY_COMBINATION_MAX_SENTENCES + 1;
  if (isLegacy && templateLength > legacyTemplateMaxLength) return false;
  const allowedWords = isLegacy ? legacyDescriptionWords
    : plan.groundedDetails ? groundedDetailDescriptionWords : descriptionWords;
  const allowedVerbs = isLegacy ? legacyVerbs : verbs;
  const minimumActionSentences = isLegacy ? LEGACY_MIN_ACTION_SENTENCES : MIN_COMBINATION_ACTION_SENTENCES;
  const groundedWords = isLegacy ? undefined : groundedDescriptionWords(plan, combination);

  // A rendered phrase may overlap another phrase or ordinary description words.
  // Try both readings, recognizing each saved tag once and counting active sentences.
  const visited = new Set<string>();
  const allTags = (1 << tags.length) - 1;
  const matches = (position: number, used: number, actionSentences: number, foundVerb: boolean): boolean => {
    if (position === description.length) return used === allTags && actionSentences >= minimumActionSentences;
    const state = `${position}:${used}:${actionSentences}:${foundVerb}`;
    if (visited.has(state)) return false;
    visited.add(state);

    const remaining = description.slice(position);
    const separator = /^,? |^\.(?: |$)/.exec(remaining)?.[0];
    if (separator?.startsWith(".")) {
      const count = Math.min(minimumActionSentences, actionSentences + Number(foundVerb));
      return matches(position + separator.length, used, count, false);
    }
    if (separator) return matches(position + separator.length, used, actionSentences, foundVerb);

    const startsSentence = position === 0 || description.slice(position - 2, position) === ". ";
    if (startsSentence && /^[a-z]/.test(remaining)) return false;
    for (const [index, tag] of tags.entries()) {
      const flag = 1 << index;
      const rendered = startsSentence ? tag.replace(/^[a-z]/, (letter) => letter.toUpperCase()) : tag;
      if (!(used & flag) && remaining.startsWith(rendered) && /^[ ,.]/.test(remaining.slice(rendered.length)) &&
          matches(position + rendered.length, used | flag, actionSentences, foundVerb)) return true;
    }
    const word = /^[A-Za-z]+(?:-[A-Za-z]+)*(?=[ ,.])/.exec(remaining)?.[0].toLowerCase();
    return !!word && (allowedWords.has(word) || isGroundedWord(word, remaining.slice(word.length), groundedWords)) &&
      matches(position + word.length, used, actionSentences, foundVerb || allowedVerbs.has(word));
  };
  return matches(0, 0, 0, false);
}

const combinationPromptGuidance = `For every input combination, return its exact key and an English template describing one coherent finished serving.
Use {{ingredient1}}, {{ingredient2}}, and {{ingredient3}} for the supplied ingredientTags in order.
Use {{fixed1}} and {{fixed2}} for the supplied fixedFoodTagsEn in order. Use each of the five tokens exactly once per template.
Use the menu name for context only. Build the serving from the five supplied tags even if they differ from the usual recipe. Introduce each food through its token and refer back with pronouns, shape words, or the grounded terms below. Keep dishware, props, and photography out of the template.

Write three to five connected sentences linking shape, preparation, the physical change it causes, and how the finished pieces fit together. Preserve the tags' dimensions, cut, number, color, and doneness. Describe what happens to the pieces as they cook or are assembled and what remains visible, such as softened edges, browned surfaces, or layered cross sections. Use only processes and effects supported by the supplied tags and appropriate to the current combination.
For pieces cooked together, show how they settle against or between each other and how the shared liquid changes and touches them. When a thick sauce reduces around them, show it coating the pieces, filling gaps, and partly submerging them where appropriate. Keep separately added garnishes in their supported positions. A dab, drizzle, or separately placed piece fits only when the preparation supports it. In broth, show what sits above and below the surface. For dry, stacked, or rolled foods, describe how the actual preparation joins or arranges the pieces and what shapes or layers remain exposed.
Use starch, starches, or starchy outside the tokens only if one of the five tags for that particular combination contains one of those words. Describe released starch only when the preparation supports that effect.
Use sauce outside the tokens only to refer back to a supplied tag containing the word sauce for that particular combination.
Write complete sentences and check articles and verb agreement after substituting the full tag for each token. Use it, they, both, or a shape word to refer back. Every token appears once, even if its food is described in a later sentence. Use a cooking or placement verb in at least two different sentences.

Example for short pieces and thin sheets simmered together in a reducing sauce, with one partly submerged piece and a separate garnish:
As {{ingredient1}} and {{ingredient2}} simmer together, the thinner sheets soften and fold between the thicker pieces. {{fixed1}} fills the gaps and coats both, partly submerging {{ingredient3}}. The sauce thickens as it reduces, leaving the exposed ends glossy and the lower surface stained red. {{fixed2}} are scattered across the top.

Example for a rolled serving with layered centers:
{{ingredient1}} form two neat rows after being rolled and sliced. {{ingredient2}} and {{ingredient3}} lie side-by-side through the exposed centers. {{fixed1}} rest between them, with {{fixed2}} tucked along the inner edges.`;

const combinationPromptVocabulary = `Use single spaces, optional commas, and a period at the end of each sentence. Keep the template within ${COMBINATION_TEMPLATE_MAX_LENGTH} characters. Use only the tokens, the conditional words above when allowed, and the words in the following lists.
Descriptive words (any capitalization): ${[...new Set([...otherDescriptionWords, ...compositionWords])].sort().join(", ")}.
Cooking and placement verbs: ${[...verbs].sort().join(", ")}.`;

export const combinationPromptInstructions = `${combinationPromptGuidance}\n\n${combinationPromptVocabulary}`;
export const groundedCombinationPromptInstructions = `${combinationPromptGuidance}

Additional relation words: ${relationWords.join(", ")}. Each input combination lists its own groundedDetailWords for describing colors, shapes, and preparation already present in its five tags. Refer back to those tagged foods with these words. Use orange only before a shape word, as in narrow orange pieces. Introduce every food through its token and exclude other food nouns.

${combinationPromptVocabulary}`;

export const combinationPromptRetryInstructions = `For each input combination, return its exact key and one English template.
Write exactly three sentences in about 45 words. Use {{ingredient1}}, {{ingredient2}}, {{ingredient3}}, {{fixed1}}, and {{fixed2}} verbatim exactly once each. Put all five tokens in the first two sentences before any reference back to the foods. Keep the tokens in the output and use them for every food name.
Use a cooking or placement verb in at least two sentences, such as simmer, settle, coat, rest, sit, or form. Describe the visible arrangement with simple words such as pieces, edges, or layers. Only use preparation and details supported by the five tags. Prefer pronouns or simple shape words to repeating ingredient details. Exclude menu names, other foods, props, and photography. Use single spaces, optional commas, and periods.`;

function renderTemplate(
  template: string, combination: Combination, plan: CombinationPromptPlan,
): string | undefined {
  if (template.trim() !== template) return undefined;
  const suffix = ` ${plan.basePromptEn}.`;
  // Some completions expand every token themselves. Accept only an exact rendering
  // of the five permitted tags under the same grammar as stored prompts.
  if (!template.includes("{") && template.split(".").length > LEGACY_COMBINATION_MAX_SENTENCES + 1) {
    const prompt = template + suffix;
    return isStoredCombinationPrompt(plan, combination, prompt) ? prompt : undefined;
  }
  if (template.length > COMBINATION_TEMPLATE_MAX_LENGTH || !templateSyntax.test(template)) return undefined;

  const references = template.match(referenceSyntax);
  if (references?.length !== tokens.length || new Set(references).size !== tokens.length) return undefined;

  const tags = [...combination.ingredientTags, ...plan.fixedFoodTagsEn];
  const groundedWords = groundedDescriptionWords(plan, combination);
  const allowedWords = plan.groundedDetails ? groundedDetailDescriptionWords : descriptionWords;
  const sentences = template.replaceAll(referenceSyntax, "").toLowerCase().split(".").slice(0, -1)
    .map((sentence) => ({ sentence, words: [...sentence.matchAll(wordSyntax)] }));
  if (sentences.some(({ sentence, words }) => words.some(({ 0: word, index }) =>
    !allowedWords.has(word) && !isGroundedWord(word, sentence.slice(index + word.length), groundedWords))) ||
    sentences.filter(({ words }) => words.some(([word]) => verbs.has(word))).length < MIN_COMBINATION_ACTION_SENTENCES) return undefined;

  const description = template.replaceAll(referenceSyntax, (token) => {
    const index = tokens.indexOf(token as typeof tokens[number]);
    return tags[index];
  }).replace(/(^|\. )[a-z]/g, (opening) => opening.toUpperCase());
  return description + suffix;
}

export function renderCombinationPromptBatch(
  plan: CombinationPromptPlan,
  batchIndex: number,
  entries: readonly { key: string; template: string }[],
  savedPrompts?: CombinationPromptMap,
): CombinationPromptMap | undefined {
  const batch = plan.batches[batchIndex];
  if (!batch || (!savedPrompts && entries.length !== batch.length)) return undefined;

  const remaining = new Map(batch.filter(({ key }) => !savedPrompts || !Object.hasOwn(savedPrompts, key))
    .map((combination) => [combination.key, combination]));
  const prompts: CombinationPromptMap = {};
  for (const { key, template } of entries) {
    const combination = remaining.get(key);
    if (!combination) return undefined;
    remaining.delete(key);
    const prompt = renderTemplate(template, combination, plan);
    if (!prompt || (savedPrompts && !isStoredCombinationPrompt(plan, combination, prompt))) {
      if (savedPrompts) continue;
      return undefined;
    }
    prompts[key] = prompt;
  }
  return Object.keys(prompts).length ? prompts : undefined;
}
