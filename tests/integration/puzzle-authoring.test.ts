import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { eq, sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { runDailyPuzzleCommand } from "../../scripts/daily-puzzle";
import { migrateDishNames } from "../../scripts/migrate-dish-names";
import { databaseMigrations, migrateDatabase } from "../../scripts/migrate";
import { seedDailyPuzzle } from "../../scripts/seed-data";
import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import type { CookSelection, PuzzlePublicData, RecipeAnswer } from "@/entities/puzzle/model/contracts";
import { advancePuzzleAuthoring, autoPublishPuzzleAuthoring, reserveDailyPuzzleBlueprint } from "@/server/authoring/authoring-service";
import { handlePuzzleAuthoringRequest } from "@/server/authoring/authoring-http";
import {
  buildBlueprintRecipe, DAILY_PUZZLE_BLUEPRINT_VERSION, type DailyBlueprintDiagnostic,
} from "@/server/authoring/daily-puzzle-blueprint";
import { inspectPuzzleAuthoringStatus, recordPuzzleReadiness } from "@/server/authoring/authoring-service";
import {
  activeCombinationImages, loadCombinationImages, nextCombinationBatchDelay, promoteApprovedVisualReview,
  readyVisualReviewImages, sealedCombinationImages,
} from "@/server/authoring/daily-combination-images";
import { replenishPuzzleReserves } from "@/server/authoring/reserve-preparation";
import { reconcilePuzzleReserve } from "@/server/authoring/reserve-publication";
import { runDailyPuzzleWorker } from "@/server/authoring/daily-puzzle-worker";
import { loadIngredientCatalog } from "@/server/authoring/ingredient-catalog";
import type { IngredientIconJob } from "@/server/authoring/ingredient-icon-jobs";
import { createLlmMenuSource } from "@/server/authoring/llm-menu-source";
import { catalogMenu, commitMenuSelection, getDateMenuPlanning, getPublicationDiagnostics, proposeMenuEdit } from "@/server/authoring/menu-planning";
import { progressPuzzleImageRepair } from "@/server/authoring/puzzle-image-repair";
import { switchStartedPuzzleMenu, updatePuzzleReview, type PuzzleReviewAction } from "@/server/authoring/puzzle-review";
import { checkPuzzleAssets, getPuzzleReviewDetail, getReviewCombinations } from "@/server/authoring/puzzle-review-detail";
import { lockMenuReservations } from "@/server/authoring/menu-reservation";
import { OpenAIRecipeClient } from "@/server/authoring/openai-recipe";
import { parseAuthoredRecipe, type AuthoredRecipe } from "@/server/authoring/recipe-contract";
import {
  STATIC_INGREDIENT_CATALOG_VERSION,
  STATIC_INGREDIENT_CATALOG_V2_VERSION,
  staticIngredientCatalog,
} from "@/server/authoring/static-ingredient-catalog";
import { normalizedMenuName, sourceNames } from "@/server/authoring/recipe-source-names";
import type { GroundedRecipeSource } from "@/server/authoring/recipe-sources";
import { recoverFailedVisualReview, visualRecoveryDates } from "@/server/authoring/visual-review-recovery";
import { initialVisualReview } from "@/server/authoring/visual-review-state";
import { createDatabase } from "@/server/db/client";
import { dailyPuzzleAuthoring } from "@/server/db/schema";
import { COMBINATION_PROMPT_VERSION } from "@/server/generation/combination-prompts";
import { baseImagePrompt } from "@/server/generation/food-tag-prompt";
import {
  DAILY_IMAGE_OUTPUT, DEFAULT_IMAGE_OUTPUT, DEFAULT_LEESFIELD_MODEL, LEGACY_DAILY_IMAGE_OUTPUT, PRECOMPUTED_IMAGE_MODE,
} from "@/server/generation/image-profile";
import { ingredientLabels } from "@/server/public-puzzle-slots";
import { handleCookRequest, handleCookStatus } from "@/server/play/cook-http";
import { getCookStatus, getTodayPuzzle, submitCook } from "@/server/play/game-service";
import { resolvePuzzleImagePrompt } from "@/server/play/image-cache";
import { handleTodayPuzzleRequest } from "@/server/play/today-http";
import { handleGetArchiveDetail } from "@/server/puzzle-archive/archive-http";
import { getCookbookSnapshot, getPublishedDates } from "@/server/puzzle-archive/archive-service";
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
import { viggleModelId } from "../fixtures/viggle-schema";
import {
  alternatePixelModelKey, dailyModelId, dailyModelKey, fakeApiKey, fakeAssetHost, foodleProjectId, imageUrlFor,
  pixelModelId, startFakeLeesfield,
} from "./fake-leesfield";
import { applyLegacyMigrations } from "./migration-fixture";

const { sourceCatalog, staticSourceCatalog } = vi.hoisted(() => ({
  sourceCatalog: [] as GroundedRecipeSource[],
  staticSourceCatalog: [] as GroundedRecipeSource[],
}));
vi.mock("@/server/authoring/recipe-sources", () => ({ groundedRecipeSources: sourceCatalog }));
vi.mock("@/server/authoring/static-recipe-sources", () => ({ staticRecipeSources: staticSourceCatalog }));

const DEFAULT_LEESFIELD_PIXEL_MODEL = "modal-mini-pixel-art-m-p1-cpu";
const secret = "authoring-integration-only";
const openaiKey = "openai-integration-only";
const legacyCombinationColumns = { combination_prompt_version: null, combination_prompts: null };
const legacyBlueprintColumns = { blueprint_version: null, blueprint: null };
const legacyImageColumns = { image_mode: null };
const legacyBatchColumns = {
  ...legacyImageColumns, image_project_id: null, image_batch_model_id: null, image_next_submit_at: null,
  started_at: null, blueprint_saved_at: null, image_batch_ready_at: null,
  image_batch_submit_body: null, image_batch_submit_key: null, image_batch_provider_id: null, image_batch_retry: null,
  blueprint_recovery: null, menu_plan_revision: null, admin_published_at: null, updated_at: expect.any(Date),
};
const now = new Date("2032-06-10T03:00:00.000Z");
const basePromptEn = baseImagePrompt("white ceramic bowl");
const contextualSource = { ...authoredSource, basePromptEn };
const pixelPrompts = [
  ["white rice mound", "thin noodle", "crusty bread", "boiled potato"],
  ["grilled chicken slice", "pork slice", "pink shrimp", "thin beef slice"],
  ["zucchini round", "bean sprout", "cucumber round", "spinach leaf"],
];
const pixelSource: GroundedRecipeSource = {
  ...threeSlotSource,
  mode: "ingredient-pool",
  slots: threeSlotSource.slots.map((slot, group) => ({
    ...slot,
    answer: {
      ...slot.answer,
      label: `먹기 좋게 준비한 ${slot.answer.label}`,
      pixel: { shortLabel: slot.answer.label, pixelPrompt: pixelPrompts[group][threeSlotPayload.slots[group].answerIndex] },
    },
  })),
};
const pixelPayload = {
  menuName: threeSlotPayload.menuName,
  slots: threeSlotPayload.slots.map((slot, group) => ({
    ...slot,
    options: slot.options.map((option, index) => ({
      ...option,
      label: index === slot.answerIndex ? pixelSource.slots[group].answer.label : option.label,
      shortLabel: option.label,
      pixelPrompt: group === 0 && index === 1 ? "thin noodles" : pixelPrompts[group][index],
    })),
  })),
};
const alternateSelections = parseAuthoredRecipe(authoredPayload)!.answerRecipe.slots.map(({ slotId, optionId }) => ({
  slotId,
  optionId: slotId === "slot-4" ? "option-4" : optionId,
}));
const orderedChoiceIds = alternateSelections.map(({ slotId, optionId }) => [slotId, optionId]);
const alternateSource: GroundedRecipeSource = {
  ...authoredSource,
  id: "grounded-rice-bowl-source",
  menuName: "매콤 닭덮밥",
  menuNameEn: "Spicy Chicken Rice Bowl",
  sourceUrl: "https://recipes.example.test/chicken-rice-bowl",
};
const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const databaseName = `foodle_authoring_${randomUUID().replaceAll("-", "")}`;
const requests: { method?: string; path?: string; auth?: string; body: string }[] = [];
let openaiResponse: unknown;
let openaiStatus = 200;
let blueprintResponse: ((date: string) => unknown) | undefined;
const defaultFixturePositions = ["the near left of the serving", "the near right of the serving", "the far edge"];
type MockCombination = { key: string; ingredientTags: [string, string, string] };
type MockEntry = { key: string; template: string };
const combinationTemplate = "The center holds {{ingredient1}} beside {{ingredient2}}, with {{ingredient3}} tucked underneath. " +
  "{{fixed1}} coats the glossy surfaces and collects in shallow pools. The top remains open, with {{fixed2}} at one side.";
let combinationResponse: ((entries: MockEntry[]) => unknown) | undefined;
let openaiHold: Promise<void> | undefined;
let openaiServer: ReturnType<typeof createServer>;
let openai: OpenAIRecipeClient;
let provider: Awaited<ReturnType<typeof startFakeLeesfield>>;
let testDb: ReturnType<typeof createDatabase>;
let admin: Pool;

function isolatedDatabaseUrl(name: string) {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

async function replyToOpenAI(request: IncomingMessage, response: ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const serialized = Buffer.concat(chunks).toString();
  requests.push({
    method: request.method,
    path: request.url,
    auth: request.headers.authorization,
    body: serialized,
  });
  const body = JSON.parse(serialized);
  const combinations: MockCombination[] | undefined = body.text.format.name === "daily_food_combination_prompts"
    ? JSON.parse(body.input).combinations
    : undefined;
  const entries = combinations?.map(({ key }) => ({ key, template: combinationTemplate })).reverse();
  let payload = entries
    ? (combinationResponse ?? ((items) => completedRecipe({ entries: items })))(entries)
    : body.text.format.name === "daily_food_puzzle_blueprint" && blueprintResponse && typeof body.input === "string"
      ? blueprintResponse(JSON.parse(body.input).puzzleDate)
      : openaiResponse;
  if (body.text.format.name === "daily_food_puzzle_blueprint" && body.text.format.schema.properties.placementPositionsEn &&
      blueprintResponse && typeof body.input === "string") {
    // Existing fixtures exercise unrelated blueprint validation with either wire format.
    const envelope = payload as Partial<ReturnType<typeof completedRecipe>>;
    const content = envelope?.output?.find(({ type }) => type === "message")?.content?.[0];
    if (content?.text) {
      const blueprint = JSON.parse(content.text);
      payload = completedRecipe({ placementPositionsEn: defaultFixturePositions, ...blueprint });
    }
  }
  const status = openaiStatus;
  await openaiHold;
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

beforeAll(async () => {
  admin = new Pool({ connectionString: adminUrl });
  await admin.query(`create database "${databaseName}"`);
  const isolatedUrl = isolatedDatabaseUrl(databaseName);
  testDb = createDatabase(isolatedUrl);
  await migrateDatabase(isolatedUrl);

  provider = await startFakeLeesfield();
  openaiServer = createServer((request, response) => {
    void replyToOpenAI(request, response).catch(() => response.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    openaiServer.once("error", reject);
    openaiServer.listen(0, "127.0.0.1", resolve);
  });
  const local = `http://127.0.0.1:${(openaiServer.address() as AddressInfo).port}`;
  openai = new OpenAIRecipeClient((input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://api.openai.com");
    return fetch(new URL(url.pathname, local), init);
  });
});

afterAll(async () => {
  openaiServer?.closeAllConnections();
  if (openaiServer) await new Promise<void>((resolve) => openaiServer.close(() => resolve()));
  await provider?.close();
  await testDb?.pool.end();
  if (admin) {
    try {
      // Let PostgreSQL wait for the pool's idle sockets to finish closing.
      await admin.query(`drop database if exists "${databaseName}"`);
    } finally {
      await admin.end();
    }
  }
});

async function storePlayImage(puzzleId: string, keyParts: unknown[]) {
  const comboKey = createHash("sha256").update(JSON.stringify(keyParts)).digest("hex");
  const id = randomUUID();
  const imageUrl = `https://${fakeAssetHost}/generated/${id}.png`;
  await testDb.pool.query(`
    insert into image_cache (puzzle_id, combo_key, generation_id, status, image_url,
      provider_request_id, deadline_at, next_check_at)
    values ($1, $2, $3, 'ready', $4, $5, now(), now())
  `, [puzzleId, comboKey, id, imageUrl, `stored-${id}`]);
  return { comboKey, imageUrl };
}

beforeEach(async () => {
  await testDb.pool.query(`
    truncate daily_menu_plans, daily_puzzle_authoring, daily_puzzles, ingredient_icon_cache, daily_puzzle_reviews, daily_puzzle_readiness cascade
  `);
  sourceCatalog.splice(0, sourceCatalog.length, authoredSource);
  staticSourceCatalog.length = 0;
  provider.setCatalogModelId(viggleModelId);
  vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", undefined);
  vi.stubEnv("FOODLE_AUTHORING_SECRET", secret);
  vi.stubEnv("OPENAI_API_KEY", openaiKey);
  vi.stubEnv("OPENAI_MODEL", "");
  vi.stubEnv("LEESFIELD_API_KEY", fakeApiKey);
  vi.stubEnv("LEESFIELD_BASE_URL", provider.url);
  vi.stubEnv("LEESFIELD_ASSET_HOST", fakeAssetHost);
  vi.stubEnv("LEESFIELD_MODEL", DEFAULT_LEESFIELD_MODEL);
  vi.stubEnv("LEESFIELD_DAILY_MODEL", "");
  vi.stubEnv("LEESFIELD_PROJECT_ID", foodleProjectId);
  openaiResponse = completedRecipe();
});

afterEach(() => {
  openaiHold = undefined;
  openaiStatus = 200;
  combinationResponse = undefined;
  blueprintResponse = undefined;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  provider.setBatchStatusResponse();
});

function request(date?: string, authorization: string | null = `Bearer ${secret}`, at = now) {
  return handlePuzzleAuthoringRequest(new Request("http://foodle.test/api/internal/daily-puzzle", {
    method: "POST",
    headers: authorization ? { Authorization: authorization } : undefined,
    body: date ? JSON.stringify({ date }) : undefined,
  }), testDb.db, at, openai);
}

function advance(date: string, database = testDb.db) {
  return advancePuzzleAuthoring(database, date, now, openai);
}

async function jobFor(date: string, pool = testDb.pool) {
  const { rows } = await pool.query("select * from daily_puzzle_authoring where puzzle_date = $1", [date]);
  expect(rows).toHaveLength(1);
  return rows[0];
}

async function makeDue(date: string, expireLease = false, pool = testDb.pool) {
  await pool.query(`update daily_puzzle_authoring set next_check_at = now() - interval '1 second'
    ${expireLease ? ", lease_until = now() - interval '1 second'" : ""} where puzzle_date = $1`, [date]);
}

async function puzzleRows(date: string, pool = testDb.pool) {
  return (await pool.query("select * from daily_puzzles where puzzle_date = $1", [date])).rows;
}

async function prepare(date: string) {
  await reserveLegacyJob(date);
  await advance(date);
  await advance(date);
}

async function reserveLegacyJob(
  date: string,
  { pool = testDb.pool, pixelModel = null, openaiModel = "gpt-6-luna", fixedCatalog = false }:
    { pool?: Pool; pixelModel?: string | null; openaiModel?: string; fixedCatalog?: boolean } = {},
) {
  await pool.query(`
    insert into daily_puzzle_authoring
      (puzzle_date, openai_model, generation_model, generation_seed, generation_output, deadline_at,
        pixel_model, combination_prompt_version, ingredient_catalog_version)
    values ($1, $2, $3, 123, $4, now() + $8::interval, $5, $6, $7)
    on conflict (puzzle_date) do nothing
  `, [date, openaiModel, DEFAULT_LEESFIELD_MODEL, DEFAULT_IMAGE_OUTPUT, pixelModel,
    fixedCatalog || pixelModel ? COMBINATION_PROMPT_VERSION : null,
    fixedCatalog ? STATIC_INGREDIENT_CATALOG_VERSION : null, fixedCatalog ? "2 hours" : "30 minutes"]);
}

async function finishCombinationBatches(date: string, connection = testDb) {
  const pending = await jobFor(date, connection.pool);
  const savedCount = Object.keys(pending.combination_prompts ?? {}).length;
  for (let count = savedCount; count < 220; count += 10) {
    await expect(advance(date, connection.db)).resolves.toEqual({ date, status: "pending" });
  }
  expect(Object.keys((await jobFor(date, connection.pool)).combination_prompts)).toHaveLength(220);
}

function expectedMockPrompts(recipe: AuthoredRecipe) {
  const pool = [...recipe.publicData.ingredientPool!].sort((left, right) => left.id < right.id ? -1 : 1);
  const [sauce, garnish] = recipe.fixedFoodTagsEn!;
  const prompts: Record<string, string> = {};
  for (const [first, a] of pool.entries()) {
    for (const [second, b] of pool.entries()) {
      for (const [third, c] of pool.entries()) {
        if (first >= second || second >= third) continue;
        const [left, middle, right] = [a, b, c].map(({ slotId, optionId }) => recipe.optionPrompts[slotId][optionId]);
        prompts[JSON.stringify([a.id, b.id, c.id])] = `The center holds ${left} beside ${middle}, with ${right} tucked underneath. ` +
          `${capitalize(sauce)} coats the glossy surfaces and collects in shallow pools. ` +
          `The top remains open, with ${garnish} at one side. ${recipe.basePromptEn}.`;
      }
    }
  }
  return prompts;
}

function capitalize(text: string) {
  return text[0].toUpperCase() + text.slice(1);
}

function batchInputs(from: number): { model: string; combinations: MockCombination[]; keys: string[] }[] {
  return requests.slice(from).map(({ body }) => JSON.parse(body))
    .filter(({ text }) => text.format.name === "daily_food_combination_prompts")
    .map(({ input, model, text }) => ({
      model,
      combinations: JSON.parse(input).combinations,
      keys: text.format.schema.properties.entries.items.properties.key.enum,
    }));
}

async function checkReadinessAt(clock: Date) {
  const stop = new AbortController();
  const entries: unknown[] = [];
  await runDailyPuzzleWorker({
    now: () => clock,
    inspect: (date) => inspectPuzzleAuthoringStatus(testDb.db, date),
    advance: (date, tick) => advancePuzzleAuthoring(testDb.db, date, tick, openai),
    publish: (date, tick) => autoPublishPuzzleAuthoring(testDb.db, date, tick),
    log: (entry) => {
      entries.push(entry);
      stop.abort();
    },
  }, stop.signal);
  return entries;
}

async function submittedJob(date: string, pool = testDb.pool) {
  const row = await jobFor(date, pool);
  const job = provider.jobs.get(row.generation_id);
  if (!job) throw new Error("Missing fake Leesfield job");
  return job;
}

function pixelMenu(menuName: string, menuNameEn: string) {
  const source: GroundedRecipeSource = { ...pixelSource, id: menuName, menuName, menuNameEn };
  return {
    source,
    payload: { ...structuredClone(pixelPayload), menuName },
  };
}

async function preparePixelPhoto(
  date: string,
  { source, payload }: { source: GroundedRecipeSource; payload: unknown } = { source: pixelSource, payload: pixelPayload },
  model = DEFAULT_LEESFIELD_PIXEL_MODEL,
  connection = testDb,
) {
  sourceCatalog[0] = source;
  openaiResponse = completedRecipe(payload);
  await reserveLegacyJob(date, { pool: connection.pool, pixelModel: model });
  await advance(date, connection.db);
  await finishCombinationBatches(date, connection);
  await advance(date, connection.db);
  await advance(date, connection.db);
  const photo = await submittedJob(date, connection.pool);
  photo.status = "completed";
  photo.result = { images: [{ url: imageUrlFor(photo) }] };
  await makeDue(date, false, connection.pool);
  await expect(advance(date, connection.db)).resolves.toMatchObject({ status: "pending" });
  expect(await puzzleRows(date, connection.pool)).toEqual([]);
  return photo;
}

async function preparePixelAuthoring(
  date: string,
  menu?: ReturnType<typeof pixelMenu>,
  model?: string,
) {
  const photo = await preparePixelPhoto(date, menu, model);
  await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
  return photo;
}

async function advanceDueIcons(date: string, database = testDb.db) {
  vi.setSystemTime(Date.now() + 15_000);
  await makeDue(date);
  return advancePuzzleAuthoring(database, date, now, openai);
}

function finishIcon(icon: IngredientIconJob, url?: string) {
  const imageUrl = url ?? `https://${fakeAssetHost}/cmjwsuzk20002qm2d42ck1x2j/${icon.generationId}-source-png.png`;
  const job = provider.jobs.get(icon.generationId)!;
  job.status = "completed";
  job.result = { images: [{ url: imageUrl }] };
  return imageUrl;
}

function publish(date: string) {
  return runDailyPuzzleCommand(testDb.db, [
    "publish", date, "--blind", "--reviewer", "독립 검수자", "--attempts", "2", "--evidence", "검수표",
  ], now);
}

describe("daily puzzle authoring with local providers and PostgreSQL", () => {
  it("uses the complete fixed catalog, rejects unsupported choices and seals opaque icons with one photo request", async () => {
    const { staticRecipeSources } = await vi.importActual<typeof import("@/server/authoring/static-recipe-sources")>(
      "@/server/authoring/static-recipe-sources",
    );
    const source = staticRecipeSources.find(({ id }) => id === "kimchi-jjigae")!;
    const invalidSource = {
      ...source,
      slots: source.slots.map(({ label, answer }, index) => ({
        label, answer: index === 0 ? { ...answer, ingredientKey: "hard_boiled_egg" } : answer,
      })),
    };
    staticSourceCatalog.push(invalidSource, source);
    const distractors = [
      [
        ["cabbage", "wilted curled green cabbage leaves"],
        ["spinach", "silky dark green spinach leaves"],
        ["bean_sprouts", "thin pale soybean sprouts with yellow tips"],
      ],
      [
        ["bacon", "short pink bacon strips"],
        ["fish_cake", "folded tan fish cake strips"],
        ["sausage", "round pink sausage slices"],
      ],
      [
        ["soft_boiled_egg", "soft boiled egg with an orange center"],
        ["fried_tofu_pouch", "golden fried tofu pockets"],
        ["soft_tofu", "irregular white soft tofu curds"],
      ],
    ];
    const payload = {
      menuName: source.menuName,
      slots: source.slots.map(({ label, answer }, index) => ({
        label, answerIndex: 0,
        options: [{ ingredientKey: answer.ingredientKey!, foodTag: answer.foodTag },
          ...distractors[index].map(([ingredientKey, foodTag]) => ({ ingredientKey, foodTag }))],
      })),
    };

    const date = "2032-06-11";
    const before = { requests: requests.length, starts: provider.starts.length, polls: provider.polls.length,
      catalog: provider.catalogQueries.length, schema: provider.schemaCalls.length };
    const choices = structuredClone(payload);
    choices.slots[0].options[1].ingredientKey = "napa-cabbage";
    openaiResponse = completedRecipe(choices);
    await reserveLegacyJob(date, { fixedCatalog: true });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const reserved = await jobFor(date);
    expect(reserved).toMatchObject({
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION, pixel_model: null,
      recipe_source: source, recipe: null, start_body: null, failure: null, lease_token: null,
    });
    expect(reserved.deadline_at.getTime() - Date.now()).toBeGreaterThan(119 * 60_000);
    expect(reserved.next_check_at.getTime() - Date.now()).toBeGreaterThan(55_000);
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect(requests).toHaveLength(before.requests + 1);
    const body = JSON.parse(requests[before.requests].body);
    expect(body.text.format.schema.properties.slots.items.properties.options.items.properties.ingredientKey.enum)
      .toEqual(staticIngredientCatalog.map(({ key }) => key));
    expect(JSON.parse(body.input).ingredientCatalog).toEqual(staticIngredientCatalog.map(({ id, key, label, nameEn }) =>
      ({ id, ingredientKey: key, label, nameEn })));

    const wrongState = structuredClone(payload);
    wrongState.slots[2].options[1].foodTag = "halved hard-boiled egg";
    for (const response of [
      completedRecipe(wrongState),
      { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "{" }] }] },
    ]) {
      openaiResponse = response;
      await makeDue(date);
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      const pendingRecipe = await jobFor(date);
      expect(pendingRecipe).toMatchObject({
        recipe: null, combination_prompts: null, failure: null,
        generation_id: reserved.generation_id, deadline_at: reserved.deadline_at,
      });
      expect(pendingRecipe.next_check_at.getTime()).toBeGreaterThan(Date.now());
    }
    expect(provider.starts).toHaveLength(before.starts);
    expect(await puzzleRows(date)).toEqual([]);

    // The stored source and static policy survive retries that see different defaults and sources.
    staticSourceCatalog.length = 0;
    openaiResponse = completedRecipe(payload);
    await makeDue(date);
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const sealed = await jobFor(date);
    const recipe = sealed.recipe as AuthoredRecipe;
    const urls = recipe.publicData.ingredientIcons!;
    const catalog = new Map(staticIngredientCatalog.map((entry) => [entry.key, entry]));
    expect(sealed).toMatchObject({
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION, pixel_model: null, recipe_source: source,
    });
    expect(recipe.ingredientPixelPrompts).toBeUndefined();
    expect(Object.keys(urls)).toHaveLength(12);
    for (const [id, label] of ingredientLabels(recipe.publicData)) {
      expect(id).toMatch(/^[a-f0-9-]{36}$/);
      const entry = catalog.get(recipe.ingredientKeys![id])!;
      expect(label).toBe(entry.label);
      expect(urls[id]).toBe(entry.iconUrl);
    }

    const prompts = expectedMockPrompts(recipe);
    const promptKeys = Object.keys(prompts);
    const requestsBeforeBatches = requests.length;
    const invalidTemplate = combinationTemplate.replace("glossy surfaces", "unselected rice cakes");
    combinationResponse = (entries) => completedRecipe({
      entries: entries.map((entry) => ["4", "7"].includes(entry.key) ? { ...entry, template: invalidTemplate } : entry),
    });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const validFirstEntries = Object.fromEntries(promptKeys.slice(0, 10).filter((_, index) => index !== 3 && index !== 6)
      .map((key) => [key, prompts[key]]));
    const partial = await jobFor(date);
    expect(partial.start_body).toBeNull();
    expect(partial.combination_prompts).toEqual(validFirstEntries);

    const rejectedResponses: ((entries: MockEntry[]) => unknown)[] = [
      (entries) => completedRecipe({ entries: [entries[0], { ...entries[1], key: "1" }] }),
      (entries) => completedRecipe({ entries: [entries[0], entries[0]] }),
      (entries) => completedRecipe({ entries: [entries[0], { ...entries[1], template: 123 }] }),
      (entries) => completedRecipe({ entries: entries.map((entry) => ({ ...entry, template: invalidTemplate })) }),
    ];
    for (const response of rejectedResponses) {
      combinationResponse = response;
      await makeDue(date);
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      const pending = await jobFor(date);
      expect(pending.combination_prompts).toEqual(validFirstEntries);
      expect(pending.next_check_at.getTime()).toBeGreaterThan(Date.now());
    }
    await advance(date);
    const [initialBatch, ...failedRetries] = batchInputs(requestsBeforeBatches);
    expect(failedRetries).toHaveLength(rejectedResponses.length);
    const missingBoth = initialBatch.combinations.filter(({ key }) => ["4", "7"].includes(key));
    for (const batch of failedRetries) {
      expect(batch.keys).toEqual(["4", "7"]);
      expect(batch.combinations).toEqual(missingBoth);
    }

    // Expiring the original lease lets a second worker save a different valid subset.
    await makeDue(date);
    combinationResponse = (entries) => completedRecipe({ entries: entries.filter(({ key }) => key === "4") });
    let releaseBatch!: () => void;
    openaiHold = new Promise<void>((resolve) => { releaseBatch = resolve; });
    const stale = advance(date);
    const afterSubset = { ...validFirstEntries, [promptKeys[6]]: prompts[promptKeys[6]] };
    try {
      await vi.waitFor(() => expect(batchInputs(requestsBeforeBatches)).toHaveLength(6));
      expect((await jobFor(date)).lease_until.getTime() - Date.now()).toBeGreaterThan(75_000);
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      expect(batchInputs(requestsBeforeBatches)).toHaveLength(6);
      await makeDue(date, true);
      openaiHold = undefined;
      combinationResponse = (entries) => completedRecipe({ entries: entries.filter(({ key }) => key === "7") });
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      expect((await jobFor(date)).combination_prompts).toEqual(afterSubset);
    } finally {
      releaseBatch();
      await stale;
      openaiHold = undefined;
    }
    expect((await jobFor(date)).combination_prompts).toEqual(afterSubset);

    combinationResponse = undefined;
    const beforeResume = requests.length;
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect(batchInputs(beforeResume)).toEqual([{
      model: initialBatch.model, keys: ["4"], combinations: [missingBoth[0]],
    }]);
    for (let count = 10; count < 210; count += 10) {
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    }
    combinationResponse = (entries) => completedRecipe({ entries: entries.slice(1) });
    const beforeLastBatch = requests.length;
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const unfinished = await jobFor(date);
    expect(unfinished).toMatchObject({ start_body: null, provider_request_id: null, target_image_url: null });
    expect(Object.keys(unfinished.combination_prompts)).toHaveLength(219);
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    expect(await puzzleRows(date)).toEqual([]);
    expect([provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length])
      .toEqual([before.catalog, before.schema, before.starts]);

    await testDb.pool.query(
      "update daily_puzzle_authoring set combination_prompts = $2, deadline_at = now() + interval '1 minute' where puzzle_date = $1",
      [date, { ...unfinished.combination_prompts, foreign: prompts[promptKeys[219]] }],
    );
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "combination_prompts_invalid" });
    expect(batchInputs(beforeLastBatch)).toHaveLength(1);
    await testDb.pool.query("update daily_puzzle_authoring set combination_prompts = $2 where puzzle_date = $1",
      [date, unfinished.combination_prompts]);
    await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    const reopened = await jobFor(date);
    expect(reopened).toMatchObject({
      combination_prompts: unfinished.combination_prompts, generation_id: unfinished.generation_id,
    });
    expect(reopened.deadline_at.getTime() - Date.now()).toBeGreaterThan(119 * 60_000);
    const detail = "Their adjoining cuts remain visible";
    combinationResponse = (entries) => completedRecipe({
      entries: entries.map((entry) => ({ ...entry, template: entry.template.replace("The top remains open", detail) })),
    });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const [lastBatch, lastRetry] = batchInputs(beforeLastBatch);
    expect(lastRetry).toEqual({ model: lastBatch.model, keys: ["10"], combinations: [lastBatch.combinations[9]] });
    const complete = await jobFor(date);
    const lastKey = promptKeys[219];
    prompts[lastKey] = prompts[lastKey].replace("The top remains open", detail);
    expect(complete.start_body).toBeNull();
    expect(complete.combination_prompts).toEqual(prompts);
    expect(provider.starts).toHaveLength(before.starts);

    await advance(date);
    await advance(date);
    const photo = await submittedJob(date);
    photo.status = "completed";
    photo.result = { images: [{ url: imageUrlFor(photo) }] };
    await makeDue(date);
    const result = await advance(date);
    expect(result.status).toBe("draft");
    const [draft] = await puzzleRows(date);
    expect(draft.public_data.ingredientIcons).toEqual(urls);
    expect(draft.combination_prompts).toEqual(prompts);
    expect(draft.generation_prompt).toBe(JSON.parse((await jobFor(date)).start_body).dynamicParams.prompt);
    expect(await jobFor(date)).toMatchObject({ ingredient_icon_jobs: null, target_image_url: imageUrlFor(photo) });
    expect(provider.catalogQueries.slice(before.catalog)).toEqual([`?type=image&q=${DEFAULT_LEESFIELD_MODEL}`]);
    expect(provider.schemaCalls.slice(before.schema)).toEqual([`/api/external/models/${viggleModelId}/schema`]);
    expect(provider.starts).toHaveLength(before.starts + 1);
    expect(provider.polls).toHaveLength(before.polls + 1);
    expect((await testDb.pool.query("select 1 from ingredient_icon_cache")).rowCount).toBe(0);

    const [first, second] = Object.keys(urls);
    const swapped = { ...urls, [first]: urls[second], [second]: urls[first] };
    await testDb.pool.query(
      "update daily_puzzles set public_data = jsonb_set(public_data, '{ingredientIcons}', $2) where id = $1",
      [draft.id, swapped],
    );
    await expect(publish(date)).rejects.toThrow("draft_unavailable");
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    await testDb.pool.query(
      "update daily_puzzles set public_data = jsonb_set(public_data, '{ingredientIcons}', $2) where id = $1",
      [draft.id, urls],
    );
    const invalidKeys = { ...recipe.ingredientKeys, [first]: "napa-cabbage" };
    await testDb.pool.query(
      "update daily_puzzle_authoring set recipe = jsonb_set(recipe, '{ingredientKeys}', $2) where puzzle_date = $1",
      [date, invalidKeys],
    );
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    await testDb.pool.query("update daily_puzzle_authoring set recipe = $2 where puzzle_date = $1", [date, recipe]);

    const incorrectAnswerLabel = structuredClone(recipe.answerRecipe);
    incorrectAnswerLabel.slots[0].optionLabel = "양배추";
    await testDb.pool.query("update daily_puzzles set answer_recipe = $2 where id = $1", [draft.id, incorrectAnswerLabel]);
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    await testDb.pool.query("update daily_puzzles set answer_recipe = $2 where id = $1", [draft.id, recipe.answerRecipe]);

    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).resolves.toMatchObject({ status: "published" });
    const published = await testDb.db.query.dailyPuzzles.findFirst();
    const lastSelection = (JSON.parse(lastKey) as string[]).map((id) => ({ slotId: id, optionId: id }));
    expect(resolvePuzzleImagePrompt(published!, lastSelection)?.prompt).toBe(prompts[lastKey]);
    const midnight = new Date("2032-06-10T15:00:00Z");
    expect(await getTodayPuzzle(testDb.db, "static-icons", new Date(midnight.getTime() - 1)))
      .toEqual({ status: "unavailable" });
    const game = await getTodayPuzzle(testDb.db, "static-icons", midnight);
    if (game.status !== "available") throw new Error("Static puzzle did not publish at midnight.");
    expect(game.puzzle.slots).toEqual([]);
    expect(game.puzzle.ingredients).toEqual([...ingredientLabels(recipe.publicData)].map(([id, label]) => ({
      id, iconUrl: urls[id], labelLength: Array.from(label.replace(/\s/gu, "")).length,
    })));
    expect(JSON.stringify(game)).not.toContain("napa cabbage kimchi");
    expect(JSON.stringify(game)).not.toContain("배추김치");

    const answers = recipe.answerRecipe.slots.map(({ slotId, optionId }) => {
      const { id } = recipe.publicData.ingredientPool!.find((entry) => entry.slotId === slotId && entry.optionId === optionId)!;
      return { slotId: id, optionId: id };
    });
    const callsBeforePlay = requests.length;
    const solved = await submitCook(testDb.db, "static-icons", {
      puzzleId: draft.id, submissionId: randomUUID(), selections: answers.reverse(),
    }, midnight);
    expect(solved).toMatchObject({ completed: true, success: true, imageUrl: imageUrlFor(photo) });
    expect(requests).toHaveLength(callsBeforePlay);
    expect(provider.starts).toHaveLength(before.starts + 1);
    expect(await getTodayPuzzle(testDb.db, "static-icons", midnight)).toMatchObject({
      puzzle: { ingredients: game.puzzle.ingredients },
    });
  });

  it("reserves distinct grounded menus over consecutive KST months", async () => {
    const { staticRecipeSources } = await vi.importActual<typeof import("@/server/authoring/static-recipe-sources")>(
      "@/server/authoring/static-recipe-sources",
    );
    staticSourceCatalog.push(...staticRecipeSources);
    const seedDate = "2031-12-31";
    await seedDailyPuzzle(testDb.db, seedDate);
    openaiResponse = completedRecipe({});
    const start = "2032-01-01";
    const end = "2032-03-04";
    const countBefore = requests.length;
    const startsBefore = provider.starts.length;
    const namesByDate = new Map<string, Set<string>>([[seedDate, new Set(sourceNames(authoredSource).map(normalizedMenuName))]]);
    const initialIds = new Set<string>();

    for (let day = new Date(`${start}T15:00:00+09:00`); day.toISOString().slice(0, 10) <= end;
      day = new Date(day.getTime() + 86_400_000)) {
      const date = day.toISOString().slice(0, 10);
      const [year, month, dayOfMonth] = date.split("-").map(Number);
      const priorMonthEnd = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
      const cutoff = new Date(Date.UTC(year, month - 2, Math.min(dayOfMonth, priorMonthEnd))).toISOString().slice(0, 10);
      await reserveLegacyJob(date, { fixedCatalog: true });
      await expect(advancePuzzleAuthoring(testDb.db, date, day, openai))
        .resolves.toEqual({ date, status: "pending" });
      const job = await jobFor(date);
      expect(job.ingredient_catalog_version).toBe(STATIC_INGREDIENT_CATALOG_VERSION);
      expect(job.recipe).toBeNull();
      const source = job.recipe_source as GroundedRecipeSource;
      const names = new Set(sourceNames(source).map(normalizedMenuName));
      for (const [priorDate, priorNames] of namesByDate) {
        if (priorDate >= cutoff) {
          for (const name of names) expect(priorNames.has(name), `${date}, ${priorDate}, ${name}`).toBe(false);
        }
      }
      namesByDate.set(date, names);
      if (date <= "2032-02-01") initialIds.add(source.id);
    }

    expect(initialIds.size).toBe(32);
    expect(namesByDate.size - 1).toBe(64);
    expect(requests.length - countBefore).toBe(64);
    expect(provider.starts).toHaveLength(startsBefore);
  });

  it.each([
    ["missing key", (entries: MockEntry[]) => entries.slice(1)],
    ["duplicate key", (entries: MockEntry[]) => [entries[1], ...entries.slice(1)]],
    ["unknown key", (entries: MockEntry[]) => [{ ...entries[0], key: "11" }, ...entries.slice(1)]],
    ["unselected ingredient", (entries: MockEntry[]) => [
      { ...entries[0], template: entries[0].template.replace("glossy surfaces", "unselected rice cakes") },
      ...entries.slice(1),
    ]],
  ])("discards a combination batch with a %s and retries it from scratch", async (_name, change) => {
    const date = "2032-06-11";
    sourceCatalog[0] = pixelSource;
    openaiResponse = completedRecipe(pixelPayload);
    await reserveLegacyJob(date, { pixelModel: DEFAULT_LEESFIELD_PIXEL_MODEL });
    await advance(date);
    const beforeOpenAI = requests.length;
    const before = [provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length];
    combinationResponse = (entries) => completedRecipe({ entries: change(entries) });

    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const invalid = await jobFor(date);
    expect(invalid).toMatchObject({
      combination_prompt_version: COMBINATION_PROMPT_VERSION,
      combination_prompts: null, start_body: null, provider_request_id: null,
    });
    expect(invalid.next_check_at.getTime()).toBeGreaterThan(Date.now());
    await advance(date);
    expect(batchInputs(beforeOpenAI)).toHaveLength(1);
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    expect(await puzzleRows(date)).toEqual([]);
    combinationResponse = undefined;
    await makeDue(date);
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect(Object.keys((await jobFor(date)).combination_prompts)).toHaveLength(10);
    const batches = batchInputs(beforeOpenAI);
    expect(batches).toHaveLength(2);
    expect(batches[1]).toEqual(batches[0]);
    expect([provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length]).toEqual(before);
  });

  it("resumes a validated combination batch sequence and uses its sealed prompts for publication and play", async () => {
    const date = "2032-06-11";
    const readiness = new Date("2032-06-10T13:00:00Z");
    const midnight = new Date("2032-06-10T15:00:00Z");
    const beforeMidnight = new Date(midnight.getTime() - 1);
    const beforeReadiness = new Date(readiness.getTime() - 1);
    const previousRequests = requests.length;
    const previousStarts = provider.starts.length;
    const previousCatalog = provider.catalogQueries.length;
    const previousSchema = provider.schemaCalls.length;
    sourceCatalog[0] = pixelSource;
    openaiResponse = completedRecipe(pixelPayload);
    vi.stubEnv("OPENAI_MODEL", "pinned-authoring-model");
    await reserveLegacyJob(date, { pixelModel: DEFAULT_LEESFIELD_PIXEL_MODEL, openaiModel: "pinned-authoring-model" });
    await advance(date);
    vi.stubEnv("OPENAI_MODEL", "replacement-authoring-model");
    let releaseBatch!: () => void;
    openaiHold = new Promise<void>((resolve) => { releaseBatch = resolve; });
    const firstBatch = advance(date);
    try {
      await vi.waitFor(() => expect(batchInputs(previousRequests)).toHaveLength(1));
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      expect((await jobFor(date)).combination_prompts).toBeNull();
    } finally {
      releaseBatch();
      await firstBatch;
      openaiHold = undefined;
    }
    const first = await jobFor(date);
    expect(Object.keys(first.combination_prompts)).toHaveLength(10);
    expect(batchInputs(previousRequests)).toHaveLength(1);

    combinationResponse = () => ({ status: "incomplete", output: [] });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect(await jobFor(date)).toMatchObject({ combination_prompts: first.combination_prompts, start_body: null });
    expect((await jobFor(date)).next_check_at.getTime()).toBeGreaterThan(Date.now());
    await advance(date);
    expect(batchInputs(previousRequests)).toHaveLength(2);
    expect(await checkReadinessAt(readiness)).toEqual([{
      event: "authoring_readiness", date, status: "pending", ready: false, reason: "pending",
    }]);
    await expect(getTodayPuzzle(testDb.db, "not-published", midnight)).resolves.toEqual({ status: "unavailable" });
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    expect([provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length])
      .toEqual([previousCatalog, previousSchema, previousStarts]);

    // A complete HTTP response with an invalid description uses the same retry path as a truncated one.
    combinationResponse = (entries) => completedRecipe({
      entries: [{ ...entries[0], template: entries[0].template.replace("glossy surfaces", "unselected rice cakes") },
        ...entries.slice(1)],
    });
    await makeDue(date);
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect(await jobFor(date)).toMatchObject({ combination_prompts: first.combination_prompts, start_body: null });
    expect(provider.starts).toHaveLength(previousStarts);

    combinationResponse = undefined;
    await makeDue(date);
    const resumed = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      await finishCombinationBatches(date, resumed);
    } finally {
      await resumed.pool.end();
    }
    const job = await jobFor(date);
    const prompts = expectedMockPrompts(first.recipe);
    expect(Object.keys(prompts)).toHaveLength(220);
    expect(job).toMatchObject({ combination_prompts: prompts, start_body: null, provider_request_id: null });
    expect(provider.catalogQueries).toHaveLength(previousCatalog);
    expect(provider.starts).toHaveLength(previousStarts);
    const batches = batchInputs(previousRequests);
    expect(batches).toHaveLength(24);
    expect(batches[2]).toEqual(batches[1]);
    expect(batches[3]).toEqual(batches[1]);
    expect(new Set([batches[0], ...batches.slice(3)].map(({ combinations }) => JSON.stringify(combinations))).size).toBe(22);
    expect(batches.every(({ model, keys, combinations }) =>
      model === "pinned-authoring-model" && keys.join(",") === "1,2,3,4,5,6,7,8,9,10" &&
      combinations.every(({ key }, index) => key === keys[index]))).toBe(true);

    const recipe = first.recipe as AuthoredRecipe;
    const pool = recipe.publicData.ingredientPool!;
    const answerIds = recipe.answerRecipe.slots.map(({ slotId, optionId }) =>
      pool.find((entry) => entry.slotId === slotId && entry.optionId === optionId)!.id);
    const answerKey = JSON.stringify([...answerIds].sort());
    const answerPrompt = prompts[answerKey];
    await advance(date);
    await advance(date);
    const target = await submittedJob(date);
    expect(provider.starts[previousStarts]).toMatchObject({
      serialized: (await jobFor(date)).start_body,
      body: { type: "image", model: viggleModelId, dynamicParams: { ...DEFAULT_IMAGE_OUTPUT,
        seed: job.generation_seed, randomize_seed: false, enhance: "Off", prompt: answerPrompt } },
    });
    target.status = "completed";
    target.result = { images: [{ url: imageUrlFor(target) }] };
    await makeDue(date);
    await advance(date);
    await advance(date);
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date);
    const icons = (await jobFor(date)).ingredient_icon_jobs as IngredientIconJob[];
    expect(icons).toHaveLength(12);
    for (const icon of icons) finishIcon(icon);
    for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date);
    await expect(advanceDueIcons(date)).resolves.toMatchObject({ status: "draft" });
    vi.useRealTimers();

    const [draft] = await puzzleRows(date);
    expect(draft).toMatchObject({
      combination_prompt_version: COMBINATION_PROMPT_VERSION, combination_prompts: prompts,
      generation_prompt: answerPrompt, generation_model_id: viggleModelId,
    });
    expect(Object.keys(draft.public_data.ingredientIcons)).toHaveLength(12);
    const originalBody = (await jobFor(date)).start_body;
    await testDb.pool.query("update daily_puzzle_authoring set start_body = $2 where puzzle_date = $1", [
      date, JSON.stringify({ ...JSON.parse(originalBody), dynamicParams: {
        ...JSON.parse(originalBody).dynamicParams, prompt: "Mismatched target prompt.",
      } }),
    ]);
    await expect(publish(date)).rejects.toThrow("draft_unavailable");
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    await testDb.pool.query("update daily_puzzle_authoring set start_body = $2 where puzzle_date = $1", [date, originalBody]);
    await testDb.pool.query("update daily_puzzles set combination_prompts = combination_prompts - $2::text where id = $1", [
      draft.id, answerKey,
    ]);
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    expect((await puzzleRows(date))[0].status).toBe("draft");
    await testDb.pool.query("update daily_puzzles set combination_prompts = $2 where id = $1", [draft.id, prompts]);

    const stop = new AbortController();
    const publishWithWorker = vi.fn(async (scheduled: string, clock: Date) => {
      try {
        return await autoPublishPuzzleAuthoring(testDb.db, scheduled, clock);
      } finally {
        stop.abort();
      }
    });
    await runDailyPuzzleWorker({
      now: () => beforeReadiness,
      inspect: (scheduled) => inspectPuzzleAuthoringStatus(testDb.db, scheduled),
      advance: (scheduled, clock) => advancePuzzleAuthoring(testDb.db, scheduled, clock, openai),
      publish: publishWithWorker,
      log: () => stop.abort(),
    }, stop.signal);
    expect(publishWithWorker).toHaveBeenCalledExactlyOnceWith(date, beforeReadiness);
    expect(await checkReadinessAt(readiness)).toEqual([{
      event: "authoring_readiness", date, status: "published", ready: true,
    }]);
    await expect(getTodayPuzzle(testDb.db, "before-midnight", beforeMidnight)).resolves.toEqual({ status: "unavailable" });

    const beforePlay = { requests: requests.length, starts: provider.starts.length, catalog: provider.catalogQueries.length };
    const mockProviderFetch = globalThis.fetch;
    const unexpectedProviderOrigins: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const { origin } = new URL(input instanceof Request ? input.url : input.toString());
      if (origin === provider.url) return mockProviderFetch(input, init);
      unexpectedProviderOrigins.push(origin);
      return Promise.reject(new Error("Unexpected provider request during play."));
    });
    provider.setCatalogModelId("replacement-viggle-runtime-id");
    const owner = "combination-owner";
    const other = "combination-peer";
    const submit = (ids: string[], token = owner, submissionId = randomUUID()) => handleCookRequest(
      new Request("http://foodle.test/api/cook", {
        method: "POST", headers: { cookie: `foodle_session=${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ puzzleId: draft.id, submissionId, selections: ids.map((id) => ({ slotId: id, optionId: id })) }),
      }), testDb.db, midnight,
    );
    const status = (submissionId: string, token = owner) => handleCookStatus(new Request(
      `http://foodle.test/api/cook/${submissionId}?puzzleId=${draft.id}`, { headers: { cookie: `foodle_session=${token}` } },
    ), testDb.db, submissionId);
    const assertPrivate = (body: unknown) => {
      expect(JSON.stringify(body)).not.toMatch(/combinationPrompts|combinationPromptVersion|generationPrompt|glossy surfaces/);
      expect(JSON.stringify(body)).not.toContain(answerPrompt);
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(midnight);
    const today = await handleTodayPuzzleRequest(new Request("http://foodle.test/api/puzzles/today", {
      headers: { cookie: `foodle_session=${owner}` },
    }), testDb.db);
    vi.useRealTimers();
    const visible = await today.json();
    expect(visible).toMatchObject({ status: "available", puzzle: { id: draft.id, targetImageUrl: imageUrlFor(target) } });
    expect(visible.puzzle.ingredients).toHaveLength(12);
    assertPrivate(visible);

    const distractors = pool.map(({ id }) => id).filter((id) => !answerIds.includes(id));
    const firstWrong = distractors.slice(0, 3);
    const firstWrongKey = JSON.stringify([...firstWrong].sort());
    for (const damaged of [null, { ...prompts, [firstWrongKey]: `Rice cakes. ${recipe.basePromptEn}.` }]) {
      await testDb.pool.query("update daily_puzzles set combination_prompts = $2 where id = $1", [draft.id, damaged]);
      const failed = await submit(firstWrong);
      expect(failed.status).toBe(502);
      await expect(failed.json()).resolves.toMatchObject({ error: { code: "IMAGE_GENERATION_FAILED" } });
      await expect(getTodayPuzzle(testDb.db, owner, midnight)).resolves.toMatchObject({ progress: { attemptsUsed: 0 } });
    }
    expect(provider.starts).toHaveLength(beforePlay.starts);
    await testDb.pool.query("update daily_puzzles set combination_prompts = $2 where id = $1", [draft.id, prompts]);

    const solved = await submit([...answerIds].reverse(), "combination-solved");
    expect(solved.status).toBe(200);
    const solution = await solved.json();
    expect(solution).toMatchObject({ success: true, completed: true, imageUrl: imageUrlFor(target), stars: 3 });
    assertPrivate(solution);
    expect(provider.starts).toHaveLength(beforePlay.starts);

    for (const attempt of [1, 2, 3]) {
      const chosen = distractors.slice((attempt - 1) * 3, attempt * 3);
      const submissionId = randomUUID();
      const { comboKey, imageUrl } = await storePlayImage(draft.id, [
        COMBINATION_PROMPT_VERSION, JSON.stringify([...chosen].sort()),
      ]);
      const result = await submit(chosen, owner, submissionId);
      expect(result.status).toBe(200);
      const resultBody = await result.json();
      expect(resultBody).toMatchObject({
        imageUrl, success: false, attemptNumber: attempt, remainingAttempts: 3 - attempt, completed: attempt === 3,
      });
      assertPrivate(resultBody);
      await expect((await status(submissionId)).json()).resolves.toEqual(resultBody);
      if (attempt === 1) {
        const peer = await submit([...chosen].reverse(), other);
        expect(peer.status).toBe(200);
        await expect(peer.json()).resolves.toMatchObject({ imageUrl, attemptNumber: 1 });
      }
      const cache = await testDb.pool.query(
        "select image_url, use_count from image_cache where puzzle_id = $1 and combo_key = $2", [draft.id, comboKey],
      );
      expect(cache.rows).toEqual([{ image_url: imageUrl, use_count: attempt === 1 ? 2 : 1 }]);
    }
    expect((await submit(firstWrong)).status).toBe(409);
    const completed = await getTodayPuzzle(testDb.db, owner, midnight);
    expect(completed).toMatchObject({ progress: { completed: true, attemptsUsed: 3, remainingAttempts: 0 } });
    assertPrivate(completed);
    const archive = await handleGetArchiveDetail(new Request(`http://foodle.test/api/puzzles/archive/${date}`, {
      headers: { cookie: `foodle_session=${owner}` },
    }), testDb.db, date, new Date("2032-06-11T15:00:00Z"));
    expect(archive.status).toBe(404);
    await expect(archive.json()).resolves.toEqual({ error: { code: "PUZZLE_UNAVAILABLE" } });
    expect(unexpectedProviderOrigins).toEqual([]);
    expect(requests).toHaveLength(beforePlay.requests);
    expect(provider.starts).toHaveLength(beforePlay.starts);
    expect(provider.catalogQueries).toHaveLength(beforePlay.catalog);
  });

  it("authenticates, races one date, persists provider inputs, and exposes a reviewed draft at KST midnight", async () => {
    const date = "2032-06-11";
    await reserveLegacyJob(date);
    sourceCatalog[0] = contextualSource;
    const prior = requests.length;
    const startCount = provider.starts.length;
    const catalogCount = provider.catalogQueries.length;
    const schemaCount = provider.schemaCalls.length;
    vi.stubEnv("FOODLE_AUTHORING_SECRET", undefined);
    expect((await request(date)).status).toBe(503);
    vi.stubEnv("FOODLE_AUTHORING_SECRET", secret);
    expect((await request(date, null)).status).toBe(401);
    expect((await request(date, "Bearer wrong")).status).toBe(401);
    expect((await request("2032-02-30")).status).toBe(400);
    expect((await request("2032-06-09")).status).toBe(400);
    expect(requests).toHaveLength(prior);

    let release!: () => void;
    openaiHold = new Promise<void>((resolve) => { release = resolve; });
    const defaultRequest = request();
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(prior + 1));
      const concurrent = await Promise.all([request(date), request(date)]);
      for (const response of concurrent) {
        expect(response.status).toBe(202);
        await expect(response.json()).resolves.toEqual({ date, status: "pending" });
      }
    } finally {
      release();
    }
    expect((await defaultRequest).status).toBe(202);
    const call = requests[prior];
    expect(call).toMatchObject({ method: "POST", path: "/v1/responses", auth: `Bearer ${openaiKey}` });
    const envelope = JSON.parse(call.body);
    expect(envelope).toMatchObject({
      model: "gpt-6-luna",
      store: false,
      text: { format: {
        type: "json_schema",
        name: "daily_food_puzzle",
        strict: true,
        schema: { type: "object", additionalProperties: false, required: ["menuName", "slots"] },
      } },
    });
    expect(envelope).not.toHaveProperty("response_format");
    expect(envelope.instructions).toContain("preserving their order");
    expect(JSON.parse(envelope.input)).toEqual({
      puzzleDate: date,
      recipe: { menuName: authoredSource.menuName, slots: authoredSource.slots },
    });

    vi.stubEnv("OPENAI_MODEL", "different-model");
    vi.stubEnv("LEESFIELD_MODEL", "different-model");
    sourceCatalog[0] = { ...contextualSource, basePromptEn: baseImagePrompt("white ceramic plate") };
    await Promise.all([request(date), request(date)]);
    const prepared = await jobFor(date);
    const targetBody = JSON.parse(prepared.start_body);
    expect(targetBody).toEqual({
      type: "image",
      model: viggleModelId,
      dynamicParams: {
        ...DEFAULT_IMAGE_OUTPUT,
        prompt: `${authoredAnswerPrompt}, ${basePromptEn}`,
        seed: prepared.generation_seed,
        randomize_seed: false,
        enhance: "Off",
      },
    });
    expect(prepared.openai_model).toBe("gpt-6-luna");
    expect(prepared.generation_model).toBe(DEFAULT_LEESFIELD_MODEL);
    expect(prepared.recipe_source).toEqual(contextualSource);
    expect(prepared.recipe.basePromptEn).toBe(basePromptEn);
    expect(provider.catalogQueries.slice(catalogCount)).toEqual([`?type=image&q=${DEFAULT_LEESFIELD_MODEL}`]);
    expect(provider.schemaCalls).toHaveLength(schemaCount + 1);
    expect(provider.starts).toHaveLength(startCount);

    await Promise.all([request(date), request(date)]);
    expect(provider.starts).toHaveLength(startCount + 1);
    const job = await submittedJob(date);
    expect((await jobFor(date)).provider_request_id).toBe(job.requestId);
    expect(provider.starts.at(-1)).toMatchObject({ key: prepared.generation_id, serialized: prepared.start_body });
    provider.setCatalogModelId("replacement-viggle-runtime-id");
    const boundary = new Date("2032-06-10T15:00:00.000Z");
    await expect(getTodayPuzzle(testDb.db, "session", boundary)).resolves.toEqual({ status: "unavailable" });

    job.status = "completed";
    job.result = { images: [{ url: imageUrlFor(job) }] };
    await makeDue(date);
    const ready = await request(date);
    expect(ready.status).toBe(200);
    const [draft] = await puzzleRows(date);
    await expect(ready.json()).resolves.toEqual({ date, status: "draft", puzzleId: draft.id });
    expect(draft).toMatchObject({
      target_image_url: imageUrlFor(job),
      generation_prompt: `${authoredAnswerPrompt}, ${basePromptEn}`,
      base_prompt_en: basePromptEn,
      generation_model: DEFAULT_LEESFIELD_MODEL,
      generation_model_id: viggleModelId,
      generation_output: DEFAULT_IMAGE_OUTPUT,
      generation_seed: prepared.generation_seed,
    });
    await expect(getTodayPuzzle(testDb.db, "session", boundary)).resolves.toEqual({ status: "unavailable" });

    const hints = await runDailyPuzzleCommand(testDb.db, ["hints", date], now);
    expect(hints).toEqual({ date, targetImageUrl: imageUrlFor(job), slots: draft.public_data.slots });
    expect(JSON.stringify(hints)).not.toContain(authoredPayload.menuName);
    expect(JSON.stringify(hints)).not.toContain("steamed white rice");
    const answer = await runDailyPuzzleCommand(testDb.db, ["answer", date], now);
    expect(answer).toMatchObject({
      answer: draft.answer_recipe, foodTags: draft.option_prompts, providerRequestId: job.requestId,
      source: { id: authoredSource.id, sourceUrl: authoredSource.sourceUrl },
    });

    const approval = ["publish", date, "--blind", "--reviewer", "독립 검수자"];
    await expect(runDailyPuzzleCommand(testDb.db, [...approval, "--attempts", "2"], now))
      .rejects.toThrow("invalid_review");
    await expect(runDailyPuzzleCommand(testDb.db, [...approval, "--attempts", "4", "--evidence", "검수표"], now))
      .rejects.toThrow("invalid_review");
    await expect(runDailyPuzzleCommand(testDb.db, [
      "publish", date, "--reviewer", "독립 검수자", "--attempts", "2", "--evidence", "검수표",
    ], now)).rejects.toThrow("invalid_review");
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    expect((await puzzleRows(date))[0].status).toBe("draft");
    const approvalWithEvidence = [...approval, "--attempts", "2", "--evidence", "검수표"];
    await expect(runDailyPuzzleCommand(testDb.db, approvalWithEvidence, new Date("2032-06-12T00:00:00Z")))
      .rejects.toThrow("past_date");
    vi.stubEnv("LEESFIELD_ASSET_HOST", "different-assets.example");
    await expect(runDailyPuzzleCommand(testDb.db, approvalWithEvidence, now)).rejects.toThrow("draft_unavailable");
    vi.stubEnv("LEESFIELD_ASSET_HOST", fakeAssetHost);
    const published = await Promise.all([1, 2].map(
      () => runDailyPuzzleCommand(testDb.db, approvalWithEvidence, now),
    ));
    expect(published).toEqual([1, 2].map(() => ({ date, status: "published", puzzleId: draft.id })));
    expect(await jobFor(date)).toMatchObject({
      review_evidence: { blind: true, attempts: 2, reviewer: "독립 검수자", evidence: "검수표" },
      reviewed_at: expect.any(Date),
      auto_published_at: null,
    });
    await expect(getTodayPuzzle(testDb.db, "session", new Date(boundary.getTime() - 1)))
      .resolves.toEqual({ status: "unavailable" });
    const publicResult = await getTodayPuzzle(testDb.db, "session", boundary);
    expect(publicResult).toMatchObject({ status: "available", puzzle: {
      id: draft.id, date, targetImageUrl: imageUrlFor(job), slots: draft.public_data.slots,
    } });
    expect(JSON.stringify(publicResult)).not.toContain("steamed white rice");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(boundary);
      const publicResponse = await handleTodayPuzzleRequest(new Request("http://foodle.test/api/puzzles/today"), testDb.db);
      expect(publicResponse.status).toBe(200);
      const publicBody = await publicResponse.json();
      expect(publicBody).toMatchObject({ status: "available", puzzle: { id: draft.id } });
      const privateFields = [authoredSource.id, authoredSource.sourceUrl, basePromptEn, viggleModelId];
      for (const value of [hints, publicResult, publicBody]) {
        for (const field of privateFields) expect(JSON.stringify(value)).not.toContain(field);
      }
    } finally {
      vi.useRealTimers();
    }

    const submissionId = randomUUID();
    const cook = { puzzleId: draft.id, submissionId, selections: [...alternateSelections].reverse() };
    const calls = [provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length];
    await expect(submitCook(testDb.db, "session", cook, boundary))
      .rejects.toMatchObject({ code: "IMAGE_GENERATION_FAILED" });
    const { imageUrl } = await storePlayImage(draft.id, ["food-tags-v2", orderedChoiceIds, basePromptEn]);
    const scored = await submitCook(testDb.db, "session", cook, boundary);
    expect(scored).toMatchObject({ imageUrl, success: false, attemptNumber: 1 });
    await expect(getCookStatus(testDb.db, "session", draft.id, submissionId)).resolves.toEqual(scored);
    expect(JSON.stringify(scored)).not.toContain(basePromptEn);
    expect(JSON.stringify(scored)).not.toContain(viggleModelId);
    await expect(submitCook(testDb.db, "another-session", {
      ...cook, submissionId: randomUUID(),
    }, boundary)).resolves.toMatchObject({ imageUrl, attemptNumber: 1 });
    expect([provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length])
      .toEqual(calls);

    expect(requests).toHaveLength(prior + 1);
    expect(await puzzleRows(date)).toHaveLength(1);
  });

  it("authors and plays a three-slot puzzle with identical fixed cues and a pinned provider model", async () => {
    const date = "2032-06-11";
    const playTime = new Date("2032-06-11T02:00:00Z");
    const { basePromptEn: scene, fixedFoodTagsEn } = threeSlotSource;
    sourceCatalog[0] = threeSlotSource;
    openaiResponse = completedRecipe(threeSlotPayload);
    const startCount = provider.starts.length;
    const catalogCount = provider.catalogQueries.length;

    await prepare(date);
    await advance(date);
    const targetJob = await submittedJob(date);
    const targetUrl = imageUrlFor(targetJob);
    targetJob.status = "completed";
    targetJob.result = { images: [{ url: targetUrl }] };
    await makeDue(date);
    expect(await advance(date)).toMatchObject({ status: "draft" });
    const [draft] = await puzzleRows(date);
    expect(draft).toMatchObject({
      base_prompt_en: scene,
      fixed_food_tags_en: fixedFoodTagsEn,
      generation_model_id: viggleModelId,
    });
    expect((await jobFor(date)).recipe.fixedFoodTagsEn).toEqual(fixedFoodTagsEn);
    await runDailyPuzzleCommand(testDb.db, [
      "publish", date, "--blind", "--reviewer", "독립 검수자", "--attempts", "2", "--evidence", "검수표",
    ], now);
    provider.setCatalogModelId("replacement-viggle-runtime-id");

    const recipe = parseAuthoredRecipe(threeSlotPayload, threeSlotSource)!;
    const correct = recipe.answerRecipe.slots.map(({ slotId, optionId }) => ({ slotId, optionId }));
    const replacement = recipe.publicData.slots[0].options.find(({ id }) => id !== correct[0].optionId)!;
    const wrong = [{ ...correct[0], optionId: replacement.id }, ...correct.slice(1)];
    const publicResult = await getTodayPuzzle(testDb.db, "three-slot", playTime);
    expect(publicResult).toMatchObject({ status: "available", puzzle: { slots: recipe.publicData.slots } });
    for (const cue of [...fixedFoodTagsEn, scene]) expect(JSON.stringify(publicResult)).not.toContain(cue);

    const cookie = "foodle_session=three-slot";
    const submit = (selections: typeof correct, submissionId = randomUUID(), session = cookie) =>
      handleCookRequest(new Request("http://foodle.test/api/cook", {
        method: "POST",
        headers: { cookie: session, "Content-Type": "application/json" },
        body: JSON.stringify({ puzzleId: draft.id, submissionId, selections }),
      }), testDb.db, playTime);
    const status = (submissionId: string) => handleCookStatus(new Request(
      `http://foodle.test/api/cook/${submissionId}?puzzleId=${draft.id}`, { headers: { cookie } },
    ), testDb.db, submissionId);

    for (const invalid of [
      correct.slice(1),
      [...correct, { slotId: "slot-4", optionId: "option-1" }, { slotId: "slot-5", optionId: "option-1" }],
      [correct[0], correct[0], correct[2]],
      [{ ...correct[0], slotId: "slot-4" }, ...correct.slice(1)],
      [{ ...correct[0], optionId: "option-5" }, ...correct.slice(1)],
    ]) {
      const response = await submit(invalid);
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ error: { code: "INVALID_REQUEST" } });
    }

    const solved = await submit(correct, randomUUID(), "foodle_session=three-slot-solved");
    expect(solved.status).toBe(200);
    await expect(solved.json()).resolves.toMatchObject({
      success: true, completed: true, attemptNumber: 1, stars: 3, imageUrl: targetUrl,
      slots: correct.map((selection) => ({ ...selection, correct: true })),
    });
    expect(provider.starts).toHaveLength(startCount + 1);

    const submissionId = randomUUID();
    const target = JSON.parse(provider.starts[startCount].serialized);
    expect(target.model).toBe(viggleModelId);
    expect(target.dynamicParams).toMatchObject({
      ...DEFAULT_IMAGE_OUTPUT, seed: draft.generation_seed, prompt: `${authoredAnswerPrompt}, ${scene}`,
    });
    const { imageUrl, comboKey } = await storePlayImage(draft.id, [
      "food-tags-v3", wrong.map(({ slotId, optionId }) => [slotId, optionId]), scene, fixedFoodTagsEn,
    ]);
    const puzzle = await testDb.db.query.dailyPuzzles.findFirst({ where: (table, { eq }) => eq(table.id, draft.id) });
    expect(resolvePuzzleImagePrompt(puzzle!, wrong)).toEqual({
      comboKey,
      prompt: [recipe.optionPrompts[wrong[0].slotId][wrong[0].optionId],
        ...target.dynamicParams.prompt.split(", ").slice(1)].join(", "),
    });
    const first = await submit([...wrong].reverse(), submissionId);
    expect(first.status).toBe(200);
    const replay = await status(submissionId);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(await first.clone().json());
    await expect(first.json()).resolves.toMatchObject({
      imageUrl, attemptNumber: 1, remainingAttempts: 2, completed: false,
      slots: wrong.map((selection, index) => ({ ...selection, correct: index !== 0 })),
    });
    for (const attemptNumber of [2, 3]) {
      const response = await submit(wrong);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        imageUrl, attemptNumber, remainingAttempts: 3 - attemptNumber, completed: attemptNumber === 3, success: false,
      });
    }
    const fourth = await submit(correct);
    expect(fourth.status).toBe(409);
    await expect(fourth.json()).resolves.toMatchObject({ error: { code: "GAME_COMPLETED" } });
    expect(provider.starts).toHaveLength(startCount + 1);
    expect(provider.catalogQueries).toHaveLength(catalogCount + 1);
    expect((await testDb.pool.query("select use_count from image_cache where puzzle_id = $1", [draft.id])).rows)
      .toEqual([{ use_count: 3 }]);
  });

  it("authors a flat pool, cooks any three ingredients, and enforces cumulative history under the session lock", async () => {
    const date = "2032-06-11";
    const playTime = new Date("2032-06-11T02:00:00Z");
    const startCount = provider.starts.length;
    sourceCatalog[0] = { ...threeSlotSource, mode: "ingredient-pool" };
    openaiResponse = completedRecipe(threeSlotPayload);
    await testDb.pool.query(`
      insert into daily_puzzle_authoring
        (puzzle_date, openai_model, generation_model, generation_seed, generation_output, deadline_at)
      values ($1, 'legacy-text-model', $2, 123, $3, now() + interval '30 minutes')
    `, [date, DEFAULT_LEESFIELD_MODEL, DEFAULT_IMAGE_OUTPUT]);

    await prepare(date);
    await advance(date);
    const targetJob = await submittedJob(date);
    const targetUrl = imageUrlFor(targetJob);
    targetJob.status = "completed";
    targetJob.result = { images: [{ url: targetUrl }] };
    await makeDue(date);
    expect(await advance(date)).toMatchObject({ status: "draft" });

    const [draft] = await puzzleRows(date);
    const { slots, ingredientPool } = draft.public_data as PuzzlePublicData;
    const pool = ingredientPool!;
    expect(pool).toHaveLength(12);
    expect((await jobFor(date)).recipe.publicData.ingredientPool).toEqual(pool);
    expect(JSON.parse(requests.at(-1)!.body).instructions).toContain("distinct across all twelve options");
    const answer = draft.answer_recipe as RecipeAnswer;
    const choice = (slotId: string, optionId: string) => {
      const { id } = pool.find((item) => item.slotId === slotId && item.optionId === optionId)!;
      return { slotId: id, optionId: id };
    };
    const ingredients = pool.map(({ id, slotId, optionId }) => ({
      id,
      label: slots.find((slot) => slot.id === slotId)!.options.find((option) => option.id === optionId)!.label,
    }));
    expect(await runDailyPuzzleCommand(testDb.db, ["hints", date], now)).toEqual({
      date, targetImageUrl: targetUrl, ingredients,
    });
    await runDailyPuzzleCommand(testDb.db, [
      "publish", date, "--blind", "--reviewer", "독립 검수자", "--attempts", "2", "--evidence", "검수표",
    ], now);

    const cookie = "foodle_session=pool-play";
    const submit = (selections: CookSelection[], submissionId = randomUUID(), session = cookie) =>
      handleCookRequest(new Request("http://foodle.test/api/cook", {
        method: "POST",
        headers: { cookie: session, "Content-Type": "application/json" },
        body: JSON.stringify({ puzzleId: draft.id, submissionId, selections }),
      }), testDb.db, playTime);
    const status = (submissionId: string) => handleCookStatus(new Request(
      `http://foodle.test/api/cook/${submissionId}?puzzleId=${draft.id}`, { headers: { cookie } },
    ), testDb.db, submissionId);
    const progress = async () => {
      const today = await getTodayPuzzle(testDb.db, "pool-play", playTime);
      if (today.status !== "available") throw new Error("Pool puzzle is unavailable");
      return today.progress;
    };

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(playTime);
    const firstView = await handleTodayPuzzleRequest(new Request(
      "http://foodle.test/api/puzzles/today", { headers: { cookie } },
    ), testDb.db).then((response) => response.json()).finally(() => vi.useRealTimers());
    const otherView = await getTodayPuzzle(testDb.db, "another-session", playTime);
    expect(firstView).toEqual(otherView);
    expect(firstView).toEqual({
      status: "available",
      puzzle: { id: draft.id, date, targetImageUrl: targetUrl, slots: [], ingredients },
      progress: { playMode: "daily", attemptsUsed: 0, remainingAttempts: 3, completed: false, success: false, stars: null, attempts: [] },
    });

    const correct = answer.slots.map(({ slotId, optionId }) => choice(slotId, optionId));
    const [firstRole] = slots;
    const firstOptions = firstRole.options.filter(({ id }) => id !== answer.slots[0].optionId).slice(0, 2);
    const first = [correct[0], ...firstOptions.map(({ id }) => choice(firstRole.id, id))];
    const nextWrong = (roleIndex: number) => {
      const role = slots[roleIndex];
      return choice(role.id, role.options.find(({ id }) => id !== answer.slots[roleIndex].optionId)!.id);
    };
    const second = [correct[0], correct[1], nextWrong(1)];
    const third = [correct[0], correct[1], nextWrong(2)];
    const invalid = async (selections: CookSelection[], reloadToday = false) => {
      const response = await submit(selections);
      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("INVALID_REQUEST");
      expect(error.reloadToday).toBe(reloadToday ? true : undefined);
    };
    await invalid(correct.slice(1));
    await invalid([correct[0], correct[0], correct[1]]);
    await invalid([{ slotId: firstRole.id, optionId: answer.slots[0].optionId }, ...correct.slice(1)]);
    await invalid([{ ...correct[0], optionId: correct[1].optionId }, ...correct.slice(1)]);
    const unknown = randomUUID();
    await invalid([{ slotId: unknown, optionId: unknown }, ...correct.slice(1)]);

    const conflict = async (response: Response, code: string) => {
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    };
    const seedCombination = (selections: CookSelection[]) => storePlayImage(draft.id, [
      "food-tags-v4", selections.map(({ slotId, optionId }) => [slotId, optionId]).sort(),
      draft.base_prompt_en, draft.fixed_food_tags_en,
    ]);

    const firstId = randomUUID();
    const { imageUrl: firstUrl, comboKey } = await seedCombination(first);
    const firstResponse = await submit([...first].reverse(), firstId);
    expect(firstResponse.status).toBe(200);
    const firstResult = await firstResponse.json();
    expect(firstResult).toMatchObject({ imageUrl: firstUrl, attemptNumber: 1, remainingAttempts: 2, success: false });
    expect(firstResult.slots).toEqual(ingredients
      .filter(({ id }) => first.some(({ optionId }) => id === optionId))
      .map(({ id }) => ({ slotId: id, optionId: id, correct: id === correct[0].optionId })));
    await expect((await status(firstId)).json()).resolves.toEqual(firstResult);
    await conflict(await submit(second, firstId), "SUBMISSION_CONFLICT");

    const sameRoleTags = firstRole.options
      .filter((option) => option.id === answer.slots[0].optionId || firstOptions.includes(option))
      .map(({ id }) => draft.option_prompts[firstRole.id][id]);
    const puzzle = await testDb.db.query.dailyPuzzles.findFirst({ where: (table, { eq }) => eq(table.id, draft.id) });
    expect(resolvePuzzleImagePrompt(puzzle!, first)).toEqual({
      comboKey, prompt: [...sameRoleTags, ...draft.fixed_food_tags_en, draft.base_prompt_en].join(", "),
    });
    const cached = await submit(first, randomUUID(), "foodle_session=pool-cache");
    expect(cached.status).toBe(200);
    await expect(cached.json()).resolves.toMatchObject({ imageUrl: firstUrl });

    await invalid([correct[1], correct[2], second[2]], true);
    await invalid([correct[0], correct[1], first[1]], true);
    expect((await submit(second)).status).toBe(502);
    expect((await progress()).attempts).toEqual([firstResult]);

    const { imageUrl: secondUrl } = await seedCombination(second);
    const secondResponse = await submit(second);
    expect(secondResponse.status).toBe(200);
    const secondResult = await secondResponse.json();
    expect(secondResult).toMatchObject({ imageUrl: secondUrl, attemptNumber: 2, remainingAttempts: 1 });
    await invalid([correct[1], correct[2], third[2]], true);
    await invalid([correct[0], correct[1], first[2]], true);
    await expect((await submit(first, firstId)).json()).resolves.toEqual(firstResult);

    await seedCombination(third);
    const race = await Promise.all([submit(third), submit(third)]);
    expect(race.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = race.find((response) => response.status === 200)!;
    const loser = race.find((response) => response.status === 409)!;
    await conflict(loser, "GAME_COMPLETED");
    const lastResult = await winner.json();
    const { submissionId: lastId } = lastResult;
    const publicAnswer = {
      title: answer.title,
      slots: answer.slots.map(({ slotId, optionId, optionLabel }) => ({
        ...choice(slotId, optionId), optionLabel, slotLabel: "재료",
      })),
    };
    expect(lastResult).toMatchObject({ attemptNumber: 3, remainingAttempts: 0, completed: true, success: false, recipe: publicAnswer });
    await conflict(await submit(correct), "GAME_COMPLETED");
    await expect((await submit(third, lastId)).json()).resolves.toEqual(lastResult);
    expect(await progress()).toMatchObject({ attempts: [firstResult, secondResult, lastResult], recipe: publicAnswer });
    const solved = await submit(correct, randomUUID(), "foodle_session=pool-solved");
    expect(solved.status).toBe(200);
    await expect(solved.json()).resolves.toMatchObject({ success: true, stars: 3, imageUrl: targetUrl, recipe: publicAnswer });
    expect(provider.starts).toHaveLength(startCount + 1);
  });

  it.each([
    ["2024-02-29", "2024-03-31", true],
    ["2024-03-31", "2024-02-29", true],
    ["2024-02-28", "2024-03-31", false],
    ["2024-03-31", "2024-02-28", false],
    ["2025-02-28", "2025-03-31", true],
    ["2025-03-31", "2025-02-28", true],
  ])("applies the clamped month when reserving %s before %s (blocked: %s)", async (first, second, blocked) => {
    const clock = new Date("2024-01-01T00:00:00Z");
    await reserveLegacyJob(first);
    await reserveLegacyJob(second);
    const prior = requests.length;
    await expect(advancePuzzleAuthoring(testDb.db, first, clock, openai)).resolves.toEqual({
      date: first, status: "pending",
    });
    await expect(advancePuzzleAuthoring(testDb.db, second, clock, openai)).resolves.toEqual(blocked
      ? { date: second, status: "failed", reason: "menu_unavailable" }
      : { date: second, status: "pending" });
    expect(requests).toHaveLength(prior + (blocked ? 1 : 2));
    expect((await jobFor(second)).recipe_source).toEqual(blocked ? null : authoredSource);
  });

  it("treats a normalized published Korean name as the same menu", async () => {
    const existingDate = "2032-05-12";
    const date = "2032-06-11";
    await reserveLegacyJob(date);
    await seedDailyPuzzle(testDb.db, existingDate);
    const koreanName = authoredSource.menuName.normalize("NFD").replace(" ", "－");
    await testDb.pool.query(`
      update daily_puzzles set menu_name = $2, menu_name_en = 'Another English Name'
      where puzzle_date = $1
    `, [existingDate, koreanName]);
    const prior = requests.length;
    const response = await request(date);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ date, status: "failed", reason: "menu_unavailable" });
    expect(requests).toHaveLength(prior);
  });

  it("gives only one connection the last available menu even with a repeatable-read database default", async () => {
    const repeatableReadUrl = new URL(isolatedDatabaseUrl(databaseName));
    repeatableReadUrl.searchParams.set("options", "-c default_transaction_isolation=repeatable\\ read");
    const firstDb = createDatabase(repeatableReadUrl.toString());
    const secondDb = createDatabase(repeatableReadUrl.toString());
    const first = "2032-06-11";
    const second = "2032-06-12";
    await reserveLegacyJob(first);
    await reserveLegacyJob(second);
    const prior = [requests.length, provider.catalogQueries.length, provider.starts.length, provider.polls.length];
    let unfreezeOpenAI!: () => void;
    openaiHold = new Promise<void>((resolve) => { unfreezeOpenAI = resolve; });
    let unlockReservations!: () => void;
    const unlocked = new Promise<void>((resolve) => { unlockReservations = resolve; });
    let confirmLocked!: () => void;
    const locked = new Promise<void>((resolve) => { confirmLocked = resolve; });
    const barrier = testDb.db.transaction(async (tx) => {
      await lockMenuReservations(tx);
      confirmLocked();
      await unlocked;
    });
    await Promise.race([locked, barrier]);

    let contenders: ReturnType<typeof advancePuzzleAuthoring>[] = [];
    try {
      for (const connection of [firstDb, secondDb]) {
        const { rows } = await connection.pool.query("show default_transaction_isolation");
        expect(rows).toEqual([{ default_transaction_isolation: "repeatable read" }]);
      }
      contenders = [
        advancePuzzleAuthoring(firstDb.db, first, now, openai),
        advancePuzzleAuthoring(secondDb.db, second, now, openai),
      ];
      await vi.waitFor(async () => {
        const { rowCount } = await testDb.pool.query(`
          select 1 from pg_locks where locktype = 'advisory' and not granted
            and database = (select oid from pg_database where datname = current_database())
        `);
        expect(rowCount).toBe(2);
      });
      unlockReservations();
      const loser = await Promise.race(contenders);
      expect(loser).toMatchObject({ status: "failed", reason: "menu_unavailable" });
      expect(await jobFor(loser.date)).toMatchObject({ recipe: null, recipe_source: null, failure: "menu_unavailable" });
      await vi.waitFor(() => expect(requests).toHaveLength(prior[0] + 1));
      const winnerDate = loser.date === first ? second : first;
      expect(await jobFor(winnerDate)).toMatchObject({ status: "pending", recipe: null, recipe_source: authoredSource });
      await expect(advance(loser.date)).resolves.toEqual(loser);
      expect([requests.length, provider.catalogQueries.length, provider.starts.length, provider.polls.length])
        .toEqual([prior[0] + 1, ...prior.slice(1)]);
      unfreezeOpenAI();
      expect(await Promise.all(contenders)).toContainEqual({ date: winnerDate, status: "pending" });
    } finally {
      unlockReservations();
      unfreezeOpenAI();
      await Promise.allSettled([barrier, ...contenders]);
      await Promise.all([firstDb.pool.end(), secondDb.pool.end()]);
    }
  });

  it("keeps the source reserved through a rejected OpenAI response and explicit retry", async () => {
    const date = "2032-06-11";
    const prior = requests.length;
    const tampered = structuredClone(authoredPayload);
    tampered.slots[0].options[tampered.slots[0].answerIndex].foodTag = "brown rice";
    openaiResponse = completedRecipe(tampered);
    await reserveLegacyJob(date);
    await reserveLegacyJob("2032-06-12");
    const response = await request(date);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ date, status: "failed", reason: "openai_invalid" });
    const failed = await jobFor(date);
    expect(failed).toMatchObject({ recipe: null, recipe_source: authoredSource, start_body: null });
    await expect(advance("2032-06-12")).resolves.toMatchObject({ status: "failed", reason: "menu_unavailable" });
    expect(requests).toHaveLength(prior + 1);
    expect(await puzzleRows(date)).toHaveLength(0);

    sourceCatalog.splice(0, sourceCatalog.length, alternateSource);
    openaiResponse = completedRecipe();
    await expect(runDailyPuzzleCommand(testDb.db, ["retry", date], now)).resolves.toEqual({ date, status: "pending" });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect(await jobFor(date)).toMatchObject({
      recipe_source: authoredSource, generation_id: failed.generation_id, generation_seed: failed.generation_seed,
      recipe: { answerRecipe: { title: authoredSource.menuName }, generationPrompt: authoredAnswerPrompt },
    });
    expect(requests).toHaveLength(prior + 2);
    expect(requests[prior + 1].body).toBe(requests[prior].body);
  });

  it("releases a pending reservation when the next request finds a manually saved puzzle", async () => {
    const date = "2032-06-11";
    await reserveLegacyJob(date);
    await advance(date);
    const manual = await seedDailyPuzzle(testDb.db, date);
    await testDb.pool.query(`
      update daily_puzzles set menu_name = $2, menu_name_en = $3
      where id = $1
    `, [manual.id, alternateSource.menuName, alternateSource.menuNameEn]);
    const prior = [requests.length, provider.catalogQueries.length, provider.starts.length];
    await expect(advance(date)).resolves.toEqual({ date, status: "published", puzzleId: manual.id });
    expect(await jobFor(date)).toMatchObject({
      status: "occupied", puzzle_id: manual.id, recipe_source: authoredSource, lease_token: null,
    });
    expect([requests.length, provider.catalogQueries.length, provider.starts.length]).toEqual(prior);
    const nextDate = "2032-06-12";
    await reserveLegacyJob(nextDate);
    await expect(advance(nextDate)).resolves.toEqual({ date: nextDate, status: "pending" });
    expect((await jobFor(nextDate)).recipe_source).toEqual(authoredSource);
  });

  it("exposes an expired pending job to the worker before advancing it into failure", async () => {
    const date = "2032-06-11";
    await reserveLegacyJob(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    await expect(inspectPuzzleAuthoringStatus(testDb.db, date)).resolves.toEqual({ date, status: "pending" });
    await testDb.pool.query(
      "update daily_puzzle_authoring set deadline_at = now() - interval '1 second' where puzzle_date = $1", [date],
    );
    const calls = [provider.schemaCalls.length, provider.starts.length, provider.polls.length];
    await expect(inspectPuzzleAuthoringStatus(testDb.db, date)).resolves.toEqual({
      date, status: "pending", expired: true,
    });
    expect(await jobFor(date)).toMatchObject({ status: "pending", failure: null });
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "deadline" });
    expect(await jobFor(date)).toMatchObject({ status: "failed", failure: "deadline" });
    expect([provider.schemaCalls.length, provider.starts.length, provider.polls.length]).toEqual(calls);
  });

  it("leaves a draft from another authoring path private", async () => {
    const date = "2032-06-11";
    await reserveLegacyJob(date);
    await advance(date);
    const manual = await seedDailyPuzzle(testDb.db, date);
    await testDb.pool.query("update daily_puzzles set status = 'draft' where id = $1", [manual.id]);
    const midnight = new Date("2032-06-10T15:00:00Z");
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, midnight)).rejects.toThrow("draft_unavailable");
    await expect(advance(date)).resolves.toEqual({ date, status: "occupied", puzzleId: manual.id });
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, midnight)).rejects.toThrow("draft_unavailable");
    expect(await puzzleRows(date)).toMatchObject([{ id: manual.id, status: "draft" }]);
    await expect(getTodayPuzzle(testDb.db, "unmanaged", midnight)).resolves.toEqual({ status: "unavailable" });
  });

  it("replays the exact accepted request after receipt persistence fails", async () => {
    const date = "2032-06-12";
    sourceCatalog[0] = contextualSource;
    await prepare(date);
    const prepared = await jobFor(date);
    const priorStarts = provider.starts.length;
    const priorJobs = provider.jobs.size;
    const beforeOpenAI = requests.length;
    await testDb.pool.query(`
      create function reject_authoring_receipt() returns trigger language plpgsql as $$
      begin
        if new.puzzle_date = date '2032-06-12' and old.provider_request_id is null
          and new.provider_request_id is not null then
          raise exception 'injected receipt write failure';
        end if;
        return new;
      end;
      $$;
      create trigger reject_authoring_receipt before update on daily_puzzle_authoring
        for each row execute function reject_authoring_receipt();
    `);
    try {
      await expect(advance(date)).rejects.toMatchObject({
        cause: expect.objectContaining({ message: "injected receipt write failure" }),
      });
    } finally {
      await testDb.pool.query(`
        drop trigger reject_authoring_receipt on daily_puzzle_authoring;
        drop function reject_authoring_receipt();
      `);
    }
    const originalJob = await submittedJob(date);
    expect(await jobFor(date)).toMatchObject({ provider_request_id: null, lease_token: expect.any(String) });
    await advance(date);
    expect(provider.starts).toHaveLength(priorStarts + 1);

    await makeDue(date, true);
    provider.setCatalogModelId("replacement-viggle-runtime-id");
    await Promise.all([advance(date), advance(date)]);
    expect(provider.starts.slice(priorStarts).map(({ key, serialized }) => ({ key, serialized }))).toEqual(
      [1, 2].map(() => ({ key: prepared.generation_id, serialized: prepared.start_body })),
    );
    expect(provider.jobs.size).toBe(priorJobs + 1);
    expect((await jobFor(date)).provider_request_id).toBe(originalJob.requestId);
    expect(requests).toHaveLength(beforeOpenAI);
  });

  it("rejects the old lease's response after a newer owner saves the receipt", async () => {
    const date = "2032-06-13";
    await prepare(date);
    const startCount = provider.starts.length;
    provider.nextStart("hold");
    const first = advance(date);
    try {
      await vi.waitFor(() => expect(provider.starts).toHaveLength(startCount + 1));
      const job = await submittedJob(date);
      await makeDue(date, true);
      await advance(date);
      expect(provider.starts.at(-1)).toEqual(provider.starts.at(-2));
      provider.releaseHeldResponse({ ...job, requestId: "late-incorrect-id" });
      await first;
      expect((await jobFor(date)).provider_request_id).toBe(job.requestId);
    } finally {
      await first;
    }
  });

  it("defers transient failures and keeps an accepted request ID after the authoring deadline", async () => {
    const date = "2032-06-16";
    await prepare(date);
    const startCount = provider.starts.length;
    const jobCount = provider.jobs.size;
    provider.nextStart("retry");
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect((await jobFor(date)).next_check_at.getTime()).toBeGreaterThan(Date.now() + 5_000);
    await advance(date);
    expect(provider.starts).toHaveLength(startCount + 1);
    expect(provider.jobs.size).toBe(jobCount);

    await makeDue(date);
    await advance(date);
    expect(provider.starts.at(-1)).toEqual(provider.starts.at(-2));
    const original = await jobFor(date);
    expect(original.provider_request_id).toBe((await submittedJob(date)).requestId);
    const pollCount = provider.polls.length;
    await testDb.pool.query(
      "update daily_puzzle_authoring set deadline_at = now() - interval '1 second' where puzzle_date = $1", [date],
    );
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "deadline" });
    expect(provider.polls).toHaveLength(pollCount);

    await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    await advance(date);
    expect(await jobFor(date)).toMatchObject({
      status: "pending", generation_id: original.generation_id, provider_request_id: original.provider_request_id,
    });
    expect(provider.starts).toHaveLength(startCount + 2);
    expect(provider.polls.slice(pollCount)).toEqual([original.provider_request_id]);
  });

  it("requires explicit retry after an invalid URL and preserves existing puzzles", async () => {
    const date = "2032-06-14";
    await prepare(date);
    await advance(date);
    const original = await jobFor(date);
    const job = await submittedJob(date);
    job.status = "completed";
    job.result = { images: [{ url: `https://${fakeAssetHost}/private.png?signature=test` }] };
    await makeDue(date);
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "leesfield_url" });
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "leesfield_url" });
    expect(await puzzleRows(date)).toEqual([]);

    const beforeOpenAI = requests.length;
    await Promise.all([1, 2].map(() => runDailyPuzzleCommand(testDb.db, ["retry", date], now)));
    const retry = await jobFor(date);
    expect(retry.generation_id).not.toBe(original.generation_id);
    expect(retry).toMatchObject({
      start_body: original.start_body, generation_seed: original.generation_seed,
      provider_request_id: null, recipe: original.recipe,
    });
    await advance(date);
    expect(provider.starts.at(-1)).toMatchObject({ key: retry.generation_id, serialized: original.start_body });
    expect(requests).toHaveLength(beforeOpenAI);

    const past = "2032-04-08";
    await seedDailyPuzzle(testDb.db, past);
    const existing = await puzzleRows(past);
    const interactions = [requests.length, provider.starts.length, provider.polls.length];
    await expect(advance(past)).resolves.toEqual({ date: past, status: "published", puzzleId: existing[0].id });
    expect(await puzzleRows(past)).toEqual(existing);
    expect([requests.length, provider.starts.length, provider.polls.length]).toEqual(interactions);

    // An existing puzzle wins even when a poll is already in flight.
    const retriedJob = await submittedJob(date);
    retriedJob.status = "completed";
    retriedJob.result = { images: [{ url: imageUrlFor(retriedJob) }] };
    await makeDue(date);
    provider.holdNextPoll();
    const pendingPoll = advance(date);
    let released = false;
    try {
      await vi.waitFor(() => expect(provider.polls.at(-1)).toBe(retriedJob.requestId));
      await seedDailyPuzzle(testDb.db, date);
      await testDb.pool.query(`
        update daily_puzzles set menu_name = $2, menu_name_en = $3
        where puzzle_date = $1
      `, [date, alternateSource.menuName, alternateSource.menuNameEn]);
      const seeded = await puzzleRows(date);
      for (const pendingDate of ["2032-06-15", "2032-06-17", "2032-06-18"]) await reserveLegacyJob(pendingDate);
      await expect(advance("2032-06-15")).resolves.toMatchObject({ status: "failed", reason: "menu_unavailable" });
      provider.releaseHeldResponse(retriedJob);
      released = true;
      await expect(pendingPoll).resolves.toEqual({ date, status: "published", puzzleId: seeded[0].id });
      expect(await puzzleRows(date)).toEqual(seeded);
      expect(await jobFor(date)).toMatchObject({ status: "occupied", recipe_source: authoredSource });
      await expect(advance("2032-06-17")).resolves.toMatchObject({ status: "pending" });
      expect((await jobFor("2032-06-17")).recipe_source).toEqual(authoredSource);
      sourceCatalog.splice(0, sourceCatalog.length, alternateSource);
      await expect(advance("2032-06-18")).resolves.toMatchObject({ status: "failed", reason: "menu_unavailable" });
    } finally {
      if (!released) provider.releaseHeldResponse(retriedJob);
      await pendingPoll;
    }
  });

  it("archives only a rejected draft and starts a new generation for the same date", async () => {
    const date = "2032-06-29";
    sourceCatalog.push(alternateSource);
    await prepare(date);
    await advance(date);
    const prior = await jobFor(date);
    const old = await submittedJob(date);
    old.status = "completed";
    old.result = { images: [{ url: imageUrlFor(old) }] };
    await makeDue(date);
    const first = await advance(date);
    expect(first.status).toBe("draft");

    await expect(runDailyPuzzleCommand(testDb.db, ["reject", date], now))
      .rejects.toThrow("invalid_rejection");
    await expect(runDailyPuzzleCommand(testDb.db, ["reject", date, "--reason", "비슷한 후보"], now))
      .resolves.toEqual({ date, status: "pending" });
    expect(await puzzleRows(date)).toHaveLength(0);
    expect((await jobFor(date)).rejected_drafts).toMatchObject([
      { puzzleId: "puzzleId" in first ? first.puzzleId : null, targetImageUrl: imageUrlFor(old),
        providerRequestId: old.requestId, reason: "비슷한 후보", recipeSource: authoredSource,
        startBody: prior.start_body, generationId: prior.generation_id,
        recipe: { answerRecipe: { title: authoredSource.menuName } } },
    ]);
    expect(await jobFor(date)).toMatchObject({
      recipe_source: null, pixel_model: null, combination_prompt_version: null, combination_prompts: null,
    });
    openaiResponse = completedRecipe({ ...authoredPayload, menuName: alternateSource.menuName });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const next = await submittedJob(date);
    expect(next.requestId).not.toBe(old.requestId);
    expect((await jobFor(date)).recipe_source).toEqual(alternateSource);
    next.status = "completed";
    next.result = { images: [{ url: imageUrlFor(next) }] };
    await makeDue(date);
    const replacement = await advance(date);
    expect(replacement.status).toBe("draft");
    expect((await puzzleRows(date))[0].target_image_url).toBe(imageUrlFor(next));
    openaiResponse = completedRecipe();
    const otherDate = "2032-06-30";
    await reserveLegacyJob(otherDate);
    await expect(advance(otherDate)).resolves.toEqual({ date: otherDate, status: "pending" });
    expect((await jobFor(otherDate)).recipe_source).toEqual(authoredSource);
    await runDailyPuzzleCommand(testDb.db, [
      "publish", date, "--blind", "--reviewer", "테스트 검수자", "--attempts", "2", "--evidence", "검수표",
    ], now);
    await expect(runDailyPuzzleCommand(testDb.db, ["reject", date, "--reason", "변경 시도"], now))
      .rejects.toThrow("draft_unavailable");
    expect((await puzzleRows(date))[0].status).toBe("published");
    sourceCatalog.splice(0, sourceCatalog.length, { ...alternateSource, menuName: "고추장 치킨 라이스" });
    const requestsBefore = requests.length;
    await reserveLegacyJob("2032-07-01");
    await expect(advance("2032-07-01")).resolves.toMatchObject({ status: "failed", reason: "menu_unavailable" });
    expect(requests).toHaveLength(requestsBefore);
  });

  it("preserves legacy puzzles, reservations, request bodies, and cache hits through the migration", async () => {
    const legacyName = `foodle_legacy_${randomUUID().replaceAll("-", "")}`;
    const legacyUrl = isolatedDatabaseUrl(legacyName);
    await admin.query(`create database "${legacyName}"`);
    const legacy = createDatabase(legacyUrl);
    try {
      await applyLegacyMigrations(legacy.db, 7);
      sourceCatalog[0] = threeSlotSource;
      const recipe = parseAuthoredRecipe(authoredPayload)!;
      const publishedDate = "2032-06-11";
      const draftDate = "2032-06-12";
      const startDate = "2032-06-13";
      const pollDate = "2032-06-14";
      const sourceDate = "2032-06-15";
      const recipeDate = "2032-06-16";
      const [{ id: publishedId }, { id: draftId }] = (await legacy.pool.query<{ id: string }>(`
        insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
          internal_menu_name, generation_prompt, generation_seed, generation_model, generation_output, option_prompts)
        values ($1, 'published', $3, $4, $5, $6, $7, 123, $8, $9, $10),
               ($2, 'draft', $3, $4, $5, $6, $7, 123, $8, $9, $10)
        returning id
      `, [publishedDate, draftDate, `https://${fakeAssetHost}/legacy.png`, recipe.publicData, recipe.answerRecipe,
        authoredSource.menuName, recipe.generationPrompt, DEFAULT_LEESFIELD_MODEL, DEFAULT_IMAGE_OUTPUT, recipe.optionPrompts])).rows;
      const body = JSON.stringify({
        type: "image", model: viggleModelId, dynamicParams: { seed: 123, prompt: recipe.generationPrompt },
      }, null, 2);
      const replayKey = randomUUID();
      const pollKey = randomUUID();
      const receipt = "legacy-provider-request-id";
      for (const row of [
        [draftDate, "draft", draftId, randomUUID(), "legacy-draft-provider-id"],
        [startDate, "pending", null, replayKey, null],
        [pollDate, "pending", null, pollKey, receipt],
      ]) {
        await legacy.pool.query(`
          insert into daily_puzzle_authoring (puzzle_date, status, puzzle_id, generation_id, provider_request_id,
            recipe, start_body, openai_model, generation_model, generation_seed, generation_output, deadline_at)
          values ($1, $2, $3, $4, $5, $6, $7, 'legacy-text-model', $8, 123, $9, now() + interval '30 minutes')
        `, [...row, recipe, body, DEFAULT_LEESFIELD_MODEL, DEFAULT_IMAGE_OUTPUT]);
      }
      const manualReview = { blind: true, attempts: 2, reviewer: "기존 검수자", evidence: "기존 검수표" };
      const reviewedAt = new Date("2032-06-10T05:30:00Z");
      await legacy.pool.query(`
        insert into daily_puzzle_authoring (puzzle_date, status, puzzle_id, provider_request_id, recipe, start_body,
          openai_model, generation_model, generation_seed, generation_output, deadline_at, review_evidence, reviewed_at)
        values ($1, 'published', $2, 'legacy-reviewed-provider-id', $3, $4, 'legacy-text-model', $5,
          123, $6, now() + interval '30 minutes', $7, $8)
      `, [publishedDate, publishedId, recipe, body, DEFAULT_LEESFIELD_MODEL, DEFAULT_IMAGE_OUTPUT, manualReview, reviewedAt]);
      const jobsBeforeSourceColumn = await legacy.pool.query(
        "select * from daily_puzzle_authoring order by puzzle_date",
      );
      await applyLegacyMigrations(legacy.db, 8);
      expect((await legacy.pool.query("select * from daily_puzzle_authoring order by puzzle_date")).rows)
        .toEqual(jobsBeforeSourceColumn.rows.map((row) => ({ ...row, recipe_source: null })));

      for (const row of [
        [sourceDate, "pending", null, randomUUID(), null, null, null, authoredSource],
        [recipeDate, "pending", null, randomUUID(), null, recipe, null, null],
      ]) {
        await legacy.pool.query(`
          insert into daily_puzzle_authoring (puzzle_date, status, puzzle_id, generation_id, provider_request_id,
            recipe, start_body, recipe_source, openai_model, generation_model, generation_seed, generation_output, deadline_at)
          values ($1, $2, $3, $4, $5, $6, $7, $8, 'legacy-text-model', $9, 123, $10, now() + interval '30 minutes')
        `, [...row, DEFAULT_LEESFIELD_MODEL, DEFAULT_IMAGE_OUTPUT]);
      }
      await applyLegacyMigrations(legacy.db, 9);
      const sharedPublishedDate = "2032-06-17";
      const { rows: [{ id: sharedPublishedId }] } = await legacy.pool.query<{ id: string }>(`
        insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
          internal_menu_name, generation_prompt, generation_seed, generation_model, generation_output, option_prompts,
          base_prompt_en, generation_model_id)
        select $2, 'published', target_image_url, public_data, answer_recipe, internal_menu_name,
          generation_prompt || ', ' || $3, generation_seed, generation_model, generation_output, option_prompts, $3, $4
        from daily_puzzles where id = $1 returning id
      `, [publishedId, sharedPublishedDate, basePromptEn, viggleModelId]);
      const oldCaches = [];
      for (const [id, date, combo] of [
        [publishedId, publishedDate, ["food-tags-v1", orderedChoiceIds]],
        [sharedPublishedId, sharedPublishedDate, ["food-tags-v2", orderedChoiceIds, basePromptEn]],
      ] as const) {
        const comboKey = createHash("sha256").update(JSON.stringify(combo)).digest("hex");
        const imageUrl = `https://${fakeAssetHost}/cached-before-migration-${date}.png`;
        const { rows: [cache] } = await legacy.pool.query(`
          insert into image_cache (puzzle_id, combo_key, generation_id, status, image_url, provider_request_id,
            deadline_at, next_check_at)
          values ($1, $2, $3, 'ready', $4, 'legacy-cached-receipt', now(), now())
          returning *
        `, [id, comboKey, randomUUID(), imageUrl]);
        oldCaches.push({ id, date, imageUrl, cache });
      }
      const originalPuzzles = await legacy.pool.query("select * from daily_puzzles order by puzzle_date");
      const originalJobs = await legacy.pool.query("select * from daily_puzzle_authoring order by puzzle_date");
      await applyLegacyMigrations(legacy.db, 17);
      const beforeCombinationJobs = await legacy.pool.query("select * from daily_puzzle_authoring order by puzzle_date");
      const beforeCombinationPuzzles = await legacy.pool.query("select * from daily_puzzles order by puzzle_date");
      const beforeCombinationCache = await legacy.pool.query("select * from image_cache order by id");
      expect(beforeCombinationJobs.rows).toEqual(originalJobs.rows.map((row) => ({
        ...row, pixel_model: null, target_image_url: null, ingredient_icon_jobs: null, auto_published_at: null,
      })));
      expect(beforeCombinationPuzzles.rows).toEqual(originalPuzzles.rows.map((row) => ({ ...row, fixed_food_tags_en: null })));

      await applyLegacyMigrations(legacy.db, 19);
      const beforeBlueprintJobs = await legacy.pool.query("select * from daily_puzzle_authoring order by puzzle_date");
      const beforeBlueprintPuzzles = await legacy.pool.query("select * from daily_puzzles order by puzzle_date");
      expect(beforeBlueprintJobs.rows)
        .toEqual(beforeCombinationJobs.rows.map((row) => ({
          ...row, ...legacyCombinationColumns, ingredient_catalog_version: null,
        })));
      expect(beforeBlueprintPuzzles.rows)
        .toEqual(beforeCombinationPuzzles.rows.map((row) => ({ ...row, ...legacyCombinationColumns })));

      await applyLegacyMigrations(legacy.db, 20);
      const historicJobs = await legacy.pool.query("select * from daily_puzzle_authoring order by puzzle_date");
      const historicPuzzles = await legacy.pool.query("select * from daily_puzzles order by puzzle_date");
      expect(historicJobs.rows).toEqual(beforeBlueprintJobs.rows.map((row) => ({ ...row, ...legacyBlueprintColumns })));
      expect(historicPuzzles.rows).toEqual(beforeBlueprintPuzzles.rows.map((row) => ({ ...row, ...legacyBlueprintColumns })));

      await migrateDishNames(legacyUrl, { apply: true });
      expect((await legacy.pool.query("select * from daily_puzzle_authoring order by puzzle_date")).rows)
        .toEqual(historicJobs.rows.map((row) => ({ ...row, ...legacyBatchColumns, menu_name: authoredSource.menuName, menu_name_en: authoredSource.menuNameEn })));
      expect((await legacy.pool.query("select * from daily_puzzles order by puzzle_date")).rows)
        .toEqual(historicPuzzles.rows.map((row) => ({ ...row, ...legacyImageColumns, menu_name: authoredSource.menuName, menu_name_en: authoredSource.menuNameEn })));
      expect((await legacy.pool.query("select * from image_cache order by id")).rows).toEqual(beforeCombinationCache.rows);
      await applyLegacyMigrations(legacy.db, 31);
      const beforeCatalogMigration = (await legacy.pool.query("select * from daily_puzzles order by puzzle_date")).rows;
      await migrateDatabase(legacyUrl);
      expect((await legacy.pool.query("select * from daily_puzzles order by puzzle_date")).rows)
        .toEqual(beforeCatalogMigration.map((row) => ({ ...row, ingredient_catalog_version: null })));
      const imported = await getDateMenuPlanning(legacy.db, sourceDate);
      expect(imported.history).toMatchObject([{
        revision: 1, selectedBy: "existing", menuName: authoredSource.menuName, source: authoredSource,
      }]);
      expect(imported.summary.jobPlanRevision).toBeNull();
      const importedPublished = await getDateMenuPlanning(legacy.db, publishedDate);
      expect(importedPublished.history).toMatchObject([{
        revision: 1, selectedBy: "existing", menuName: recipe.answerRecipe.title,
      }]);
      expect(importedPublished.summary.puzzleStatus).toBe("published");
      await expect(autoPublishPuzzleAuthoring(legacy.db, publishedDate, now)).resolves.toEqual({
        date: publishedDate, status: "published", puzzleId: publishedId,
      });
      expect(await jobFor(publishedDate, legacy.pool)).toMatchObject({
        review_evidence: manualReview, reviewed_at: reviewedAt, auto_published_at: null,
      });
      await expect(getTodayPuzzle(legacy.db, "legacy", new Date("2032-06-11T02:00:00Z"))).resolves.toMatchObject({
        status: "available", puzzle: { id: publishedId, slots: recipe.publicData.slots },
      });
      await expect(getTodayPuzzle(legacy.db, "legacy", new Date("2032-06-12T02:00:00Z"))).resolves.toEqual({
        status: "unavailable",
      });
      const answer = await runDailyPuzzleCommand(legacy.db, ["answer", draftDate], now);
      expect(answer).toMatchObject({ answer: recipe.answerRecipe, providerRequestId: "legacy-draft-provider-id" });
      expect(answer).not.toHaveProperty("source");
      await expect(runDailyPuzzleCommand(legacy.db, [
        "publish", draftDate, "--blind", "--reviewer", "독립 검수자", "--attempts", "2", "--evidence", "검수표",
      ], now)).resolves.toEqual({ date: draftDate, status: "published", puzzleId: draftId });

      const legacyUrlForReceipt = `https://${fakeAssetHost}/accepted-before-migration.png`;
      provider.jobs.set(pollKey, {
        type: "image", requestId: receipt, status: "completed", result: { images: [{ url: legacyUrlForReceipt }] },
      });
      const prior = requests.length;
      const beforePolls = provider.polls.length;
      const beforeStarts = provider.starts.length;
      await advancePuzzleAuthoring(legacy.db, startDate, now, openai);
      await advancePuzzleAuthoring(legacy.db, pollDate, now, openai);
      expect(provider.starts.slice(beforeStarts)).toMatchObject([{ key: replayKey, serialized: body }]);
      expect(provider.polls.slice(beforePolls)).toEqual([receipt]);
      expect(requests).toHaveLength(prior);
      expect((await legacy.pool.query("select * from daily_puzzles where puzzle_date = $1", [pollDate])).rows)
        .toMatchObject([{
          target_image_url: legacyUrlForReceipt, generation_prompt: authoredAnswerPrompt,
          base_prompt_en: null, generation_model_id: null, generation_model: DEFAULT_LEESFIELD_MODEL,
        }]);
      const { rows } = await legacy.pool.query(`
        select generation_id, provider_request_id, start_body, recipe, recipe_source
        from daily_puzzle_authoring where puzzle_date = $1
      `, [pollDate]);
      expect(rows).toEqual([{
        generation_id: pollKey, provider_request_id: receipt, start_body: body, recipe, recipe_source: null,
      }]);

      await advancePuzzleAuthoring(legacy.db, sourceDate, now, openai);
      await advancePuzzleAuthoring(legacy.db, sourceDate, now, openai);
      await advancePuzzleAuthoring(legacy.db, recipeDate, now, openai);
      expect(requests).toHaveLength(prior + 1);
      const resumed = await legacy.pool.query(`
        select recipe, recipe_source, start_body from daily_puzzle_authoring
        where puzzle_date in ($1, $2) order by puzzle_date
      `, [sourceDate, recipeDate]);
      expect(resumed.rows.map((row) => ({
        recipe: row.recipe, recipeSource: row.recipe_source, input: JSON.parse(row.start_body),
      }))).toEqual([authoredSource, null].map((recipeSource) => ({
        recipe, recipeSource, input: {
          type: "image", model: viggleModelId, dynamicParams: {
            ...DEFAULT_IMAGE_OUTPUT, prompt: authoredAnswerPrompt, seed: 123, randomize_seed: false, enhance: "Off",
          },
        },
      })));

      for (const { id, date, imageUrl, cache } of oldCaches) {
        await expect(submitCook(legacy.db, "legacy", {
          puzzleId: id, submissionId: randomUUID(), selections: [...alternateSelections].reverse(),
        }, new Date(`${date}T02:00:00Z`))).resolves.toMatchObject({ imageUrl, attemptNumber: 1 });
        expect((await legacy.pool.query("select * from image_cache where puzzle_id = $1", [id])).rows)
          .toEqual([{ ...cache, use_count: 1 }]);
      }
      expect(provider.starts).toHaveLength(beforeStarts + 1);
    } finally {
      await legacy.pool.end();
      await admin.query(`drop database "${legacyName}"`);
    }
  });

  it("pins the selected source and authors catalog IDs with server-owned labels and prompts", async () => {
    const { groundedRecipeSources } = await vi.importActual<typeof import("@/server/authoring/recipe-sources")>(
      "@/server/authoring/recipe-sources",
    );
    const catalog = await loadIngredientCatalog(testDb.db);
    const catalogByKey = new Map(catalog.map((ingredient) => [ingredient.key, ingredient]));
    expect(catalog.length).toBeGreaterThan(100);
    for (const { slots } of groundedRecipeSources) {
      for (const { answer } of slots) expect(catalogByKey.has(answer.ingredientKey!)).toBe(true);
    }
    expect(catalogByKey.get("egg")).toMatchObject({ label: "계란", pixelPrompt: "fried egg", legacyAliases: ["달걀"] });
    expect(catalogByKey.get("fish-cake")?.label).toBe("어묵");
    expect(["large-green-onion", "scallion", "garlic-chive"].map((key) => {
      const { label, pixelPrompt } = catalogByKey.get(key)!;
      return [label, pixelPrompt];
    })).toEqual([
      ["대파", "thick hollow green onion stalk"],
      ["쪽파", "slender scallion with white bulb"],
      ["부추", "flat dark green garlic chive leaf"],
    ]);
    expect(catalogByKey.get("manila-clam")?.legacyAliases).not.toContain("조개");
    expect(catalogByKey.get("bell-pepper")?.legacyAliases).not.toContain("피망");
    expect(catalogByKey.get("green-bell-pepper")?.label).toBe("피망");

    const date = "2032-06-11";
    const source = groundedRecipeSources.find(({ id }) => id === "kimchi-jjigae")!;
    const payload = canonicalKimchiPayload(source);
    sourceCatalog[0] = source;
    openaiResponse = completedRecipe({ ...payload, menuName: "다른 메뉴" });
    await reserveLegacyJob(date, { pixelModel: DEFAULT_LEESFIELD_PIXEL_MODEL });
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "openai_invalid" });
    expect((await jobFor(date)).recipe_source).toEqual(source);

    sourceCatalog[0] = groundedRecipeSources[0];
    openaiResponse = completedRecipe(payload);
    await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });

    const body = JSON.parse(requests.at(-1)!.body);
    const input = JSON.parse(body.input);
    const option = body.text.format.schema.properties.slots.items.properties.options.items;
    expect(option).toEqual({
      type: "object", required: ["ingredientKey", "foodTag"], additionalProperties: false,
      properties: { ingredientKey: { type: "string", enum: catalog.map(({ key }) => key) }, foodTag: { type: "string" } },
    });
    expect(input.recipe).toEqual({
      menuName: source.menuName, fixedFoodTagsEn: source.fixedFoodTagsEn,
      slots: source.slots.map(({ label, answer: { ingredientKey, foodTag } }) => ({ label, answer: { ingredientKey, foodTag } })),
    });
    const saved = await jobFor(date);
    const labels = ingredientLabels(saved.recipe.publicData);
    expect(new Set(Object.values(saved.recipe.ingredientKeys))).toEqual(new Set(
      payload.slots.flatMap(({ options }) => options.map(({ ingredientKey }) => ingredientKey)),
    ));
    for (const [id, key] of Object.entries<string>(saved.recipe.ingredientKeys)) {
      const ingredient = catalogByKey.get(key)!;
      expect(labels.get(id)).toBe(ingredient.label);
      expect(saved.recipe.ingredientPixelPrompts[id]).toBe(ingredient.pixelPrompt);
    }
    expect(saved.recipe.answerRecipe.slots.map(({ optionLabel }: { optionLabel: string }) => optionLabel))
      .toEqual(["배추김치", "삼겹살", "두부"]);
  });

  it("imports Unicode cache and sealed snapshot assets exactly and resumes a pending Unicode request", async () => {
    const { groundedRecipeSources } = await vi.importActual<typeof import("@/server/authoring/recipe-sources")>(
      "@/server/authoring/recipe-sources",
    );
    const source = groundedRecipeSources.find(({ id }) => id === "kimchi-jjigae")!;
    const date = "2032-06-11";
    const sealedDate = "2032-06-10";
    const model = DEFAULT_LEESFIELD_PIXEL_MODEL;
    const oldPayload = structuredClone(pixelPayload);
    Object.assign(oldPayload.slots[0].options[1], { shortLabel: "오뎅", pixelPrompt: "fish cake" });
    const oldRecipe = parseAuthoredRecipe(oldPayload, pixelSource, true)!;
    const oldLabels = ingredientLabels(oldRecipe.publicData);
    const snapshot = (ingredientId: string, prompt: string) => {
      const generationId = randomUUID();
      return {
        ingredientId, generationId, providerRequestId: generationId,
        startBody: JSON.stringify({ type: "image", model: pixelModelId, dynamicParams: { prompt, seed: 123 } }, null, 2),
        imageUrl: `https://${fakeAssetHost}/generated/${generationId}.png`,
      };
    };
    const oldIcons = [...oldLabels].map(([id, label]) => ({
      ...snapshot(id, oldRecipe.ingredientPixelPrompts![id]), cacheKey: label === "오뎅" ? "오뎅" : label,
    }));
    const oldFishCake = oldIcons.find(({ cacheKey }) => cacheKey === "오뎅")!;
    const puzzleIcons = Object.fromEntries(oldIcons.map(({ ingredientId, imageUrl }) => [ingredientId, imageUrl]));
    const photo = `https://${fakeAssetHost}/legacy-photo.png`;
    const { rows: [oldDraft] } = await testDb.pool.query(`
      insert into daily_puzzles (puzzle_date, target_image_url, public_data, answer_recipe, internal_menu_name,
        generation_prompt, generation_seed, generation_model, generation_model_id, generation_output, option_prompts, menu_name, menu_name_en)
      values ($1, $2, $3, $4, $5, $6, 123, $7, $8, $9, $10, $5, $11) returning *
    `, [sealedDate, photo, { ...oldRecipe.publicData, ingredientIcons: puzzleIcons }, oldRecipe.answerRecipe,
      oldRecipe.answerRecipe.title, oldRecipe.generationPrompt, DEFAULT_LEESFIELD_MODEL, viggleModelId,
      DEFAULT_IMAGE_OUTPUT, oldRecipe.optionPrompts, pixelSource.menuNameEn]);
    await testDb.pool.query(`
      insert into daily_puzzle_authoring (puzzle_date, status, puzzle_id, provider_request_id, recipe, start_body,
        target_image_url, ingredient_icon_jobs, openai_model, generation_model, pixel_model, generation_seed,
        generation_output, deadline_at)
      values ($1, 'draft', $2, 'legacy-photo', $3, '{}', $4, $5, 'legacy-text-model', $6, $7, 123, $8, now())
    `, [sealedDate, oldDraft.id, oldRecipe, photo, JSON.stringify(oldIcons), DEFAULT_LEESFIELD_MODEL, model, DEFAULT_IMAGE_OUTPUT]);
    const oldAuthoring = await jobFor(sealedDate);

    const oldEgg = snapshot("unused", "poached egg");
    const oldTofu = snapshot("unused", "tofu slice");
    await testDb.pool.query(`
      insert into ingredient_icon_cache (pixel_model, ingredient_key, generation_id, start_body, provider_request_id, image_url)
      values ($1, '달걀', $2, $3, $4, $5), ($1, '두부', $6, $7, $8, null)
    `, [model, oldEgg.generationId, oldEgg.startBody, oldEgg.providerRequestId, oldEgg.imageUrl,
      oldTofu.generationId, oldTofu.startBody, oldTofu.providerRequestId]);
    provider.jobs.set(oldTofu.generationId, {
      type: "image", requestId: oldTofu.providerRequestId, status: "completed", result: { images: [{ url: oldTofu.imageUrl }] },
    });

    await preparePixelPhoto(date, { source, payload: canonicalKimchiPayload(source) });
    const beforeIcons = provider.starts.length;
    await advance(date);
    const authored = await jobFor(date);
    const icons = authored.ingredient_icon_jobs as IngredientIconJob[];
    const keyed = new Map(icons.map((icon) => [authored.recipe.ingredientKeys[icon.ingredientId], icon]));
    for (const [key, oldIcon] of [["egg", oldEgg], ["fish-cake", oldFishCake]] as const) {
      expect(keyed.get(key)).toMatchObject({
        cacheKey: key, generationId: oldIcon.generationId, startBody: oldIcon.startBody,
        providerRequestId: oldIcon.providerRequestId, imageUrl: oldIcon.imageUrl,
      });
    }
    expect(keyed.get("tofu")).toMatchObject({
      cacheKey: "두부", canonicalKey: "tofu", startBody: oldTofu.startBody, providerRequestId: oldTofu.providerRequestId,
    });
    expect(JSON.parse(keyed.get("napa-cabbage-kimchi")!.startBody).dynamicParams.prompt)
      .toContain("red napa kimchi leaf");

    vi.useFakeTimers({ toFake: ["Date"] });
    for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date);
    for (const [key, icon] of keyed) {
      if (!["egg", "fish-cake", "tofu"].includes(key)) finishIcon(icon);
    }
    for (let batch = 0; batch < 4; batch++) await advanceDueIcons(date);
    expect(await publish(date)).toMatchObject({ status: "published" });
    const [published] = await puzzleRows(date);
    expect(Object.keys(published.public_data.ingredientIcons)).toHaveLength(12);
    expect(provider.starts.slice(beforeIcons)).toHaveLength(9);
    const { rows: cacheRows } = await testDb.pool.query("select * from ingredient_icon_cache where pixel_model = $1", [model]);
    for (const [key, oldIcon] of [["egg", oldEgg], ["fish-cake", oldFishCake], ["tofu", oldTofu]] as const) {
      expect(published.public_data.ingredientIcons[keyed.get(key)!.ingredientId]).toBe(oldIcon.imageUrl);
      expect(cacheRows.find(({ ingredient_key }) => ingredient_key === key)).toMatchObject({
        generation_id: oldIcon.generationId, start_body: oldIcon.startBody,
        provider_request_id: oldIcon.providerRequestId, image_url: oldIcon.imageUrl,
      });
    }
    expect(cacheRows.find(({ ingredient_key }) => ingredient_key === "달걀")?.image_url).toBe(oldEgg.imageUrl);
    expect(cacheRows.find(({ ingredient_key }) => ingredient_key === "두부")?.image_url).toBe(oldTofu.imageUrl);
    const nextDate = "2032-06-12";
    const secondSource = { ...source, id: "second-catalog-test", menuName: "두부 김치탕", menuNameEn: "Tofu and Kimchi Soup" };
    const secondPayload = canonicalKimchiPayload(secondSource);
    secondPayload.slots[2].options[0].foodTag = "thin golden egg ribbons";
    await preparePixelPhoto(nextDate, { source: secondSource, payload: secondPayload });
    const beforeReuse = provider.starts.length;
    vi.stubEnv("LEESFIELD_API_KEY", "");
    await expect(advance(nextDate)).resolves.toMatchObject({ status: "pending" });
    await expect(advance(nextDate)).resolves.toMatchObject({ status: "draft" });
    expect(provider.starts).toHaveLength(beforeReuse);
    const after = await jobFor(nextDate);
    const cacheKeysByIngredient = after.recipe.ingredientKeys;
    for (const { ingredientId, cacheKey, imageUrl } of after.ingredient_icon_jobs as IngredientIconJob[]) {
      expect(cacheKey).toBe(cacheKeysByIngredient[ingredientId]);
      expect(imageUrl).toBe(published.public_data.ingredientIcons[keyed.get(cacheKey)!.ingredientId]);
    }

    expect(await puzzleRows(sealedDate)).toEqual([oldDraft]);
    expect(await jobFor(sealedDate)).toEqual(oldAuthoring);
  });

  it("seals and resumes all 12 pixel jobs before exposing a draft, and publishes only the sealed assets", async () => {
    const date = "2032-06-11";
    const before = { starts: provider.starts.length, polls: provider.polls.length, openai: requests.length,
      catalog: provider.catalogQueries.length, schema: provider.schemaCalls.length };
    const photo = await preparePixelAuthoring(date);
    const sealed = await jobFor(date);
    const icons: IngredientIconJob[] = sealed.ingredient_icon_jobs;
    expect(sealed).toMatchObject({
      pixel_model: DEFAULT_LEESFIELD_PIXEL_MODEL, recipe_source: pixelSource,
      target_image_url: imageUrlFor(photo),
    });
    expect(provider.catalogQueries.slice(before.catalog)).toEqual([
      `?type=image&q=${DEFAULT_LEESFIELD_MODEL}`, `?type=image&q=${DEFAULT_LEESFIELD_PIXEL_MODEL}`,
    ]);
    expect(provider.schemaCalls.slice(before.schema)).toEqual([
      `/api/external/models/${viggleModelId}/schema`, `/api/external/models/${pixelModelId}/schema`,
    ]);
    expect(provider.starts.slice(before.starts)).toHaveLength(1);
    expect(icons).toHaveLength(12);
    expect(new Set(icons.map(({ generationId }) => generationId)).size).toBe(12);
    expect(icons.map(({ ingredientId }) => ingredientId)).toEqual(
      sealed.recipe.publicData.ingredientPool.map(({ id }: { id: string }) => id),
    );
    expect(Object.values(sealed.recipe.ingredientPixelPrompts).sort()).toEqual(pixelPrompts.flat().sort());
    for (const { startBody, ingredientId } of icons) {
      expect(JSON.parse(startBody)).toEqual({
        type: "image", model: pixelModelId, dynamicParams: {
          prompt: sealed.recipe.ingredientPixelPrompts[ingredientId],
          seed: sealed.generation_seed,
        },
      });
    }
    const responseFormat = JSON.parse(requests[before.openai].body).text.format.schema;
    expect(responseFormat.properties.slots.items.properties.options.items.required)
      .toEqual(["label", "foodTag", "shortLabel", "pixelPrompt"]);
    expect(sealed.recipe.generationPrompt).toBe(`${authoredAnswerPrompt}, ${threeSlotSource.basePromptEn}`);
    expect(sealed.recipe.answerRecipe.slots.map(({ optionLabel }: { optionLabel: string }) => optionLabel))
      .toEqual(["흰밥", "소고기", "시금치"]);
    for (const [index, slot] of pixelPayload.slots.entries()) {
      expect(Object.values(sealed.recipe.optionPrompts[`slot-${index + 1}`]))
        .toEqual(slot.options.map(({ foodTag }) => foodTag));
    }

    provider.nextStart("drop");
    await Promise.all([advance(date), advance(date)]);
    const firstBatch = provider.starts.slice(before.starts + 1);
    expect(firstBatch).toHaveLength(4);
    const afterLoss: IngredientIconJob[] = (await jobFor(date)).ingredient_icon_jobs;
    const lost = firstBatch.find(({ key }) => !afterLoss.find((icon) => icon.generationId === key)?.providerRequestId)!;
    const accepted = provider.jobs.get(lost.key)!;
    expect(accepted.requestId).toBeTruthy();

    const resumed = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date, resumed.db);
      const pixelStarts = provider.starts.slice(before.starts + 1);
      expect(pixelStarts).toHaveLength(13);
      expect(pixelStarts.filter(({ key }) => key === lost.key)).toEqual([lost, lost]);
      for (const icon of icons) {
        const match = pixelStarts.filter(({ key }) => key === icon.generationId);
        expect(match).toHaveLength(icon.generationId === lost.key ? 2 : 1);
        expect(match.every(({ serialized }) => serialized === icon.startBody)).toBe(true);
      }
      const receipts: IngredientIconJob[] = (await jobFor(date)).ingredient_icon_jobs;
      expect(receipts.map(({ providerRequestId }) => providerRequestId)).toEqual(
        icons.map(({ generationId }) => provider.jobs.get(generationId)?.requestId),
      );
      expect(receipts.find(({ generationId }) => generationId === lost.key)?.providerRequestId)
        .toBe(accepted.requestId);
      const delayed = receipts[0];
      const byId = Object.fromEntries(receipts.slice(1).map((icon) => [icon.ingredientId, finishIcon(icon)]));
      for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date, resumed.db);
      const eleven: IngredientIconJob[] = (await jobFor(date)).ingredient_icon_jobs;
      expect(eleven.filter(({ imageUrl }) => imageUrl)).toHaveLength(11);
      expect(await puzzleRows(date)).toEqual([]);
      await expect(publish(date)).rejects.toThrow("draft_unavailable");
      await expect(runDailyPuzzleCommand(testDb.db, ["hints", date], now)).rejects.toThrow("draft_unavailable");

      byId[delayed.ingredientId] = finishIcon(delayed);
      await expect(advanceDueIcons(date, resumed.db)).resolves.toMatchObject({ status: "pending" });
      await expect(advanceDueIcons(date, resumed.db)).resolves.toMatchObject({ status: "draft" });
      expect(provider.polls.slice(before.polls).filter((id) => id === photo.requestId)).toHaveLength(1);
      expect(requests.slice(before.openai)).toHaveLength(23);
      const [draft] = await puzzleRows(date);
      expect(draft.public_data.ingredientIcons).toEqual(byId);
      expect(draft.generation_prompt).toBe(JSON.parse(sealed.start_body).dynamicParams.prompt);
      expect(draft.generation_model_id).toBe(viggleModelId);
      expect(await runDailyPuzzleCommand(testDb.db, ["hints", date], now)).toEqual({
        date, targetImageUrl: imageUrlFor(photo),
        ingredients: draft.public_data.ingredientPool.map(({ id, slotId, optionId }: {
          id: string; slotId: string; optionId: string;
        }) => {
          const slot = draft.public_data.slots[Number(slotId.replace("slot-", "")) - 1];
          const option = slot.options[Number(optionId.replace("option-", "")) - 1];
          return { id, iconUrl: byId[id], labelLength: option.label.length };
        }),
      });
      const operatorAnswer = await runDailyPuzzleCommand(testDb.db, ["answer", date], now);
      expect(operatorAnswer).toMatchObject({
        answerIngredients: draft.answer_recipe.slots.map(({ slotId, optionId, optionLabel }: {
          slotId: string; optionId: string; optionLabel: string;
        }) => ({
          id: draft.public_data.ingredientPool.find((entry: { slotId: string; optionId: string }) =>
            entry.slotId === slotId && entry.optionId === optionId).id,
          label: optionLabel,
        })),
      });

      await testDb.pool.query(`
        update daily_puzzles set public_data = public_data #- array['ingredientIcons', $2] where id = $1
      `, [draft.id, delayed.ingredientId]);
      await expect(publish(date)).rejects.toThrow("draft_unavailable");
      await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
      expect((await puzzleRows(date))[0].status).toBe("draft");
      await testDb.pool.query("update daily_puzzles set public_data = $2 where id = $1", [draft.id, draft.public_data]);
      await expect(publish(date)).resolves.toMatchObject({ status: "published", puzzleId: draft.id });
      const published = await puzzleRows(date);
      expect(published[0].public_data).toEqual(draft.public_data);
      await expect(advanceDueIcons(date, resumed.db)).resolves.toMatchObject({ status: "published" });
      await expect(publish(date)).resolves.toMatchObject({ status: "published" });
      expect(await puzzleRows(date)).toEqual(published);
      expect(provider.starts.slice(before.starts + 1)).toEqual(pixelStarts);
    } finally {
      await resumed.pool.end();
    }
  });

  it.each([
    { timing: "before KST midnight", registeredAt: now, injectFailure: false },
    { timing: "after KST midnight", registeredAt: new Date("2032-06-10T15:05:00Z"), injectFailure: true },
  ])("auto-publishes an owned and sealed draft $timing", async ({ registeredAt, injectFailure }) => {
    const date = "2032-06-11";
    const midnight = new Date("2032-06-10T15:00:00Z");
    const photo = await preparePixelAuthoring(date);
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, registeredAt)).rejects.toThrow("draft_unavailable");

    vi.useFakeTimers({ toFake: ["Date"] });
    for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date);
    const submitted = await jobFor(date);
    for (const icon of submitted.ingredient_icon_jobs) finishIcon(icon);
    for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date);
    await expect(advanceDueIcons(date)).resolves.toMatchObject({ status: "draft" });
    vi.useRealTimers();

    const [draft] = await puzzleRows(date);
    const draftJob = await jobFor(date);
    await expect(getTodayPuzzle(testDb.db, "auto-review", midnight)).resolves.toEqual({ status: "unavailable" });
    await testDb.pool.query("update daily_puzzles set target_image_url = $2 where id = $1",
      [draft.id, `https://${fakeAssetHost}/different-photo.png`]);
    try {
      await expect(autoPublishPuzzleAuthoring(testDb.db, date, registeredAt)).rejects.toThrow("draft_unavailable");
    } finally {
      await testDb.pool.query("update daily_puzzles set target_image_url = $2 where id = $1",
        [draft.id, draft.target_image_url]);
    }

    const observer = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      if (injectFailure) {
        await testDb.pool.query(`
          create function reject_authoring_publication() returns trigger language plpgsql as $$
          begin
            if new.auto_published_at is not null then
              if not exists (select 1 from daily_puzzles where id = new.puzzle_id and status = 'published') then
                raise exception 'puzzle publication must happen first';
              end if;
              raise exception 'injected authoring publication failure';
            end if;
            return new;
          end;
          $$;
          create trigger reject_authoring_publication before update on daily_puzzle_authoring
            for each row execute function reject_authoring_publication();
        `);
        try {
          await expect(autoPublishPuzzleAuthoring(testDb.db, date, registeredAt)).rejects.toMatchObject({
            cause: expect.objectContaining({ message: "injected authoring publication failure" }),
          });
          expect(await puzzleRows(date, observer.pool)).toEqual([draft]);
          expect(await jobFor(date, observer.pool)).toEqual(draftJob);
          await expect(getTodayPuzzle(observer.db, "auto-review", registeredAt))
            .resolves.toEqual({ status: "unavailable" });
        } finally {
          await testDb.pool.query(`
            drop trigger reject_authoring_publication on daily_puzzle_authoring;
            drop function reject_authoring_publication();
          `);
        }
      }

      const publication = { date, status: "published", puzzleId: draft.id };
      expect(await Promise.all([testDb.db, observer.db].map(
        (db) => autoPublishPuzzleAuthoring(db, date, registeredAt),
      ))).toEqual([publication, publication]);
      const publishedJob = await jobFor(date, observer.pool);
      expect(publishedJob).toMatchObject({
        status: "published", puzzle_id: draft.id, provider_request_id: photo.requestId,
        auto_published_at: expect.any(Date), review_evidence: null, reviewed_at: null,
      });
      const publishedRows = await puzzleRows(date, observer.pool);
      expect(publishedRows).toMatchObject([{ id: draft.id, status: "published", public_data: draft.public_data }]);
      await expect(autoPublishPuzzleAuthoring(testDb.db, date, registeredAt)).resolves.toEqual(publication);
      await expect(publish(date)).resolves.toEqual(publication);
      expect(await jobFor(date, observer.pool)).toEqual(publishedJob);
      expect(await puzzleRows(date, observer.pool)).toEqual(publishedRows);

      if (registeredAt < midnight) {
        await expect(getTodayPuzzle(observer.db, "auto-review", new Date("2032-06-10T14:59:59Z")))
          .resolves.toEqual({ status: "unavailable" });
      }
      const visibleAt = registeredAt < midnight ? midnight : registeredAt;
      const publicResult = await getTodayPuzzle(observer.db, "auto-review", visibleAt);
      expect(publicResult).toMatchObject({
        status: "available",
        puzzle: { id: draft.id, date, targetImageUrl: draft.target_image_url, ingredients: expect.any(Array) },
      });
      expect(publicResult).not.toHaveProperty("progress.recipe");
      expect(JSON.stringify(publicResult)).not.toContain(pixelSource.menuName);
    } finally {
      await observer.pool.end();
    }
  });

  it("shares aliased icons within and across dates, replays a lost start, and fences a stale poll", async () => {
    const firstDate = "2032-06-11";
    const otherDate = "2032-06-12";
    const laterDate = "2032-06-13";
    const first = pixelMenu("달걀 비빔밥", "Egg Bibimbap");
    const other = pixelMenu("연근 덮밥", "Lotus Root Rice Bowl");
    const [firstEgg, formerAlias] = first.payload.slots[0].options.filter((_, index) =>
      index !== first.payload.slots[0].answerIndex);
    const [otherEgg, lotus] = other.payload.slots[0].options.filter((_, index) =>
      index !== other.payload.slots[0].answerIndex);
    Object.assign(firstEgg, { shortLabel: "계란", pixelPrompt: "fried egg" });
    formerAlias.pixelPrompt = "boiled egg";
    Object.assign(otherEgg, { shortLabel: "달 걀", pixelPrompt: "poached egg" });
    Object.assign(lotus, { shortLabel: "연근", pixelPrompt: "lotus root slice" });

    await preparePixelPhoto(firstDate, first);
    // A stored recipe accepted before canonical label validation can contain both aliases.
    const { recipe: oldRecipe } = await jobFor(firstDate);
    oldRecipe.publicData.slots[0].options[first.payload.slots[0].options.indexOf(formerAlias)].label = "달걀";
    await testDb.pool.query("update daily_puzzle_authoring set recipe = $2 where puzzle_date = $1",
      [firstDate, oldRecipe]);
    await expect(advance(firstDate)).resolves.toMatchObject({ status: "pending" });
    const firstRow = await jobFor(firstDate);
    const firstIcons: IngredientIconJob[] = firstRow.ingredient_icon_jobs;
    const eggIcons = firstIcons.filter(({ cacheKey }) => cacheKey === "달걀");
    expect(eggIcons.map(({ ingredientId }) => ingredientLabels(firstRow.recipe.publicData).get(ingredientId)).sort())
      .toEqual(["계란", "달걀"]);
    const egg = eggIcons[0];
    expect(eggIcons.map(({ generationId }) => generationId)).toEqual([egg.generationId, egg.generationId]);
    expect(new Set(firstIcons.map(({ generationId }) => generationId)).size).toBe(11);

    await preparePixelAuthoring(otherDate, other);
    const otherRow = await jobFor(otherDate);
    const otherIcons: IngredientIconJob[] = otherRow.ingredient_icon_jobs;
    const otherEggIcon = otherIcons.find(({ cacheKey }) => cacheKey === "달걀")!;
    expect(otherRow.recipe.ingredientPixelPrompts[otherEggIcon.ingredientId]).toBe("poached egg");
    expect(otherEggIcon).toMatchObject({ generationId: egg.generationId, startBody: egg.startBody });
    expect(otherIcons.find(({ cacheKey }) => cacheKey === "연근")?.generationId).not.toBe(egg.generationId);
    const cacheKeys = new Set(otherIcons.map(({ generationId }) => generationId));
    expect(firstIcons.every(({ generationId }) => cacheKeys.has(generationId))).toBe(true);

    const starts = provider.starts.length;
    provider.nextStart("drop");
    await advance(firstDate);
    const afterLoss: IngredientIconJob[] = (await jobFor(firstDate)).ingredient_icon_jobs;
    const lost = provider.starts.slice(starts)
      .find(({ key }) => !afterLoss.find((icon) => icon.generationId === key)?.providerRequestId)!;
    const accepted = provider.jobs.get(lost.key)!;

    vi.useFakeTimers({ toFake: ["Date"] });
    for (let batch = 0; batch < 4; batch++) await advanceDueIcons(otherDate);
    const submitted: IngredientIconJob[] = (await jobFor(otherDate)).ingredient_icon_jobs;
    expect(submitted.find(({ generationId }) => generationId === lost.key)?.providerRequestId)
      .toBe(accepted.requestId);
    expect(provider.starts.slice(starts).filter(({ key }) => key === lost.key)).toEqual([lost, lost]);
    expect(provider.starts.slice(starts)).toHaveLength(13);
    expect(new Set(provider.starts.slice(starts).map(({ key }) => key))).toEqual(cacheKeys);

    const otherUrls = Object.fromEntries(submitted.filter(({ cacheKey }) => cacheKey !== "달걀")
      .map((icon) => [icon.ingredientId, finishIcon(icon)]));
    for (let batch = 0; batch < 4; batch++) await advanceDueIcons(otherDate);
    const eggUrl = finishIcon(otherEggIcon);
    otherUrls[otherEggIcon.ingredientId] = eggUrl;
    const eggJob = provider.jobs.get(egg.generationId)!;
    provider.holdNextPoll();
    const polls = provider.polls.length;
    const stale = advanceDueIcons(firstDate);
    let held = false;
    try {
      await vi.waitFor(() => expect(provider.polls.slice(polls)).toEqual([eggJob.requestId]));
      held = true;
      await testDb.pool.query(`
        update ingredient_icon_cache set lease_until = now() - interval '1 second'
        where generation_id = $1
      `, [egg.generationId]);
      await advanceDueIcons(otherDate);
    } finally {
      if (held) provider.releaseHeldResponse({
        ...eggJob, result: { images: [{ url: `https://${fakeAssetHost}/generated/${randomUUID()}.png` }] },
      });
      await stale;
    }
    await expect(advanceDueIcons(otherDate)).resolves.toMatchObject({ status: "draft" });
    await expect(advanceDueIcons(firstDate)).resolves.toMatchObject({ status: "pending" });
    await expect(advanceDueIcons(firstDate)).resolves.toMatchObject({ status: "draft" });
    expect((await puzzleRows(otherDate))[0].public_data.ingredientIcons).toEqual(otherUrls);
    const [draft] = await puzzleRows(firstDate);
    expect(eggIcons.map(({ ingredientId }) => draft.public_data.ingredientIcons[ingredientId])).toEqual([eggUrl, eggUrl]);
    expect(provider.starts.slice(starts)).toHaveLength(13);

    const replacement = `https://${fakeAssetHost}/generated/${randomUUID()}.png`;
    await testDb.pool.query(`
      update ingredient_icon_cache set generation_id = $1, provider_request_id = $2, image_url = $3
      where pixel_model = $4 and ingredient_key = '달걀'
    `, [randomUUID(), "replacement-receipt", replacement, DEFAULT_LEESFIELD_PIXEL_MODEL]);
    const later = pixelMenu("달걀 요리", "Egg Dish");
    later.payload.slots = other.payload.slots;
    await preparePixelPhoto(laterDate, later);
    const calls = [provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length];
    vi.stubEnv("LEESFIELD_API_KEY", "");
    await expect(advance(laterDate)).resolves.toMatchObject({ status: "pending" });
    await expect(advance(laterDate)).resolves.toMatchObject({ status: "draft" });
    const laterIcons: IngredientIconJob[] = (await jobFor(laterDate)).ingredient_icon_jobs;
    expect(laterIcons.filter(({ cacheKey }) => cacheKey === "달걀").map(({ imageUrl }) => imageUrl))
      .toEqual([replacement]);
    expect([provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length])
      .toEqual(calls);

    await expect(publish(firstDate)).resolves.toMatchObject({ status: "published" });
    const restarted = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      const today = await getTodayPuzzle(restarted.db, "legacy", new Date(`${firstDate}T02:00:00Z`));
      expect(today).toMatchObject({
        status: "available",
        puzzle: { ingredients: expect.arrayContaining(eggIcons.map(({ ingredientId }) =>
          expect.objectContaining({ id: ingredientId, iconUrl: eggUrl }))) },
      });
      expect((await puzzleRows(firstDate))[0].public_data).toEqual(draft.public_data);
    } finally {
      await restarted.pool.end();
    }
  });

  it("isolates cache work by the pinned model key even when the catalog resolves the same model ID", async () => {
    const firstDate = "2032-06-11";
    const otherDate = "2032-06-12";
    const queries = provider.catalogQueries.length;
    await preparePixelAuthoring(firstDate);
    await preparePixelAuthoring(otherDate, pixelMenu("다른 비빔밥", "Alternative Bibimbap"), alternatePixelModelKey);
    const first = await jobFor(firstDate);
    const other = await jobFor(otherDate);
    expect(first.pixel_model).toBe(DEFAULT_LEESFIELD_PIXEL_MODEL);
    expect(other.pixel_model).toBe(alternatePixelModelKey);
    expect(provider.catalogQueries.slice(queries)).toContain(`?type=image&q=${alternatePixelModelKey}`);
    const firstIcons: IngredientIconJob[] = first.ingredient_icon_jobs;
    const otherIcons: IngredientIconJob[] = other.ingredient_icon_jobs;
    expect(new Set(otherIcons.map(({ cacheKey }) => cacheKey))).toEqual(new Set(firstIcons.map(({ cacheKey }) => cacheKey)));
    expect(new Set([...firstIcons, ...otherIcons].map(({ generationId }) => generationId)).size).toBe(24);
    expect([...firstIcons, ...otherIcons].map(({ startBody }) => JSON.parse(startBody).model))
      .toEqual(Array(24).fill(pixelModelId));

    vi.useFakeTimers({ toFake: ["Date"] });
    for (let batch = 0; batch < 3; batch++) {
      await advanceDueIcons(firstDate);
      await advanceDueIcons(otherDate);
    }
    const firstUrls = new Map(firstIcons.map((icon) => [icon.cacheKey, finishIcon(icon)]));
    for (const icon of otherIcons) expect(finishIcon(icon)).not.toBe(firstUrls.get(icon.cacheKey));
    for (let batch = 0; batch < 4; batch++) {
      await advanceDueIcons(firstDate);
      await advanceDueIcons(otherDate);
    }
    const [firstDraft] = await puzzleRows(firstDate);
    const [otherDraft] = await puzzleRows(otherDate);
    for (const icon of firstIcons) expect(firstDraft.public_data.ingredientIcons[icon.ingredientId]).toBe(firstUrls.get(icon.cacheKey));
    for (const icon of otherIcons) expect(otherDraft.public_data.ingredientIcons[icon.ingredientId]).not.toBe(firstUrls.get(icon.cacheKey));
  });

  it("resumes 0012 icon requests as stored and imports sealed 0012 URLs on the next cache miss", async () => {
    const name = `foodle_pixel_legacy_${randomUUID().replaceAll("-", "")}`;
    const url = isolatedDatabaseUrl(name);
    await admin.query(`create database "${name}"`);
    const legacy = createDatabase(url);
    try {
      await applyLegacyMigrations(legacy.db, 13);
      const sealedDate = "2032-06-11";
      const pendingDate = "2032-06-12";
      const freshDate = "2032-06-13";
      const recipe = parseAuthoredRecipe(pixelPayload, pixelSource, true)!;
      const photo = `https://${fakeAssetHost}/legacy-photo.png`;
      const photoBody = JSON.stringify({ type: "image", model: viggleModelId, dynamicParams: { seed: 123 } });
      const snapshots = (): IngredientIconJob[] => recipe.publicData.ingredientPool!.map(({ id }) => {
        const generationId = randomUUID();
        return {
          ingredientId: id,
          generationId,
          startBody: JSON.stringify({
            type: "image", model: pixelModelId, dynamicParams: { prompt: recipe.ingredientPixelPrompts![id], seed: 123 },
          }, null, 2),
          providerRequestId: generationId,
          imageUrl: `https://${fakeAssetHost}/generated/${generationId}.png`,
        };
      });
      const sealed = snapshots();
      const pending = snapshots();
      const unsubmitted = pending[0];
      unsubmitted.providerRequestId = undefined;
      unsubmitted.imageUrl = undefined;
      const received = pending[1];
      const receivedUrl = received.imageUrl!;
      provider.jobs.set(received.generationId, {
        type: "image", requestId: received.providerRequestId!, status: "completed", result: { images: [{ url: receivedUrl }] },
      });
      received.imageUrl = undefined;
      const sealedUrls = Object.fromEntries(sealed.map(({ ingredientId, imageUrl }) => [ingredientId, imageUrl]));
      const { rows: [draft] } = await legacy.pool.query(`
        insert into daily_puzzles (puzzle_date, target_image_url, public_data, answer_recipe, internal_menu_name,
          generation_prompt, generation_seed, generation_model, generation_model_id, generation_output, option_prompts)
        values ($1, $2, $3, $4, $5, $6, 123, $7, $8, $9, $10)
        returning id
      `, [sealedDate, photo, { ...recipe.publicData, ingredientIcons: sealedUrls }, recipe.answerRecipe,
        recipe.answerRecipe.title, recipe.generationPrompt, DEFAULT_LEESFIELD_MODEL, viggleModelId,
        DEFAULT_IMAGE_OUTPUT, recipe.optionPrompts]);
      for (const [date, status, puzzleId, icons] of [
        [sealedDate, "draft", draft.id, sealed], [pendingDate, "pending", null, pending],
      ] as const) {
        await legacy.pool.query(`
          insert into daily_puzzle_authoring (puzzle_date, status, puzzle_id, provider_request_id,
            recipe, start_body, target_image_url, ingredient_icon_jobs, openai_model, generation_model,
            pixel_model, generation_seed, generation_output, deadline_at)
          values ($1, $2, $3, 'legacy-photo', $4, $5, $6, $7, 'legacy-text-model', $8, $9, 123, $10, now() + interval '30 minutes')
        `, [date, status, puzzleId, recipe, photoBody, photo, JSON.stringify(icons), DEFAULT_LEESFIELD_MODEL,
          DEFAULT_LEESFIELD_PIXEL_MODEL, DEFAULT_IMAGE_OUTPUT]);
      }

      const migratedDraft = (await puzzleRows(sealedDate, legacy.pool))
        .map((row) => ({ ...row, ...legacyCombinationColumns, ...legacyBlueprintColumns, ...legacyImageColumns, menu_name: pixelSource.menuName, menu_name_en: pixelSource.menuNameEn }));
      const migratedJob = {
        ingredient_catalog_version: null,
        ...await jobFor(sealedDate, legacy.pool), auto_published_at: null, ...legacyCombinationColumns, ...legacyBlueprintColumns, ...legacyBatchColumns,
        menu_name: pixelSource.menuName, menu_name_en: pixelSource.menuNameEn,
      };
      const migratedPending = {
        ingredient_catalog_version: null,
        ...await jobFor(pendingDate, legacy.pool), auto_published_at: null, ...legacyCombinationColumns, ...legacyBlueprintColumns, ...legacyBatchColumns,
        menu_name: pixelSource.menuName, menu_name_en: pixelSource.menuNameEn,
      };
      await migrateDishNames(url, { apply: true });
      expect(await jobFor(pendingDate, legacy.pool)).toEqual(migratedPending);
      expect(await jobFor(sealedDate, legacy.pool)).toEqual(migratedJob);
      expect(await puzzleRows(sealedDate, legacy.pool)).toEqual(migratedDraft);
      await migrateDatabase(url);
      const migratedCatalogDraft = migratedDraft.map((row) => ({ ...row, ingredient_catalog_version: null }));
      const starts = provider.starts.length;
      const polls = provider.polls.length;
      await expect(advance(pendingDate, legacy.db)).resolves.toMatchObject({ status: "pending" });
      expect(provider.starts.slice(starts)).toMatchObject([{ key: unsubmitted.generationId, serialized: unsubmitted.startBody }]);
      expect(provider.polls).toHaveLength(polls);
      const resumedUrl = finishIcon(unsubmitted);
      vi.useFakeTimers({ toFake: ["Date"] });
      for (let batch = 0; batch < 2; batch++) {
        vi.setSystemTime(Date.now() + 15_000);
        await makeDue(pendingDate, false, legacy.pool);
        await advance(pendingDate, legacy.db);
      }
      expect(new Set(provider.polls.slice(polls))).toEqual(new Set([
        provider.jobs.get(unsubmitted.generationId)!.requestId, received.providerRequestId!,
      ]));
      const [resumed] = await puzzleRows(pendingDate, legacy.pool);
      expect(resumed.public_data.ingredientIcons).toEqual({
        ...Object.fromEntries(pending.map(({ ingredientId, imageUrl }) => [ingredientId, imageUrl])),
        [unsubmitted.ingredientId]: resumedUrl,
        [received.ingredientId]: receivedUrl,
      });

      await preparePixelPhoto(freshDate, pixelMenu("새 비빔밥", "New Bibimbap"), DEFAULT_LEESFIELD_PIXEL_MODEL, legacy);
      const before = [provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length];
      vi.stubEnv("LEESFIELD_API_KEY", "");
      await expect(advance(freshDate, legacy.db)).resolves.toMatchObject({ status: "pending" });
      await expect(advance(freshDate, legacy.db)).resolves.toMatchObject({ status: "draft" });
      const fresh = await jobFor(freshDate, legacy.pool);
      const labels = ingredientLabels(recipe.publicData);
      const byLabel = new Map(sealed.map((icon) => [labels.get(icon.ingredientId), icon]));
      for (const icon of fresh.ingredient_icon_jobs as IngredientIconJob[]) {
        const original = byLabel.get(ingredientLabels(fresh.recipe.publicData).get(icon.ingredientId))!;
        expect(icon).toMatchObject({
          generationId: original.generationId, providerRequestId: original.providerRequestId,
          startBody: original.startBody, imageUrl: original.imageUrl,
        });
      }
      expect([provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length])
        .toEqual(before);
      expect(await jobFor(sealedDate, legacy.pool)).toEqual({ ...migratedJob, visual_review: null });
      expect(await puzzleRows(sealedDate, legacy.pool)).toEqual(migratedCatalogDraft);
    } finally {
      await legacy.pool.end();
      await admin.query(`drop database "${name}"`);
    }
  });

  it("rejects changing a grounded pixel answer or repeating a pixel phrase", () => {
    const alteredLabel = structuredClone(pixelPayload);
    const alteredPrompt = structuredClone(pixelPayload);
    const duplicatePrompt = structuredClone(pixelPayload);
    const index = alteredLabel.slots[0].answerIndex;
    alteredLabel.slots[0].options[index].shortLabel = "홍합";
    alteredPrompt.slots[0].options[index].pixelPrompt = "black mussel";
    duplicatePrompt.slots[0].options[(index + 1) % 4].pixelPrompt =
      duplicatePrompt.slots[0].options[index].pixelPrompt + "s";
    expect(parseAuthoredRecipe(pixelPayload, pixelSource, true)).toBeDefined();
    for (const payload of [alteredLabel, alteredPrompt, duplicatePrompt]) {
      expect(parseAuthoredRecipe(payload, pixelSource, true)).toBeUndefined();
    }
  });

  it.each([
    ["thin green onions", "thin green onion"],
    ["chrysanthemum leaves", "chrysanthemum leaf"],
    ["cherry tomatoes", "cherry tomato"],
    ["asparagus", "asparagus"],
    ["couscous", "couscous"],
  ])("sends the ingredient icon noun in singular form (%s)", (input, expected) => {
    const payload = structuredClone(pixelPayload);
    const slot = payload.slots[0];
    const distractorIndex = (slot.answerIndex + 1) % 4;
    slot.options[distractorIndex].pixelPrompt = input;
    const recipe = parseAuthoredRecipe(payload, pixelSource, true)!;
    const id = recipe.publicData.ingredientPool!.find((entry) =>
      entry.slotId === "slot-1" && entry.optionId === `option-${distractorIndex + 1}`)!.id;
    expect(recipe.ingredientPixelPrompts?.[id]).toBe(expected);
    expect(recipe.optionPrompts["slot-1"][`option-${distractorIndex + 1}`])
      .toBe(slot.options[distractorIndex].foodTag);
  });

  it("fails a pixel job with a descriptive URL and retries only that confirmed failure", async () => {
    const date = "2032-06-11";
    const otherDate = "2032-06-12";
    await preparePixelAuthoring(date);
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let batch = 0; batch < 3; batch++) await advanceDueIcons(date);
    const started = await jobFor(date);
    const original: IngredientIconJob[] = started.ingredient_icon_jobs;
    for (const icon of original.slice(0, -1)) finishIcon(icon);
    const invalid = original.at(-1)!;
    const descriptiveUrl = finishIcon(invalid, `https://${fakeAssetHost}/generated/tofu.png`);
    for (let batch = 0; batch < 2; batch++) await advanceDueIcons(date);
    await expect(advanceDueIcons(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_url" });
    const failure: IngredientIconJob[] = (await jobFor(date)).ingredient_icon_jobs;
    expect(failure.filter(({ imageUrl }) => imageUrl)).toHaveLength(11);
    expect(failure.at(-1)).toMatchObject({ providerRequestId: invalid.providerRequestId, failure: "leesfield_url" });
    expect(await puzzleRows(date)).toEqual([]);
    await expect(publish(date)).rejects.toThrow("draft_unavailable");
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    const { rows: [cached] } = await testDb.pool.query(
      "select image_url, failure from ingredient_icon_cache where generation_id = $1", [invalid.generationId],
    );
    expect(cached).toEqual({ image_url: null, failure: "leesfield_url" });

    await preparePixelAuthoring(otherDate, pixelMenu("두 번째 비빔밥", "Second Bibimbap"));
    await expect(advanceDueIcons(otherDate)).resolves.toMatchObject({ status: "failed", reason: "leesfield_url" });
    expect(JSON.stringify((await jobFor(otherDate)).ingredient_icon_jobs)).not.toContain(descriptiveUrl);
    expect(await puzzleRows(otherDate)).toEqual([]);

    const priorStarts = provider.starts.length;
    const priorPolls = provider.polls.length;
    await Promise.all([date, otherDate].map((day) => runDailyPuzzleCommand(testDb.db, ["retry", day], now)));
    const afterRetry = await jobFor(date);
    const retried: IngredientIconJob = afterRetry.ingredient_icon_jobs.at(-1);
    expect(afterRetry.generation_id).toBe(started.generation_id);
    expect(afterRetry.target_image_url).toBe(started.target_image_url);
    expect(afterRetry.ingredient_icon_jobs.slice(0, -1)).toEqual(failure.slice(0, -1));
    expect(retried).toEqual({
      ingredientId: invalid.ingredientId, cacheKey: invalid.cacheKey,
      generationId: expect.any(String), startBody: invalid.startBody,
    });
    expect(retried.generationId).not.toBe(invalid.generationId);
    const otherIcons: IngredientIconJob[] = (await jobFor(otherDate)).ingredient_icon_jobs;
    const otherRetry = otherIcons.find(({ cacheKey }) => cacheKey === retried.cacheKey)!;
    expect(otherRetry).toMatchObject({ generationId: retried.generationId, startBody: retried.startBody });
    await Promise.all([advanceDueIcons(date), advanceDueIcons(otherDate)]);
    const validUrl = finishIcon(retried);
    await advanceDueIcons(date);
    await expect(advanceDueIcons(date)).resolves.toMatchObject({ status: "draft" });
    expect(provider.starts.slice(priorStarts)).toMatchObject([{ key: retried.generationId, serialized: invalid.startBody }]);
    expect(provider.polls.slice(priorPolls)).toEqual([provider.jobs.get(retried.generationId)?.requestId]);
    expect((await puzzleRows(date))[0].public_data.ingredientIcons[invalid.ingredientId]).toBe(validUrl);
    await expect(advanceDueIcons(otherDate)).resolves.toMatchObject({ status: "pending" });
    await expect(advanceDueIcons(otherDate)).resolves.toMatchObject({ status: "draft" });
    expect((await puzzleRows(otherDate))[0].public_data.ingredientIcons[otherRetry.ingredientId]).toBe(validUrl);
  });
});

describe("daily puzzle blueprint reservation", () => {
  const firstDate = "2032-06-11";
  const secondDate = "2032-06-12";
  const menuA = "young-chow-fried-rice";
  const menuB = "blt-pizza";
  const contentDiagnostic = {
    stage: "content", code: "duplicate_ingredient", fieldPath: ["distractorIngredients", 0, "canonicalKey"],
  };
  const schemaDiagnostic = {
    stage: "schema", code: "invalid_value", fieldPath: ["answerIngredients", 0, "canonicalKey"],
  };
  const rawMarker = "RawMarkerNeverLog";
  const providerPromptMarker = "PromptMarkerNeverLog";
  const answerMarker = "AnswerMarkerNeverLog";

  function reserve(date: string) {
    return reserveDailyPuzzleBlueprint(testDb.db, { date, previewCategory: "chinese" }, now, openai);
  }

  async function seedRecoveryJob(date = firstDate, visualReview = false) {
    await testDb.pool.query(`
      insert into daily_puzzle_authoring (puzzle_date, openai_model, generation_model, generation_seed, generation_output,
        deadline_at, ingredient_catalog_version, blueprint_version, image_mode, visual_review)
      values ($1, 'gpt-6-luna', $2, 0, $3, now() + interval '2 hours', $4, $5, $6, $7)
    `, [date, dailyModelKey, DAILY_IMAGE_OUTPUT, STATIC_INGREDIENT_CATALOG_VERSION,
      DAILY_PUZZLE_BLUEPRINT_VERSION, PRECOMPUTED_IMAGE_MODE, visualReview ? initialVisualReview() : null]);
  }

  function blueprintInputs(from: number): {
    correction?: DailyBlueprintDiagnostic; menuCandidates: { sourceId: string }[]; ingredientCatalog: { canonicalKey: string }[];
  }[] {
    return requests.slice(from).map(({ body }) => JSON.parse(JSON.parse(body).input));
  }

  function recoveryLog() {
    return vi.spyOn(console, "error").mockImplementation(() => {});
  }

  function newRecoveryLogs(log: ReturnType<typeof recoveryLog>) {
    return log.mock.calls.map(([entry]) => JSON.parse(entry));
  }

  function completedBlueprint(blueprint: DailyPuzzleBlueprint) {
    return completedRecipe(blueprintResponsePayload(blueprint));
  }

  function expectedReservedBlueprint(blueprint: DailyPuzzleBlueprint) {
    const { answerIngredients, distractorIngredients } = blueprintResponsePayload(blueprint);
    return { ...blueprint, ingredients: [...answerIngredients, ...distractorIngredients] };
  }

  function duplicateKeyResponse(date: string) {
    const payload = blueprintResponsePayload(chineseBlueprint(date));
    payload.distractorIngredients[0] = { ...payload.answerIngredients[0], dishPromptEn: providerPromptMarker };
    return completedRecipe(payload);
  }

  function unknownKeyResponse(date: string) {
    const payload = blueprintResponsePayload(chineseBlueprint(date));
    payload.answerIngredients[0] = { canonicalKey: rawMarker, dishPromptEn: answerMarker };
    return completedRecipe(payload);
  }

  function pizzaBlueprint(date: string, tomatoKey = "sliced_tomato") {
    const blueprint = chineseBlueprint(date);
    return {
      ...blueprint,
      sourceId: menuB,
      dishNameKo: "BLT 피자",
      basePromptEn: "A crisp pizza crust with a light mayonnaise drizzle.",
      correctKeys: ["bacon", "lettuce", tomatoKey],
      ingredients: blueprint.ingredients.map((ingredient) => ingredient.canonicalKey === "whole_shrimp"
        ? { canonicalKey: tomatoKey, dishPromptEn: "Thin tomato slices are spaced across the top." }
        : ingredient),
    };
  }

  async function runWorkerTick(scheduled = false, tickAt = now) {
    const stop = new AbortController();
    await runDailyPuzzleWorker({
      now: () => tickAt,
      recover: (date, at) => recoverFailedVisualReview(testDb.db, date, at),
      recoveryDates: (today) => visualRecoveryDates(testDb.db, today),
      inspect: (date) => inspectPuzzleAuthoringStatus(testDb.db, date),
      advance: (date, clock) => advancePuzzleAuthoring(testDb.db, date, clock, openai, scheduled),
      publish: (date, clock) => autoPublishPuzzleAuthoring(testDb.db, date, clock),
      log: () => {},
      nextBatchDelay: async () => {
        stop.abort();
        return 0;
      },
    }, stop.signal);
  }

  async function batchRows(date = firstDate) {
    return (await testDb.pool.query(
      "select * from daily_puzzle_combination_images where puzzle_date = $1 order by combo_key", [date],
    )).rows;
  }

  function completeBatchItem(item: { attempt: number; comboKey: string }) {
    const requestId = `batch-item-${item.comboKey}-${item.attempt}`;
    return { status: "completed" as const, retryable: false, requestId, images: [{ url: imageUrlFor({ requestId }) }] };
  }

  function previewVerdict(keys: string[], reason?: string) {
    return reason === undefined
      ? { passed: true, correction: null, reason: "대표 이미지 네 장에 같은 요리가 보입니다.",
        images: keys.map((comboKey) => ({ comboKey, passed: true, reason: "선택 재료가 보입니다." })) }
      : { passed: false, reason, correction: "Restore the title-defining preparation to the common base.",
        images: keys.map((comboKey, index) => ({ comboKey, passed: index !== 3, reason })) };
  }

  async function initializeBatch(date = firstDate, visualReview = false) {
    blueprintResponse = () => completedBlueprint(chineseBlueprint(date));
    await seedRecoveryJob(date, visualReview);
    await expect(reserve(date)).resolves.toMatchObject({ status: "reserved" });
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
  }

  describe("reserve publication", () => {
    const morning = new Date("2032-06-10T00:00:00Z");
    const check = new Date("2032-06-10T13:00:00Z");
    const midnight = new Date("2032-06-10T15:00:00Z");
    const keyFor = (keys: string[]) => createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", [...keys].sort().join("+")])).digest("hex");
    const previewKeys = [
      ["green_onion", "lettuce", "whole_shrimp"], ["carrot", "green_onion", "lettuce"],
      ["carrot", "corn", "lettuce"], ["carrot", "corn", "mussel"], ["bacon", "bell_pepper", "corn"],
    ].map(keyFor);
    const menus = [
      { category: "korean", menuName: "새우 볶음밥", menuNameEn: "Shrimp fried rice" },
      { category: "chinese", menuName: "해물 볶음밥", menuNameEn: "Seafood fried rice" },
      { category: "western", menuName: "채소 볶음밥", menuNameEn: "Vegetable fried rice" },
    ];
    const inventory = async () => (await testDb.pool.query(`select slot, state, source, reserved_for::text,
      snapshot->'puzzle'->>'id' as id, snapshot->'puzzle'->>'targetImageUrl' as target,
      failure, failures, retry_at from puzzle_reserves order by slot`)).rows;

    beforeEach(async () => {
      await seedDailyPuzzle(testDb.db, "2032-06-10");
    });
    afterEach(async () => {
      await testDb.pool.query(`truncate puzzle_reserves, daily_puzzle_fallbacks, foodle_reserve.daily_puzzles,
        foodle_reserve.daily_puzzle_authoring, foodle_reserve.daily_menu_plan_revisions cascade;
        insert into puzzle_reserves(slot) values (1),(2),(3)`);
    });

    async function tick(at: Date, refill = true, db = testDb.db) {
      const controller = new AbortController();
      const errors: unknown[] = [];
      await runDailyPuzzleWorker({
        now: () => at,
        inspect: (date) => inspectPuzzleAuthoringStatus(db, date),
        advance: (date, clock) => advancePuzzleAuthoring(db, date, clock, openai, true),
        recordReadiness: (date, status, clock) => recordPuzzleReadiness(db, date, status, clock),
        publish: (date, clock) => autoPublishPuzzleAuthoring(db, date, clock),
        reconcileReserve: (date, clock) => reconcilePuzzleReserve(db, date, clock),
        replenish: refill ? (clock, audit) => replenishPuzzleReserves(db, clock, openai, audit) : undefined,
        log: (entry) => { if (entry.event === "authoring_progress_error") errors.push(entry); },
        nextBatchDelay: async () => { controller.abort(); return 0; },
      }, controller.signal);
      expect(errors).toEqual([]);
    }

    async function buildReserve(index: number, loseReceipt = false, at = morning, menu = menus[index]) {
      const source = createLlmMenuSource(menu)!;
      const date = at >= midnight ? firstDate : "2032-06-10";
      const count = provider.batches.size;
      const starts = provider.batchStarts.length;
      const requestsBefore = requests.length;
      openaiResponse = completedRecipe({ entries: [{ date, menu }] });
      await tick(at);
      expect((await inventory())[index]).toMatchObject({ state: "preparing", source });
      const proposal = JSON.parse(JSON.parse(requests[requestsBefore].body).input).requests[0];
      if (index > 0) expect(proposal.excludedNames).toEqual(expect.arrayContaining(sourceNames(menus[index - 1])));
      blueprintResponse = () => completedBlueprint({
        ...chineseBlueprint(date), sourceId: source.id, dishNameKo: menu.menuName,
        placementPositionsEn: ["the left edge", "the center", "the right edge"],
      });
      await tick(at);
      await tick(at);
      openaiResponse = completedRecipe(placementEvidence(previewKeys));
      for (const size of [5, 215]) {
        if (loseReceipt && size === 5) {
          provider.nextBatchStart("drop");
          await tick(at);
          await testDb.pool.query("update foodle_reserve.daily_puzzle_authoring set next_check_at = now()");
        }
        await tick(at);
        const start = provider.batchStarts.at(-1)!;
        if (loseReceipt && size === 5) expect(start).toEqual(provider.batchStarts[starts]);
        const batch = provider.batches.get(start.key)!;
        expect(batch.items).toHaveLength(size);
        for (const item of batch.items) {
          const requestId = randomUUID();
          Object.assign(item, completeBatchItem(item), { requestId, images: [{ url: imageUrlFor({ requestId }) }] });
        }
        await testDb.pool.query("update foodle_reserve.daily_puzzle_authoring set next_check_at = now()");
        await tick(at);
        await tick(at);
      }
      expect(provider.batches.size).toBe(count + 2);
      if (at >= midnight && !(await inventory())[index].source) {
        expect(await puzzleRows(firstDate)).toMatchObject([{ status: "published", menu_name: source.menuName }]);
      } else {
        expect((await inventory())[index]).toMatchObject({ state: "ready", source });
      }
    }

    it("upgrades an existing installation once, retaining its published rows and in-flight receipts", async () => {
      const name = databaseName + "_upgrade";
      const url = isolatedDatabaseUrl(name);
      await admin.query(`create database "${name}"`);
      const existing = createDatabase(url);
      try {
        await applyLegacyMigrations(existing.db, 34);
        await seedDailyPuzzle(existing.db, "2032-06-10");
        await existing.pool.query(`insert into daily_puzzle_authoring
          (puzzle_date, openai_model, generation_model, generation_seed, generation_output, deadline_at,
          image_batch_submit_key, image_batch_submit_body, image_batch_provider_id, visual_review)
          values ($1,'model','photo',7,$2,now()+interval '2 hours','original','body',$3,$4)`,
        [firstDate, DAILY_IMAGE_OUTPUT, randomUUID(), initialVisualReview()]);
        const before = await jobFor(firstDate, existing.pool);
        const published = await puzzleRows("2032-06-10", existing.pool);
        await migrateDatabase(url);
        await migrateDatabase(url);
        expect(await jobFor(firstDate, existing.pool)).toEqual(before);
        expect(await puzzleRows("2032-06-10", existing.pool)).toEqual(published);
        expect((await existing.pool.query("select state from puzzle_reserves")).rows)
          .toEqual(Array(3).fill({ state: "empty" }));
        expect((await existing.pool.query("select * from foodle_reserve.daily_puzzle_authoring")).rows).toEqual([]);
        await expect(getTodayPuzzle(existing.db, "dev", midnight)).resolves.toEqual({ status: "unavailable" });
        expect(await jobFor(firstDate, existing.pool)).toEqual(before);
      } finally {
        await existing.pool.end();
        await admin.query(`drop database "${name}"`);
      }
    });

    it("keeps a blank database read-only and never serves an unmanaged draft", async () => {
      await testDb.pool.query("delete from daily_puzzles");
      expect(await getTodayPuzzle(testDb.db, "dev", midnight)).toEqual({ status: "unavailable" });
      for (const table of ["daily_puzzle_authoring", "daily_puzzles", "daily_menu_plans", "daily_puzzle_fallbacks"]) {
        expect((await testDb.pool.query("select 1 from " + table)).rowCount).toBe(0);
      }
      await seedDailyPuzzle(testDb.db, "2032-06-10");
      await buildReserve(0);
      await reconcilePuzzleReserve(testDb.db, firstDate, check);
      await seedDailyPuzzle(testDb.db, firstDate);
      await testDb.pool.query("update daily_puzzles set status='draft' where puzzle_date=$1", [firstDate]);
      const before = await inventory();
      expect(await getTodayPuzzle(testDb.db, "dev", midnight)).toEqual({ status: "unavailable" });
      expect(await inventory()).toEqual(before);
      expect(await puzzleRows(firstDate)).toMatchObject([{ status: "draft" }]);
    });

    it("does not publish or spend stock after crossing the day boundary while waiting or writing", async () => {
      await buildReserve(0);
      await reconcilePuzzleReserve(testDb.db, firstDate, check);
      const stock = await inventory();
      const tomorrow = new Date(midnight.getTime() + 86_400_000);
      for (const crossing of [2, 3, 4]) {
        let reads = 0;
        const clock = () => ++reads >= crossing ? tomorrow : new Date(tomorrow.getTime() - 1);
        expect(await reconcilePuzzleReserve(testDb.db, firstDate, clock, "read")).toBe(false);
        expect(await inventory()).toEqual(stock);
        expect(await puzzleRows(firstDate)).toEqual([]);
      }
    });

    it("skips a reserved snapshot with a malformed UUID and spends only the healthy alternative", async () => {
      await buildReserve(0);
      await buildReserve(1);
      await reconcilePuzzleReserve(testDb.db, firstDate, check);
      const stock = await inventory();
      await testDb.pool.query(`update puzzle_reserves set snapshot =
        jsonb_set(snapshot, '{cache,0,id}', '"invalid"') where slot=1`);
      expect(await getTodayPuzzle(testDb.db, "first", midnight)).toMatchObject({
        status: "available", puzzle: { id: stock[1].id },
      });
      expect(await inventory()).toMatchObject([{ failure: "invalid_snapshot" }, { state: "empty" }, stock[2]]);
    });

    it("protects an unfinished CLI review from health checks even after a previous automatic reservation", async () => {
      await buildReserve(0);
      await seedRecoveryJob();
      await testDb.pool.query("update daily_puzzle_authoring set next_check_at=now()+interval '1 hour'");
      await reconcilePuzzleReserve(testDb.db, firstDate, check);
      expect((await inventory())[0].reserved_for).toBe(firstDate);
      await runDailyPuzzleCommand(testDb.db, ["advance", firstDate], midnight);
      const current = await jobFor(firstDate);
      expect((await inventory())[0].reserved_for).toBeNull();
      expect(await getTodayPuzzle(testDb.db, "health", midnight)).toEqual({ status: "unavailable" });
      expect(await jobFor(firstDate)).toEqual(current);
      expect((await inventory())[0].state).toBe("ready");
    });

    it("prefers an owned original sealed between reservation and the midnight read and releases stock", async () => {
      await buildReserve(0);
      const before = await inventory();
      await reconcilePuzzleReserve(testDb.db, firstDate, check);
      expect((await inventory())[0].reserved_for).toBe(firstDate);
      const draft = await preparedReviewDate(firstDate, false);
      const calls = requests.length;
      expect(await getTodayPuzzle(testDb.db, "first", midnight)).toMatchObject({
        status: "available", puzzle: { id: draft.id, targetImageUrl: draft.target_image_url },
      });
      expect((await jobFor(firstDate)).auto_published_at).toBeInstanceOf(Date);
      expect(await inventory()).toEqual(before);
      expect(requests).toHaveLength(calls);
      expect((await testDb.pool.query("select assigned_at from daily_puzzle_fallbacks")).rows).toEqual([{ assigned_at: null }]);
    });

    it("respects a manual hold after reservation and does not replace a published puzzle", async () => {
      await buildReserve(0);
      const before = await inventory();
      await seedRecoveryJob();
      await testDb.pool.query("update daily_puzzle_authoring set status='failed', failure='visual_quality_failed'");
      await tick(now, false);
      expect((await inventory())[0].reserved_for).toBe(firstDate);
      await review(firstDate, { action: "hold" });
      expect(await inventory()).toEqual(before);
      await tick(midnight, false);
      expect(await getTodayPuzzle(testDb.db, "held", midnight)).toEqual({ status: "unavailable" });
      expect(await puzzleRows(firstDate)).toEqual([]);
      const published = await puzzleRows("2032-06-10");
      await reconcilePuzzleReserve(testDb.db, "2032-06-10", morning);
      expect(await puzzleRows("2032-06-10")).toEqual(published);
      expect(await inventory()).toEqual(before);
    });

    it("fences a real original blueprint response that arrives after the midnight assignment", async () => {
      await buildReserve(0);
      await commitMenuSelection(testDb.db, firstDate, 0, catalogMenu(menuA)!, "direct", () => now);
      blueprintResponse = () => completedBlueprint(chineseBlueprint(firstDate));
      const calls = requests.length;
      let release!: () => void;
      openaiHold = new Promise<void>((resolve) => { release = resolve; });
      const late = advancePuzzleAuthoring(testDb.db, firstDate, now, openai, true);
      try {
        await vi.waitFor(() => expect(requests).toHaveLength(calls + 1));
        expect((await jobFor(firstDate)).lease_token).toBeTruthy();
        await reconcilePuzzleReserve(testDb.db, firstDate, check);
        const [stock] = await inventory();
        expect(await getTodayPuzzle(testDb.db, "first", midnight)).toMatchObject({
          status: "available", puzzle: { id: stock.id, targetImageUrl: stock.target },
        });
      } finally {
        release();
        await late;
      }
      expect(await jobFor(firstDate)).toMatchObject({
        menu_name: menus[0].menuName, status: "published", lease_token: null, blueprint: { puzzleDate: firstDate },
      });
      expect(await batchRows()).toHaveLength(220);
    });

    it("resumes exhausted regular transport only on the worker and keeps the accepted submission", async () => {
      const providerId = randomUUID();
      await testDb.pool.query(`insert into daily_puzzle_authoring
        (puzzle_date, openai_model, generation_model, generation_seed, generation_output, deadline_at,
         image_mode, ingredient_catalog_version, image_batch_submit_key, image_batch_submit_body,
         image_batch_provider_id, status, failure, updated_at)
        values ($1,'model','photo',7,$2,now()-interval '2 minutes',$3,$4,'original','body',$5,
         'failed','deadline',now()-interval '2 minutes')`,
      [firstDate, DAILY_IMAGE_OUTPUT, PRECOMPUTED_IMAGE_MODE, STATIC_INGREDIENT_CATALOG_VERSION, providerId]);
      expect(await getTodayPuzzle(testDb.db, "first", midnight)).toEqual({ status: "unavailable" });
      expect((await jobFor(firstDate)).status).toBe("failed");
      await tick(midnight, false);
      expect(await jobFor(firstDate)).toMatchObject({
        status: "pending", failure: null, image_batch_submit_key: "original", image_batch_submit_body: "body",
        image_batch_provider_id: providerId,
      });
    });

    it("rolls back every consumption write and resumes from the original reservation after restart", async () => {
      await buildReserve(0);
      await seedRecoveryJob();
      await reconcilePuzzleReserve(testDb.db, firstDate, check);
      const before = await inventory();
      const job = await jobFor(firstDate);
      await testDb.pool.query(`create function reject_consumption() returns trigger language plpgsql as $$
        begin
          if new.state='empty' then raise exception 'injected reserve failure'; end if;
          return new;
        end; $$;
        create trigger reject_consumption before update on puzzle_reserves
          for each row execute function reject_consumption()`);
      try {
        await expect(getTodayPuzzle(testDb.db, "first", midnight)).rejects.toMatchObject({
          cause: expect.objectContaining({ message: "injected reserve failure" }),
        });
        expect(await inventory()).toEqual(before);
        expect(await jobFor(firstDate)).toEqual(job);
        expect(await puzzleRows(firstDate)).toEqual([]);
        expect(await batchRows()).toEqual([]);
        expect((await testDb.pool.query("select 1 from image_cache")).rowCount).toBe(0);
        expect((await testDb.pool.query("select 1 from daily_menu_plan_revisions")).rowCount).toBe(0);
        expect((await testDb.pool.query("select assigned_at from daily_puzzle_fallbacks")).rows).toEqual([{ assigned_at: null }]);
      } finally {
        await testDb.pool.query("drop trigger reject_consumption on puzzle_reserves; drop function reject_consumption()");
      }
      const resumed = createDatabase(isolatedDatabaseUrl(databaseName));
      try {
        await tick(midnight, false, resumed.db);
        expect(await puzzleRows(firstDate)).toMatchObject([{ id: before[0].id, status: "published" }]);
        expect(await inventory()).toMatchObject([{ state: "empty" }, before[1], before[2]]);
      } finally {
        await resumed.pool.end();
      }
    });

    it("excludes normalized Korean and English conflicts across a month and a corrupted third set", async () => {
      await buildReserve(0);
      await buildReserve(1);
      await buildReserve(2);
      await reconcilePuzzleReserve(testDb.db, firstDate, check);
      expect((await inventory())[0].reserved_for).toBe(firstDate);
      for (const [date, menuName, menuNameEn] of [
        ["2032-05-11", "새우-볶음밥", "Different"], ["2032-06-12", "다른 음식", "SEAFOOD-FRIED RICE"],
      ]) {
        await seedDailyPuzzle(testDb.db, date);
        await testDb.pool.query("update daily_puzzles set menu_name=$2,menu_name_en=$3 where puzzle_date=$1",
          [date, menuName, menuNameEn]);
      }
      await testDb.pool.query("update puzzle_reserves set snapshot=snapshot #- '{cache,1}' where slot=3");
      expect(await getTodayPuzzle(testDb.db, "first", midnight)).toEqual({ status: "unavailable" });
      expect(await puzzleRows(firstDate)).toEqual([]);
      expect(await inventory()).toMatchObject([
        { state: "empty", failure: "duplicate_menu" }, { state: "empty", failure: "duplicate_menu" },
        { state: "empty", failure: "invalid_snapshot" },
      ]);
      expect((await testDb.pool.query("select reason,shortage_at from daily_puzzle_fallbacks")).rows)
        .toEqual([{ reason: "missing", shortage_at: midnight }]);
    });

    it("keeps the first failure during exhaustion, fences concurrent proposals and backs off across restarts", async () => {
      await seedRecoveryJob();
      await testDb.pool.query("update daily_puzzle_authoring set status='failed', failure='visual_quality_failed'");
      openaiResponse = completedRecipe({ entries: [] });
      const calls = requests.length;
      await Promise.all([tick(midnight), tick(midnight)]);
      expect(requests).toHaveLength(calls + 1);
      expect(await getTodayPuzzle(testDb.db, "empty", midnight)).toEqual({ status: "unavailable" });
      const retry = new Date(midnight.getTime() + 60_000);
      expect((await inventory())[0]).toMatchObject({ failure: "menu_unavailable", failures: 1, retry_at: retry });
      await tick(new Date(retry.getTime() - 1));
      expect(requests).toHaveLength(calls + 1);
      await tick(retry);
      const again = new Date(retry.getTime() + 120_000);
      expect((await inventory())[0]).toMatchObject({ failures: 2, retry_at: again });
      expect((await testDb.pool.query("select reason,shortage_at from daily_puzzle_fallbacks")).rows)
        .toEqual([{ reason: "visual_quality_failed", shortage_at: midnight }]);
      await buildReserve(0, false, again, { ...menus[0], category: "western" });
      const game = await getTodayPuzzle(testDb.db, "recovered", again);
      expect(game).toMatchObject({ status: "available" });
      expect(JSON.stringify(game)).not.toMatch(/visual_quality_failed|shortageAt|fallback|stock/);
      expect(await getPublicationDiagnostics(testDb.db, firstDate)).toMatchObject({
        puzzleStatus: "published", failure: null,
        fallback: { reason: "visual_quality_failed", originalFailure: "visual_quality_failed",
          shortageAt: midnight, assignedAt: again, reserved: false, finalMenu: menus[0].menuName },
        stock: { available: 0, reserved: 0, preparing: 0, empty: 3 },
      });
    });

    it("fills three isolated slots, replays lost receipts and consumes once across two first reads and the worker", async () => {
      await buildReserve(0, true);
      await buildReserve(1);
      await buildReserve(2);
      const full = await inventory();
      const calls = () => [requests.length, provider.batchStarts.length, provider.batchPolls.length];
      const before = calls();
      await tick(morning);
      expect(await inventory()).toEqual(full);
      for (const table of ["daily_puzzle_authoring", "daily_puzzle_combination_images", "image_cache",
        "daily_menu_plans", "foodle_reserve.daily_puzzle_authoring", "foodle_reserve.daily_puzzles"]) {
        expect((await testDb.pool.query("select 1 from " + table)).rowCount).toBe(0);
      }
      await commitMenuSelection(testDb.db, firstDate, 0, catalogMenu(menuA)!, "direct", () => now);
      await seedRecoveryJob();
      const late = randomUUID();
      await testDb.pool.query(`update daily_puzzle_authoring set lease_token=$1, lease_until=now()+interval '1 minute',
        menu_plan_revision=1`, [late]);
      await tick(check);
      expect((await inventory()).filter((row) => row.reserved_for)).toMatchObject([{ reserved_for: firstDate }]);
      expect(await puzzleRows(firstDate)).toEqual([]);
      const [one, two] = await Promise.all([
        getTodayPuzzle(testDb.db, "one", midnight), getTodayPuzzle(testDb.db, "two", midnight), tick(midnight),
      ]);
      expect(one).toMatchObject({ status: "available", puzzle: { date: firstDate, id: full[0].id, targetImageUrl: full[0].target } });
      expect(two).toEqual(one);
      expect(JSON.stringify(one)).not.toContain(menus[0].menuName);
      expect(await puzzleRows(firstDate)).toMatchObject([{ id: full[0].id, status: "published", blueprint: { puzzleDate: firstDate } }]);
      expect((await testDb.pool.query("update daily_puzzle_authoring set menu_name='late' where lease_token=$1", [late])).rowCount).toBe(0);
      const job = await jobFor(firstDate);
      expect(job.visual_review.preview.submissionDate).toBe("2032-06-10");
      expect(job.recipe.answerRecipe.slots).toHaveLength(3);
      expect(Object.keys(job.recipe.publicData.ingredientIcons)).toHaveLength(12);
      const keys = chineseBlueprint(firstDate).ingredients.map(({ canonicalKey }) => canonicalKey);
      const expected: string[] = [];
      keys.forEach((a, i) => keys.forEach((b, j) => keys.forEach((c, k) => {
        if (i < j && j < k) expected.push(keyFor([a, b, c]));
      })));
      const rows = await batchRows();
      expect(rows.map((row) => row.combo_key)).toEqual(expected.sort());
      expect((await testDb.pool.query("select combo_key,image_url from image_cache order by combo_key")).rows)
        .toEqual(rows.map(({ combo_key, image_url }) => ({ combo_key, image_url })));
      const selections = Object.entries(job.recipe.ingredientKeys)
        .filter(([, key]) => job.blueprint.correctKeys.includes(key)).map(([id]) => ({ slotId: id, optionId: id }));
      expect(await submitCook(testDb.db, "one", { puzzleId: full[0].id, submissionId: randomUUID(), selections }, midnight))
        .toMatchObject({ success: true, imageUrl: full[0].target });
      expect(await inventory()).toMatchObject([{ state: "empty" }, full[1], full[2]]);
      expect((await testDb.pool.query("select * from daily_puzzle_fallbacks")).rows).toMatchObject([{
        original_revision: 1, original_job: { leaseToken: late }, reason: "pending", assigned_at: midnight,
        original_menu: { menuName: "양저우 볶음밥" }, final_menu: { menuName: menus[0].menuName },
      }]);
      expect((await testDb.pool.query("select status from daily_puzzle_readiness")).rows).toEqual([{ status: "pending" }]);
      expect(calls()).toEqual(before);
      openaiResponse = completedRecipe({ entries: [{ date: firstDate, menu: { ...menus[0], menuName: "버섯 볶음밥", menuNameEn: "Mushroom fried rice" } }] });
      await tick(new Date(midnight.getTime() + 5_000));
      expect(await inventory()).toMatchObject([{ state: "preparing" }, full[1], full[2]]);
      expect(await jobFor(firstDate)).toEqual(job);
    });
  });

  it("resumes four preview images and promotes only the other 216 with the same stored rows", async () => {
    const date = firstDate;
    const jobs = dailyPuzzleAuthoring;
    const where = eq(jobs.puzzleDate, date);
    const keyFor = (keys: string[]) => createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", [...keys].sort().join("+")])).digest("hex");
    const previewKeys = [
      ["whole_shrimp", "green_onion", "lettuce"], ["carrot", "green_onion", "lettuce"],
      ["carrot", "corn", "lettuce"], ["carrot", "corn", "mussel"],
    ].map(keyFor);
    const [answerKey] = previewKeys;
    const before = { starts: provider.batchStarts.length, batches: provider.batches.size, schemas: provider.schemaCalls.length };
    await initializeBatch(date, true);
    const initial = await testDb.db.query.dailyPuzzleAuthoring.findFirst({ where });
    const blueprint = initial!.blueprint!;
    const candidates = chineseBlueprint(date).ingredients.map(({ canonicalKey }) => canonicalKey);
    const allKeys = Array.from({ length: 1 << candidates.length }, (_, mask) =>
      candidates.filter((_, index) => mask & (1 << index))).filter((keys) => keys.length === 3).map(keyFor).sort();
    const remainderKeys = allKeys.filter((key) => !previewKeys.includes(key));
    const prepared = await loadCombinationImages(testDb.db, date);
    expect(prepared.map(({ comboKey }) => comboKey).sort()).toEqual(allKeys);
    expect(initial?.visualReview).toEqual({ stage: "preview", attempt: 0 });
    expect(activeCombinationImages(initial!, blueprint, prepared)?.map(({ comboKey }) => comboKey)).toEqual(previewKeys);
    expect(readyVisualReviewImages(initial!, blueprint, prepared)).toBeUndefined();
    expect(provider.batchStarts).toHaveLength(before.starts);

    provider.nextBatchStart("drop");
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect((await jobFor(date)).image_batch_provider_id).toBeNull();
    const reopened = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      await makeDue(date);
      await advance(date, reopened.db);
    } finally {
      await reopened.pool.end();
    }
    const [previewSubmit, replay] = provider.batchStarts.slice(before.starts);
    expect(previewSubmit).toEqual(replay);
    expect(previewSubmit.serialized).toBe(initial!.imageBatchSubmitBody);
    expect(previewSubmit.body.items.map(({ comboKey }) => comboKey)).toEqual([...previewKeys].sort());
    expect(provider.batches.size).toBe(before.batches + 1);
    const previewBatch = provider.batches.get(previewSubmit.key)!;
    const [ready, retry] = previewBatch.items;
    Object.assign(ready, completeBatchItem(ready));
    Object.assign(retry, { status: "failed", retryable: true });
    await makeDue(date);
    await advance(date);
    await advance(date);
    expect(provider.batchRetries.at(-1)).toMatchObject({ batchId: previewBatch.batchId, comboKeys: [retry.comboKey] });
    const partial = await loadCombinationImages(testDb.db, date);
    expect(partial.filter(({ imageUrl }) => imageUrl).map(({ comboKey }) => comboKey)).toEqual([ready.comboKey]);
    expect(partial.filter(({ acceptedAt, submitAttempts }) => acceptedAt && submitAttempts === 2)
      .map(({ comboKey }) => comboKey).sort()).toEqual([...previewKeys].sort());
    expect(partial.filter(({ comboKey }) => !previewKeys.includes(comboKey))).toEqual(
      prepared.filter(({ comboKey }) => !previewKeys.includes(comboKey)),
    );
    await expect(puzzleRows(date)).resolves.toEqual([]);

    for (const item of previewBatch.items) Object.assign(item, completeBatchItem(item));
    await makeDue(date);
    await advance(date);
    const previewRows = await loadCombinationImages(testDb.db, date);
    const claim = async () => {
      const leaseToken = randomUUID();
      const [owner] = await testDb.db.update(jobs).set({ leaseToken, leaseUntil: sql`now() + interval '15 seconds'` })
        .where(where).returning();
      return { ...owner, leaseToken };
    };
    const stale = await claim();
    const refs = readyVisualReviewImages(stale, blueprint, previewRows)!;
    expect(refs.map(({ comboKey }) => comboKey)).toEqual(previewKeys);
    const verdict = {
      passed: true as const, reason: "The representative photos passed.", correction: null,
      images: refs.map(({ comboKey }) => ({ comboKey, passed: true, reason: "Composition matches." })),
    };
    expect(sealedCombinationImages(stale, blueprint, previewRows)).toBeUndefined();
    await makeDue(date, true);
    const lease = await claim();
    await expect(promoteApprovedVisualReview(testDb.db, stale, blueprint, refs, verdict)).resolves.toBe(false);
    await expect(promoteApprovedVisualReview(testDb.db, lease, blueprint, refs.slice(1), verdict)).resolves.toBe(false);
    await expect(promoteApprovedVisualReview(testDb.db, lease, blueprint, refs, verdict)).resolves.toBe(true);
    const promoted = await testDb.db.query.dailyPuzzleAuthoring.findFirst({ where });
    expect(promoted).toMatchObject({
      generationId: initial!.generationId, imageBatchProviderId: null, imageBatchRetry: null, leaseToken: null,
      visualReview: {
        stage: "remainder", attempt: 0, verdict,
        preview: { body: previewSubmit.serialized, key: previewSubmit.key, providerId: previewBatch.batchId },
      },
    });
    expect(await loadCombinationImages(testDb.db, date)).toEqual(previewRows);
    expect(activeCombinationImages(promoted!, blueprint, previewRows)?.map(({ comboKey }) => comboKey).sort()).toEqual(remainderKeys);

    await advance(date);
    const remainderSubmit = provider.batchStarts.at(-1)!;
    expect(remainderSubmit.body.items.map(({ comboKey }) => comboKey)).toEqual(remainderKeys);
    expect(provider.batches.size).toBe(before.batches + 2);
    expect(provider.schemaCalls).toHaveLength(before.schemas + 1);
    const remainderBatch = provider.batches.get(remainderSubmit.key)!;
    const [duplicate] = remainderBatch.items;
    for (const item of remainderBatch.items) Object.assign(item, completeBatchItem(item));
    const original = { ...duplicate };
    const duplicateUrl = ready.images![0].url.replace(fakeAssetHost, fakeAssetHost.toUpperCase());
    for (const copy of [{ requestId: ready.requestId }, { images: [{ url: duplicateUrl }] }]) {
      Object.assign(duplicate, original, copy);
      await makeDue(date);
      await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_status" });
      expect((await batchRows()).filter(({ image_url }) => image_url)).toHaveLength(4);
      await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    }
    Object.assign(duplicate, original);
    await makeDue(date);
    await advance(date);
    const finished = await loadCombinationImages(testDb.db, date);
    expect(finished.filter(({ comboKey }) => previewKeys.includes(comboKey))).toEqual(
      previewRows.filter(({ comboKey }) => previewKeys.includes(comboKey)),
    );
    expect(finished.filter(({ comboKey, acceptedAt, submitAttempts }) =>
      !previewKeys.includes(comboKey) && acceptedAt && submitAttempts === 1)).toHaveLength(216);
    const completed = (await testDb.db.query.dailyPuzzleAuthoring.findFirst({ where }))!;
    const state = completed.visualReview;
    if (state?.stage !== "remainder") throw new Error("Expected an approved preview");
    expect(sealedCombinationImages({ ...completed, visualReview: initialVisualReview() }, blueprint, finished)).toBeUndefined();
    expect(sealedCombinationImages({
      ...completed, visualReview: { ...state, preview: { ...state.preview, body: completed.imageBatchSubmitBody! } },
    }, blueprint, finished)).toBeUndefined();
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).resolves.toMatchObject({ status: "published" });
    const [draft] = await puzzleRows(date);
    const { rows: cache } = await testDb.pool.query(
      "select combo_key, image_url, provider_request_id from image_cache where puzzle_id = $1 order by combo_key", [draft.id],
    );
    expect(cache).toEqual(finished.map(({ comboKey, imageUrl, providerRequestId }) => ({
      combo_key: comboKey, image_url: imageUrl, provider_request_id: providerRequestId,
    })).sort((a, b) => a.combo_key.localeCompare(b.combo_key)));
    expect(draft.target_image_url).toBe(cache.find(({ combo_key }) => combo_key === answerKey).image_url);

    const served = (await testDb.db.query.dailyPuzzleAuthoring.findFirst({ where }))!;
    expect(served.generationId).not.toBe(initial!.generationId);
    expect(sealedCombinationImages({
      ...served, imageBatchSubmitKey: "foodle-batch-" + "f".repeat(64),
    }, blueprint, finished)).toBeUndefined();
    const substituted = finished.map(asset => asset.comboKey === answerKey ? {
      ...asset, providerRequestId: "untested-replacement", imageUrl: imageUrlFor({ requestId: "untested-replacement" }),
    } : asset);
    expect(sealedCombinationImages(served, blueprint, substituted)).toBeUndefined();

    await review(date, { action: "replaceImage", comboKey: answerKey });
    await repairStep(date);
    const repair = provider.batches.get(provider.batchStarts.at(-1)!.key)!;
    const requestId = "reviewed-replacement";
    const replacementUrl = imageUrlFor({ requestId });
    Object.assign(repair.items[0], { status: "completed", requestId, images: [{ url: replacementUrl }] });
    openaiResponse = completedRecipe(previewVerdict(previewKeys, "The fixed base disappeared in the replacement."));
    await repairStep(date);
    expect((await getPuzzleReviewDetail(testDb.db, date, now)).failure).toBe("visual_quality_failed");
    expect((await puzzleRows(date))[0].target_image_url).toBe(draft.target_image_url);
    await expect(review(date, { action: "confirm" })).rejects.toThrow("repair_in_progress");

    await review(date, { action: "resume" });
    openaiResponse = completedRecipe(previewVerdict(previewKeys));
    await repairStep(date);
    const replaced = (await testDb.db.query.dailyPuzzleAuthoring.findFirst({ where }))!;
    expect(replaced.visualReview).toMatchObject({ stage: "remainder", preview: {
      generationId: initial!.generationId,
      assets: expect.arrayContaining([{ comboKey: answerKey, providerRequestId: requestId, imageUrl: replacementUrl }]),
    } });
    const replacementInput = JSON.parse(requests.at(-1)!.body);
    expect(replacementInput.input[0].content.filter(({ type }: {type: string}) => type === "input_image")
      .map(({ image_url }: {image_url: string}) => image_url)).toContain(replacementUrl);
    await review(date, { action: "confirm" });
    expect((await puzzleRows(date))[0]).toMatchObject({ status: "published", target_image_url: replacementUrl });
  });

  it("rejects a stored preview body or retry plan containing a remainder key before dispatch", async () => {
    const date = firstDate;
    await initializeBatch(date, true);
    const before = await jobFor(date);
    const body = JSON.parse(before.image_batch_submit_body);
    const previewKeys = new Set(body.items.map(({ comboKey }: { comboKey: string }) => comboKey));
    const outside = (await batchRows()).find(({ combo_key }) => !previewKeys.has(combo_key)).combo_key;
    const invalidBody = JSON.stringify({ ...body, items: [{ ...body.items[0], comboKey: outside }, ...body.items.slice(1)] });
    const invalidKey = `foodle-batch-${createHash("sha256").update(JSON.stringify([date, before.generation_id, invalidBody])).digest("hex")}`;
    const jobs = dailyPuzzleAuthoring;
    const where = eq(jobs.puzzleDate, date);
    const starts = provider.batchStarts.length;
    await testDb.db.update(jobs).set({ imageBatchSubmitBody: invalidBody, imageBatchSubmitKey: invalidKey }).where(where);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "combination_prompts_invalid" });
    expect(provider.batchStarts).toHaveLength(starts);
    expect((await batchRows()).every(({ submit_attempts }) => submit_attempts === 0)).toBe(true);

    await testDb.db.update(jobs).set({
      imageBatchSubmitBody: before.image_batch_submit_body, imageBatchSubmitKey: before.image_batch_submit_key,
    }).where(where);
    await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    await advance(date);
    const pollCount = provider.batchPolls.length;
    provider.setBatchStatusResponse(({ items, ...snapshot }) => ({
      ...snapshot, items: [{ ...items[0], comboKey: outside }, ...items.slice(1)],
    }));
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_status" });
    expect(provider.batchPolls).toHaveLength(pollCount + 1);

    const retries = provider.batchRetries.length;
    await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    await testDb.db.update(jobs).set({
      imageBatchRetry: { key: "contaminated-retry", items: [{ comboKey: outside, attempt: 1 }] },
    }).where(where);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_status" });
    expect(provider.batchRetries).toHaveLength(retries);
    expect(await puzzleRows(date)).toEqual([]);
  });

  it("reviews four generated combinations over the mock Responses HTTP endpoint", async () => {
    const date = firstDate;
    await initializeBatch(date);
    const reserved = await jobFor(date);
    await advance(date);
    const submission = provider.batchStarts.at(-1)!;
    const batch = provider.batches.get(submission.key)!;
    for (const item of batch.items) Object.assign(item, completeBatchItem(item));
    await makeDue(date);
    await advance(date);

    const rows = await batchRows(date);
    const selected = [
      ["green_onion", "lettuce", "whole_shrimp"],
      ["carrot", "green_onion", "lettuce"],
      ["carrot", "corn", "lettuce"],
      ["carrot", "corn", "mussel"],
    ];
    const images = selected.map((keys) => {
      const comboKey = createHash("sha256").update(JSON.stringify(["daily-blueprint-v1", keys.join("+")])).digest("hex");
      const item = batch.items.find((item) => item.comboKey === comboKey)!;
      const row = rows.find((row) => row.combo_key === comboKey)!;
      expect(row.image_url).toBe(item.images![0].url);
      expect(row.provider_request_id).toBe(item.requestId);
      expect(JSON.parse(row.start_body)).toMatchObject({
        model: dailyModelId,
        dynamicParams: { seed: reserved.generation_seed, width: 512, height: 512, advanced__quality: 80 },
      });
      return { comboKey, imageUrl: row.image_url };
    });
    const review = {
      passed: true, correction: null, reason: "The base and unchanged ingredients are stable across each comparison.",
      images: images.map(({ comboKey }) => ({ comboKey, passed: true, reason: "Visible ingredients match the selection." })),
    };
    const before = { requests: requests.length, batchStarts: provider.batchStarts.length };
    openaiResponse = completedRecipe(review);
    await expect(openai.reviewBlueprintImages(reserved.openai_model, reserved.blueprint, [...images].reverse(),
      AbortSignal.timeout(5000))).resolves.toEqual(review);
    expect(requests).toHaveLength(before.requests + 1);
    const call = requests[before.requests];
    expect(call).toMatchObject({ method: "POST", path: "/v1/responses", auth: `Bearer ${openaiKey}` });
    const [{ content: [caption, ...photos] }] = JSON.parse(call.body).input;
    expect(photos.map(({ type, image_url }: { type: string; image_url: string }) => [type, image_url]))
      .toEqual(images.map(({ imageUrl }) => ["input_image", imageUrl]));
    expect(JSON.parse(caption.text).combinations.map(
      ({ comboKey, ingredients }: { comboKey: string; ingredients: { canonicalKey: string }[] }) =>
        [comboKey, ingredients.map(({ canonicalKey }) => canonicalKey)],
    )).toEqual(images.map(({ comboKey }, index) => [comboKey, selected[index]]));
    expect(provider.batchStarts).toHaveLength(before.batchStarts);
    expect(await batchRows(date)).toEqual(rows);
    expect(await puzzleRows(date)).toEqual([]);
  });

  it("fences preview review and resumes a failed quality generation through the normal worker and admin paths", async () => {
    const date = firstDate;
    const midnight = new Date("2032-06-10T15:00:00Z");
    const originalBlueprint = chineseBlueprint(date);
    const keyFor = (keys: string[]) => createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", [...keys].sort().join("+")])).digest("hex");
    const previewKeys = [
      ["whole_shrimp", "green_onion", "lettuce"], ["carrot", "green_onion", "lettuce"],
      ["carrot", "corn", "lettuce"], ["carrot", "corn", "mussel"],
    ].map(keyFor);
    const candidates = originalBlueprint.ingredients.map(({ canonicalKey }) => canonicalKey);
    const allKeys = Array.from({ length: 1 << candidates.length }, (_, mask) =>
      candidates.filter((_, index) => mask & (1 << index))).filter((keys) => keys.length === 3).map(keyFor).sort();
    const remainderKeys = allKeys.filter((key) => !previewKeys.includes(key));
    expect(new Set(allKeys).size).toBe(220);
    const rejected = previewVerdict(previewKeys, "정답이 없는 사진에서 메뉴를 특정하기 어렵습니다.");
    const rejectedAgain = previewVerdict(previewKeys, "보정한 사진에서 고정 조리 형태가 달라졌습니다.");
    const approved = previewVerdict(previewKeys);
    const starts = provider.batchStarts.length;
    const batchCount = provider.batches.size;

    function latestBatch() {
      const submission = provider.batchStarts.at(-1)!;
      return provider.batches.get(submission.key)!;
    }
    function completeItems(batch: ReturnType<typeof latestBatch>, limit = batch.items.length) {
      for (const item of batch.items.slice(0, limit)) {
        const requestId = `${batch.batchId}-${item.comboKey}`;
        Object.assign(item, { status: "completed", retryable: false, requestId, images: [{ url: imageUrlFor({ requestId }) }] });
      }
    }
    function photoInput(index: number) {
      const body = JSON.parse(requests[index].body);
      const [{ content: [caption, ...photos] }] = body.input;
      return { body, input: JSON.parse(caption.text), urls: photos.map(({ type, image_url }: {
        type: string; image_url: string;
      }) => {
        expect(type).toBe("input_image");
        return image_url;
      }) };
    }
    async function expectPrivateDate(at = midnight) {
      expect(await getTodayPuzzle(testDb.db, "quality-preview", at)).toEqual({ status: "unavailable" });
      expect((await handleGetArchiveDetail(new Request("http://foodle.test"), testDb.db, date, at)).status).toBe(404);
      expect(await puzzleRows(date)).toEqual([]);
      expect((await testDb.pool.query("select 1 from image_cache")).rowCount).toBe(0);
    }
    async function beginAndFinishPreview() {
      await advance(date);
      await advance(date);
      const batch = latestBatch();
      expect(batch.items.map(({ comboKey }) => comboKey)).toEqual([...previewKeys].sort());
      completeItems(batch);
      await makeDue(date);
      await advance(date);
      return batch;
    }

    await commitMenuSelection(testDb.db, date, 0, catalogMenu(menuA)!, "direct", () => now);
    await seedRecoveryJob(date, true);
    await testDb.db.update(dailyPuzzleAuthoring).set({ menuPlanRevision: 1 }).where(eq(dailyPuzzleAuthoring.puzzleDate, date));
    blueprintResponse = () => completedBlueprint(originalBlueprint);
    await runWorkerTick(true);
    await advance(date);
    const initial = await jobFor(date);
    expect(initial).toMatchObject({ menu_plan_revision: 1, visual_review: { stage: "preview", attempt: 0 } });
    expect((await batchRows()).map(({ combo_key }) => combo_key)).toEqual(allKeys);
    provider.nextBatchStart("drop");
    await advance(date);
    expect((await jobFor(date)).image_batch_provider_id).toBeNull();
    const reopened = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      await makeDue(date);
      await advance(date, reopened.db);
    } finally {
      await reopened.pool.end();
    }
    expect(provider.batchStarts.slice(starts)).toEqual([provider.batchStarts[starts], provider.batchStarts[starts]]);
    expect(provider.batches.size).toBe(batchCount + 1);
    const preview = latestBatch();
    expect(preview.items.map(({ comboKey }) => comboKey)).toEqual([...previewKeys].sort());
    expect(provider.batchStarts[starts].serialized).toBe(initial.image_batch_submit_body);
    expect(provider.batchStarts[starts].key).toBe(initial.image_batch_submit_key);

    const reviewStart = requests.length;
    completeItems(preview, 1);
    await makeDue(date);
    await advance(date);
    expect((await batchRows()).filter(({ image_url }) => image_url)).toHaveLength(1);
    expect(requests).toHaveLength(reviewStart);
    await expectPrivateDate();
    completeItems(preview);
    await makeDue(date);
    await advance(date);
    expect(requests).toHaveLength(reviewStart);
    const ready = await batchRows();
    const previewUrls = previewKeys.map((key) => ready.find(({ combo_key }) => combo_key === key)!.image_url);

    openaiResponse = completedRecipe(approved);
    let releaseTimeout!: () => void;
    openaiHold = new Promise<void>((resolve) => { releaseTimeout = resolve; });
    const actualTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementationOnce(() => actualTimeout(250));
    try {
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      expect(timeout).toHaveBeenCalledWith(70_000);
      expect(requests).toHaveLength(reviewStart + 1);
    } finally {
      timeout.mockRestore();
      releaseTimeout();
      openaiHold = undefined;
    }
    expect((await jobFor(date)).visual_review).toEqual(initial.visual_review);
    expect(await batchRows()).toEqual(ready);

    openaiStatus = 422;
    openaiResponse = { error: { code: "failed_to_download_image" } };
    await makeDue(date);
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    openaiStatus = 200;
    openaiResponse = completedRecipe({ ...approved, images: approved.images.slice(1) });
    await makeDue(date);
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    expect((await jobFor(date)).visual_review).toEqual(initial.visual_review);
    expect(provider.batchStarts).toHaveLength(starts + 2);

    await review(date, { action: "hold" });
    await testDb.pool.query("update daily_puzzle_authoring set deadline_at = now() - interval '1 second' where puzzle_date = $1", [date]);
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "deadline" });
    const expired = await jobFor(date);
    await review(date, { action: "resume" });
    expect(await jobFor(date)).toMatchObject({
      status: "pending", failure: null, generation_id: expired.generation_id,
      image_batch_submit_body: expired.image_batch_submit_body, image_batch_submit_key: expired.image_batch_submit_key,
      image_batch_provider_id: preview.batchId, visual_review: expired.visual_review, lease_token: null,
    });
    expect(await batchRows()).toEqual(ready);
    await makeDue(date);

    let releaseStale!: () => void;
    openaiResponse = completedRecipe(approved);
    openaiHold = new Promise<void>((resolve) => { releaseStale = resolve; });
    const staleCall = requests.length;
    const stale = advance(date);
    let changed: Awaited<ReturnType<typeof jobFor>>;
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(staleCall + 1));
      expect(photoInput(staleCall)).toMatchObject({
        body: { instructions: expect.stringContaining("including correctCount 0") },
        input: { dishNameKo: originalBlueprint.dishNameKo },
        urls: previewUrls,
      });
      expect(photoInput(staleCall).input.combinations.map(({ correctCount }: { correctCount: number }) => correctCount))
        .toEqual([3, 2, 1, 0]);
      await makeDue(date, true);
      openaiHold = undefined;
      openaiResponse = completedRecipe(rejected);
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      expect((await jobFor(date)).visual_review).toMatchObject({
        stage: "preview", attempt: 0, rejection: { verdict: rejected, attempt: 0 },
      });

      const revised = { ...originalBlueprint, basePromptEn: "Loose wok-fried grains with a firm, evenly mixed base." };
      const corrections = requests.length;
      openaiResponse = completedBlueprint(revised);
      await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
      expect(photoInput(corrections)).toMatchObject({
        input: { visualReview: rejected, priorBlueprint: expectedReservedBlueprint(originalBlueprint),
          menuCandidates: [{ sourceId: originalBlueprint.sourceId, dishNameKo: originalBlueprint.dishNameKo }] },
        urls: previewUrls,
      });
      changed = await jobFor(date);
      expect(changed).toMatchObject({
        generation_seed: initial.generation_seed, recipe_source: initial.recipe_source,
        blueprint: expectedReservedBlueprint(revised), image_batch_submit_body: null, image_batch_provider_id: null,
        visual_review: { stage: "preview", attempt: 1, priorRejections: [{ generationId: initial.generation_id, verdict: rejected }] },
      });
      expect(changed.generation_id).not.toBe(initial.generation_id);
      expect(await batchRows()).toEqual([]);
    } finally {
      releaseStale();
      openaiHold = undefined;
      await stale;
    }
    expect(await jobFor(date)).toEqual(changed);
    expect(provider.batchStarts).toHaveLength(starts + 2);

    const revisedPreview = await beginAndFinishPreview();
    expect(revisedPreview.batchId).not.toBe(preview.batchId);
    openaiResponse = completedRecipe(rejectedAgain);
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "visual_quality_failed" });
    const failed = await jobFor(date);
    expect(await getPuzzleReviewDetail(testDb.db, date, now)).toMatchObject({
      phase: "failed", failure: "visual_quality_failed", visualReviewReason: rejectedAgain.reason,
      readyCount: 4, canResume: true, canConfirm: false, hasBackup: false,
    });
    await expect(review(date, { action: "restore" })).rejects.toThrow("backup_unavailable");
    await expect(review(date, { action: "confirm" })).rejects.toThrow("draft_unavailable");
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    await expectPrivateDate();
    expect(provider.batchStarts.slice(starts).map(({ body }) => body.items.length)).toEqual([4, 4, 4]);

    await review(date, { action: "resume" });
    const retry = await jobFor(date);
    expect(retry).toMatchObject({
      status: "pending", failure: null, blueprint: failed.blueprint, recipe_source: failed.recipe_source,
      lease_token: null, image_batch_submit_key: null, image_batch_provider_id: null,
      visual_review: { stage: "preview", attempt: 0, priorRejections: [
        { generationId: initial.generation_id, verdict: rejected, images: expect.any(Array),
          preview: { body: initial.image_batch_submit_body, key: initial.image_batch_submit_key, providerId: preview.batchId } },
        { generationId: failed.generation_id, verdict: rejectedAgain, images: expect.any(Array),
          preview: { body: failed.image_batch_submit_body, key: failed.image_batch_submit_key, providerId: revisedPreview.batchId } },
      ] },
    });
    expect(retry.generation_id).not.toBe(failed.generation_id);
    expect(await batchRows()).toEqual([]);
    const resumedPreview = await beginAndFinishPreview();
    const acceptedPhotos = (await batchRows()).filter(({ image_url }) => image_url);
    openaiResponse = completedRecipe(approved);
    await advance(date);
    const promotion = await jobFor(date);
    expect(promotion.visual_review).toMatchObject({ stage: "remainder", verdict: approved,
      priorRejections: retry.visual_review.priorRejections });
    expect(await batchRows()).toEqual(expect.arrayContaining(acceptedPhotos));
    expect(provider.batchStarts).toHaveLength(starts + 4);
    await advance(date);
    const remainder = latestBatch();
    expect(remainder.items.map(({ comboKey }) => comboKey)).toEqual(remainderKeys);
    completeItems(remainder, 215);
    await makeDue(date);
    await advance(date);
    await makeDue(date);
    await advance(date);
    await expectPrivateDate();
    completeItems(remainder);
    await makeDue(date);
    await advance(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });

    const [draft] = await puzzleRows(date);
    const actualAssets = [...resumedPreview.items, ...remainder.items]
      .map(({ comboKey, requestId, images }) => ({ combo_key: comboKey, image_url: images![0].url, provider_request_id: requestId }))
      .sort((a, b) => a.combo_key.localeCompare(b.combo_key));
    expect(actualAssets.map(({ combo_key }) => combo_key)).toEqual(allKeys);
    expect(new Set(actualAssets.map(({ image_url }) => image_url)).size).toBe(220);
    expect(new Set(actualAssets.map(({ provider_request_id }) => provider_request_id)).size).toBe(220);
    const { rows: cache } = await testDb.pool.query(
      "select combo_key, image_url, provider_request_id from image_cache where puzzle_id = $1 order by combo_key", [draft.id],
    );
    expect(cache).toEqual(actualAssets);
    expect((await batchRows()).filter(({ combo_key }) => previewKeys.includes(combo_key))).toEqual(acceptedPhotos);
    expect(draft.target_image_url).toBe(cache.find(({ combo_key }) => combo_key === previewKeys[0]).image_url);
    await review(date, { action: "confirm" });
    const archive = (at: Date) => handleGetArchiveDetail(new Request("http://foodle.test"), testDb.db, date, at);
    const beforeMidnight = new Date(midnight.getTime() - 1);
    expect(await getTodayPuzzle(testDb.db, "quality-preview", beforeMidnight)).toEqual({ status: "unavailable" });
    expect((await archive(beforeMidnight)).status).toBe(404);
    const game = await getTodayPuzzle(testDb.db, "quality-preview", midnight);
    expect(game).toMatchObject({ status: "available", puzzle: { id: draft.id, targetImageUrl: draft.target_image_url } });
    expect(JSON.stringify(game)).not.toContain(rejectedAgain.reason);
    const archived = await archive(midnight);
    expect(archived.status).toBe(200);
    expect(await archived.text()).not.toContain(rejectedAgain.reason);
    expect(provider.batchStarts.slice(starts).map(({ body }) => body.items.length)).toEqual([4, 4, 4, 4, 216]);
    expect(provider.batches.size).toBe(batchCount + 4);
  });

  it.each(["original", "neither", "legacy", "missing"])("compares rejected generations once and recovers %s", async (scenario) => {
    const date = firstDate;
    const midnight = new Date("2032-06-10T15:00:00Z");
    const starts = provider.batchStarts.length;
    const blueprint: DailyPuzzleBlueprint = {
      ...chineseBlueprint(date), placementPositionsEn: ["the left edge", "the center", "the right edge"],
    };
    const previewKeys = [
      ["green_onion", "lettuce", "whole_shrimp"], ["carrot", "green_onion", "lettuce"],
      ["carrot", "corn", "lettuce"], ["carrot", "corn", "mussel"], ["bacon", "bell_pepper", "corn"],
    ].map((keys) => createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", keys.join("+")])).digest("hex"));

    async function finishPreview() {
      await advance(date);
      await advance(date);
      const batch = provider.batches.get(provider.batchStarts.at(-1)!.key)!;
      expect(batch.items.map(({ comboKey }) => comboKey)).toEqual([...previewKeys].sort());
      for (const item of batch.items) {
        const requestId = `${batch.batchId}-${item.comboKey}`;
        Object.assign(item, completeBatchItem(item), { requestId, images: [{ url: imageUrlFor({ requestId }) }] });
      }
      await makeDue(date);
      await advance(date);
    }

    await commitMenuSelection(testDb.db, date, 0, catalogMenu(menuA)!, "direct", () => now);
    blueprintResponse = () => completedBlueprint(blueprint);
    await runWorkerTick(true);
    await finishPreview();
    const first = await jobFor(date);
    const originalRows = await batchRows(date);
    const failed = placementEvidence(previewKeys);
    failed.images[0].ingredients[2].visibility = "missing";
    failed.images[0].ingredients[2].observation = "No shrimp is visible.";
    failed.reason = "정답 사진에 새우가 없습니다.";
    failed.correction = "Keep shrimp visible.";
    openaiResponse = completedRecipe(failed);
    const reviewStart = requests.length;
    await runWorkerTick(true);
    expect(await jobFor(date)).toMatchObject({
      generation_id: first.generation_id, visual_review: {
        profile: "placement-v1", stage: "preview", attempt: 0,
        rejection: { verdict: { assessment: { grade: "REWORK", evidence: failed } } },
      },
    });
    expect(await batchRows(date)).toEqual(originalRows);
    if (scenario === "neither") {
      // A first rejection already saved by the previous worker has no snapshot.
      const pending = (await jobFor(date)).visual_review;
      delete pending.rejection.snapshot;
      pending.rejection.verdict = previewVerdict(previewKeys, failed.reason);
      await testDb.pool.query("update daily_puzzle_authoring set visual_review = $2 where puzzle_date = $1", [date, pending]);
    }

    const revised: DailyPuzzleBlueprint = {
      ...blueprint, placementPositionsEn: ["the near edge", "the center", "the far edge"],
    };
    openaiResponse = completedBlueprint(revised);
    await runWorkerTick(true);
    const correction = JSON.parse(requests[reviewStart + 1].body);
    expect(correction.text.format.schema.required).toContain("placementPositionsEn");
    expect(correction.instructions).toContain("catalog ingredient in the same role with a visibly distinct silhouette");
    const [caption, ...photos] = correction.input[0].content;
    expect(JSON.parse(caption.text)).toMatchObject({ visualReview: { reason: failed.reason } });
    if (scenario !== "neither") expect(JSON.parse(caption.text).visualReview.assessment.evidence).toEqual(failed);
    expect(photos.map(({ image_url }: { image_url: string }) => image_url))
      .toEqual(previewKeys.map((key) => originalRows.find(({ combo_key }) => combo_key === key)!.image_url));
    const next = await jobFor(date);
    expect(next).toMatchObject({
      blueprint: { placementPositionsEn: revised.placementPositionsEn },
      visual_review: { profile: "placement-v1", stage: "preview", attempt: 1 },
    });
    expect(next.generation_id).not.toBe(first.generation_id);
    expect(await batchRows(date)).toEqual([]);
    await finishPreview();
    expect((await batchRows(date)).every(({ generation_id }) =>
      originalRows.every((row) => row.generation_id !== generation_id))).toBe(true);
    openaiResponse = completedRecipe(failed);
    await runWorkerTick(true);
    const rejected = await jobFor(date);
    expect(rejected).toMatchObject({ status: "pending", visual_review: { attempt: 1, rejection: { attempt: 1 } } });
    const revisedRows = await batchRows(date);
    const original = { generationId: first.generation_id, defectsResolved: true, resolution: "새우 윤곽 확인",
      evidence: placementEvidence(previewKeys) };
    const corrected = { generationId: next.generation_id, defectsResolved: true, resolution: "단서 재확인",
      evidence: placementEvidence(previewKeys) };
    if (scenario === "legacy" || scenario === "missing") {
      const legacy = rejected.visual_review;
      for (const entry of [...legacy.priorRejections, legacy.rejection]) {
        delete entry.snapshot;
        entry.verdict = previewVerdict(previewKeys, "고정 고명이 흐릿합니다.");
      }
      if (scenario === "missing") legacy.rejection.images[0].providerRequestId = "wrong-photo";
      await testDb.pool.query(`update daily_puzzle_authoring set status = 'failed', failure = 'visual_quality_failed',
        visual_review = $2, deadline_at = now() - interval '1 hour' where puzzle_date = $1`, [date, legacy]);
      await expect(recoverFailedVisualReview(testDb.db, date, new Date("2032-06-11T15:00:00Z"))).resolves.toBe(false);
      await testDb.pool.query("insert into daily_puzzle_reviews (puzzle_date, held) values ($1, true)", [date]);
      await runWorkerTick(true);
      expect((await jobFor(date)).visual_review).toEqual(legacy);
      await testDb.pool.query("update daily_puzzle_reviews set held = false where puzzle_date = $1", [date]);
      openaiResponse = completedRecipe({ candidates: [corrected] });
      // A recovery is discoverable even before regular preparation for tomorrow starts.
      const early = new Date("2032-06-10T00:59:00Z");
      await runWorkerTick(true, early);
      await runWorkerTick(true, early);
      const recovered = await jobFor(date);
      expect(await recoverFailedVisualReview(testDb.db, date, now)).toBe(false);
      expect(await batchRows(date)).toEqual(revisedRows);
      if (scenario === "missing") {
        expect(requests).toHaveLength(reviewStart + 3);
        expect(recovered).toMatchObject({ status: "failed", visual_review: { reassessment: { reason: "missing_evidence" } } });
      } else {
        expect(requests).toHaveLength(reviewStart + 4);
        expect(JSON.parse(requests.at(-1)!.body).input[0].content).toHaveLength(6);
        expect(recovered.visual_review).toMatchObject({ stage: "remainder", reassessment: { winner: next.generation_id } });
        expect(JSON.parse(recovered.image_batch_submit_body).items).toHaveLength(215);
        await review(date, { action: "hold" });
        await advance(date);
        const heldBatch = provider.batches.get(provider.batchStarts.at(-1)!.key)!;
        expect(heldBatch.items).toHaveLength(215);
        for (const item of heldBatch.items) Object.assign(item, completeBatchItem(item));
        await makeDue(date);
        await advance(date);
        await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
        await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).resolves.toMatchObject({ status: "draft" });
        await review(date, { action: "confirm" });
        expect((await jobFor(date)).status).toBe("published");
      }
      return;
    }
    corrected.evidence.images[2].dish = "changed";
    corrected.evidence.scores = { visibility: 40, distinction: 30, consistency: 20, finish: 10 };
    if (scenario === "neither") {
      openaiResponse = completedRecipe({ candidates: [original, original] });
      await runWorkerTick(true);
      expect(await jobFor(date)).toMatchObject({ status: "pending", visual_review: rejected.visual_review });
      expect((await jobFor(date)).visual_review.reassessment).toBeUndefined();
      await makeDue(date);
      original.defectsResolved = false;
    }
    const comparisonStart = requests.length;
    openaiResponse = completedRecipe({ candidates: [corrected, original] });
    await runWorkerTick(true);
    const comparison = JSON.parse(requests[comparisonStart].body);
    expect(comparison.text.format.name).toBe("daily_food_blueprint_image_comparison");
    expect(comparison.input[0].content.slice(1).map((item: { image_url: string }) => item.image_url)).toEqual(
      [originalRows, revisedRows].flatMap((rows) => previewKeys.map((key) => rows.find((row) => row.combo_key === key).image_url)));
    expect(requests).toHaveLength(comparisonStart + 1);
    if (scenario === "original") {
      expect((await jobFor(date)).visual_review.reassessment).toMatchObject({ winner: first.generation_id });
      // Force the final promotion write to fail after replacement rows have been inserted.
      await testDb.pool.query(`alter table daily_puzzle_authoring add constraint fail_promotion
        check (visual_review->>'stage' <> 'remainder')`);
      try {
        await expect(advance(date)).rejects.toThrow();
        expect(await batchRows(date)).toEqual(revisedRows);
        expect((await jobFor(date)).generation_id).toBe(next.generation_id);
      } finally {
        await testDb.pool.query("alter table daily_puzzle_authoring drop constraint fail_promotion");
      }
      await makeDue(date, true);
      await runWorkerTick(true);
      const winner = await jobFor(date);
      expect(winner).toMatchObject({
        generation_id: first.generation_id, generation_seed: first.generation_seed, recipe: first.recipe,
        blueprint: first.blueprint, visual_review: { stage: "remainder", attempt: 0, preview: {
          key: first.image_batch_submit_key, body: first.image_batch_submit_body, providerId: first.image_batch_provider_id,
        } },
      });
      const diagnostics = await getPublicationDiagnostics(testDb.db, date);
      expect(diagnostics.quality).toMatchObject({
        attempt: 0, reassessment: "selected", rejections: [{ attempt: 0 }, { attempt: 1 }],
        candidates: [{ selected: true, resolution: "새우 윤곽 확인" }, { selected: false, total: 100 }],
      });
      expect(JSON.stringify(diagnostics)).not.toContain(first.generation_id);
      expect(await batchRows(date)).toEqual(originalRows);
      await runWorkerTick(true);
      expect(provider.batchStarts.slice(starts).map(({ body }) => body.items.length)).toEqual([5, 5, 215]);
      const remainder = provider.batches.get(provider.batchStarts.at(-1)!.key)!;
      expect(remainder.items.map(({ comboKey }) => comboKey)).toEqual(
        originalRows.filter((row) => !row.image_url).map((row) => row.combo_key));
      for (const item of remainder.items) Object.assign(item, completeBatchItem(item));
      await makeDue(date);
      await advance(date);
      await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
      const cache = (await testDb.pool.query("select combo_key, provider_request_id from image_cache order by combo_key")).rows;
      expect(cache).toHaveLength(220);
      expect(cache.filter((row) => previewKeys.includes(row.combo_key))).toEqual(
        originalRows.filter((row) => row.image_url).map(({ combo_key, provider_request_id }) => ({ combo_key, provider_request_id })));
      expect(requests).toHaveLength(reviewStart + 4);
      return;
    }
    await runWorkerTick(true);
    expect(await jobFor(date)).toMatchObject({ status: "failed", failure: "visual_quality_failed",
      visual_review: { reassessment: { reason: "unresolved", winner: null } } });
    expect(requests).toHaveLength(comparisonStart + 1);
    expect(provider.batchStarts.slice(starts).map(({ body }) => body.items.length)).toEqual([5, 5]);
    expect(await getTodayPuzzle(testDb.db, "layout-rejected", midnight)).toEqual({ status: "unavailable" });
    expect((await handleGetArchiveDetail(new Request("http://foodle.test"), testDb.db, date, midnight)).status).toBe(404);
    expect(await puzzleRows(date)).toEqual([]);

    await review(date, { action: "hold" });
    const editable = (await getPuzzleReviewDetail(testDb.db, date, now)).blueprint!;
    const { placementPositionsEn: _positions, ...withoutLayout } = editable;
    const stopped = await jobFor(date);
    await expect(review(date, { action: "regenerate", blueprint: withoutLayout, seed: 123 }))
      .rejects.toThrow("invalid_blueprint");
    expect(await jobFor(date)).toEqual(stopped);
    const edited = { ...editable, scenePromptEn: "A softly lit overhead view." };
    await review(date, { action: "regenerate", blueprint: edited, seed: 123 });
    await advance(date);
    const regenerated = await jobFor(date);
    expect(regenerated).toMatchObject({
      blueprint: { placementPositionsEn: revised.placementPositionsEn, scenePromptEn: edited.scenePromptEn },
      visual_review: { profile: "placement-v1", stage: "preview", attempt: 0 },
    });
    expect(JSON.parse(regenerated.image_batch_submit_body).items).toHaveLength(5);
  });

  it("uses a v2 reservation to seal 220 distinct project images, publish at KST midnight and cook from storage", async () => {
    const date = firstDate;
    const midnight = new Date("2032-06-10T15:00:00Z");
    const menuName = "광둥식 볶음밥";
    const before = { starts: provider.starts.length, polls: provider.polls.length, openai: requests.length,
      catalog: provider.catalogQueries.length, schema: provider.schemaCalls.length, projects: provider.projectCalls.length,
      batchStarts: provider.batchStarts.length, batchPolls: provider.batchPolls.length, batchRetries: provider.batchRetries.length };
    const planningRequest = vi.fn<typeof fetch>(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      expect(request.text.format.name).toBe("daily_food_menu_proposals");
      expect(request.store).toBe(false);
      expect(JSON.parse(request.input).requests).toEqual([{ date, menuName, excludedNames: [] }]);
      expect(JSON.parse(request.input).ingredientCatalog).toContainEqual({ key: "beef_steak", nameEn: "beef steak" });
      return Response.json(completedRecipe({ entries: [{ date, menu: {
        menuName, category: "chinese", menuNameEn: "Cantonese fried rice",
      } }] }));
    });
    const source = await proposeMenuEdit(testDb.db, { date, revision: 0, menuName }, now, new OpenAIRecipeClient(planningRequest));
    const originalBlueprint = chineseBlueprint(date);
    const blueprint: DailyPuzzleBlueprint = {
      ...originalBlueprint, sourceId: source.id, dishNameKo: menuName,
      placementPositionsEn: ["the near left of the rice mound", "the near right of the rice mound", "the far side of the rice mound"],
      correctKeys: ["whole_shrimp", "green_onion", "mung_bean_sprouts"],
      ingredients: originalBlueprint.ingredients.map((ingredient) => {
        if (ingredient.canonicalKey === "carrot") {
          return { canonicalKey: "mung_bean_sprouts", dishPromptEn: "Thin curled mung bean sprouts sit above the rice." };
        }
        if (ingredient.canonicalKey === "soft_boiled_egg") {
          return { canonicalKey: "celery", dishPromptEn: "Pale green celery crescents peek through the rice." };
        }
        return ingredient;
      }),
    };
    blueprintResponse = () => completedBlueprint(blueprint);
    await commitMenuSelection(testDb.db, date, 0, source, "direct", () => now);
    expect((await getDateMenuPlanning(testDb.db, date)).history[0].source).toEqual({
      policy: "llm-menu-v1", id: source.id, menuName, category: "chinese", menuNameEn: "Cantonese fried rice",
    });
    expect(planningRequest).toHaveBeenCalledTimes(1);
    expect(provider.catalogQueries).toHaveLength(before.catalog);
    expect(provider.batchStarts).toHaveLength(before.batchStarts);
    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
    await runWorkerTick(true, new Date("2032-06-10T00:59:59Z"));
    expect((await testDb.pool.query("select 1 from daily_puzzle_authoring where puzzle_date = $1", [date])).rowCount).toBe(0);
    expect(requests).toHaveLength(before.openai);
    await runWorkerTick(true, new Date("2032-06-10T01:00:00Z"));
    expect(blueprintInputs(before.openai).map(({ menuCandidates }) => menuCandidates)).toEqual([[
      { sourceId: source.id, dishNameKo: menuName, policy: "llm-menu-v1", category: "chinese" },
    ]]);
    const designRequest = JSON.parse(requests[before.openai].body);
    expect(Object.keys(designRequest).sort()).toEqual(["input", "instructions", "model", "store", "text"]);
    expect(designRequest.store).toBe(false);
    expect(designRequest.instructions).toContain("defining protein, named topping, or named cooking method");
    const designInput = JSON.parse(designRequest.input);
    expect(Object.keys(designInput).sort()).toEqual(["ingredientCatalog", "menuCandidates", "puzzleDate"]);
    expect(designInput.ingredientCatalog).toHaveLength(120);
    expect(designInput.ingredientCatalog).toContainEqual({
      id: 123, canonicalKey: "mung_bean_sprouts", label: "숙주", nameEn: "mung bean sprouts",
    });
    expect(designInput.ingredientCatalog).toContainEqual({
      id: 80, canonicalKey: "parmesan_cheese", label: "파마산 치즈", nameEn: "parmesan cheese",
    });
    const allowedKeys = designInput.ingredientCatalog.map(({ canonicalKey }: { canonicalKey: string }) => canonicalKey);
    expect(allowedKeys).not.toContain("beef_steak");
    expect(allowedKeys).not.toContain("soft_boiled_egg");
    for (const field of ["answerIngredients", "distractorIngredients"]) {
      expect(designRequest.text.format.schema.properties[field].items.properties.canonicalKey.enum).toEqual(allowedKeys);
    }
    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_VERSION);
    await expect(advance(date)).resolves.toEqual({ date, status: "pending" });
    const reserved = await jobFor(date);
    expect(reserved).toMatchObject({
      menu_plan_revision: 1, recipe_source: source,
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_V2_VERSION,
      blueprint: { ingredientCatalogVersion: STATIC_INGREDIENT_CATALOG_V2_VERSION },
      image_mode: PRECOMPUTED_IMAGE_MODE, image_project_id: foodleProjectId, image_batch_model_id: dailyModelId,
      generation_model: dailyModelKey, started_at: expect.any(Date), blueprint_saved_at: expect.any(Date),
      image_batch_ready_at: null, start_body: null, provider_request_id: null,
      image_batch_provider_id: null, image_batch_retry: null,
    });
    expect(provider.projectCalls.slice(before.projects)).toEqual(["/api/external/assets/projects"]);
    expect(provider.catalogQueries.slice(before.catalog)).toEqual([`?type=image&q=${dailyModelKey}`]);
    expect(provider.schemaCalls.slice(before.schema)).toEqual([`/api/external/models/${dailyModelId}/schema`]);
    expect(requests).toHaveLength(before.openai + 1);
    expect(provider.starts).toHaveLength(before.starts);

    const initial = await batchRows();
    const candidates = blueprint.ingredients.map(({ canonicalKey }) => canonicalKey);
    const descriptions = new Map(blueprint.ingredients.map(({ canonicalKey, dishPromptEn }) => [canonicalKey, dishPromptEn]));
    const keyFor = (keys: string[]) => createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", [...keys].sort().join("+")])).digest("hex");
    const expected = new Map<string, string>();
    const orderedRoles = [...blueprint.correctKeys, ...candidates.filter((key) => !blueprint.correctKeys.includes(key))];
    const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    for (let mask = 0; mask < 1 << candidates.length; mask++) {
      const chosen = candidates.filter((_, index) => mask & (1 << index)).sort();
      if (chosen.length !== 3) continue;
      const score = (positions: number[]) => chosen.reduce((total, key, index) =>
        total + (orderedRoles.indexOf(key) % 3 === positions[index] ? 1 << (2 - index) : 0), 0);
      const assigned = permutations.reduce((best, candidate) => score(candidate) > score(best) ? candidate : best);
      expected.set(keyFor(chosen), [
        blueprint.basePromptEn,
        ...chosen.map((key, index) => `At ${blueprint.placementPositionsEn![assigned[index]]}: ${descriptions.get(key)}`),
        "Keep the three selected ingredients separately visible in their assigned areas without overlapping or covering one another.",
        blueprint.scenePromptEn,
      ].join("\n"));
    }
    expect(expected.size).toBe(220);
    const previewKeys = [
      ["whole_shrimp", "green_onion", "mung_bean_sprouts"],
      ["lettuce", "green_onion", "mung_bean_sprouts"],
      ["lettuce", "corn", "mung_bean_sprouts"],
      ["lettuce", "corn", "mussel"],
      ["bacon", "bell_pepper", "corn"],
    ].map(keyFor);
    expect(initial.map(({ combo_key }) => combo_key)).toEqual([...expected.keys()].sort());

    const hash = createHash("sha256")
      .update(JSON.stringify([date, reserved.generation_id, reserved.image_batch_submit_body])).digest("hex");
    expect(reserved.image_batch_submit_key).toBe(`foodle-batch-${hash}`);
    expect(provider.batchStarts).toHaveLength(before.batchStarts);

    await advance(date);
    const [batchSubmission] = provider.batchStarts.slice(before.batchStarts);
    const batch = provider.batches.get(batchSubmission.key)!;
    expect(batchSubmission).toMatchObject({
      key: reserved.image_batch_submit_key, serialized: reserved.image_batch_submit_body,
    });
    expect(batchSubmission.serialized).toBe(JSON.stringify({
      type: "image", model: dailyModelId, projectIds: [foodleProjectId],
      items: [...previewKeys].sort().map((comboKey) => ({
        comboKey, dynamicParams: {
          seed: reserved.generation_seed, width: 512, height: 512,
          prompt: expected.get(comboKey), advanced__cfg: 1, advanced__steps: 8, advanced__quality: 80,
        },
      })),
    }));
    expect((await jobFor(date)).image_batch_provider_id).toBe(batch.batchId);
    await advance(date);
    expect(provider.batchStarts).toHaveLength(before.batchStarts + 1);
    expect(provider.batchPolls).toHaveLength(before.batchPolls);
    expect(await nextCombinationBatchDelay(testDb.db, [date])).toBeLessThanOrEqual(2_000);

    for (const item of batch.items) Object.assign(item, completeBatchItem(item));
    await makeDue(date);
    await advance(date);
    const previewRows = (await batchRows()).filter(({ image_url }) => image_url);
    expect(previewRows.map(({ combo_key }) => combo_key)).toEqual([...previewKeys].sort());
    expect(provider.batchStarts).toHaveLength(before.batchStarts + 1);
    await expect(puzzleRows(date)).resolves.toEqual([]);

    const verdict = placementEvidence(previewKeys, [
      ["whole_shrimp", "green_onion", "mung_bean_sprouts"], ["lettuce", "green_onion", "mung_bean_sprouts"],
      ["lettuce", "corn", "mung_bean_sprouts"], ["lettuce", "corn", "mussel"], ["bacon", "bell_pepper", "corn"],
    ]);
    verdict.images[4].garnish = "incidental";
    verdict.images[4].reason = "Corn is a little sparse, but all three clues remain distinguishable.";
    verdict.reason = verdict.images[4].reason;
    const unreadable = {
      ...verdict, images: verdict.images.map((image, index) => index === 4
        ? { ...image, readable: false, reason: "The fifth image could not be read." } : image),
    };
    const reviewStart = requests.length;
    openaiResponse = completedRecipe(unreadable);
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect(await jobFor(date)).toMatchObject({
      generation_id: reserved.generation_id, visual_review: { profile: "placement-v1", stage: "preview", attempt: 0 },
      image_batch_submit_body: reserved.image_batch_submit_body, image_batch_submit_key: reserved.image_batch_submit_key,
      image_batch_provider_id: batch.batchId,
    });
    expect((await batchRows()).filter(({ image_url }) => image_url)).toEqual(previewRows);
    expect(provider.batchStarts).toHaveLength(before.batchStarts + 1);
    openaiResponse = completedRecipe(verdict);
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect(requests[reviewStart + 1].body).toBe(requests[reviewStart].body);
    const photoReview = JSON.parse(requests[reviewStart].body);
    expect(photoReview.instructions).toContain("Limit this comparison to the first four photos");
    const [caption, ...photos] = photoReview.input[0].content;
    const { combinations } = JSON.parse(caption.text);
    expect(combinations.map(({ comboKey }: { comboKey: string }) => comboKey)).toEqual(previewKeys);
    expect(combinations[4]).toMatchObject({
      sameRoleCheck: true, ingredients: [
        { canonicalKey: "bacon", positionEn: blueprint.placementPositionsEn![1] },
        { canonicalKey: "bell_pepper", positionEn: blueprint.placementPositionsEn![0] },
        { canonicalKey: "corn", positionEn: blueprint.placementPositionsEn![2] },
      ],
    });
    expect(photos).toEqual(previewKeys.map((key) => ({
      type: "input_image", detail: "high", image_url: previewRows.find(({ combo_key }) => combo_key === key)!.image_url,
    })));
    expect((await jobFor(date)).visual_review).toMatchObject({ profile: "placement-v1", stage: "remainder",
      verdict: { passed: true, assessment: { grade: "WARNING", evidence: verdict } } });
    await expect(getPuzzleReviewDetail(testDb.db, date, now)).resolves.toMatchObject({
      visualReviewReason: verdict.reason,
    });
    await advance(date);
    const remainderSubmission = provider.batchStarts.at(-1)!;
    const remainder = provider.batches.get(remainderSubmission.key)!;
    expect(remainder.items.map(({ comboKey }) => comboKey)).toEqual(
      [...expected.keys()].sort().filter((key) => !previewKeys.includes(key)),
    );
    for (const item of remainder.items) Object.assign(item, completeBatchItem(item));
    await makeDue(date);
    await advance(date);
    const completed = await batchRows();
    expect(completed.filter(({ combo_key }) => previewKeys.includes(combo_key))).toEqual(previewRows);
    const itemsByKey = new Map([...batch.items, ...remainder.items].map((item) => [item.comboKey, item]));
    const paramsByKey = new Map([...batchSubmission.body.items, ...remainderSubmission.body.items]
      .map(({ comboKey, dynamicParams }) => [comboKey, dynamicParams]));
    for (const row of completed) {
      const item = itemsByKey.get(row.combo_key)!;
      const dynamicParams = paramsByKey.get(row.combo_key);
      expect(JSON.parse(row.start_body)).toEqual({
        type: "image", model: dailyModelId, projectIds: [foodleProjectId], dynamicParams,
      });
      expect(row).toMatchObject({
        combo_key: item.comboKey, image_url: item.images![0].url, provider_request_id: item.requestId,
        submit_attempts: 1, generation: 1,
        ready_at: expect.any(Date), accepted_at: expect.any(Date), first_submitted_at: expect.any(Date),
      });
    }
    expect(provider.batchPolls.slice(before.batchPolls)).toEqual([batch.batchId, remainder.batchId]);
    expect(provider.batchRetries).toHaveLength(before.batchRetries);

    await testDb.pool.query("alter table image_cache add constraint integration_block_cache_write check (false) not valid");
    try {
      await expect(advance(date)).rejects.toMatchObject({ cause: { code: "23514" } });
      expect(await puzzleRows(date)).toEqual([]);
      expect((await testDb.pool.query("select 1 from image_cache")).rowCount).toBe(0);
      expect((await jobFor(date)).status).toBe("pending");
    } finally {
      await testDb.pool.query("alter table image_cache drop constraint integration_block_cache_write");
    }
    await makeDue(date, true);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
    const [draft] = await puzzleRows(date);
    const answer = completed.find(({ combo_key }) => combo_key === keyFor(blueprint.correctKeys))!;
    expect(draft).toMatchObject({ image_mode: PRECOMPUTED_IMAGE_MODE, target_image_url: answer.image_url,
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_V2_VERSION,
      blueprint: { ingredientCatalogVersion: STATIC_INGREDIENT_CATALOG_V2_VERSION },
    });
    const sproutId = Object.entries(reserved.recipe.ingredientKeys).find(([, key]) => key === "mung_bean_sprouts")![0];
    const sproutIcon = "/foodle-art/ingredients/f086711368ffcceabb9e20bf.webp";
    expect(draft.public_data.ingredientIcons[sproutId]).toBe(sproutIcon);
    expect(await jobFor(date)).toMatchObject({
      image_batch_ready_at: expect.any(Date), start_body: answer.start_body, provider_request_id: answer.provider_request_id,
    });
    expect(provider.batchStarts).toHaveLength(before.batchStarts + 2);

    const publish = () => autoPublishPuzzleAuthoring(testDb.db, date, now);
    for (const version of [null, STATIC_INGREDIENT_CATALOG_VERSION, "unsupported-catalog"]) {
      await testDb.pool.query("update daily_puzzles set ingredient_catalog_version = $2 where id = $1", [draft.id, version]);
      await expect(publish()).rejects.toThrow("draft_unavailable");
    }
    await testDb.pool.query("update daily_puzzles set ingredient_catalog_version = $2 where id = $1",
      [draft.id, STATIC_INGREDIENT_CATALOG_V2_VERSION]);
    const assetRoot = process.cwd();
    const isolatedAssets = await mkdtemp(join(tmpdir(), "foodle-ingredient-icons-"));
    try {
      for (const url of Object.values<string>(draft.public_data.ingredientIcons)) {
        if (url === sproutIcon) continue;
        const destination = join(isolatedAssets, "public", url);
        await mkdir(dirname(destination), { recursive: true });
        await copyFile(join(assetRoot, "public", url), destination);
      }
      const cwd = vi.spyOn(process, "cwd").mockReturnValue(isolatedAssets);
      try {
        await expect(publish()).rejects.toThrow("draft_unavailable");
        await expect(runDailyPuzzleCommand(testDb.db, [
          "publish", date, "--blind", "--reviewer", "독립 검수자", "--attempts", "2", "--evidence", "검수표",
        ], now)).rejects.toThrow("draft_unavailable");
      } finally {
        cwd.mockRestore();
      }
    } finally {
      await rm(isolatedAssets, { recursive: true, force: true });
    }
    const { rows: [removed] } = await testDb.pool.query(
      "delete from image_cache where puzzle_id = $1 and combo_key = $2 returning *", [draft.id, answer.combo_key],
    );
    await expect(publish()).rejects.toThrow("draft_unavailable");
    await testDb.pool.query("insert into image_cache select * from json_populate_record(null::image_cache, $1::json)",
      [removed]);
    for (const [field, bad, original] of [
      ["combo_key", "invalid-key", answer.combo_key],
      ["image_url", "https://foreign.example/image.png", answer.image_url],
      ["provider_request_id", "", answer.provider_request_id],
      ["image_url", completed.find(({ combo_key }) => combo_key !== answer.combo_key)!.image_url, answer.image_url],
    ]) {
      await testDb.pool.query(`update daily_puzzle_combination_images set ${field} = $2 where generation_id = $1`,
        [answer.generation_id, bad]);
      await expect(publish()).rejects.toThrow("draft_unavailable");
      await testDb.pool.query(`update daily_puzzle_combination_images set ${field} = $2 where generation_id = $1`,
        [answer.generation_id, original]);
    }
    await expect(getTodayPuzzle(testDb.db, "guess", new Date(midnight.getTime() - 1))).resolves.toEqual({
      status: "unavailable",
    });
    await runWorkerTick(true, midnight);
    expect(await jobFor(date)).toMatchObject({ status: "published", auto_published_at: expect.any(Date) });
    await expect(publish()).resolves.toEqual({ date, status: "published", puzzleId: draft.id });
    const game = await getTodayPuzzle(testDb.db, "guess", midnight);
    expect(game).toMatchObject({ status: "available", puzzle: { targetImageUrl: answer.image_url } });
    expect(JSON.stringify(game)).not.toContain(blueprint.dishNameKo);
    expect(JSON.stringify(game)).not.toContain(completed.find(({ combo_key }) => combo_key !== answer.combo_key)!.image_url);
    expect(JSON.stringify(game)).not.toContain(verdict.reason);
    expect(await getPublicationDiagnostics(testDb.db, date)).toMatchObject({
      puzzleStatus: "published", quality: { grade: "WARNING", reason: verdict.reason }, fallback: null,
    });

    const byKey = new Map(Object.entries(reserved.recipe.ingredientKeys).map(([id, key]) => [key, id as string]));
    const choose = (keys: string[]) => keys.map((key) => ({ slotId: byKey.get(key)!, optionId: byKey.get(key)! }));
    const guesses = candidates.filter((key) => !blueprint.correctKeys.includes(key));
    const submit = (session: string, keys: string[], submissionId = randomUUID()) => handleCookRequest(
      new Request("http://foodle.test/api/cook", {
        method: "POST", headers: { cookie: `foodle_session=${session}`, "content-type": "application/json" },
        body: JSON.stringify({ puzzleId: draft.id, submissionId, selections: choose(keys) }),
      }), testDb.db, midnight,
    );
    const imageFor = (keys: string[]) => completed.find(({ combo_key }) => combo_key === keyFor(keys))!.image_url;
    const firstGuess = guesses.slice(0, 3);
    const submission = randomUUID();
    const response = await submit("guess", firstGuess, submission);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      attemptNumber: 1, imageUrl: imageFor(firstGuess), success: false, remainingAttempts: 2,
    });
    expect(result).not.toHaveProperty("recipe");
    expect(JSON.stringify(result)).not.toContain(answer.image_url);
    expect(JSON.stringify(result)).not.toContain(guesses[3]);
    expect(await (await submit("guess", [...firstGuess].reverse(), submission)).json()).toEqual(result);
    expect(await (await submit("correct", [...blueprint.correctKeys].reverse())).json())
      .toMatchObject({ attemptNumber: 1, imageUrl: answer.image_url, success: true });
    expect((await submit("guess", guesses.slice(3, 6))).status).toBe(200);
    const beforeMissing = await getTodayPuzzle(testDb.db, "guess", midnight);
    const finalGuess = guesses.slice(6, 9);
    const finalKey = keyFor(finalGuess);
    await testDb.pool.query("update image_cache set image_url = 'https://foreign.example/image.png' where combo_key = $1",
      [finalKey]);
    expect((await submit("guess", finalGuess)).status).toBe(502);
    await testDb.pool.query("delete from image_cache where combo_key = $1", [finalKey]);
    const missing = await submit("guess", [...finalGuess].reverse());
    expect(missing.status).toBe(502);
    expect(await missing.json()).toMatchObject({ error: { code: "IMAGE_GENERATION_FAILED" } });
    expect(await getTodayPuzzle(testDb.db, "guess", midnight)).toEqual(beforeMissing);
    expect((await testDb.pool.query("select 1 from pending_cooks")).rowCount).toBe(0);
    expect(provider.batchStarts).toHaveLength(before.batchStarts + 2);
    expect(provider.batchPolls).toHaveLength(before.batchPolls + 2);
    expect(provider.starts).toHaveLength(before.starts);
    expect(provider.polls).toHaveLength(before.polls);
  });

  async function review(date: string, action: PuzzleReviewAction, at = now) {
    const { version } = await getPuzzleReviewDetail(testDb.db, date, at);
    return updatePuzzleReview(testDb.db, date, version, action, () => at);
  }

  async function repairStep(date: string, expire = false) {
    await testDb.pool.query(`update daily_puzzle_reviews set next_check_at = now() - interval '1 second'
      ${expire ? ", lease_until = now() - interval '1 second'" : ""} where puzzle_date = $1`, [date]);
    await progressPuzzleImageRepair(testDb.db, date, () => now, openai);
  }

  async function preparedReviewDate(date: string, publish = true) {
    await initializeBatch(date);
    await advance(date);
    const batch = provider.batches.get((await jobFor(date)).image_batch_submit_key)!;
    batch.items.forEach((item) => Object.assign(item, completeBatchItem(item)));
    await makeDue(date);
    await advance(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
    if (publish) await autoPublishPuzzleAuthoring(testDb.db, date, now);
    return (await puzzleRows(date))[0];
  }

  async function withNameCutoverFixture(run: (legacy: typeof testDb, url: string) => Promise<void>) {
    const name = `foodle_names_${randomUUID().replaceAll("-", "")}`;
    const url = isolatedDatabaseUrl(name);
    await admin.query(`create database "${name}"`);
    const legacy = createDatabase(url);
    try {
      await applyLegacyMigrations(legacy.db, 28);
      await run(legacy, url);
    } finally {
      await legacy.pool.end();
      await admin.query(`drop database "${name}"`);
    }
  }

  type NameFixtureTable = "daily_menu_plans" | "daily_menu_plan_revisions" | "daily_puzzle_authoring" |
    "daily_puzzle_combination_images" | "daily_puzzle_reviews" | "daily_puzzle_review_events";

  async function copyNameFixtureRows(
    pool: Pool, table: NameFixtureTable, transform?: (row: Record<string, any>) => void,
  ) {
    const { rows } = await testDb.pool.query(`select to_jsonb(t) as data from ${table} t`);
    for (const { data } of rows) {
      transform?.(data);
      await pool.query(`insert into ${table} select (jsonb_populate_record(null::${table}, $1::jsonb)).*`, [data]);
    }
  }

  function oldMenuSource({ menuNameEn, ...source }: Record<string, unknown>) {
    return { ...source, aliases: [menuNameEn] };
  }

  // Before canonical names, direct input could use this Latin-only title for the same saved menu ID.
  const authoredEnglishTitle = "Young Chow Fried Rice";
  function withAuthoredEnglishTitle(job: Awaited<ReturnType<typeof jobFor>>) {
    return {
      recipe: { ...job.recipe, answerRecipe: { ...job.recipe.answerRecipe, title: authoredEnglishTitle } },
      blueprint: { ...job.blueprint, dishNameKo: authoredEnglishTitle },
    };
  }

  it("reports ambiguous names and collisions without writes, then resumes a migrated provider batch", async () => {
    const date = firstDate;
    await initializeBatch(date);
    await advance(date);
    const { visual_review, ...accepted } = await jobFor(date);
    expect(visual_review).toBeNull();
    const originalImages = await batchRows(date);
    const batch = provider.batches.get(accepted.image_batch_submit_key)!;
    expect(accepted.image_batch_provider_id).toBe(batch.batchId);
    const starts = provider.batchStarts.length;
    const modelRequests = requests.length;

    await withNameCutoverFixture(async (legacy, url) => {
      const { pool, db } = legacy;
      const rejected = {
        puzzleId: randomUUID(),
        recipe: { ...accepted.recipe, answerRecipe: { ...accepted.recipe.answerRecipe, title: "가츠동" } },
        recipeSource: { ...oldMenuSource(accepted.recipe_source), id: "old-katsudon", menuName: "가츠동",
          aliases: ["Katsudon", "Pork Cutlet Rice Bowl", "카츠동"] },
        reason: "legacy rejection", rejectedAt: "2032-06-09T01:00:00.000Z",
        startBody: '{ "privateFixtureMarker": 12345678901234567890 }',
        targetImageUrl: "/stored-rejection.webp", providerRequestId: randomUUID(),
      };
      const authored = withAuthoredEnglishTitle(accepted);
      await copyNameFixtureRows(pool, "daily_puzzle_authoring", (row) => {
        row.recipe_source = oldMenuSource({ ...row.recipe_source, menuName: authoredEnglishTitle });
        row.recipe = authored.recipe;
        row.blueprint = authored.blueprint;
        row.rejected_drafts = [rejected];
      });
      await copyNameFixtureRows(pool, "daily_puzzle_combination_images");
      const location = `job/${date}/rejectedDrafts/0`;
      const snapshot = async () => (await pool.query(`
        select to_jsonb(j) as job,
          (select jsonb_agg(to_jsonb(m) order by id) from drizzle.__drizzle_migrations m) as ledger,
          to_regprocedure('foodle_dish_names_ready()')::text as gate
        from daily_puzzle_authoring j
      `)).rows;
      const before = await snapshot();
      const report = await migrateDishNames(url);
      expect(report).toMatchObject({ state: "preflight", ready: false, issues: [
        { code: "ambiguous_english", location }, { code: "ambiguous_english", location: `${location}/recipeSource` },
      ] });
      expect(report.rows).toContainEqual(expect.objectContaining({
        location, candidates: ["Katsudon", "Pork Cutlet Rice Bowl"],
      }));
      expect(JSON.stringify(report)).not.toContain("privateFixtureMarker");
      expect(JSON.stringify(report)).not.toContain(accepted.image_batch_submit_key);
      expect(await snapshot()).toEqual(before);
      await expect(migrateDatabase(url)).rejects.toThrow("DISH_NAMES_BACKFILL_REQUIRED");
      await expect(migrateDishNames(url, { apply: true })).rejects.toThrow("DISH_NAMES_REVIEW_REQUIRED");
      const conflict = { names: { [location]: {
        menuNameEn: "Young Chow Fried Rice", reason: "deliberate conflicting fixture",
      } }, collisions: {} };
      await expect(migrateDishNames(url, { apply: true, review: conflict })).rejects.toMatchObject({
        report: { issues: [{ code: "unreviewed_collision", location: "menuNameEn:youngchowfriedrice" }] },
      });
      expect(await snapshot()).toEqual(before);

      const reviewed = { names: { [location]: { menuNameEn: "Katsudon", reason: "verified against the stored recipe" } }, collisions: {} };
      expect(await migrateDishNames(url, { review: reviewed })).toMatchObject({ state: "preflight", ready: true });
      await pool.query("update daily_puzzle_authoring set blueprint = $1 where puzzle_date = $2",
        [{ ...authored.blueprint, dishNameKo: "Unrelated dish" }, date]);
      const invalid = await snapshot();
      await expect(migrateDishNames(url, { apply: true, review: reviewed })).rejects.toMatchObject({
        report: { issues: [{ code: "invalid_authored_seal", location: `job/${date}/recipeSource` }] },
      });
      expect(await snapshot()).toEqual(invalid);
      await pool.query("update daily_puzzle_authoring set blueprint = $1, updated_at = $3 where puzzle_date = $2",
        [authored.blueprint, date, accepted.updated_at]);
      const preApply = await snapshot();
      await pool.query(`alter table daily_puzzle_authoring add constraint fixture_reject_name_patch
        check (not (recipe_source ? 'menuNameEn'))`);
      await expect(migrateDishNames(url, { apply: true, review: reviewed })).rejects.toMatchObject({ code: "23514" });
      expect(await snapshot()).toEqual(preApply);
      await pool.query("alter table daily_puzzle_authoring drop constraint fixture_reject_name_patch");
      expect(await migrateDishNames(url, { apply: true, review: reviewed })).toMatchObject({ state: "applied", ready: true });
      const migrated = await jobFor(date, pool);
      expect(migrated).toEqual({
        ...accepted, ...authored, updated_at: expect.any(Date), recipe_source: accepted.recipe_source, rejected_drafts: [
          { ...rejected, menuName: "가츠동", menuNameEn: "Katsudon", recipeSource: {
            ...rejected.recipeSource, aliases: undefined, menuNameEn: "Katsudon",
          } },
        ],
      });
      const afterBackfill = await snapshot();
      expect(await migrateDishNames(url, { apply: true })).toMatchObject({ state: "already_applied", changes: 0 });
      expect(await snapshot()).toEqual(afterBackfill);

      await migrateDatabase(url);
      const afterMigrate = await snapshot();
      const { ledger: backfillLedger, job: beforeJob, ...beforeGate } = afterBackfill[0];
      const { ledger: migratedLedger, job: afterJob, ...afterGate } = afterMigrate[0];
      expect(afterJob).toEqual({ ...beforeJob, visual_review: null });
      expect(afterGate).toEqual(beforeGate);
      expect(migratedLedger.slice(0, backfillLedger.length)).toEqual(backfillLedger);
      const { migrations } = databaseMigrations();
      // Check the result-feedback migration this cutover was written to protect.
      const feedbackMigration = migrations[30];
      const feedbackRows = migratedLedger.filter(({ created_at }: { created_at: number }) =>
        created_at === feedbackMigration.folderMillis);
      expect(feedbackRows).toEqual([{
        id: expect.any(Number), created_at: feedbackMigration.folderMillis, hash: feedbackMigration.hash,
      }]);
      const { rows: [{ relation }] } = await pool.query("select to_regclass('result_feedback')::text as relation");
      expect(relation).toBe("result_feedback");

      await migrateDatabase(url);
      expect(await snapshot()).toEqual(afterMigrate);
      expect((await pool.query("select * from daily_puzzle_combination_images order by combo_key")).rows).toEqual(originalImages);

      batch.items.forEach((item) => Object.assign(item, completeBatchItem(item)));
      await makeDue(date, false, pool);
      await advance(date, db);
      await expect(advance(date, db)).resolves.toMatchObject({ status: "draft" });
      expect(await puzzleRows(date, pool)).toMatchObject([{ menu_name: "양저우 볶음밥", menu_name_en: "Young Chow Fried Rice" }]);
      expect(provider.batchStarts).toHaveLength(starts);
      expect(requests).toHaveLength(modelRequests);
    });
  });

  it("migrates a held original and both plan revisions, then restores the original assets and publishes", async () => {
    const date = firstDate;
    const original = await preparedReviewDate(date);
    const originalImages = await batchRows(date);
    const originalCache = (await testDb.pool.query("select * from image_cache order by combo_key")).rows;
    const originalJob = await jobFor(date);
    await review(date, { action: "hold" });
    const version = (await getPuzzleReviewDetail(testDb.db, date, now)).version;
    await commitMenuSelection(testDb.db, date, 0, catalogMenu(menuB)!, "direct", () => now,
      (tx, input) => switchStartedPuzzleMenu(tx, { ...input, version }));

    await withNameCutoverFixture(async ({ pool, db }, url) => {
      await copyNameFixtureRows(pool, "daily_menu_plans");
      await copyNameFixtureRows(pool, "daily_menu_plan_revisions", (row) => { row.source = oldMenuSource(row.source); });
      await copyNameFixtureRows(pool, "daily_puzzle_authoring");
      await copyNameFixtureRows(pool, "daily_puzzle_reviews", ({ backup }) => {
        delete backup.puzzle.ingredientCatalogVersion;
        delete backup.puzzle.menuName;
        delete backup.puzzle.menuNameEn;
        delete backup.job.visualReview;
        delete backup.job.menuName;
        delete backup.job.menuNameEn;
        const authored = withAuthoredEnglishTitle(originalJob);
        backup.puzzle.internalMenuName = authoredEnglishTitle;
        backup.puzzle.blueprint = authored.blueprint;
        backup.puzzle.answerRecipe = authored.recipe.answerRecipe;
        backup.job.blueprint = authored.blueprint;
        backup.job.recipe = authored.recipe;
        backup.job.recipeSource = oldMenuSource({ ...backup.job.recipeSource, menuName: authoredEnglishTitle });
      });
      await copyNameFixtureRows(pool, "daily_puzzle_review_events");

      const before = (await pool.query("select version, backup, repair from daily_puzzle_reviews")).rows[0];
      expect(await migrateDishNames(url, { apply: true })).toMatchObject({ state: "applied", ready: true });
      const migrated = (await pool.query("select version, backup, repair from daily_puzzle_reviews")).rows[0];
      expect(migrated).toEqual({
        ...before, backup: { ...before.backup,
          puzzle: { ...before.backup.puzzle, menuName: original.menu_name, menuNameEn: original.menu_name_en },
          job: { ...before.backup.job, menuName: original.menu_name, menuNameEn: original.menu_name_en, recipeSource: originalJob.recipe_source },
        },
      });
      const starts = provider.batchStarts.length;
      const midnight = new Date("2032-06-10T15:00:00Z");
      await migrateDatabase(url);
      expect((await pool.query("select backup from daily_puzzle_reviews")).rows[0].backup).toEqual(migrated.backup);
      vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
      expect(await getTodayPuzzle(db, "restored-name", midnight)).toEqual({ status: "unavailable" });
      await db.update(dailyPuzzleAuthoring).set({ visualReview: initialVisualReview() })
        .where(eq(dailyPuzzleAuthoring.puzzleDate, date));
      await updatePuzzleReview(db, date, migrated.version, { action: "restore" }, () => midnight);
      const [restored] = await puzzleRows(date, pool);
      const authored = withAuthoredEnglishTitle(originalJob);
      expect(restored).toEqual({ ...original, internal_menu_name: authoredEnglishTitle,
        blueprint: authored.blueprint, answer_recipe: authored.recipe.answerRecipe, ingredient_catalog_version: null,
        updated_at: expect.any(Date) });
      expect(await jobFor(date, pool)).toMatchObject({
        ...authored, menu_name: original.menu_name, menu_name_en: original.menu_name_en, visual_review: null,
        generation_id: originalJob.generation_id, generation_seed: originalJob.generation_seed,
        image_batch_submit_body: originalJob.image_batch_submit_body, image_batch_submit_key: originalJob.image_batch_submit_key,
        image_batch_provider_id: originalJob.image_batch_provider_id,
      });
      expect((await pool.query("select * from daily_puzzle_combination_images order by combo_key")).rows).toEqual(originalImages);
      expect((await pool.query("select * from image_cache order by combo_key")).rows).toEqual(originalCache);
      expect((await getDateMenuPlanning(db, date)).history).toMatchObject([
        { menuId: menuA, menuName: original.menu_name, menuNameEn: original.menu_name_en },
        { menuId: menuB, menuName: "BLT 피자", menuNameEn: "BLT Pizza" },
      ]);
      expect(await getTodayPuzzle(db, "restored-name", midnight))
        .toMatchObject({ status: "available", puzzle: { id: original.id, targetImageUrl: original.target_image_url } });
      expect(provider.batchStarts).toHaveLength(starts);
    });
  });

  it("waits for a hold still committing at KST midnight before exposing the puzzle", async () => {
    const date = firstDate;
    const midnight = new Date("2032-06-10T15:00:00Z");
    await preparedReviewDate(date);

    const gate = await testDb.pool.connect();
    let hold: Promise<unknown> | undefined;
    let view: ReturnType<typeof readPublicViews> | undefined;
    function readPublicViews() {
      return Promise.all([
        getTodayPuzzle(testDb.db, "midnight-view", midnight),
        handleGetArchiveDetail(new Request("http://foodle.test/api/puzzles/archive/" + date), testDb.db, date, midnight),
        getCookbookSnapshot(testDb.db, midnight),
        getPublishedDates(testDb.db, midnight),
      ]);
    }

    try {
      // Let the real hold update the puzzle, then delay its final event write and commit.
      await gate.query("begin");
      await gate.query("lock table daily_puzzle_review_events in share mode");
      hold = review(date, { action: "hold" }, new Date(midnight.getTime() - 1));
      await vi.waitFor(async () => {
        const { rows: [row] } = await testDb.pool.query(`
          select count(*)::int as waiting from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
            and query like 'insert into "daily_puzzle_review_events"%'
        `);
        expect(row.waiting).toBe(1);
      });
      view = readPublicViews();
      await vi.waitFor(async () => {
        const { rows: [row] } = await testDb.pool.query(`
          select count(*)::int as waiting from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
            and query like 'select %'
        `);
        // Long projections can truncate pg_stat_activity.query before the shared-lock clause.
        expect(row.waiting).toBe(4);
      });
    } finally {
      await gate.query("commit");
      gate.release();
      await Promise.allSettled([hold, view]);
    }

    await hold;
    const [today, archive, cookbook, dates] = (await view)!;
    expect(today.status).toBe("unavailable");
    expect(archive.status).toBe(404);
    expect(cookbook.currentPuzzleId).toBeNull();
    expect(dates).not.toContain(date);
  });

  it("lets a protected same-day command recover a missed planned date with its fixed menu", async () => {
    const date = firstDate;
    const midnight = new Date("2032-06-10T15:00:00Z");
    const source = createLlmMenuSource({ menuName: "가츠동", category: "japanese", menuNameEn: "Katsudon" })!;
    const payload = {
      ...blueprintResponsePayload(chineseBlueprint(date)),
      basePromptEn: "A Japanese rice bowl with steamed rice, soft-set egg and dashi.",
      scenePromptEn: "Soft window light against a rice-paper backdrop.",
      answerIngredients: [
        { canonicalKey: "pork_cutlet", dishPromptEn: "Golden slices of breaded pork cutlet with crisp edges." },
        { canonicalKey: "onion", dishPromptEn: "Translucent ribbons of sautéed onion." },
        { canonicalKey: "green_onion", dishPromptEn: "Bright green scallion rings scattered on top." },
      ],
    };
    const before = requests.length;
    await commitMenuSelection(testDb.db, date, 0, source, "direct", () => now);
    blueprintResponse = () => completedRecipe(payload);

    await runWorkerTick(true, midnight);
    expect((await testDb.pool.query("select 1 from daily_puzzle_authoring where puzzle_date = $1", [date])).rowCount).toBe(0);
    await expect(advancePuzzleAuthoring(testDb.db, date, midnight, undefined, true)).rejects.toThrow("outside_preparation_window");
    const result = await request(date, undefined, midnight);
    expect(result.status).toBe(202);
    expect(await jobFor(date)).toMatchObject({
      menu_plan_revision: 1, recipe_source: source,
      blueprint: {
        puzzleDate: date, sourceId: source.id, dishNameKo: "가츠동",
        baseIngredientKeys: [], basePromptEn: payload.basePromptEn, scenePromptEn: payload.scenePromptEn,
        correctKeys: ["pork_cutlet", "onion", "green_onion"],
        ingredients: [...payload.answerIngredients, ...payload.distractorIngredients],
      },
    });
    expect(blueprintInputs(before).map(({ menuCandidates }) => menuCandidates.map(({ sourceId }) => sourceId)))
      .toEqual([[source.id]]);
    const submitted = provider.batchStarts.length;
    await advancePuzzleAuthoring(testDb.db, date, midnight, openai);
    await advancePuzzleAuthoring(testDb.db, date, midnight, openai);
    expect(provider.batchStarts).toHaveLength(submitted + 1);
    const batch = provider.batches.get(provider.batchStarts.at(-1)!.key)!;
    expect(batch.items).toHaveLength(5);
    expect(JSON.stringify(provider.batchStarts.at(-1)!.body)).toContain(payload.basePromptEn);
  });

  it("holds an auto-registered date through midnight and seals one replacement with the original input", async () => {
    const date = firstDate;
    const midnight = new Date("2032-06-10T15:00:00Z");
    const original = await preparedReviewDate(date);
    const answer = (await batchRows(date)).find((row) => row.image_url === original.target_image_url)!;
    const publicRequest = (path: string) => new Request(`http://foodle.test${path}`);
    const archive = () => handleGetArchiveDetail(publicRequest("/api/puzzles/archive/" + date), testDb.db, date, midnight);
    const cook = (session: string) => handleCookRequest(new Request("http://foodle.test/api/cook", {
      method: "POST", headers: { cookie: `foodle_session=${session}`, "content-type": "application/json" },
      body: JSON.stringify({
        puzzleId: original.id, submissionId: randomUUID(),
        selections: original.answer_recipe.slots.map(({ optionId }: { optionId: string }) => {
          const { id } = original.public_data.ingredientPool.find((item: { optionId: string }) => item.optionId === optionId);
          return { slotId: id, optionId: id };
        }),
      }),
    }), testDb.db, midnight);

    const checked = vi.fn(async () => new Response(null, { headers: { "content-type": "image/webp" } }));
    expect(await checkPuzzleAssets(testDb.db, date, answer.combo_key, checked)).toBe(1);
    expect(checked).toHaveBeenCalledWith(original.target_image_url, expect.objectContaining({ method: "HEAD", redirect: "error" }));
    expect((await getReviewCombinations(testDb.db, date)).find(({ answer }) => answer)?.assetCheck?.status).toBe("reachable");
    await review(date, { action: "hold" });
    const checkedAt = new Date("2032-06-10T13:00:00Z");
    const readiness = await inspectPuzzleAuthoringStatus(testDb.db, date);
    expect(readiness).toMatchObject({ status: "draft", held: true });
    expect(await recordPuzzleReadiness(testDb.db, date, readiness, checkedAt)).toBe(true);
    expect(await recordPuzzleReadiness(testDb.db, date, readiness, midnight)).toBe(false);
    expect((await testDb.pool.query("select checked_at, status, reason from daily_puzzle_readiness")).rows)
      .toEqual([{ checked_at: checkedAt, status: "draft", reason: "review_held" }]);
    await expect(publish(date)).rejects.toThrow("review_held");
    await expect(runDailyPuzzleCommand(testDb.db, ["reject", date, "--reason", "test"], now)).rejects.toThrow("review_held");
    await expect(runDailyPuzzleCommand(testDb.db, ["retry", date], now)).rejects.toThrow("review_held");
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, midnight)).resolves.toMatchObject({ status: "draft" });
    expect((await archive()).status).toBe(404);
    expect((await cook("held")).status).toBe(404);
    expect(await (await handleTodayPuzzleRequest(publicRequest("/api/puzzles/today"), testDb.db, midnight)).json())
      .toMatchObject({ status: "unavailable" });

    await review(date, { action: "replaceImage", comboKey: answer.combo_key }, midnight);
    await expect(review(date, { action: "confirm" }, midnight)).rejects.toThrow("repair_in_progress");
    const requestCount = provider.batchStarts.length;
    provider.nextBatchStart("hold");
    const stale = repairStep(date);
    await vi.waitFor(() => expect(provider.batchStarts).toHaveLength(requestCount + 1));
    const submission = provider.batchStarts.at(-1)!;
    expect(submission.body).toEqual({
      type: "image", model: dailyModelId, projectIds: [foodleProjectId],
      items: [{ comboKey: answer.combo_key, dynamicParams: JSON.parse(answer.start_body).dynamicParams }],
    });
    const batch = provider.batches.get(submission.key)!;
    await repairStep(date, true);
    expect(provider.batchStarts.slice(requestCount)).toEqual([submission, submission]);
    provider.releaseHeldResponse({ batchId: randomUUID() }, 202);
    await stale;
    expect((await testDb.pool.query("select repair->>'batchId' as id from daily_puzzle_reviews")).rows).toEqual([{ id: batch.batchId }]);
    const replacement = { requestId: randomUUID() };
    const imageUrl = imageUrlFor(replacement);
    Object.assign(batch.items[0], { status: "completed", ...replacement, images: [{ url: imageUrl }] });
    await repairStep(date);
    expect((await getReviewCombinations(testDb.db, date)).find(({ answer }) => answer)).toMatchObject({
      imageUrl, assetCheck: null,
    });
    const updated = await jobFor(date);
    expect(updated).toMatchObject({ target_image_url: imageUrl, start_body: answer.start_body });
    expect((await puzzleRows(date))[0]).toMatchObject({ target_image_url: imageUrl, status: "draft" });
    const cache = await testDb.pool.query("select image_url from image_cache where puzzle_id = $1 and combo_key = $2",
      [original.id, answer.combo_key]);
    expect(cache.rows).toEqual([{ image_url: imageUrl }]);
    await testDb.pool.query("update image_cache set image_url = $2 where combo_key = $1", [answer.combo_key, original.target_image_url]);
    await expect(review(date, { action: "confirm" }, midnight)).rejects.toThrow("draft_unavailable");
    await testDb.pool.query("update image_cache set image_url = $2 where combo_key = $1", [answer.combo_key, imageUrl]);
    await review(date, { action: "confirm" }, midnight);
    expect((await archive()).status).toBe(200);
    expect(await (await cook("confirmed")).json()).toMatchObject({ imageUrl, success: true });
    expect(await (await handleTodayPuzzleRequest(publicRequest("/api/puzzles/today"), testDb.db, midnight)).json())
      .toMatchObject({ status: "available", puzzle: { targetImageUrl: imageUrl } });
    await expect(review(date, { action: "hold" }, midnight)).rejects.toThrow("date_started");
  });

  it("keeps a prepared menu and assets recoverable across blueprint and menu revisions and stale work", async () => {
    const date = firstDate;
    const original = await preparedReviewDate(date);
    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
    const oldRows = await batchRows(date);
    await review(date, { action: "hold" });
    const blueprint = chineseBlueprint(date);
    const heldJob = await jobFor(date);
    const heldPuzzles = await puzzleRows(date);
    const heldVersion = (await getPuzzleReviewDetail(testDb.db, date, now)).version;
    const submissions = provider.batchStarts.length;
    for (const malformed of [
      { ...blueprint, correctKeys: [] },
      { ...blueprint, basePromptEn: blueprint.basePromptEn + "\u0000" },
      { ...blueprint, scenePromptEn: blueprint.scenePromptEn + "\uD800" },
    ]) {
      await expect(review(date, { action: "regenerate", blueprint: malformed, seed: 126 }))
        .rejects.toThrow("invalid_blueprint");
    }
    expect(await jobFor(date)).toEqual(heldJob);
    expect(await puzzleRows(date)).toEqual(heldPuzzles);
    expect(await batchRows(date)).toEqual(oldRows);
    expect((await getPuzzleReviewDetail(testDb.db, date, now)).version).toBe(heldVersion);
    expect(provider.batchStarts).toHaveLength(submissions);

    const scenePromptEn = "Soft window light against a rice-paper backdrop.";
    const editedBlueprint = { ...blueprint, scenePromptEn };
    await review(date, { action: "regenerate", blueprint: editedBlueprint, seed: 126 });
    await advance(date);
    const revision = await jobFor(date);
    expect(revision).toMatchObject({ status: "pending", generation_seed: 126, blueprint: editedBlueprint });
    expect(revision.generation_id).not.toBe(heldJob.generation_id);
    const body = JSON.parse(revision.image_batch_submit_body);
    expect(body.items).toHaveLength(4);
    expect(body.items.every(({ dynamicParams }: { dynamicParams: { prompt: string; seed: number } }) =>
      dynamicParams.seed === 126 && dynamicParams.prompt.endsWith(`\n${scenePromptEn}`))).toBe(true);
    await advance(date);
    expect(provider.batchStarts.slice(submissions)).toEqual([{
      key: revision.image_batch_submit_key, body, serialized: revision.image_batch_submit_body,
    }]);
    const changed = provider.batches.get(revision.image_batch_submit_key)!;
    const completeReplacement = (item: (typeof changed.items)[number]) => {
      const asset = { requestId: randomUUID() };
      Object.assign(item, { status: "completed", ...asset, images: [{ url: imageUrlFor(asset) }] });
    };
    changed.items.forEach(completeReplacement);
    await makeDue(date);
    await advance(date);
    openaiResponse = completedRecipe(previewVerdict(changed.items.map(({ comboKey }) => comboKey)));
    await advance(date);
    await advance(date);
    const remainder = provider.batches.get(provider.batchStarts.at(-1)!.key)!;
    expect(remainder.items).toHaveLength(216);
    remainder.items.forEach(completeReplacement);
    await makeDue(date);
    await advance(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
    const [changedDraft] = await puzzleRows(date);
    expect(changedDraft.generation_seed).toBe(126);
    expect(changedDraft.target_image_url).not.toBe(original.target_image_url);
    expect((await getPuzzleReviewDetail(testDb.db, date, now))).toMatchObject({ held: true, readyCount: 220 });
    await review(date, { action: "regenerate", blueprint, seed: 127 });
    await advance(date);
    const interrupted = await jobFor(date);
    await expect(seedDailyPuzzle(testDb.db, date)).rejects.toThrow("review_held");
    provider.nextBatchStart("hold");
    const stale = advance(date);
    await vi.waitFor(() => expect(provider.batches.has(interrupted.image_batch_submit_key)).toBe(true));
    const version = (await getPuzzleReviewDetail(testDb.db, date, now)).version;
    const preview = vi.fn<typeof fetch>(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      expect(request.store).toBe(false);
      const { ingredientCatalog, requests } = JSON.parse(request.input);
      expect(ingredientCatalog).toContainEqual({ key: "beef_steak", nameEn: "beef steak" });
      expect(ingredientCatalog.some(({ key }: { key: string }) => key === "beef")).toBe(false);
      return Response.json(completedRecipe({ entries: [{ date, menu: {
        category: requests[0].category, menuName: "새우 전골", menuNameEn: "Shrimp Hot Pot",
      } }] }));
    });
    await expect(proposeMenuEdit(testDb.db, { date, revision: 0, replaceStarted: true, reviewVersion: version },
      now, new OpenAIRecipeClient(preview))).resolves.toMatchObject({ menuName: "새우 전골" });
    expect(preview).toHaveBeenCalledOnce();
    await commitMenuSelection(testDb.db, date, 0, catalogMenu(menuB)!, "direct", () => now,
      (tx, input) => switchStartedPuzzleMenu(tx, { ...input, version }));
    const replacement = await jobFor(date);
    expect(replacement).toMatchObject({ menu_plan_revision: 1, status: "pending", image_batch_provider_id: null,
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION });
    expect(replacement.generation_id).not.toBe(interrupted.generation_id);
    provider.releaseHeldResponse({ batchId: provider.batches.get(interrupted.image_batch_submit_key)!.batchId }, 202);
    await stale;
    expect(await jobFor(date)).toMatchObject({ generation_id: replacement.generation_id, image_batch_provider_id: null });
    const proposalCount = requests.length;
    blueprintResponse = () => completedBlueprint(pizzaBlueprint(date));
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect(blueprintInputs(proposalCount)[0].ingredientCatalog).toContainEqual(expect.objectContaining({ canonicalKey: "beef_steak" }));
    expect(await jobFor(date)).toMatchObject({ blueprint: expectedReservedBlueprint(pizzaBlueprint(date)),
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION });
    const midnight = new Date("2032-06-10T15:00:00Z");
    expect(await getTodayPuzzle(testDb.db, "restore", midnight)).toEqual({ status: "unavailable" });
    await review(date, { action: "restore" }, midnight);
    expect(await getTodayPuzzle(testDb.db, "restore", midnight))
      .toMatchObject({ status: "available", puzzle: { id: original.id, targetImageUrl: original.target_image_url } });
    expect((await getDateMenuPlanning(testDb.db, date)).history.map(({ menuId }) => menuId)).toEqual([menuA, menuB]);
    expect(await batchRows(date)).toEqual(oldRows);
    expect((await testDb.pool.query("select image_url from image_cache where puzzle_id = $1 order by combo_key", [original.id])).rows)
      .toEqual(oldRows.map(({ image_url }) => ({ image_url })));
    expect((await handleGetArchiveDetail(new Request("http://foodle.test"), testDb.db, date, midnight)).status).toBe(200);
  });

  it("retries confirmed recoverable failures in their batch and supplements only definitive missing outputs", async () => {
    const date = firstDate;
    await initializeBatch(date);
    await advance(date);
    const original = await jobFor(date);
    const batch = provider.batches.get(original.image_batch_submit_key)!;
    const originalRows = await batchRows(date);
    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
    const [missing, retryable, temporary] = batch.items;
    Object.assign(missing, { status: "failed", failureCode: "IMAGE_BATCH_RESULT_UNAVAILABLE", retryable: false });
    Object.assign(retryable, { status: "failed", failureCode: "GENERATION_FAILED", retryable: true });
    Object.assign(temporary, { status: "reconciliation_required", failureCode: "QUEUE_REMOTE_STOP_NOT_CONFIRMED" });
    provider.setBatchStatusResponse((snapshot) => ({ ...snapshot, items: snapshot.items.slice(1) }));
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_status" });
    await expect(review(date, { action: "repairMissing" })).rejects.toThrow("nothing_to_repair");
    provider.setBatchStatusResponse();
    await review(date, { action: "hold" });
    await review(date, { action: "resume" });
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    const retryCount = provider.batchRetries.length;
    await advance(date);
    expect(provider.batchRetries.slice(retryCount)).toMatchObject([{ batchId: batch.batchId, comboKeys: [retryable.comboKey] }]);
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_failed" });
    expect((await getReviewCombinations(testDb.db, date)).filter(({ status }) => status === "missing")
      .map(({ comboKey }) => comboKey)).toEqual([missing.comboKey]);

    await review(date, { action: "resume" });
    Object.assign(missing, { status: "reconciliation_required" });
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect((await getReviewCombinations(testDb.db, date)).find(({ comboKey }) => comboKey === missing.comboKey)?.status)
      .toBe("waiting");
    await expect(review(date, { action: "repairMissing" })).rejects.toThrow("nothing_to_repair");
    Object.assign(missing, { status: "failed" });
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_failed" });
    await review(date, { action: "repairMissing" });
    const starts = provider.batchStarts.length;
    const originalKey = (await testDb.pool.query("select repair->>'key' as key from daily_puzzle_reviews")).rows[0].key;
    await testDb.pool.query(`update daily_puzzle_reviews
      set repair = jsonb_set(repair, '{deadlineAt}', to_jsonb(clock_timestamp() - interval '1 second'))`);
    await repairStep(date);
    expect(provider.batchStarts).toHaveLength(starts);
    expect((await getPuzzleReviewDetail(testDb.db, date, now)).failure).toBe("deadline");
    await review(date, { action: "resume" });
    await repairStep(date);
    const start = provider.batchStarts.at(-1)!;
    expect(start.key).toBe(originalKey);
    expect(start.body.items.map(({ comboKey }) => comboKey)).toEqual([missing.comboKey]);
    expect(start.body.items[0].dynamicParams).toEqual(JSON.parse(
      originalRows.find(({ combo_key }) => combo_key === missing.comboKey)!.start_body,
    ).dynamicParams);
    const repairBatch = provider.batches.get(start.key)!;
    const replacement = { requestId: randomUUID() };
    Object.assign(repairBatch.items[0], { status: "completed", ...replacement, images: [{ url: imageUrlFor(replacement) }] });
    await repairStep(date);
    batch.items.slice(1).forEach((item) => Object.assign(item, completeBatchItem(item)));
    await makeDue(date);
    await advance(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
    await review(date, { action: "confirm" });
    expect(await jobFor(date)).toMatchObject({
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION, image_batch_submit_body: original.image_batch_submit_body,
      image_batch_submit_key: original.image_batch_submit_key, image_batch_provider_id: batch.batchId, status: "published",
    });
    expect((await batchRows(date)).find(({ combo_key }) => combo_key === missing.comboKey))
      .toMatchObject({ image_url: imageUrlFor(replacement), confirmed_missing: false, replacement_batch_id: repairBatch.batchId });
  });

  it("replays a pre-existing 256px batch and preserves its data through KST publication and cooking", async () => {
    const date = firstDate;
    const blueprint = chineseBlueprint(date);
    const midnight = new Date("2032-06-10T15:00:00Z");
    const before = { starts: provider.starts.length, openai: requests.length, projects: provider.projectCalls.length };
    const seed = 123456;
    const generationId = randomUUID();
    const source = catalogMenu(blueprint.sourceId)!;
    const candidates = blueprint.ingredients.map(({ canonicalKey }) => canonicalKey);
    const options = candidates.map((key, index) => ({
      id: `option-${index}`, label: staticIngredientCatalog.find((entry) => entry.key === key)!.label,
    }));
    const recipe = buildBlueprintRecipe(blueprint, {
      slots: [{ id: "ingredients", label: "재료", options }],
      ingredientPool: [...options].reverse().map(({ id }) => ({
        id: randomUUID(), slotId: "ingredients", optionId: id,
      })),
    })!;
    const descriptions = new Map(blueprint.ingredients.map(({ canonicalKey, dishPromptEn }) => [canonicalKey, dishPromptEn]));
    const keyFor = (keys: string[]) => createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", [...keys].sort().join("+")])).digest("hex");
    const legacyBatch = {
      type: "image", model: dailyModelId, projectIds: [foodleProjectId],
      items: Array.from({ length: 1 << candidates.length }, (_, mask) => {
        const chosen = candidates.filter((_, index) => mask & (1 << index)).sort();
        return chosen.length === 3 ? {
          comboKey: keyFor(chosen),
          dynamicParams: {
            seed, width: 256, height: 256,
            prompt: [blueprint.basePromptEn, ...chosen.map((key) => descriptions.get(key)), blueprint.scenePromptEn].join("\n"),
            advanced__cfg: 1, advanced__steps: 8,
          },
        } : undefined;
      }).filter((item): item is NonNullable<typeof item> => item !== undefined).sort((left, right) =>
        left.comboKey.localeCompare(right.comboKey)),
    };
    expect(legacyBatch.items).toHaveLength(220);
    const body = JSON.stringify(legacyBatch);
    const key = `foodle-batch-${createHash("sha256").update(JSON.stringify([date, generationId, body])).digest("hex")}`;
    const legacyItems = legacyBatch.items.map(({ comboKey, dynamicParams }) => ({
      comboKey, generationId: randomUUID(),
      startBody: JSON.stringify({ type: "image", model: dailyModelId, dynamicParams, projectIds: [foodleProjectId] }),
    }));
    // Model a batch accepted before the upgrade whose receipt never reached the date row.
    await seedRecoveryJob(date);
    await testDb.pool.query(`
      update daily_puzzle_authoring
      set generation_id = $2, generation_seed = $3, generation_output = $4, blueprint = $5, recipe = $6,
        recipe_source = $7, image_project_id = $8, image_batch_model_id = $9,
        image_batch_submit_body = $10, image_batch_submit_key = $11
      where puzzle_date = $1
    `, [date, generationId, seed, LEGACY_DAILY_IMAGE_OUTPUT, blueprint, recipe, source, foodleProjectId, dailyModelId, body, key]);
    await testDb.pool.query(`
      insert into daily_puzzle_combination_images
        (puzzle_date, combo_key, generation_id, start_body, submit_attempts, first_submitted_at, last_submitted_at)
      select $1, item."comboKey", item."generationId", item."startBody", 1, now(), now()
      from jsonb_to_recordset($2::jsonb) as item("comboKey" text, "generationId" uuid, "startBody" text)
    `, [date, JSON.stringify(legacyItems)]);
    const accepted = await fetch(`${provider.url}/api/external/generations/batches`, {
      method: "POST", headers: { "x-api-key": fakeApiKey, "content-type": "application/json", "idempotency-key": key }, body,
    });
    expect(accepted.status).toBe(202);
    const batch = provider.batches.get(key)!;
    await expect(accepted.json()).resolves.toEqual({ batchId: batch.batchId });
    expect((await jobFor(date)).image_batch_provider_id).toBeNull();
    const submissions = provider.batchStarts.length;
    const batchCount = provider.batches.size;
    vi.stubEnv("LEESFIELD_PROJECT_ID", "changed-after-legacy-submission");
    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);

    await runWorkerTick(true);
    expect(provider.batchStarts.slice(submissions)).toEqual([{ key, body: legacyBatch, serialized: body }]);
    expect(provider.batches.size).toBe(batchCount);
    expect(await jobFor(date)).toMatchObject({ generation_id: generationId, image_batch_provider_id: batch.batchId });
    const [failed] = batch.items;
    Object.assign(failed, { status: "failed", retryable: true });
    await makeDue(date);
    await advance(date);
    expect(provider.batchPolls.at(-1)).toBe(batch.batchId);
    const retry = (await jobFor(date)).image_batch_retry!;
    await advance(date);
    expect(provider.batchRetries.at(-1)).toEqual({ batchId: batch.batchId, key: retry.key, comboKeys: [failed.comboKey] });
    expect(provider.batchStarts).toHaveLength(submissions + 1);

    for (const item of batch.items) Object.assign(item, completeBatchItem(item));
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
    const [draft] = await puzzleRows(date);
    const completed = await batchRows(date);
    expect(completed.map(({ combo_key, generation_id, start_body }) => ({
      comboKey: combo_key, generationId: generation_id, startBody: start_body,
    }))).toEqual(legacyItems);
    const answer = completed.find(({ combo_key }) => combo_key === keyFor(blueprint.correctKeys))!;
    expect(draft).toMatchObject({ target_image_url: answer.image_url, generation_seed: seed,
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION });
    expect(draft.public_data).toEqual(recipe.publicData);
    expect(draft.answer_recipe).toEqual(recipe.answerRecipe);
    const { rows: cached } = await testDb.pool.query(
      "select combo_key, image_url, provider_request_id from image_cache where puzzle_id = $1 order by combo_key", [draft.id],
    );
    expect(cached).toEqual(completed.map(({ combo_key, image_url, provider_request_id }) => ({
      combo_key, image_url, provider_request_id,
    })));
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).resolves.toMatchObject({ status: "published" });
    expect(await jobFor(date)).toMatchObject({
      status: "published", generation_id: answer.generation_id, generation_output: LEGACY_DAILY_IMAGE_OUTPUT,
      blueprint, recipe, image_batch_submit_body: body, image_batch_submit_key: key, image_batch_provider_id: batch.batchId,
    });
    expect(await getTodayPuzzle(testDb.db, "legacy-guess", new Date(midnight.getTime() - 1))).toEqual({ status: "unavailable" });
    const available = await getTodayPuzzle(testDb.db, "legacy-guess", midnight);
    expect(available).toMatchObject({
      status: "available", puzzle: {
        id: draft.id, targetImageUrl: answer.image_url,
        ingredients: recipe.publicData.ingredientPool!.map(({ id }) => ({
          id, iconUrl: recipe.publicData.ingredientIcons![id],
        })),
      },
    });
    expect(available).not.toHaveProperty("progress.recipe");

    const ids = new Map(Object.entries(recipe.ingredientKeys!).map(([id, key]) => [key, id]));
    const response = await handleCookRequest(new Request("http://foodle.test/api/cook", {
      method: "POST", headers: { cookie: "foodle_session=legacy-guess", "content-type": "application/json" },
      body: JSON.stringify({ puzzleId: draft.id, submissionId: randomUUID(), selections: blueprint.correctKeys.map((key) => ({
        slotId: ids.get(key)!, optionId: ids.get(key)!,
      })) }),
    }), testDb.db, midnight);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ success: true, imageUrl: answer.image_url });
    expect(provider.starts).toHaveLength(before.starts);
    expect(provider.projectCalls).toHaveLength(before.projects);
    expect(requests).toHaveLength(before.openai);
    expect(provider.batchStarts).toHaveLength(submissions + 1);
  });

  it("resumes a stored 256px individual submission with its bytes and idempotency key", async () => {
    const date = firstDate;
    const blueprint = chineseBlueprint(date);
    const midnight = new Date("2032-06-10T15:00:00Z");
    blueprintResponse = () => completedBlueprint(blueprint);
    await seedRecoveryJob(date);
    await expect(reserve(date)).resolves.toMatchObject({ status: "reserved" });
    const seed = 123456;
    const legacyOutput = { width: 256, height: 256, advanced__steps: 8, advanced__cfg: 1 };
    const ingredients = new Map(blueprint.ingredients.map(({ canonicalKey, dishPromptEn }) => [canonicalKey, dishPromptEn]));
    const keys = [...ingredients.keys()].sort();
    const legacyRows = [];
    for (let mask = 0; mask < 1 << keys.length; mask++) {
      const chosen = keys.filter((_, index) => mask & (1 << index));
      if (chosen.length !== 3) continue;
      const comboKey = createHash("sha256").update(JSON.stringify(["daily-blueprint-v1", chosen.join("+")])).digest("hex");
      const startBody = JSON.stringify({
        type: "image", model: dailyModelId,
        dynamicParams: {
          seed, width: 256, height: 256, advanced__cfg: 1, advanced__steps: 8,
          prompt: [blueprint.basePromptEn, ...chosen.map((key) => ingredients.get(key)), blueprint.scenePromptEn].join("\n"),
        },
        projectIds: [foodleProjectId],
      });
      legacyRows.push({ comboKey, startBody, generationId: randomUUID() });
    }
    expect(legacyRows).toHaveLength(220);
    const [unacknowledged] = legacyRows;
    // Seed the state produced by the older individual mode without calling the current initializer.
    await testDb.pool.query(`update daily_puzzle_authoring
      set generation_output = $2, generation_seed = $3, image_project_id = $4, image_batch_model_id = $5
      where puzzle_date = $1`, [date, legacyOutput, seed, foodleProjectId, dailyModelId]);
    await testDb.pool.query(`
      insert into daily_puzzle_combination_images
        (puzzle_date, combo_key, generation_id, start_body, provider_request_id, image_url, ready_at)
      select $1, row."comboKey", row."generationId", row."startBody",
        case when row."comboKey" <> $3 then 'legacy-' || row."comboKey" end,
        case when row."comboKey" <> $3 then $4 || row."comboKey" || '.png' end,
        case when row."comboKey" <> $3 then now() end
      from jsonb_to_recordset($2::jsonb) as row("comboKey" text, "generationId" uuid, "startBody" text)
    `, [date, JSON.stringify(legacyRows), unacknowledged.comboKey, `https://${fakeAssetHost}/generated/`]);
    const before = await batchRows(date);
    const startCount = provider.starts.length;
    const batchStartCount = provider.batchStarts.length;
    const pollCount = provider.polls.length;
    provider.nextStart("drop");
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect((await batchRows(date)).find(({ combo_key }) => combo_key === unacknowledged.comboKey)?.provider_request_id).toBeNull();
    await testDb.pool.query(
      "update daily_puzzle_authoring set image_next_submit_at = now() where puzzle_date = $1", [date],
    );
    await makeDue(date);
    await testDb.pool.query(
      "update daily_puzzle_combination_images set next_check_at = now() where puzzle_date = $1 and combo_key = $2",
      [date, unacknowledged.comboKey],
    );
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    const expectedRequest = {
      key: unacknowledged.generationId, body: JSON.parse(unacknowledged.startBody), serialized: unacknowledged.startBody,
    };
    expect(provider.starts.slice(startCount)).toEqual([expectedRequest, expectedRequest]);

    const accepted = provider.jobs.get(unacknowledged.generationId)!;
    expect(await batchRows(date)).toContainEqual(expect.objectContaining({
      combo_key: unacknowledged.comboKey, provider_request_id: accepted.requestId,
      accepted_at: expect.any(Date), submit_attempts: 2,
    }));
    accepted.status = "completed";
    accepted.result = { images: [{ url: imageUrlFor(accepted) }] };
    await makeDue(date);
    await testDb.pool.query(
      "update daily_puzzle_combination_images set next_check_at = now() where puzzle_date = $1 and combo_key = $2",
      [date, unacknowledged.comboKey],
    );
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect(provider.polls.slice(pollCount)).toEqual([accepted.requestId]);
    expect(provider.batchStarts).toHaveLength(batchStartCount);
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });

    const completed = await batchRows(date);
    expect(completed.every(({ image_url, ready_at }) => image_url && ready_at)).toBe(true);
    expect(completed.filter(({ combo_key }) => combo_key !== unacknowledged.comboKey))
      .toEqual(before.filter(({ combo_key }) => combo_key !== unacknowledged.comboKey));
    const [draft] = await puzzleRows(date);
    const answerKey = createHash("sha256")
      .update(JSON.stringify(["daily-blueprint-v1", [...blueprint.correctKeys].sort().join("+")])).digest("hex");
    const answer = completed.find(({ combo_key }) => combo_key === answerKey)!;
    expect(draft.target_image_url).toBe(answer.image_url);
    const { rows: cached } = await testDb.pool.query(
      "select combo_key, image_url, provider_request_id from image_cache where puzzle_id = $1 order by combo_key", [draft.id],
    );
    expect(cached).toEqual(completed.map(({ combo_key, image_url, provider_request_id }) => ({
      combo_key, image_url, provider_request_id,
    })));
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).resolves.toMatchObject({ status: "published" });
    expect(await getTodayPuzzle(testDb.db, "legacy-individual", new Date(midnight.getTime() - 1))).toEqual({ status: "unavailable" });
    expect(await getTodayPuzzle(testDb.db, "legacy-individual", midnight)).toMatchObject({
      status: "available", puzzle: { targetImageUrl: answer.image_url },
    });
  });

  it("records a 400 batch rejection without publishing or falling back to individual generation until explicit retry", async () => {
    const date = firstDate;
    const starts = provider.starts.length;
    const submissions = provider.batchStarts.length;
    await initializeBatch(date);
    const saved = await jobFor(date);
    provider.nextBatchStart("bad_request_retry_after");

    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "leesfield_request" });
    expect(await jobFor(date)).toMatchObject({ image_batch_provider_id: null, failure: "leesfield_request", next_check_at: expect.any(Date) });
    expect(await puzzleRows(date)).toEqual([]);
    expect(provider.batchStarts).toHaveLength(submissions + 1);
    expect(provider.starts).toHaveLength(starts);
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "leesfield_request" });
    expect(provider.batchStarts).toHaveLength(submissions + 1);
    expect(provider.starts).toHaveLength(starts);

    await expect(runDailyPuzzleCommand(testDb.db, ["retry", date], now)).resolves.toEqual({ date, status: "pending" });
    await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
    expect(provider.batchStarts.slice(submissions)).toEqual([
      expect.objectContaining({ key: saved.image_batch_submit_key, serialized: saved.image_batch_submit_body }),
      expect.objectContaining({ key: saved.image_batch_submit_key, serialized: saved.image_batch_submit_body }),
    ]);
    expect(provider.starts).toHaveLength(starts);
  });

  it("replays only the persisted native submission and retry requests after 429, a lost response, and lease takeover", async () => {
    const date = firstDate;
    const before = {
      starts: provider.starts.length, polls: provider.polls.length,
      batchStarts: provider.batchStarts.length, batchRetries: provider.batchRetries.length,
      batchPolls: provider.batchPolls.length, batches: provider.batches.size,
    };
    await initializeBatch(date);
    const initial = await jobFor(date);
    provider.nextBatchStart("retry");
    await advance(date);
    expect(await jobFor(date)).toMatchObject({ image_batch_provider_id: null });
    expect((await jobFor(date)).next_check_at.getTime()).toBeGreaterThan(Date.now() + 8_000);
    await advance(date);
    expect(provider.batchStarts).toHaveLength(before.batchStarts + 1);

    await makeDue(date);
    provider.nextBatchStart("hold");
    const stale = advance(date);
    const reopened = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      await vi.waitFor(() => expect(provider.batches.size).toBe(before.batches + 1));
      expect((await batchRows())[0]).toMatchObject({ submit_attempts: 2, provider_request_id: null });
      await expect(advance(date)).resolves.toMatchObject({ status: "pending" });
      expect(provider.batchStarts).toHaveLength(before.batchStarts + 2);
      await makeDue(date, true);
      provider.nextBatchStart("invalid");
      await advance(date, reopened.db);
      expect(await jobFor(date)).toMatchObject({ image_batch_provider_id: null });
    } finally {
      provider.releaseHeldResponse({ batchId: provider.batches.get(initial.image_batch_submit_key)!.batchId }, 202);
      await stale;
      await reopened.pool.end();
    }
    expect((await jobFor(date)).image_batch_provider_id).toBeNull();
    await makeDue(date);
    vi.stubEnv("LEESFIELD_PROJECT_ID", "changed-after-initialization");
    await advance(date);
    const submissions = provider.batchStarts.slice(before.batchStarts);
    expect(submissions).toEqual(Array.from({ length: 4 }, () => submissions[0]));
    expect(submissions[0]).toMatchObject({ key: initial.image_batch_submit_key, serialized: initial.image_batch_submit_body });
    expect(provider.batches.size).toBe(before.batches + 1);
    expect(provider.batchPolls).toHaveLength(before.batchPolls);

    const batch = provider.batches.get(initial.image_batch_submit_key)!;
    expect((await jobFor(date)).image_batch_provider_id).toBe(batch.batchId);
    const [ready, uncertain, failed, anotherFailure] = batch.items;
    Object.assign(ready, completeBatchItem(ready));
    Object.assign(uncertain, { status: "reconciliation_required", retryable: true });
    Object.assign(failed, { status: "failed", retryable: true });
    Object.assign(anotherFailure, { status: "failed", retryable: true });
    const planned = [failed, anotherFailure].map(({ comboKey, attempt }) => ({ comboKey, attempt }));
    await makeDue(date);
    await advance(date);
    const retryPlan = (await jobFor(date)).image_batch_retry;
    expect(retryPlan).toMatchObject({ key: expect.stringMatching(/^foodle-retry-/), items: planned });
    const saved = (await batchRows())[0];
    expect(saved).toMatchObject({ provider_request_id: ready.requestId, image_url: ready.images![0].url });

    provider.nextBatchRetry("retry");
    await advance(date);
    expect((await jobFor(date)).next_check_at.getTime()).toBeGreaterThan(Date.now() + 8_000);
    await advance(date);
    expect(provider.batchRetries).toHaveLength(before.batchRetries + 1);
    await makeDue(date);
    provider.nextBatchRetry("drop");
    provider.rejectNextItemRetry(anotherFailure.comboKey);
    await advance(date);
    expect(await jobFor(date)).toMatchObject({ image_batch_retry: retryPlan });
    expect(batch.items[2].attempt).toBe(2);
    await makeDue(date);
    await advance(date);
    const retries = provider.batchRetries.slice(before.batchRetries);
    expect(retries).toEqual(Array.from({ length: 3 }, () => retries[0]));
    expect(retries[0]).toEqual({
      batchId: batch.batchId, key: retryPlan.key, comboKeys: planned.map(({ comboKey }) => comboKey),
    });
    expect(await jobFor(date)).toMatchObject({ image_batch_retry: null });
    const afterMixedReceipt = await batchRows();
    expect(afterMixedReceipt[2].batch_retry_attempt).toBe(1);
    expect(afterMixedReceipt[3].batch_retry_attempt).toBeNull();
    expect(batch.items[3]).toMatchObject({ status: "failed", retryable: true, attempt: 1 });

    await makeDue(date);
    await advance(date);
    const rejectedItemPlan = (await jobFor(date)).image_batch_retry;
    expect(rejectedItemPlan.items).toEqual([{ comboKey: anotherFailure.comboKey, attempt: 1 }]);
    expect(rejectedItemPlan.key).not.toBe(retryPlan.key);
    await advance(date);
    expect(provider.batchRetries.at(-1)).toMatchObject({
      batchId: batch.batchId, key: rejectedItemPlan.key, comboKeys: [anotherFailure.comboKey],
    });
    expect(batch.items[3].attempt).toBe(2);
    Object.assign(batch.items[3], completeBatchItem(batch.items[3]));
    Object.assign(batch.items[2], { status: "failed", retryable: true });
    await makeDue(date);
    await advance(date);
    expect(await jobFor(date)).toMatchObject({
      image_batch_retry: { items: [{ comboKey: failed.comboKey, attempt: 2 }] },
    });
    await advance(date);
    expect(provider.batchRetries.at(-1)).toMatchObject({ batchId: batch.batchId, comboKeys: [failed.comboKey] });
    expect(provider.batchRetries.at(-1)!.key).not.toBe(retries[0].key);

    expect(batch.items[2].attempt).toBe(3);
    Object.assign(batch.items[2], { status: "failed", retryable: true });
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_failed" });
    expect(provider.batchRetries).toHaveLength(before.batchRetries + 5);
    expect(await jobFor(date)).toMatchObject({ image_batch_provider_id: batch.batchId, image_batch_retry: null });
    expect((await batchRows())[0]).toEqual(saved);
    expect((await batchRows())[1]).toMatchObject({ image_url: null, failure: null, batch_retry_attempt: null });
    expect((await batchRows())[2]).toMatchObject({ image_url: null, failure: "leesfield_failed", batch_retry_attempt: 2 });
    expect(provider.batchStarts).toHaveLength(before.batchStarts + 4);
    expect(provider.starts).toHaveLength(before.starts);
    expect(provider.polls).toHaveLength(before.polls);
  });

  it("requires the exact bulk status keys and safe completed outputs before drafting", async () => {
    const date = firstDate;
    const before = { starts: provider.starts.length, polls: provider.polls.length, submits: provider.batchStarts.length };
    await initializeBatch(date);
    await advance(date);
    const initial = await jobFor(date);
    const batch = provider.batches.get(initial.image_batch_submit_key)!;

    for (const change of [
      (items: typeof batch.items) => items.slice(1),
      (items: typeof batch.items) => [{ ...items[0], comboKey: "foreign-key" }, ...items.slice(1)],
      (items: typeof batch.items) => [items[1], ...items.slice(1)],
    ]) {
      provider.setBatchStatusResponse((snapshot) => ({ ...snapshot, items: change(snapshot.items) }));
      await makeDue(date);
      await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_status" });
      await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    }
    provider.setBatchStatusResponse();

    const [item] = batch.items;
    const complete = completeBatchItem(item);
    Object.assign(item, complete, { images: [{ url: "https://foreign.example/image.png" }] });
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_url" });
    await runDailyPuzzleCommand(testDb.db, ["retry", date], now);

    Object.assign(item, complete, { requestId: " " });
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "failed", reason: "leesfield_status" });
    expect((await batchRows()).every(({ image_url }) => image_url === null)).toBe(true);
    expect(await puzzleRows(date)).toEqual([]);
    expect(provider.batchStarts).toHaveLength(before.submits + 1);
    expect(provider.starts).toHaveLength(before.starts);
    expect(provider.polls).toHaveLength(before.polls);
  });

  it("recovers from project and model configuration errors only before preparing the batch", async () => {
    const starts = provider.batchStarts.length;
    const individualStarts = provider.starts.length;
    blueprintResponse = () => completedBlueprint(chineseBlueprint(firstDate));
    await expect(reserve(firstDate)).resolves.toMatchObject({ status: "reserved" });
    const incorrectProjects = ["", "unknown-project", "wrong-name"];
    for (const [index, project] of incorrectProjects.entries()) {
      if (index > 0) await runDailyPuzzleCommand(testDb.db, ["retry", firstDate], now);
      vi.stubEnv("LEESFIELD_PROJECT_ID", project);
      await expect(advance(firstDate)).resolves.toMatchObject({ status: "failed", reason: "leesfield_project" });
      expect(await batchRows()).toHaveLength(0);
      expect(provider.batchStarts).toHaveLength(starts);
    }
    vi.stubEnv("LEESFIELD_PROJECT_ID", foodleProjectId);
    vi.stubEnv("LEESFIELD_DAILY_MODEL", DEFAULT_LEESFIELD_MODEL);
    await runDailyPuzzleCommand(testDb.db, ["retry", firstDate], now);
    expect(await jobFor(firstDate)).toMatchObject({ generation_model: DEFAULT_LEESFIELD_MODEL, image_batch_model_id: null });
    await expect(advance(firstDate)).resolves.toMatchObject({ status: "failed", reason: "leesfield_request" });
    expect(await batchRows()).toHaveLength(0);
    expect(provider.batchStarts).toHaveLength(starts);

    vi.stubEnv("LEESFIELD_DAILY_MODEL", dailyModelKey);
    await runDailyPuzzleCommand(testDb.db, ["retry", firstDate], now);
    await expect(advance(firstDate)).resolves.toMatchObject({ status: "pending" });
    expect(await jobFor(firstDate)).toMatchObject({ generation_model: dailyModelKey, image_batch_model_id: dailyModelId });
    provider.nextBatchStart("forbidden");
    await expect(advance(firstDate)).resolves.toMatchObject({ status: "failed", reason: "leesfield_project" });
    expect(await batchRows()).toHaveLength(220);
    vi.stubEnv("LEESFIELD_DAILY_MODEL", DEFAULT_LEESFIELD_MODEL);
    await runDailyPuzzleCommand(testDb.db, ["retry", firstDate], now);
    expect(await jobFor(firstDate)).toMatchObject({ generation_model: dailyModelKey, image_batch_model_id: dailyModelId });
    await advance(firstDate);
    expect(provider.batchStarts.slice(starts)).toEqual([provider.batchStarts[starts], provider.batchStarts[starts]]);
    expect(provider.starts).toHaveLength(individualStarts);
  });

  it("resumes a historic single-target blueprint job and plays from stored images", async () => {
    const date = firstDate;
    const blueprint = chineseBlueprint(date);
    blueprintResponse = () => completedRecipe({ ...blueprintResponsePayload(blueprint), sourceId: blueprint.sourceId });
    const openaiBefore = requests.length;
    const startsBefore = provider.starts.length;
    const catalogBefore = provider.catalogQueries.length;
    const midnight = new Date("2032-06-10T15:00:00Z");
    await testDb.pool.query(`
      insert into daily_puzzle_authoring
        (puzzle_date, openai_model, generation_model, generation_seed, generation_output,
          deadline_at, blueprint_version, ingredient_catalog_version)
      values ($1, $2, $3, 123, $4, now() + interval '2 hours', $5, $6)
    `, [date, "gpt-6-luna", DEFAULT_LEESFIELD_MODEL, DEFAULT_IMAGE_OUTPUT,
      DAILY_PUZZLE_BLUEPRINT_VERSION, STATIC_INGREDIENT_CATALOG_VERSION]);

    const response = await request(date);
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ date, status: "pending" });
    const reserved = await jobFor(date);
    expect(reserved).toMatchObject({
      blueprint: expectedReservedBlueprint(blueprint), blueprint_version: DAILY_PUZZLE_BLUEPRINT_VERSION, combination_prompts: null, start_body: null,
    });
    const { text, input } = JSON.parse(requests[openaiBefore].body);
    expect(text.format.name).toBe("daily_food_puzzle_blueprint");
    expect(JSON.parse(input).menuCandidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: "young-chow-fried-rice" }),
      expect.objectContaining({ sourceId: "blt-pizza" }),
    ]));

    await advance(date);
    const prepared = await jobFor(date);
    const expectedTarget = {
      type: "image", model: viggleModelId,
      dynamicParams: { ...DEFAULT_IMAGE_OUTPUT, seed: reserved.generation_seed, randomize_seed: false, enhance: "Off",
        prompt: [blueprint.basePromptEn, blueprint.ingredients[1].dishPromptEn, blueprint.ingredients[3].dishPromptEn,
          blueprint.ingredients[0].dishPromptEn, blueprint.scenePromptEn].join("\n") },
    };
    expect(JSON.parse(prepared.start_body)).toEqual(expectedTarget);
    expect(provider.starts).toHaveLength(startsBefore);
    await advance(date);
    expect(provider.starts.slice(startsBefore)).toEqual([{
      key: prepared.generation_id, body: expectedTarget, serialized: prepared.start_body,
    }]);

    const failedTarget = await submittedJob(date);
    failedTarget.status = "failed";
    await makeDue(date);
    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "leesfield_failed" });
    expect(await puzzleRows(date)).toEqual([]);
    await expect(getTodayPuzzle(testDb.db, "target-failed", midnight)).resolves.toEqual({ status: "unavailable" });
    await expect(runDailyPuzzleCommand(testDb.db, ["retry", date], now)).resolves.toEqual({ date, status: "pending" });
    await advance(date);
    const target = await submittedJob(date);
    target.status = "completed";
    target.result = { images: [{ url: imageUrlFor(target) }] };
    expect(provider.starts[startsBefore + 1]).toMatchObject({ body: expectedTarget, serialized: prepared.start_body });
    expect(provider.starts[startsBefore + 1].key).not.toBe(prepared.generation_id);
    await makeDue(date);
    await expect(advance(date)).resolves.toMatchObject({ status: "draft" });
    const [draft] = await puzzleRows(date);
    expect(draft).toMatchObject({
      blueprint: expectedReservedBlueprint(blueprint), blueprint_version: DAILY_PUZZLE_BLUEPRINT_VERSION, combination_prompt_version: null,
      combination_prompts: null, target_image_url: imageUrlFor(target), generation_model_id: viggleModelId,
      generation_prompt: expectedTarget.dynamicParams.prompt, public_data: reserved.recipe.publicData,
    });
    expect((await jobFor(date)).blueprint).toEqual(expectedReservedBlueprint(blueprint));
    expect(provider.starts).toHaveLength(startsBefore + 2);
    expect(provider.catalogQueries).toHaveLength(catalogBefore + 1);

    await testDb.pool.query("update daily_puzzles set blueprint = $2 where id = $1", [draft.id, {
      ...blueprint, scenePromptEn: "A different overhead shot.",
    }]);
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).rejects.toThrow("draft_unavailable");
    await testDb.pool.query("update daily_puzzles set blueprint = $2 where id = $1", [draft.id, expectedReservedBlueprint(blueprint)]);
    await expect(autoPublishPuzzleAuthoring(testDb.db, date, now)).resolves.toMatchObject({ status: "published" });
    expect(await checkReadinessAt(new Date("2032-06-10T13:00:00Z"))).toEqual([{
      event: "authoring_readiness", date, status: "published", ready: true,
    }]);
    await expect(getTodayPuzzle(testDb.db, "before-midnight", new Date(midnight.getTime() - 1)))
      .resolves.toEqual({ status: "unavailable" });

    const providerFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const { origin } = new URL(input instanceof Request ? input.url : input.toString());
      if (origin !== provider.url) throw new Error("Unexpected provider request during play");
      return providerFetch(input, init);
    });
    const assertPrivate = (response: unknown) => {
      expect(JSON.stringify(response)).not.toMatch(/blueprint|basePromptEn|dishPromptEn|correctKeys|whole_shrimp|option-\d/);
    };
    const today = await getTodayPuzzle(testDb.db, "owner", midnight);
    if (today.status !== "available") throw new Error("Expected the blueprint puzzle at midnight");
    expect(today.puzzle).toMatchObject({ id: draft.id, slots: [], targetImageUrl: imageUrlFor(target) });
    expect(today.puzzle.ingredients).toHaveLength(12);
    assertPrivate(today);
    expect(await getTodayPuzzle(testDb.db, "owner", midnight, true)).toEqual(today);
    const publicIds = new Map(Object.entries(reserved.recipe.ingredientKeys).map(([id, key]) => [key, id]));
    const choose = (keys: string[]) => keys.map((key) => {
      const id = publicIds.get(key)!;
      return { slotId: id, optionId: id };
    });
    const submit = (token: string, selections: CookSelection[], submissionId = randomUUID()) =>
      submitCook(testDb.db, token, { puzzleId: draft.id, submissionId, selections }, midnight);
    const solved = await submit("solved", choose([...blueprint.correctKeys].reverse()));
    expect(solved).toMatchObject({ success: true, imageUrl: imageUrlFor(target), attemptNumber: 1 });
    assertPrivate(solved);
    expect(provider.starts).toHaveLength(startsBefore + 2);

    provider.setCatalogModelId("model-changed-since-authoring");
    const wrong = choose(["zucchini", "carrot", "mussel"]);
    const reverse = [...wrong].reverse();
    const ownerId = randomUUID();
    const peerId = randomUUID();
    const { imageUrl, comboKey } = await storePlayImage(draft.id, [DAILY_PUZZLE_BLUEPRINT_VERSION, "carrot+mussel+zucchini"]);
    const puzzle = await testDb.db.query.dailyPuzzles.findFirst({ where: (table, { eq }) => eq(table.id, draft.id) });
    expect(resolvePuzzleImagePrompt(puzzle!, reverse)).toEqual({
      comboKey,
      prompt: [blueprint.basePromptEn, blueprint.ingredients[2].dishPromptEn, blueprint.ingredients[5].dishPromptEn,
        blueprint.ingredients[6].dishPromptEn, blueprint.scenePromptEn].join("\n"),
    });
    const scored = await Promise.all([submit("owner", wrong, ownerId), submit("peer", reverse, peerId)]);
    for (const result of scored) {
      expect(result).toMatchObject({ imageUrl, attemptNumber: 1, success: false });
      assertPrivate(result);
    }
    await expect(getCookStatus(testDb.db, "owner", draft.id, ownerId)).resolves.toEqual(scored[0]);
    const replay = await getCookStatus(testDb.db, "owner", draft.id, ownerId, true);
    expect(replay.slots.map(({ labelEn }) => labelEn).sort()).toEqual(["carrot", "mussel", "zucchini"]);
    expect(replay).not.toHaveProperty("recipe");
    assertPrivate(replay);
    const restored = await getTodayPuzzle(testDb.db, "owner", midnight, true);
    expect(restored).toMatchObject({ progress: { attemptsUsed: 1, attempts: [replay] } });
    const completed = await getTodayPuzzle(testDb.db, "solved", midnight, true);
    expect(completed).toMatchObject({ progress: { recipe: {
      title: blueprint.dishNameKo, titleEn: "Young Chow Fried Rice",
      slots: expect.arrayContaining([expect.objectContaining({ optionLabelEn: "whole shrimp" })]),
      distractors: expect.arrayContaining([expect.objectContaining({ labelEn: "mussel" })]),
    } } });
    assertPrivate(completed);
    const cacheHit = await submitCook(testDb.db, "cache-hit",
      { puzzleId: draft.id, submissionId: randomUUID(), selections: reverse }, midnight, true);
    expect(cacheHit).toMatchObject({ imageUrl, attemptNumber: 1, slots: replay.slots });
    expect(await submit("owner", reverse, ownerId)).toEqual(scored[0]);

    await expect(submit("cook-failed", choose(["bacon", "corn", "mussel"])))
      .rejects.toMatchObject({ code: "IMAGE_GENERATION_FAILED" });
    await expect(getTodayPuzzle(testDb.db, "cook-failed", midnight)).resolves.toMatchObject({
      progress: { attemptsUsed: 0, attempts: [], remainingAttempts: 3 },
    });
    expect(provider.starts).toHaveLength(startsBefore + 2);
    expect(provider.catalogQueries).toHaveLength(catalogBefore + 1);
    expect(requests).toHaveLength(openaiBefore + 1);
    const { rows } = await testDb.pool.query(
      "select combo_key, use_count from image_cache where puzzle_id = $1", [draft.id],
    );
    expect(rows).toEqual([{ combo_key: comboKey, use_count: 3 }]);
  });

  it("makes one strict request for the date and reuses the complete saved reservation and opaque IDs", async () => {
    const prior = requests.length;
    const providerCounts = [provider.catalogQueries.length, provider.starts.length, provider.polls.length];
    const blueprint = chineseBlueprint(firstDate);
    blueprintResponse = () => completedBlueprint(blueprint);
    let release!: () => void;
    openaiHold = new Promise<void>((resolve) => { release = resolve; });
    const first = reserve(firstDate);
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(prior + 1));
      await expect(reserve(firstDate)).resolves.toEqual({ date: firstDate, status: "pending" });
    } finally {
      release();
      await Promise.allSettled([first]);
    }
    const reserved = await first;
    expect(reserved).toMatchObject({ date: firstDate, status: "reserved", blueprint: expectedReservedBlueprint(blueprint) });
    expect(await reserve(firstDate)).toEqual(reserved);
    const { text, input } = JSON.parse(requests[prior].body);
    expect(text.format).toMatchObject({ name: "daily_food_puzzle_blueprint", strict: true });
    expect(JSON.parse(input).menuCandidates).toMatchObject([{ sourceId: "young-chow-fried-rice" }]);
    expect(await jobFor(firstDate)).toMatchObject({
      blueprint: expectedReservedBlueprint(blueprint), blueprint_version: DAILY_PUZZLE_BLUEPRINT_VERSION,
      recipe_source: { id: "young-chow-fried-rice", sourceUrl: "https://thewoksoflife.com/young-chow-fried-rice/" },
      recipe: { publicData: { ingredientIcons: expect.any(Object) } },
      combination_prompt_version: null, combination_prompts: null, start_body: null,
      ingredient_icon_jobs: null, provider_request_id: null, lease_token: null,
    });
    expect(requests).toHaveLength(prior + 1);
    expect([provider.catalogQueries.length, provider.starts.length, provider.polls.length]).toEqual(providerCounts);
    expect(await puzzleRows(firstDate)).toEqual([]);
    await expect(advance(firstDate)).resolves.toEqual({ date: firstDate, status: "pending" });
    expect(await jobFor(firstDate)).toMatchObject({
      start_body: null, provider_request_id: null, image_project_id: foodleProjectId, image_batch_model_id: dailyModelId,
    });
    expect((await testDb.pool.query("select combo_key from daily_puzzle_combination_images")).rowCount).toBe(220);
    expect((await jobFor(firstDate)).recipe).toEqual(reserved.status === "reserved" && reserved.recipe);
    expect(requests).toHaveLength(prior + 1);
  });

  it.each([
    ["wrong answer count", (payload: ReturnType<typeof blueprintResponsePayload>) => { payload.answerIngredients.pop(); },
      { stage: "schema", code: "too_small", fieldPath: ["answerIngredients"] }],
    ["a duplicate key", (payload: ReturnType<typeof blueprintResponsePayload>) => {
      payload.distractorIngredients[0] = payload.answerIngredients[0];
    }, contentDiagnostic],
    ["an unregistered key", (payload: ReturnType<typeof blueprintResponsePayload>) => {
      payload.answerIngredients[0].canonicalKey = rawMarker;
    }, schemaDiagnostic],
    ["a blank description", (payload: ReturnType<typeof blueprintResponsePayload>) => { payload.scenePromptEn = "  "; },
      { stage: "schema", code: "invalid_format", fieldPath: ["scenePromptEn"] }],
    ["a NUL character", (payload: ReturnType<typeof blueprintResponsePayload>) => { payload.basePromptEn += "\u0000"; },
      { stage: "schema", code: "invalid_format", fieldPath: ["basePromptEn"] }],
    ["an unpaired surrogate", (payload: ReturnType<typeof blueprintResponsePayload>) => {
      payload.answerIngredients[0].dishPromptEn += "\uD800";
    }, { stage: "schema", code: "invalid_format", fieldPath: ["answerIngredients", 0, "dishPromptEn"] }],
  ] as const)("rejects %s before reserving a menu and corrects it with the pinned settings", async (_case, mutate, diagnostic) => {
    const prior = requests.length;
    const blueprint = chineseBlueprint(firstDate);
    const submitted = provider.batchStarts.length;
    const invalid = blueprintResponsePayload(chineseBlueprint(firstDate));
    mutate(invalid);
    blueprintResponse = () => completedRecipe(invalid);
    await expect(reserve(firstDate)).resolves.toEqual({ date: firstDate, status: "pending" });
    const rejected = await jobFor(firstDate);
    expect(rejected).toMatchObject({ blueprint: null, recipe_source: null, recipe: null, start_body: null, lease_token: null });
    expect(rejected.next_check_at.getTime()).toBeGreaterThan(Date.now());
    expect(await batchRows()).toEqual([]);
    expect(provider.batchStarts).toHaveLength(submitted);
    await reserve(firstDate);
    expect(requests).toHaveLength(prior + 1);
    await makeDue(firstDate);
    blueprintResponse = () => completedBlueprint(blueprint);
    await expect(reserve(firstDate)).resolves.toMatchObject({
      date: firstDate, status: "reserved", blueprint: expectedReservedBlueprint(blueprint),
    });
    expect(await jobFor(firstDate)).toMatchObject({
      generation_id: rejected.generation_id, generation_seed: rejected.generation_seed,
      generation_output: rejected.generation_output, openai_model: rejected.openai_model,
    });
    const [initial, correction] = blueprintInputs(prior);
    expect(correction).toEqual({ ...initial, correction: diagnostic });
    expect((await jobFor(firstDate)).blueprint_recovery).toEqual({
      current: null, attempt: 2, excludedMenuIds: [],
      lastFailure: { menuId: menuA, attempt: 1, diagnostic },
    });
  });

  it("keeps the planned menu after one unsuccessful correction and retries that same menu", async () => {
    const date = firstDate;
    const source = catalogMenu("양저우 볶음밥")!;
    const clock = () => now;
    const start = requests.length;
    const submitted = provider.batchStarts.length;
    await commitMenuSelection(testDb.db, date, 0, source, "direct", clock);
    blueprintResponse = () => duplicateKeyResponse(date);
    await runWorkerTick(true);
    await makeDue(date);
    await runWorkerTick(true);

    expect(await jobFor(date)).toMatchObject({ menu_plan_revision: 1, status: "failed", failure: "openai_invalid" });
    const [initial, correction] = blueprintInputs(start);
    expect(initial.menuCandidates.map(({ sourceId }) => sourceId)).toEqual([source.id]);
    expect(correction).toEqual({ ...initial, correction: contentDiagnostic });
    expect((await getDateMenuPlanning(testDb.db, date)).history.map(({ menuId }) => menuId)).toEqual([source.id]);
    await expect(commitMenuSelection(testDb.db, date, 1, catalogMenu("BLT 피자")!, "direct", clock))
      .rejects.toThrow("authoring_started");
    expect(provider.batchStarts).toHaveLength(submitted);

    await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
    blueprintResponse = () => completedBlueprint(chineseBlueprint(date));
    await runWorkerTick(true);
    expect(blueprintInputs(start)[2].menuCandidates.map(({ sourceId }) => sourceId)).toEqual([source.id]);
    expect(await jobFor(date)).toMatchObject({ status: "pending", menu_plan_revision: 1, recipe_source: source });
  });

  it.each(["initial", "correction"] as const)("reserves a legacy planned menu with v2 evidence on %s", async (phase) => {
    const date = firstDate;
    const ingredientEvidence = [
      { canonicalKey: "bacon", dishDetailEn: "crisp browned bacon pieces scattered over the top" },
      { canonicalKey: "lettuce", dishDetailEn: "fresh shredded lettuce spread over the baked pizza" },
      { canonicalKey: "sliced_tomato", dishDetailEn: "ripe red tomato slices baked on the crust" },
      { canonicalKey: "cherry_tomato", dishDetailEn: "a few roasted cherry tomato halves" },
    ];
    const source = { ...catalogMenu(menuB)!, ingredientEvidence };
    await commitMenuSelection(testDb.db, date, 0, source, "direct", () => now);
    expect((await testDb.pool.query("select 1 from daily_puzzle_authoring where puzzle_date = $1", [date])).rowCount).toBe(0);

    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
    const prior = requests.length;
    const pizza = pizzaBlueprint(date, "tomato");
    const blueprint: DailyPuzzleBlueprint = {
      ...pizza,
      ingredientCatalogVersion: STATIC_INGREDIENT_CATALOG_V2_VERSION,
      ingredients: pizza.ingredients.map((ingredient) => ingredient.canonicalKey === "soft_boiled_egg"
        ? { canonicalKey: "cilantro", dishPromptEn: "Fresh cilantro leaves are scattered across the top." }
        : ingredient),
    };
    if (phase === "correction") {
      const retiredAnswer = blueprintResponsePayload(blueprint);
      retiredAnswer.answerIngredients[2] = { canonicalKey: "sliced_tomato", dishPromptEn: "Thin pieces of tomato." };
      blueprintResponse = () => completedRecipe(retiredAnswer);
      await expect(reserve(date)).resolves.toEqual({ date, status: "pending" });
      expect(await jobFor(date)).toMatchObject({
        ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_V2_VERSION, menu_plan_revision: 1, blueprint: null,
      });
      await makeDue(date);
      vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_VERSION);
    }

    blueprintResponse = () => completedBlueprint(blueprint);
    await expect(reserve(date)).resolves.toMatchObject({
      status: "reserved", blueprint: expectedReservedBlueprint(blueprint), source,
    });
    const [initial, correction] = blueprintInputs(prior);
    expect(initial.menuCandidates).toEqual([{
      sourceId: source.id, dishNameKo: source.menuName, sourceUrl: source.sourceUrl, baseDetailsEn: source.baseDetailsEn,
      ingredientEvidence: [...ingredientEvidence.slice(0, 2), { ...ingredientEvidence[2], canonicalKey: "tomato" }],
    }]);
    expect(initial.ingredientCatalog).toContainEqual({ id: 126, canonicalKey: "tomato", label: "토마토", nameEn: "tomato" });
    const allowedKeys = initial.ingredientCatalog.map(({ canonicalKey }) => canonicalKey);
    expect(allowedKeys).not.toContain("sliced_tomato");
    expect(allowedKeys).not.toContain("cherry_tomato");
    const bodies = requests.slice(prior).map(({ body }) => JSON.parse(body));
    for (const body of bodies) {
      expect(body.store).toBe(false);
      expect(body.text.format.schema.properties.answerIngredients.items.properties.canonicalKey.enum).toEqual(allowedKeys);
    }
    if (phase === "correction") {
      expect(correction).toEqual({ ...initial, correction: { ...schemaDiagnostic, fieldPath: ["answerIngredients", 2, "canonicalKey"] } });
    } else {
      expect(correction).toBeUndefined();
    }
    expect(await jobFor(date)).toMatchObject({
      ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_V2_VERSION, menu_plan_revision: 1, recipe_source: source,
    });
  });

  it("records safe diagnostics and switches A → A correction → B → B correction before preparing images", async () => {
    const prior = requests.length;
    const starts = provider.batchStarts.length;
    const catalogQueries = provider.catalogQueries.length;
    const log = recoveryLog();
    const date = firstDate;
    try {
      await seedRecoveryJob(date);
      vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
      blueprintResponse = () => duplicateKeyResponse(date);
      const response = await request(date);
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ date, status: "pending" });
      const firstFailure = { menuId: menuA, attempt: 1, diagnostic: contentDiagnostic };
      expect(await jobFor(date)).toMatchObject({
        blueprint: null, recipe: null, recipe_source: null, blueprint_saved_at: null, lease_token: null,
        blueprint_recovery: {
          current: { menuId: menuA, phase: "correction" }, attempt: 2, excludedMenuIds: [], lastFailure: firstFailure,
        },
      });

      await makeDue(date);
      blueprintResponse = () => unknownKeyResponse(date);
      await runWorkerTick();
      const lastFailure = { menuId: menuA, attempt: 2, diagnostic: schemaDiagnostic };
      expect(await jobFor(date)).toMatchObject({
        blueprint: null, lease_token: null,
        blueprint_recovery: { current: null, attempt: 2, excludedMenuIds: [menuA], lastFailure },
      });
      expect(newRecoveryLogs(log)).toEqual([firstFailure, lastFailure].map(({ diagnostic, ...failure }) => ({
        event: "authoring_blueprint_validation_failed", timestamp: expect.any(String), date, ...failure, ...diagnostic,
      })));
      for (const value of [openaiKey, secret, fakeApiKey, rawMarker, providerPromptMarker, answerMarker]) {
        expect(JSON.stringify(log.mock.calls)).not.toContain(value);
      }

      await makeDue(date);
      const malformed = { status: "completed", output: [] };
      blueprintResponse = () => malformed;
      await advance(date);
      const decodeDiagnostic = { stage: "decode", code: "missing_output_text" };
      expect(await jobFor(date)).toMatchObject({
        blueprint: null, blueprint_recovery: {
          current: { menuId: menuB, phase: "correction" }, attempt: 4, excludedMenuIds: [menuA],
          lastFailure: { menuId: menuB, attempt: 3, diagnostic: decodeDiagnostic },
        },
      });
      expect(await batchRows(date)).toEqual([]);
      expect(provider.batchStarts).toHaveLength(starts);
      expect(provider.catalogQueries).toHaveLength(catalogQueries);

      await makeDue(date);
      const blueprint = pizzaBlueprint(date);
      blueprintResponse = () => completedBlueprint(blueprint);
      await advance(date);
      const inputs = blueprintInputs(prior);
      for (const { ingredientCatalog } of inputs) {
        expect(ingredientCatalog).toHaveLength(120);
        expect(ingredientCatalog).toContainEqual(expect.objectContaining({ canonicalKey: "beef_steak" }));
        expect(ingredientCatalog).not.toContainEqual(expect.objectContaining({ canonicalKey: "beef" }));
      }
      expect(inputs.map(({ menuCandidates, correction }) => ({
        menus: menuCandidates.map(({ sourceId }) => sourceId), correction,
      }))).toEqual([
        { menus: [menuA], correction: undefined },
        { menus: [menuA], correction: contentDiagnostic },
        { menus: [menuB], correction: undefined },
        { menus: [menuB], correction: decodeDiagnostic },
      ]);
      expect(await jobFor(date)).toMatchObject({
        blueprint: expectedReservedBlueprint(blueprint), blueprint_saved_at: expect.any(Date), recipe_source: { id: menuB },
        blueprint_recovery: { current: null, attempt: 4, excludedMenuIds: [menuA] },
        image_batch_submit_body: null,
      });
      expect(await batchRows(date)).toEqual([]);
      expect(provider.batchStarts).toHaveLength(starts);

      await advance(date);
      expect(await batchRows(date)).toHaveLength(220);
      expect(provider.batchStarts).toHaveLength(starts);
      await advance(date);
      expect(provider.batchStarts).toHaveLength(starts + 1);
    } finally {
      log.mockRestore();
    }
  });

  it("keeps the CLI-rejected v1 draft and its next reservation on v1 after activation", async () => {
    const date = firstDate;
    const draft = await preparedReviewDate(date, false);
    const old = await jobFor(date);
    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
    await expect(runDailyPuzzleCommand(testDb.db, ["reject", date, "--reason", "교체용 검수"], now))
      .resolves.toEqual({ date, status: "pending" });
    expect(await puzzleRows(date)).toEqual([]);
    expect(await jobFor(date)).toMatchObject({
      status: "pending", ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION,
      rejected_drafts: [{
        puzzleId: draft.id, ingredientCatalogVersion: STATIC_INGREDIENT_CATALOG_VERSION, blueprint: old.blueprint,
        startBody: old.start_body, providerRequestId: old.provider_request_id,
      }],
    });
    const prior = requests.length;
    blueprintResponse = () => completedBlueprint(pizzaBlueprint(date));
    await expect(reserveDailyPuzzleBlueprint(testDb.db, { date, previewCategory: "western" }, now, openai))
      .resolves.toMatchObject({ status: "reserved" });
    expect(blueprintInputs(prior)[0].ingredientCatalog).toContainEqual(expect.objectContaining({ canonicalKey: "beef_steak" }));
    expect(await jobFor(date)).toMatchObject({ ingredient_catalog_version: STATIC_INGREDIENT_CATALOG_VERSION });
  });

  it("rejects unsupported active and stored catalog versions before making supplier requests", async () => {
    const prior = requests.length;
    const starts = provider.batchStarts.length;
    await seedRecoveryJob(firstDate);
    await testDb.pool.query("update daily_puzzle_authoring set ingredient_catalog_version = 'static-ingredients-v3'");
    await expect(advance(firstDate)).resolves.toMatchObject({ status: "failed", reason: "ingredient_icons_invalid" });
    expect(await puzzleRows(firstDate)).toEqual([]);
    expect(await batchRows(firstDate)).toEqual([]);
    vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", "");
    await expect(reserve(secondDate)).rejects.toThrow("Invalid FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION");
    expect((await testDb.pool.query("select 1 from daily_puzzle_authoring where puzzle_date = $1", [secondDate])).rowCount).toBe(0);
    expect(requests).toHaveLength(prior);
    expect(provider.batchStarts).toHaveLength(starts);
  });

  it.each([408, 429, 503, "timeout"] as const)("resumes the pending correction after OpenAI %s", async (failure) => {
    const date = firstDate;
    const prior = requests.length;
    const starts = provider.batchStarts.length;
    const log = recoveryLog();
    const resumed = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      await seedRecoveryJob(date);
      blueprintResponse = () => duplicateKeyResponse(date);
      await advance(date);
      const before = await jobFor(date);
      await makeDue(date);
      let timedOutBody: RequestInit["body"];
      if (failure === "timeout") {
        const timedOutClient = new OpenAIRecipeClient((_url, init) => {
          timedOutBody = init?.body;
          const signal = AbortSignal.timeout(5);
          return new Promise<Response>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          });
        });
        await advancePuzzleAuthoring(testDb.db, date, now, timedOutClient);
      } else {
        openaiStatus = failure;
        await advance(date);
      }
      expect(await jobFor(date)).toMatchObject({
        status: "pending", blueprint_recovery: before.blueprint_recovery, blueprint: null, lease_token: null,
      });
      expect((await jobFor(date)).next_check_at.getTime()).toBeGreaterThan(Date.now());
      await advance(date, resumed.db);
      expect(requests).toHaveLength(prior + (failure === "timeout" ? 1 : 2));
      expect(log).toHaveBeenCalledTimes(1);

      await makeDue(date);
      openaiStatus = 200;
      const blueprint = chineseBlueprint(date);
      blueprintResponse = () => completedBlueprint(blueprint);
      await advance(date, resumed.db);
      const [first, retry] = requests.slice(prior);
      const resumedCorrection = requests.at(-1)!;
      expect(JSON.parse(JSON.parse(first.body).input).menuCandidates).toMatchObject([{ sourceId: menuA }]);
      expect(failure === "timeout" ? timedOutBody : retry.body).toBe(resumedCorrection.body);
      expect(blueprintInputs(prior).at(-1)?.correction).toEqual(contentDiagnostic);
      expect(await jobFor(date)).toMatchObject({
        blueprint: expectedReservedBlueprint(blueprint), blueprint_recovery: { ...before.blueprint_recovery, current: null },
      });
      expect(await batchRows(date)).toEqual([]);
      expect(provider.batchStarts).toHaveLength(starts);
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
      await resumed.pool.end();
    }
  });

  it("keeps the logical correction and fences the old response and log during lease takeover", async () => {
    const date = firstDate;
    const prior = requests.length;
    const starts = provider.batchStarts.length;
    const log = recoveryLog();
    const restarted = createDatabase(isolatedDatabaseUrl(databaseName));
    try {
      await seedRecoveryJob(date);
      blueprintResponse = () => duplicateKeyResponse(date);
      await advance(date);
      await makeDue(date);
      let release!: () => void;
      openaiHold = new Promise<void>((resolve) => { release = resolve; });
      const stale = advance(date);
      try {
        await vi.waitFor(() => expect(requests).toHaveLength(prior + 2));
        await expect(advance(date, restarted.db)).resolves.toEqual({ date, status: "pending" });
        expect(requests).toHaveLength(prior + 2);
        expect((await jobFor(date)).blueprint_recovery).toMatchObject({
          current: { menuId: menuA, phase: "correction" }, attempt: 2,
        });

        await makeDue(date, true);
        openaiHold = undefined;
        blueprintResponse = () => unknownKeyResponse(date);
        await advance(date, restarted.db);
      } finally {
        release();
        await stale;
      }
      const state = {
        current: null, attempt: 2, excludedMenuIds: [menuA],
        lastFailure: { menuId: menuA, attempt: 2, diagnostic: schemaDiagnostic },
      };
      expect(await jobFor(date)).toMatchObject({ blueprint: null, lease_token: null, blueprint_recovery: state });
      expect(requests.slice(prior)).toHaveLength(3);
      expect(requests[prior + 1].body).toBe(requests[prior + 2].body);
      expect(newRecoveryLogs(log)).toEqual([
        expect.objectContaining({ menuId: menuA, attempt: 1, ...contentDiagnostic }),
        expect.objectContaining({ menuId: menuA, attempt: 2, ...schemaDiagnostic }),
      ]);
      expect(await batchRows(date)).toEqual([]);
      expect(provider.batchStarts).toHaveLength(starts);
    } finally {
      log.mockRestore();
      await restarted.pool.end();
    }
  });

  it.each(["menu_unavailable", "deadline"])("preserves the last diagnostic on %s", async (reason) => {
    const date = firstDate;
    const prior = requests.length;
    const starts = provider.batchStarts.length;
    blueprintResponse = () => duplicateKeyResponse(date);
    await reserve(date);
    await makeDue(date);
    await reserve(date);
    const exhausted = (await jobFor(date)).blueprint_recovery;
    expect(exhausted).toEqual({
      current: null, attempt: 2, excludedMenuIds: [menuA],
      lastFailure: { menuId: menuA, attempt: 2, diagnostic: contentDiagnostic },
    });
    await makeDue(date);
    if (reason === "deadline") {
      await testDb.pool.query("update daily_puzzle_authoring set deadline_at = now() where puzzle_date = $1", [date]);
    }
    await expect(reserve(date)).resolves.toEqual({ date, status: "failed", reason });
    expect(await jobFor(date)).toMatchObject({ failure: reason, blueprint: null, blueprint_recovery: exhausted });
    expect(requests).toHaveLength(prior + 2);
    expect(await batchRows(date)).toEqual([]);
    expect(provider.batchStarts).toHaveLength(starts);

    if (reason === "deadline") {
      await runDailyPuzzleCommand(testDb.db, ["retry", date], now);
      expect((await jobFor(date)).blueprint_recovery).toEqual({ ...exhausted, excludedMenuIds: [] });
      blueprintResponse = () => completedBlueprint(chineseBlueprint(date));
      await expect(reserve(date)).resolves.toMatchObject({ date, status: "reserved" });
      expect(blueprintInputs(prior)[2]).not.toHaveProperty("correction");
      expect((await jobFor(date)).blueprint_recovery).toMatchObject({ attempt: 3, lastFailure: exhausted.lastFailure });
    }
  });

  it.each([
    { label: "a current diagnostic", diagnostic: contentDiagnostic, forwarded: true },
    { label: "an obsolete prose diagnostic", diagnostic: {
      stage: "content", code: "food_in_scene", fieldPath: ["scenePromptEn"],
    }, forwarded: false },
    { label: "an old ingredients index", diagnostic: {
      stage: "content", code: "duplicate_ingredient", fieldPath: ["ingredients", 3, "canonicalKey"],
    }, forwarded: false },
  ])("resumes the pinned correction with $label only after an operator reopens a deadline failure", async ({
    diagnostic, forwarded,
  }) => {
    const date = firstDate;
    const prior = requests.length;
    const starts = provider.batchStarts.length;
    const source = catalogMenu(menuA)!;
    const pendingCorrection = {
      current: { menuId: menuA, phase: "correction" }, attempt: 2, excludedMenuIds: [],
      lastFailure: { menuId: menuA, attempt: 1, diagnostic },
    };
    await commitMenuSelection(testDb.db, date, 0, source, "direct", () => now);
    await seedRecoveryJob(date);
    await testDb.pool.query(`
      update daily_puzzle_authoring
      set menu_plan_revision = 1, blueprint_recovery = $2, deadline_at = now()
      where puzzle_date = $1
    `, [date, pendingCorrection]);
    const blueprint = { ...chineseBlueprint(date), scenePromptEn: "Soft window light against a rice-paper backdrop." };
    blueprintResponse = () => completedBlueprint(blueprint);

    await expect(advance(date)).resolves.toEqual({ date, status: "failed", reason: "deadline" });
    const failed = await jobFor(date);
    expect(failed).toMatchObject({ status: "failed", blueprint: null, blueprint_recovery: pendingCorrection });
    await runWorkerTick(true);
    expect(await jobFor(date)).toEqual(failed);
    expect(requests).toHaveLength(prior);

    await expect(runDailyPuzzleCommand(testDb.db, ["retry", date], now)).resolves.toEqual({ date, status: "pending" });
    expect((await jobFor(date)).blueprint_recovery).toEqual(pendingCorrection);
    await runWorkerTick(true);

    const inputs = blueprintInputs(prior);
    expect(inputs).toHaveLength(1);
    expect(inputs[0].menuCandidates.map(({ sourceId }) => sourceId)).toEqual([source.id]);
    if (forwarded) expect(inputs[0].correction).toEqual(diagnostic);
    else expect(inputs[0]).not.toHaveProperty("correction");
    expect(await jobFor(date)).toMatchObject({
      status: "pending", failure: null, menu_plan_revision: 1, recipe_source: source,
      blueprint: expectedReservedBlueprint(blueprint), generation_id: failed.generation_id,
    });
    expect((await jobFor(date)).blueprint_recovery).toEqual({ ...pendingCorrection, current: null });
    expect(provider.batchStarts).toHaveLength(starts);
  });

  it("selects another menu when a neighboring date reserves the pending correction menu", async () => {
    const prior = requests.length;
    await seedRecoveryJob();
    blueprintResponse = () => duplicateKeyResponse(firstDate);
    await advance(firstDate);
    blueprintResponse = (date) => completedBlueprint(chineseBlueprint(date));
    await expect(reserve(secondDate)).resolves.toMatchObject({ status: "reserved" });
    await makeDue(firstDate);
    blueprintResponse = () => completedBlueprint(pizzaBlueprint(firstDate));
    await advance(firstDate);

    expect(blueprintInputs(prior).map(({ menuCandidates, correction }) => ({
      menus: menuCandidates.map(({ sourceId }) => sourceId), correction,
    }))).toEqual([
      { menus: [menuA], correction: undefined },
      { menus: [menuA], correction: undefined },
      { menus: [menuB], correction: undefined },
    ]);
    expect(await jobFor(firstDate)).toMatchObject({
      recipe_source: { id: menuB },
      blueprint_recovery: {
        current: null, attempt: 3, excludedMenuIds: [],
        lastFailure: { menuId: menuA, attempt: 1, diagnostic: contentDiagnostic },
      },
    });
  });

  it("fences an expired lease when an older response arrives after a replacement has committed", async () => {
    const prior = requests.length;
    const old = chineseBlueprint(firstDate);
    const replacement = { ...old, scenePromptEn: "An overhead shot in soft light, on a ceramic plate." };
    let release!: () => void;
    openaiHold = new Promise<void>((resolve) => { release = resolve; });
    blueprintResponse = () => completedBlueprint(old);
    const stale = reserve(firstDate);
    let winner;
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(prior + 1));
      await makeDue(firstDate, true);
      openaiHold = undefined;
      blueprintResponse = () => completedBlueprint(replacement);
      winner = await reserve(firstDate);
      expect(winner).toMatchObject({ status: "reserved", blueprint: expectedReservedBlueprint(replacement) });
    } finally {
      release();
      await Promise.allSettled([stale]);
    }
    expect(await stale).toEqual(winner);
    expect(await jobFor(firstDate)).toMatchObject({ blueprint: expectedReservedBlueprint(replacement), lease_token: null });
    expect(requests).toHaveLength(prior + 2);
  });

  it("atomically rechecks availability when neighboring dates select the same menu concurrently", async () => {
    const prior = requests.length;
    blueprintResponse = (date) => completedBlueprint(chineseBlueprint(date));
    let release!: () => void;
    openaiHold = new Promise<void>((resolve) => { release = resolve; });
    const contenders = [reserve(firstDate), reserve(secondDate)];
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(prior + 2));
    } finally {
      release();
      await Promise.allSettled(contenders);
    }
    const results = await Promise.all(contenders);
    expect(results.map(({ status }) => status).sort()).toEqual(["failed", "reserved"]);
    const won = results.find(({ status }) => status === "reserved")!;
    const lost = results.find(({ status }) => status === "failed")!;
    expect(await jobFor(won.date)).toMatchObject({ blueprint: expectedReservedBlueprint(chineseBlueprint(won.date)), lease_token: null });
    expect(await jobFor(lost.date)).toMatchObject({
      failure: "menu_unavailable", blueprint: null, recipe_source: null, recipe: null, lease_token: null,
    });
    expect(await reserve(lost.date)).toEqual(lost);
    expect(requests).toHaveLength(prior + 2);
  });

  it("rechecks English names against a differently identified legacy job reserved during the model call", async () => {
    const prior = requests.length;
    const koreanName = "양저우식 볶음밥";
    const legacy = { ...authoredSource, id: "different-legacy-source-id", menuName: koreanName, menuNameEn: "Young Chow Fried Rice" };
    sourceCatalog[0] = legacy;
    openaiResponse = completedRecipe({ ...authoredPayload, menuName: koreanName });
    blueprintResponse = () => completedBlueprint(chineseBlueprint(firstDate));
    await reserveLegacyJob(secondDate);
    let release!: () => void;
    openaiHold = new Promise<void>((resolve) => { release = resolve; });
    const blueprintJob = reserve(firstDate);
    let legacyJob: ReturnType<typeof advance> | undefined;
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(prior + 1));
      legacyJob = advance(secondDate);
      await vi.waitFor(() => expect(requests).toHaveLength(prior + 2));
      expect(await jobFor(secondDate)).toMatchObject({ recipe_source: legacy, blueprint_version: null });
    } finally {
      release();
      await Promise.allSettled(legacyJob ? [blueprintJob, legacyJob] : [blueprintJob]);
    }
    await expect(blueprintJob).resolves.toEqual({ date: firstDate, status: "failed", reason: "menu_unavailable" });
    expect(await jobFor(firstDate)).toMatchObject({ blueprint: null, recipe_source: null });
  });

  it.each([["2024-02-29", "2024-03-31"], ["2024-03-31", "2024-02-29"]])(
    "filters the clamped month for a published English name on %s before calling the provider for %s",
    async (publishedDate, date) => {
      const prior = requests.length;
      await seedDailyPuzzle(testDb.db, publishedDate);
      const englishName = "Ｙｏｕｎｇ－Ｃｈｏｗ Fried Rice";
      await testDb.pool.query(`
        update daily_puzzles set menu_name_en = $2 where puzzle_date = $1
      `, [publishedDate, englishName]);
      await expect(reserveDailyPuzzleBlueprint(testDb.db, { date, previewCategory: "chinese" },
        new Date("2024-01-01T00:00:00Z"), openai))
        .resolves.toEqual({ date, status: "failed", reason: "menu_unavailable" });
      expect(requests).toHaveLength(prior);
    },
  );
});
