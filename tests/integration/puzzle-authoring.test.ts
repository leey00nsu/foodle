import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { runDailyPuzzleCommand } from "../../scripts/daily-puzzle";
import { migrateDatabase } from "../../scripts/migrate";
import { seedDailyPuzzle } from "../../scripts/seed-data";
import type { CookSelection, PuzzlePublicData, RecipeAnswer } from "@/entities/puzzle";
import { advancePuzzleAuthoring, handlePuzzleAuthoringRequest } from "@/server/authoring";
import { lockMenuReservations } from "@/server/authoring/menu-reservation";
import { OpenAIRecipeClient } from "@/server/authoring/openai-recipe";
import { parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import type { GroundedRecipeSource } from "@/server/authoring/recipe-sources";
import { createDatabase } from "@/server/db/client";
import { baseImagePrompt } from "@/server/generation/food-tag-prompt";
import { DEFAULT_IMAGE_OUTPUT, DEFAULT_LEESFIELD_MODEL } from "@/server/generation/image-profile";
import { handleCookRequest, handleCookStatus } from "@/server/play/cook-http";
import { getCookStatus, getTodayPuzzle, submitCook } from "@/server/play/game-service";
import { handleTodayPuzzleRequest } from "@/server/play/today-http";
import {
  authoredAnswerPrompt,
  authoredPayload,
  authoredSource,
  completedRecipe,
  threeSlotPayload,
  threeSlotSource,
} from "../fixtures/authored-puzzle";
import { viggleModelId } from "../fixtures/viggle-schema";
import { fakeApiKey, fakeAssetHost, imageUrlFor, startFakeLeesfield } from "./fake-leesfield";
import { applyLegacyMigrations } from "./migration-fixture";

const { sourceCatalog } = vi.hoisted(() => ({ sourceCatalog: [] as GroundedRecipeSource[] }));
vi.mock("@/server/authoring/recipe-sources", () => ({ groundedRecipeSources: sourceCatalog }));

const secret = "authoring-integration-only";
const openaiKey = "openai-integration-only";
const now = new Date("2032-06-10T03:00:00.000Z");
const basePromptEn = baseImagePrompt("white ceramic bowl");
const contextualSource = { ...authoredSource, basePromptEn };
const alternateSelections = parseAuthoredRecipe(authoredPayload)!.answerRecipe.slots.map(({ slotId, optionId }) => ({
  slotId,
  optionId: slotId === "slot-4" ? "option-4" : optionId,
}));
const orderedChoiceIds = alternateSelections.map(({ slotId, optionId }) => [slotId, optionId]);
const alternateSource: GroundedRecipeSource = {
  ...authoredSource,
  id: "grounded-rice-bowl-source",
  menuName: "매콤 닭덮밥",
  aliases: ["닭고기 덮밥"],
  sourceUrl: "https://recipes.example.test/chicken-rice-bowl",
};
const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const databaseName = `foodle_authoring_${randomUUID().replaceAll("-", "")}`;
const requests: { method?: string; path?: string; auth?: string; body: string }[] = [];
let openaiResponse: unknown;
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
  requests.push({
    method: request.method,
    path: request.url,
    auth: request.headers.authorization,
    body: Buffer.concat(chunks).toString(),
  });
  await openaiHold;
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(openaiResponse));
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

beforeEach(async () => {
  await testDb.pool.query("truncate daily_puzzle_authoring, daily_puzzles, generation_limit_buckets cascade");
  sourceCatalog.splice(0, sourceCatalog.length, authoredSource);
  provider.setCatalogModelId(viggleModelId);
  vi.stubEnv("FOODLE_AUTHORING_SECRET", secret);
  vi.stubEnv("OPENAI_API_KEY", openaiKey);
  vi.stubEnv("OPENAI_MODEL", "");
  vi.stubEnv("LEESFIELD_API_KEY", fakeApiKey);
  vi.stubEnv("LEESFIELD_BASE_URL", provider.url);
  vi.stubEnv("LEESFIELD_ASSET_HOST", fakeAssetHost);
  vi.stubEnv("LEESFIELD_MODEL", DEFAULT_LEESFIELD_MODEL);
  openaiResponse = completedRecipe();
});

afterEach(() => {
  openaiHold = undefined;
  vi.unstubAllEnvs();
});

function request(date?: string, authorization: string | null = `Bearer ${secret}`) {
  return handlePuzzleAuthoringRequest(new Request("http://foodle.test/api/internal/daily-puzzle", {
    method: "POST",
    headers: authorization ? { Authorization: authorization } : undefined,
    body: date ? JSON.stringify({ date }) : undefined,
  }), testDb.db, now, openai);
}

function advance(date: string) {
  return advancePuzzleAuthoring(testDb.db, date, now, openai);
}

async function jobFor(date: string) {
  const { rows } = await testDb.pool.query("select * from daily_puzzle_authoring where puzzle_date = $1", [date]);
  expect(rows).toHaveLength(1);
  return rows[0];
}

async function makeDue(date: string, expireLease = false) {
  await testDb.pool.query(`update daily_puzzle_authoring set next_check_at = now() - interval '1 second'
    ${expireLease ? ", lease_until = now() - interval '1 second'" : ""} where puzzle_date = $1`, [date]);
}

async function puzzleRows(date: string) {
  return (await testDb.pool.query("select * from daily_puzzles where puzzle_date = $1", [date])).rows;
}

async function prepare(date: string) {
  await advance(date);
  await advance(date);
}

async function submittedJob(date: string) {
  const row = await jobFor(date);
  const job = provider.jobs.get(row.generation_id);
  if (!job) throw new Error("Missing fake Leesfield job");
  return job;
}

describe("daily puzzle authoring with local providers and PostgreSQL", () => {
  it("authenticates, races one date, persists provider inputs, and exposes a reviewed draft at KST midnight", async () => {
    const date = "2032-06-11";
    sourceCatalog[0] = contextualSource;
    const prior = requests.length;
    const startCount = provider.starts.length;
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
    expect(provider.catalogQueries).toEqual([`?type=image&q=${DEFAULT_LEESFIELD_MODEL}`]);
    expect(provider.schemaCalls).toHaveLength(1);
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
    const pending = await submitCook(testDb.db, "session", cook, boundary);
    expect(pending).toEqual({ status: "pending", puzzleId: draft.id, submissionId });
    provider.nextStart("retry");
    await expect(getCookStatus(testDb.db, "session", draft.id, submissionId)).resolves.toEqual(pending);
    const expectedComboKey = createHash("sha256")
      .update(JSON.stringify(["food-tags-v2", orderedChoiceIds, basePromptEn])).digest("hex");
    const { rows: [cached] } = await testDb.pool.query(
      "select combo_key, generation_id, start_body from image_cache where puzzle_id = $1", [draft.id],
    );
    expect(cached.combo_key).toBe(expectedComboKey);
    const expectedPlayBody = {
      ...targetBody,
      dynamicParams: {
        ...targetBody.dynamicParams,
        prompt: `${authoredAnswerPrompt.replace("red gochujang sauce", "dark soy sauce")}, ${basePromptEn}`,
      },
    };
    expect(provider.starts.at(-1)).toEqual({
      key: cached.generation_id, serialized: cached.start_body, body: expectedPlayBody,
    });
    await testDb.pool.query("update image_cache set next_check_at = now() - interval '1 second' where puzzle_id = $1", [draft.id]);
    await expect(getCookStatus(testDb.db, "session", draft.id, submissionId)).resolves.toEqual(pending);
    expect(provider.starts.at(-1)).toEqual(provider.starts.at(-2));
    expect(provider.catalogQueries).toEqual([`?type=image&q=${DEFAULT_LEESFIELD_MODEL}`]);
    const pinnedSchemaPath = `/api/external/models/${viggleModelId}/schema`;
    expect(provider.schemaCalls).toEqual([pinnedSchemaPath, pinnedSchemaPath]);
    const playJob = provider.jobs.get(cached.generation_id)!;
    const playImageUrl = imageUrlFor(playJob);
    playJob.status = "completed";
    playJob.result = { images: [{ url: playImageUrl }] };
    await testDb.pool.query("update image_cache set next_check_at = now() - interval '1 second' where puzzle_id = $1", [draft.id]);
    const scored = await getCookStatus(testDb.db, "session", draft.id, submissionId);
    expect(scored).toMatchObject({ imageUrl: playImageUrl, success: false, attemptNumber: 1 });
    expect(JSON.stringify(scored)).not.toContain(basePromptEn);
    expect(JSON.stringify(scored)).not.toContain(viggleModelId);
    await expect(submitCook(testDb.db, "another-session", {
      ...cook, submissionId: randomUUID(),
    }, boundary)).resolves.toMatchObject({ imageUrl: playImageUrl, attemptNumber: 1 });
    expect(provider.starts).toHaveLength(startCount + 3);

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
    const shot = await submit([...wrong].reverse(), submissionId);
    expect(shot.status).toBe(202);
    expect((await status(submissionId)).status).toBe(202);
    expect(provider.starts).toHaveLength(startCount + 2);
    expect(provider.catalogQueries).toHaveLength(catalogCount + 1);
    const target = JSON.parse(provider.starts[startCount].serialized);
    const play = JSON.parse(provider.starts[startCount + 1].serialized);
    const { dynamicParams: { prompt: targetPrompt, ...targetParams }, ...targetShape } = target;
    const { dynamicParams: { prompt: playPrompt, ...playParams }, ...playShape } = play;
    expect(playShape).toEqual(targetShape);
    expect(playShape.model).toBe(viggleModelId);
    expect(playParams).toEqual(targetParams);
    expect(targetParams).toMatchObject({ ...DEFAULT_IMAGE_OUTPUT, seed: draft.generation_seed });
    expect(targetPrompt).toBe(`${authoredAnswerPrompt}, ${scene}`);
    expect(playPrompt.split(", ")).toEqual([
      recipe.optionPrompts[wrong[0].slotId][wrong[0].optionId],
      ...targetPrompt.split(", ").slice(1),
    ]);

    const cache = await testDb.pool.query("select * from image_cache where puzzle_id = $1", [draft.id]);
    expect(cache.rows).toHaveLength(1);
    expect(cache.rows[0].combo_key).toBe(createHash("sha256").update(JSON.stringify([
      "food-tags-v3", wrong.map(({ slotId, optionId }) => [slotId, optionId]), scene, fixedFoodTagsEn,
    ])).digest("hex"));
    const playJob = provider.jobs.get(cache.rows[0].generation_id)!;
    const imageUrl = imageUrlFor(playJob);
    playJob.status = "completed";
    playJob.result = { images: [{ url: imageUrl }] };
    await testDb.pool.query("update image_cache set next_check_at = now() - interval '1 second' where puzzle_id = $1", [draft.id]);
    const first = await status(submissionId);
    expect(first.status).toBe(200);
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
    expect(provider.starts).toHaveLength(startCount + 2);
    expect((await testDb.pool.query("select use_count from image_cache where puzzle_id = $1", [draft.id])).rows)
      .toEqual([{ use_count: 3 }]);
  });

  it("authors a flat pool, cooks any three ingredients, and enforces cumulative history under the session lock", async () => {
    const date = "2032-06-11";
    const playTime = new Date("2032-06-11T02:00:00Z");
    const startCount = provider.starts.length;
    sourceCatalog[0] = { ...threeSlotSource, mode: "ingredient-pool" };
    openaiResponse = completedRecipe(threeSlotPayload);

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
      progress: { attemptsUsed: 0, remainingAttempts: 3, completed: false, success: false, stars: null, attempts: [] },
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

    const finish = async (submissionId: string, outcome: "completed" | "failed" = "completed") => {
      expect((await status(submissionId)).status).toBe(202);
      const { rows: [{ generation_id }] } = await testDb.pool.query(`
        select generation_id from pending_cooks where client_submission_id = $1
      `, [submissionId]);
      const job = provider.jobs.get(generation_id)!;
      job.status = outcome;
      job.result = { images: [{ url: imageUrlFor(job) }] };
      await testDb.pool.query(
        "update image_cache set next_check_at = now() - interval '1 second' where generation_id = $1",
        [generation_id],
      );
      return status(submissionId);
    };
    const conflict = async (response: Response, code: string) => {
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    };

    const firstId = randomUUID();
    const pending = await submit([...first].reverse(), firstId);
    expect(pending.status).toBe(202);
    expect((await submit(first, firstId)).status).toBe(202);
    await conflict(await submit(second, firstId), "SUBMISSION_CONFLICT");
    expect((await progress()).pending).toMatchObject({ submissionId: firstId });
    const firstResponse = await finish(firstId);
    expect(firstResponse.status).toBe(200);
    const firstResult = await firstResponse.json();
    expect(firstResult).toMatchObject({ attemptNumber: 1, remainingAttempts: 2, success: false });
    expect(firstResult.slots).toEqual(ingredients
      .filter(({ id }) => first.some(({ optionId }) => id === optionId))
      .map(({ id }) => ({ slotId: id, optionId: id, correct: id === correct[0].optionId })));

    const target = JSON.parse(provider.starts[startCount].serialized);
    const sameRoleTags = firstRole.options
      .filter((option) => option.id === answer.slots[0].optionId || firstOptions.includes(option))
      .map(({ id }) => draft.option_prompts[firstRole.id][id]);
    expect(JSON.parse(provider.starts[startCount + 1].serialized)).toEqual({
      ...target,
      dynamicParams: {
        ...target.dynamicParams,
        prompt: [...sameRoleTags, ...draft.fixed_food_tags_en, draft.base_prompt_en].join(", "),
      },
    });
    const cached = await submit(first, randomUUID(), "foodle_session=pool-cache");
    expect(cached.status).toBe(200);
    await expect(cached.json()).resolves.toMatchObject({ imageUrl: firstResult.imageUrl });
    expect(provider.starts).toHaveLength(startCount + 2);

    await invalid([correct[1], correct[2], second[2]], true);
    await invalid([correct[0], correct[1], first[1]], true);
    const failedId = randomUUID();
    expect((await submit(second, failedId)).status).toBe(202);
    expect((await finish(failedId, "failed")).status).toBe(502);
    expect((await submit([...second].reverse(), failedId)).status).toBe(502);
    await conflict(await submit(third, failedId), "SUBMISSION_CONFLICT");
    expect((await progress()).attempts).toEqual([firstResult]);

    const secondId = randomUUID();
    expect((await submit(second, secondId)).status).toBe(202);
    const secondResult = await (await finish(secondId)).json();
    expect(secondResult).toMatchObject({ attemptNumber: 2, remainingAttempts: 1 });
    await invalid([correct[1], correct[2], third[2]], true);
    await invalid([correct[0], correct[1], first[2]], true);
    await expect((await submit(first, firstId)).json()).resolves.toEqual(firstResult);

    const race = await Promise.all([submit(third), submit(third)]);
    const winner = race.find((response) => response.status === 202)!;
    const loser = race.find((response) => response !== winner)!;
    const { submissionId: lastId } = await winner.json();
    await conflict(loser, "COOK_PENDING");
    const lastResult = await (await finish(lastId)).json();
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
    expect(provider.starts).toHaveLength(startCount + 5);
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

  it("treats a published legacy recipe title with a normalized alias as the same menu", async () => {
    const existingDate = "2032-05-12";
    const date = "2032-06-11";
    await seedDailyPuzzle(testDb.db, existingDate);
    const alias = authoredSource.aliases[0].normalize("NFD").replace(" ", "－");
    await testDb.pool.query(`
      update daily_puzzles set answer_recipe = jsonb_set(answer_recipe, '{title}', to_jsonb($2::text))
      where puzzle_date = $1
    `, [existingDate, alias]);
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
    await advance(date);
    const manual = await seedDailyPuzzle(testDb.db, date);
    await testDb.pool.query(`
      update daily_puzzles set answer_recipe = jsonb_set(answer_recipe, '{title}', to_jsonb($2::text))
      where id = $1
    `, [manual.id, alternateSource.menuName]);
    const prior = [requests.length, provider.catalogQueries.length, provider.starts.length];
    await expect(advance(date)).resolves.toEqual({ date, status: "published", puzzleId: manual.id });
    expect(await jobFor(date)).toMatchObject({
      status: "occupied", puzzle_id: manual.id, recipe_source: authoredSource, lease_token: null,
    });
    expect([requests.length, provider.catalogQueries.length, provider.starts.length]).toEqual(prior);
    const nextDate = "2032-06-12";
    await expect(advance(nextDate)).resolves.toEqual({ date: nextDate, status: "pending" });
    expect((await jobFor(nextDate)).recipe_source).toEqual(authoredSource);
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
        update daily_puzzles set answer_recipe = jsonb_set(answer_recipe, '{title}', to_jsonb($2::text))
        where puzzle_date = $1
      `, [date, alternateSource.aliases[0]]);
      const seeded = await puzzleRows(date);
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
        recipe: { answerRecipe: { title: authoredSource.menuName } } },
    ]);
    expect((await jobFor(date)).recipe_source).toBeNull();
    openaiResponse = completedRecipe({ ...authoredPayload, menuName: alternateSource.menuName });
    await prepare(date);
    await advance(date);
    const next = await submittedJob(date);
    expect(next.requestId).not.toBe(old.requestId);
    expect((await jobFor(date)).recipe_source).toEqual(alternateSource);
    const { input } = JSON.parse(requests.at(-1)!.body);
    expect(JSON.parse(input).recipe.menuName).toBe(alternateSource.menuName);
    next.status = "completed";
    next.result = { images: [{ url: imageUrlFor(next) }] };
    await makeDue(date);
    const replacement = await advance(date);
    expect(replacement.status).toBe("draft");
    expect((await puzzleRows(date))[0].target_image_url).toBe(imageUrlFor(next));
    openaiResponse = completedRecipe();
    const otherDate = "2032-06-30";
    await expect(advance(otherDate)).resolves.toEqual({ date: otherDate, status: "pending" });
    expect((await jobFor(otherDate)).recipe_source).toEqual(authoredSource);
    await runDailyPuzzleCommand(testDb.db, [
      "publish", date, "--blind", "--reviewer", "테스트 검수자", "--attempts", "2", "--evidence", "검수표",
    ], now);
    await expect(runDailyPuzzleCommand(testDb.db, ["reject", date, "--reason", "변경 시도"], now))
      .rejects.toThrow("draft_unavailable");
    expect((await puzzleRows(date))[0].status).toBe("published");
    sourceCatalog.splice(0, sourceCatalog.length, { ...alternateSource, menuName: "고추장 치킨 라이스", aliases: [] });
    const requestsBefore = requests.length;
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
      await migrateDatabase(legacyUrl);
      expect((await legacy.pool.query("select * from daily_puzzle_authoring order by puzzle_date")).rows)
        .toEqual(originalJobs.rows);
      expect((await legacy.pool.query("select * from daily_puzzles order by puzzle_date")).rows)
        .toEqual(originalPuzzles.rows.map((row) => ({ ...row, fixed_food_tags_en: null })));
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
});
