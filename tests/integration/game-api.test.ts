import { createHash, createHmac, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fixtureGenerationOutput,
  fixtureOptionPrompts,
  fixturePublicData,
  fixtureRecipe,
  seedDailyPuzzle,
} from "../../scripts/seed-data";
import type { CookResult, CookSelection } from "@/entities/puzzle";
import { buildIngredientPool } from "@/server/ingredient-pool";
import { DEFAULT_DAILY_IMAGE_MODEL, DEFAULT_LEESFIELD_MODEL } from "@/server/generation/image-profile";
import { toKstDate } from "@/shared/lib/kst-date";
import { shareImagePath } from "@/features/share-result/lib/result-share";
import { hashSessionToken } from "@/server/session";
import { viggleModelId } from "../fixtures/viggle-schema";
import { fakeApiKey, fakeAssetHost, imageUrlFor, startFakeLeesfield } from "./fake-leesfield";
import { applyLegacyMigrations } from "./migration-fixture";

const adminDatabaseUrl =
  process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";

const authoringSecret = "local-game-api-authoring-key";
const legacyStylePrompt =
  "A realistic overhead food photograph of a single plated meal, soft daylight, neutral tabletop";
const expectedWrongPrompt = "thin wheat noodles, grilled chicken, julienned carrots, dark soy sauce, shredded cheese";
const expectedAnswerPrompt = "steamed white rice, sliced beef, blanched spinach, red gochujang sauce, a fried egg";

const correctSelections: CookSelection[] = fixtureRecipe.slots.map((slot) => ({
  slotId: slot.slotId,
  optionId: slot.optionId,
}));

const wrongSelections: CookSelection[] = fixturePublicData.slots.map((slot) => ({
  slotId: slot.id,
  optionId: slot.options.find(
    (option) =>
      option.id !== fixtureRecipe.slots.find((answer) => answer.slotId === slot.id)?.optionId,
  )!.id,
}));

let provider: Awaited<ReturnType<typeof startFakeLeesfield>>;
let appDirectory = "";
let databaseName = "";
let testDatabaseUrl = "";
let databasePool: Pool;
let appProcess: ChildProcess | undefined;
let appLogs = "";
let baseUrl = "";
let puzzleId = "";

function databaseUrlFor(name: string) {
  const url = new URL(adminDatabaseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

async function availablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("사용 가능한 포트를 찾지 못했습니다."));
        return;
      }
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

async function waitForApp(url: string) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (appProcess?.exitCode !== null && appProcess?.exitCode !== undefined) {
      throw new Error(`Next.js process exited early.\n${appLogs}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Next.js did not become ready.\n${appLogs}`);
}

async function stopApp() {
  if (!appProcess?.pid || appProcess.exitCode !== null) {
    return;
  }

  try {
    process.kill(-appProcess.pid, "SIGTERM");
  } catch {
    appProcess.kill("SIGTERM");
  }

  await Promise.race([
    new Promise<void>((resolve) => appProcess?.once("exit", () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, 5_000)),
  ]);

  if (appProcess.exitCode === null) {
    try {
      process.kill(-appProcess.pid, "SIGKILL");
    } catch {
      appProcess.kill("SIGKILL");
    }
  }
}

async function startSession() {
  const response = await fetch(`${baseUrl}/api/puzzles/today`);
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  expect(cookie).toMatch(/^foodle_session=/);
  const body = await response.json();
  expect(body.status).toBe("available");
  return { cookie: cookie!, body, response };
}

async function getToday(cookie?: string) {
  const response = await fetch(`${baseUrl}/api/puzzles/today`, {
    headers: cookie ? { cookie } : undefined,
  });
  return { response, body: await response.json() };
}

async function submit(
  cookie: string | undefined,
  selections: CookSelection[],
  submissionId = randomUUID(),
  id = puzzleId,
) {
  const response = await fetch(cookRequest(cookie, selections, submissionId, id));
  return { response, body: await response.json(), submissionId };
}

function cookRequest(
  cookie: string | undefined,
  selections: CookSelection[],
  submissionId: string,
  id = puzzleId,
) {
  return new Request(`${baseUrl}/api/cook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ puzzleId: id, submissionId, selections }),
  });
}

async function cookStatus(cookie: string, submissionId: string, id = puzzleId) {
  const response = await fetch(`${baseUrl}/api/cook/${submissionId}?puzzleId=${id}`, {
    headers: { cookie },
  });
  return { response, body: await response.json() };
}

function alternativeSelections(index: number, slotIndex = 0) {
  return wrongSelections.map((selection, slot) => slot === slotIndex
    ? { slotId: selection.slotId, optionId: fixturePublicData.slots[slot].options[index].id }
    : selection);
}

async function forceNextCheck(submissionId: string) {
  await databasePool.query(`
    update image_cache set next_check_at = now() - interval '1 second'
    where id = (select cache_id from pending_cooks where client_submission_id = $1)
  `, [submissionId]);
}

async function pendingCache(submissionId: string) {
  const { rows } = await databasePool.query(`
    select c.*, p.failed from pending_cooks p join image_cache c on p.cache_id = c.id
    where p.client_submission_id = $1
  `, [submissionId]);
  expect(rows).toHaveLength(1);
  return rows[0];
}

function lastJob() {
  const job = [...provider.jobs.values()].at(-1);
  if (!job) throw new Error("Missing fake provider job");
  return job;
}

function legacyComboKey(selections: CookSelection[]) {
  const pairs = selections.map(({ slotId, optionId }) => [slotId, optionId]).sort();
  return createHash("sha256").update(JSON.stringify(pairs)).digest("hex");
}

function tokenFromCookie(cookie: string) {
  return cookie.slice(cookie.indexOf("=") + 1);
}

async function sessionIdForCookie(cookie: string) {
  const result = await databasePool.query<{ id: string }>(
    "select id from game_sessions where puzzle_id = $1 and token_hash = $2",
    [puzzleId, hashSessionToken(tokenFromCookie(cookie))],
  );
  expect(result.rows).toHaveLength(1);
  return result.rows[0].id;
}

beforeAll(async () => {
  databaseName = `foodle_test_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  testDatabaseUrl = databaseUrlFor(databaseName);

  const adminPool = new Pool({ connectionString: adminDatabaseUrl });
  try {
    await adminPool.query(`create database "${databaseName}"`);
  } finally {
    await adminPool.end();
  }

  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.LEESFIELD_DAILY_MODEL = DEFAULT_DAILY_IMAGE_MODEL;
  process.env.LEESFIELD_MODEL = DEFAULT_LEESFIELD_MODEL;
  const { migrateDatabase } = await import("../../scripts/migrate");
  const { createDatabase } = await import("@/server/db/client");
  const seededDatabase = createDatabase(testDatabaseUrl);
  const fixtureDate = toKstDate(new Date());
  try {
    await applyLegacyMigrations(seededDatabase.db, 2);
    await seededDatabase.pool.query(`
      insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
        internal_menu_name, generation_prompt, generation_seed)
      values ('2000-01-01', 'published', '/fixture-target.svg', $1, $2,
        'fixture-beef-bibimbap', 'fixture only; no provider request', 20261128),
        ('2000-01-02', 'draft', '/fixture-target.svg', $1, $2,
        'another-puzzle', 'fixture only; no provider request', 20261128)
    `, [fixturePublicData, fixtureRecipe]);
    await migrateDatabase(testDatabaseUrl);
    const firstSeed = await seedDailyPuzzle(seededDatabase.db, fixtureDate);
    const beforeRerun = await seededDatabase.pool.query<{
      id: string;
      answer_recipe: unknown;
      generation_prompt: string;
    }>("select id, answer_recipe, generation_prompt from daily_puzzles where puzzle_date = $1", [fixtureDate]);
    const secondSeed = await seedDailyPuzzle(seededDatabase.db, fixtureDate);
    const afterRerun = await seededDatabase.pool.query<{
      id: string;
      answer_recipe: unknown;
      generation_prompt: string;
    }>("select id, answer_recipe, generation_prompt from daily_puzzles where puzzle_date = $1", [fixtureDate]);
    expect(firstSeed.inserted).toBe(true);
    expect(beforeRerun.rows[0]?.generation_prompt).toBe(expectedAnswerPrompt);
    expect(secondSeed).toEqual({ id: firstSeed.id, inserted: false });
    expect(beforeRerun.rows).toEqual(afterRerun.rows);
    puzzleId = firstSeed.id;
  } finally {
    await seededDatabase.pool.end();
  }

  databasePool = new Pool({ connectionString: testDatabaseUrl });
  const firstSlot = fixturePublicData.slots[0];
  const extraFields = {
    slots: [
      {
        ...firstSlot,
        answerId: fixtureRecipe.slots[0].optionId,
        options: [
          { ...firstSlot.options[0], promptEn: "private ingredient hint" },
          ...firstSlot.options.slice(1),
        ],
      },
      ...fixturePublicData.slots.slice(1),
    ],
  };
  await databasePool.query(`
    update daily_puzzles set public_data = $1, generation_prompt = $2, option_prompts = $3 where id = $4
  `, [
    extraFields, legacyStylePrompt,
    { ...fixtureOptionPrompts, base: { ...fixtureOptionPrompts.base, noodle: "  thin  wheat noodles  " } },
    puzzleId,
  ]);
  provider = await startFakeLeesfield();
  appDirectory = await mkdtemp(join(tmpdir(), "foodle-http-"));
  await Promise.all(["src", "public", "package.json", "tsconfig.json", "next-env.d.ts", "next.config.ts"].map(
    (file) => cp(file, join(appDirectory, file), { recursive: true }),
  ));
  await symlink(join(process.cwd(), "node_modules"), join(appDirectory, "node_modules"), "dir");

  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  appProcess = spawn(
    "pnpm",
    ["exec", "next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: appDirectory,
      detached: true,
      env: {
        ...process.env,
        DATABASE_URL: testDatabaseUrl,
        FOODLE_AUTHORING_SECRET: authoringSecret,
        FOODLE_TRUSTED_IP_HEADER: "",
        FOODLE_GENERATION_LIMIT_SECRET: "",
        FOODLE_DAILY_GENERATION_LIMIT: "100",
        OPENAI_API_KEY: "",
        LEESFIELD_BASE_URL: provider.url,
        LEESFIELD_ASSET_HOST: fakeAssetHost,
        LEESFIELD_API_KEY: fakeApiKey,
        LEESFIELD_MODEL: "model-env-must-not-override-stored-profile",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  appProcess.stdout?.on("data", (chunk) => {
    appLogs = `${appLogs}${String(chunk)}`.slice(-12_000);
  });
  appProcess.stderr?.on("data", (chunk) => {
    appLogs = `${appLogs}${String(chunk)}`.slice(-12_000);
  });
  await waitForApp(baseUrl);
});

afterAll(async () => {
  await stopApp();
  await provider?.close();
  if (appDirectory) await rm(appDirectory, { recursive: true, force: true });
  await databasePool?.end();

  if (databaseName) {
    const adminPool = new Pool({ connectionString: adminDatabaseUrl });
    try {
      await adminPool.query(`drop database if exists "${databaseName}" with (force)`);
    } finally {
      await adminPool.end();
    }
  }
});

describe("Foodle HTTP and PostgreSQL contract", () => {
  beforeEach(async () => {
    // The app uses the shared bucket. Each HTTP scenario starts with fresh capacity.
    await databasePool.query("delete from generation_limit_buckets");
  });

  it("serves the same safe public puzzle to isolated anonymous sessions", async () => {
    const first = await startSession();
    const second = await startSession();

    expect(first.cookie).not.toBe(second.cookie);
    expect(first.body.puzzle).toEqual(second.body.puzzle);
    expect(first.body.puzzle.slots).toEqual(fixturePublicData.slots);
    const serialized = JSON.stringify(first.body);
    expect(serialized).not.toContain("answerRecipe");
    expect(serialized).not.toContain("internalMenuName");
    expect(serialized).not.toContain("generationPrompt");
    expect(serialized).not.toContain("generationSeed");
    expect(serialized).not.toContain("bibimbap");
    expect(serialized).not.toContain(fixtureRecipe.title);
    const image = await fetch(new URL(first.body.puzzle.targetImageUrl, baseUrl));
    expect(image.status).toBe(200);
    expect(await image.text()).not.toContain("비빔밥");
    expect(first.response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("renders yesterday's cookbook dish and only today's published puzzle ID in the HTTP response", async () => {
    const privateTitle = "Private cookbook dish today";
    const privateImage = "/private-cookbook-today.webp";
    const privateTag = "Private cookbook answer tag today";
    const publicTitle = "Public cookbook dish yesterday";
    const publicImage = "/public-cookbook-yesterday.webp";
    const { rows: [yesterday] } = await databasePool.query<{ id: string; date: string }>(`
      insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
        internal_menu_name, generation_prompt, generation_seed)
      select puzzle_date - 1, 'published', $1, public_data, $2,
        internal_menu_name, generation_prompt, generation_seed
      from daily_puzzles where id = $3
      returning id, puzzle_date::text as date
    `, [publicImage, { ...fixtureRecipe, title: publicTitle }, puzzleId]);
    try {
      const privateRecipe = {
        title: privateTitle,
        slots: [{ ...fixtureRecipe.slots[0], optionLabel: privateTag }, ...fixtureRecipe.slots.slice(1)],
      };
      await databasePool.query(
        "update daily_puzzles set target_image_url = $1, answer_recipe = $2 where id = $3",
        [privateImage, privateRecipe, puzzleId],
      );

      const response = await fetch(`${baseUrl}/cookbook`);
      expect(response.status).toBe(200);
      const html = await response.text();
      for (const value of [puzzleId, yesterday.id, yesterday.date, publicTitle, publicImage]) {
        expect(html).toContain(value);
      }
      for (const value of [privateTitle, privateImage, privateTag]) {
        expect(html).not.toContain(value);
      }
    } finally {
      await databasePool.query(
        "update daily_puzzles set target_image_url = '/fixture-target.svg', answer_recipe = $1 where id = $2",
        [fixtureRecipe, puzzleId],
      );
      await databasePool.query("delete from daily_puzzles where id = $1", [yesterday.id]);
    }
  });

  it("routes authenticated authoring requests and preserves the published puzzle", async () => {
    const endpoint = `${baseUrl}/api/internal/daily-puzzle`;
    expect((await fetch(endpoint, { method: "POST" })).status).toBe(401);
    const starts = provider.starts.length;
    const date = toKstDate(new Date());
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${authoringSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ date }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ date, status: "published", puzzleId });
    expect(provider.starts).toHaveLength(starts);
  });

  it("returns unavailable without leaking an answer when no puzzle is published", async () => {
    await databasePool.query("update daily_puzzles set status = 'draft' where id = $1", [puzzleId]);
    try {
      const { body } = await getToday();
      expect(body).toEqual({ status: "unavailable" });
    } finally {
      await databasePool.query("update daily_puzzles set status = 'published' where id = $1", [
        puzzleId,
      ]);
    }
  });

  it("does not spend an attempt for missing sessions or invalid selections", async () => {
    const missingSession = await submit(undefined, correctSelections);
    expect(missingSession.response.status).toBe(428);
    expect(missingSession.body.error.code).toBe("SESSION_REQUIRED");

    const session = await startSession();
    const invalid = await submit(session.cookie, [
      ...correctSelections.slice(0, 4),
      { slotId: "foreign-slot", optionId: "foreign-option" },
    ]);
    expect(invalid.response.status).toBe(400);
    expect(invalid.body.error.code).toBe("INVALID_REQUEST");

    const restored = await getToday(session.cookie);
    expect(restored.body.progress.attemptsUsed).toBe(0);
    expect(restored.body.progress.remainingAttempts).toBe(3);
  });

  it("backfills only the old fixture and restores a legacy result without imageUrl", async () => {
    const { rows: [fixture, other] } = await databasePool.query(`
      select id, generation_model, generation_prompt, generation_output, generation_seed, option_prompts, target_image_url
      from daily_puzzles where puzzle_date in ('2000-01-01', '2000-01-02') order by puzzle_date
    `);
    expect(fixture).toMatchObject({
      generation_model: DEFAULT_LEESFIELD_MODEL,
      generation_prompt: legacyStylePrompt,
      generation_output: fixtureGenerationOutput,
      generation_seed: 20261128,
      option_prompts: fixtureOptionPrompts,
      target_image_url: "/fixture-target.svg",
    });
    expect(other).toMatchObject({
      generation_model: null,
      generation_prompt: "fixture only; no provider request",
      option_prompts: null,
      target_image_url: "/fixture-target.svg",
    });

    const { cookie } = await startSession();
    const { rows: [{ id: sessionId }] } = await databasePool.query(`
      insert into game_sessions (puzzle_id, token_hash, attempt_count, completed, success, stars)
      values ($1, $2, 1, true, true, 3) returning id
    `, [fixture.id, hashSessionToken(tokenFromCookie(cookie))]);
    const submissionId = randomUUID();
    const result = {
      puzzleId: fixture.id, submissionId, attemptNumber: 1, remainingAttempts: 2,
      slots: correctSelections.map((selection) => ({ ...selection, correct: true })),
      completed: true, success: true, stars: 3, recipe: fixtureRecipe,
    };
    await databasePool.query(`
      insert into cook_attempts (session_id, client_submission_id, attempt_number, selections, result)
      values ($1, $2, 1, $3, $4)
    `, [sessionId, submissionId, JSON.stringify(correctSelections), result]);

    for (const reply of [
      await cookStatus(cookie, submissionId, fixture.id),
      await submit(cookie, correctSelections, submissionId, fixture.id),
    ]) {
      expect(reply.response.status).toBe(200);
      expect(reply.body).toEqual(result);
      expect(reply.body).not.toHaveProperty("imageUrl");
    }
  });

  it("shares a cache miss across sessions and records a completed URL once for each", async () => {
    const legacyKey = legacyComboKey(wrongSelections);
    const legacyUrl = `https://${fakeAssetHost}/generated/legacy.png`;
    await databasePool.query(`
      insert into image_cache (puzzle_id, combo_key, generation_id, status, image_url,
        provider_request_id, deadline_at, next_check_at)
      values ($1, $2, $3, 'ready', $4, 'legacy-request', now(), now())
    `, [puzzleId, legacyKey, randomUUID(), legacyUrl]);

    const owner = await startSession();
    const peer = await startSession();
    const outsider = await startSession();
    const [first, second] = await Promise.all([
      submit(owner.cookie, [...wrongSelections].reverse()), submit(peer.cookie, wrongSelections),
    ]);
    expect(first.response.status).toBe(202);
    expect(second.response.status).toBe(202);
    expect(first.body).toEqual({ status: "pending", submissionId: first.submissionId, puzzleId });
    expect(first.response.headers.get("cache-control")).toBe("private, no-store");
    expect(provider.starts).toHaveLength(0);
    const currentCache = await pendingCache(first.submissionId);
    expect(currentCache).toMatchObject({ status: "pending", use_count: 0 });
    expect(currentCache.combo_key).not.toBe(legacyKey);
    expect(currentCache.id).toBe((await pendingCache(second.submissionId)).id);

    const restored = await getToday(owner.cookie);
    expect(restored.body.progress).toMatchObject({ attemptsUsed: 0, attempts: [], pending: first.body });
    expect(restored.body.progress.recipe).toBeUndefined();
    expect((await getToday(outsider.cookie)).body.progress.pending).toBeUndefined();
    expect((await cookStatus(peer.cookie, first.submissionId)).response.status).toBe(404);
    expect((await submit(owner.cookie, wrongSelections, first.submissionId)).body).toEqual(first.body);
    expect((await submit(owner.cookie, correctSelections, first.submissionId)).body.error.code)
      .toBe("SUBMISSION_CONFLICT");
    const anotherSubmission = await submit(owner.cookie, correctSelections);
    expect(anotherSubmission.response.status).toBe(409);
    expect(anotherSubmission.body.error.code).toBe("COOK_PENDING");

    const starts = await Promise.all([
      cookStatus(owner.cookie, first.submissionId),
      cookStatus(owner.cookie, first.submissionId),
      cookStatus(peer.cookie, second.submissionId),
    ]);
    for (const reply of starts) expect(reply.response.status).toBe(202);
    expect(provider.starts).toHaveLength(1);
    expect(provider.jobs.size).toBe(1);
    expect(provider.catalogQueries).toEqual([`?type=image&q=${DEFAULT_LEESFIELD_MODEL}`]);
    expect(provider.schemaCalls).toHaveLength(1);
    expect(provider.starts[0].body).toEqual({
      type: "image",
      model: viggleModelId,
      dynamicParams: {
        ...fixtureGenerationOutput,
        prompt: expectedWrongPrompt,
        seed: 20261128,
        randomize_seed: false,
        enhance: "Off",
      },
    });
    const job = lastJob();
    const imageUrl = imageUrlFor(job);
    job.status = "completed";
    job.result = { images: [{ url: imageUrl }] };
    await forceNextCheck(first.submissionId);

    const [ownerStatus, statusReplay, peerResult, postReplay] = await Promise.all([
      cookStatus(owner.cookie, first.submissionId),
      cookStatus(owner.cookie, first.submissionId),
      cookStatus(peer.cookie, second.submissionId),
      submit(owner.cookie, wrongSelections, first.submissionId),
    ]);
    expect([ownerStatus, statusReplay, peerResult, postReplay].map(
      ({ response }) => response.status,
    )).toContain(200);
    const result = await cookStatus(owner.cookie, first.submissionId);
    expect(result.response.status).toBe(200);
    for (const replay of [ownerStatus, statusReplay, postReplay]) {
      expect([200, 202]).toContain(replay.response.status);
      if (replay.response.status === 200) expect(replay.body).toEqual(result.body);
    }
    if (peerResult.response.status === 202) {
      expect((await cookStatus(peer.cookie, second.submissionId)).response.status).toBe(200);
    } else {
      expect(peerResult.body.imageUrl).toBe(imageUrl);
    }
    expect(result.body).toMatchObject({ imageUrl, attemptNumber: 1, remainingAttempts: 2, success: false });
    expect(result.body).not.toHaveProperty("recipe");
    expect(provider.polls).toEqual([job.requestId]);
    expect((await cookStatus(outsider.cookie, first.submissionId)).response.status).toBe(404);
    const progress = (await getToday(owner.cookie)).body.progress;
    expect(progress).toMatchObject({ attemptsUsed: 1, attempts: [result.body] });
    expect(progress.pending).toBeUndefined();

    const ready = await databasePool.query(`
      select image_url, provider_request_id, status, start_body, use_count
      from image_cache where puzzle_id = $1 order by combo_key = $2
    `, [puzzleId, legacyKey]);
    expect(ready.rows).toEqual([{
      image_url: imageUrl, provider_request_id: job.requestId, status: "ready", start_body: null, use_count: 2,
    }, {
      image_url: legacyUrl, provider_request_id: "legacy-request", status: "ready", start_body: null, use_count: 0,
    }]);
    const hit = await submit(outsider.cookie, wrongSelections);
    expect(hit.response.status).toBe(200);
    expect(hit.body.imageUrl).toBe(imageUrl);
    expect(provider.starts).toHaveLength(1);
    expect(provider.polls).toHaveLength(1);
  });

  it("reveals only the owner's graded pixel ingredients and restores their names", async () => {
    const slots = fixturePublicData.slots.slice(0, 3).map((slot) => ({
      ...slot,
      options: slot.options.slice(0, 4).map((option, index) =>
        index === 3 ? { ...option, label: `대체 ${option.label}` } : option),
    }));
    const ingredientPool = buildIngredientPool({ slots });
    const ingredientIcons = Object.fromEntries(ingredientPool.map(({ id }) => [
      id, `https://${fakeAssetHost}/generated/${randomUUID()}.png`,
    ]));
    const snapshot = (await databasePool.query(
      "select public_data, answer_recipe, base_prompt_en, fixed_food_tags_en from daily_puzzles where id = $1", [puzzleId],
    )).rows[0];
    const answers = fixtureRecipe.slots.slice(0, 3);
    const pick = ({ slotId, optionId }: CookSelection) => {
      const id = ingredientPool.find((entry) => entry.slotId === slotId && entry.optionId === optionId)!.id;
      return { slotId: id, optionId: id };
    };
    const firstSelections = [pick(answers[0]), pick(answers[1]), pick(wrongSelections[2])];
    const labels = firstSelections.map(({ optionId }) => {
      const entry = ingredientPool.find(({ id }) => id === optionId)!;
      return slots.find(({ id }) => id === entry.slotId)!.options.find(({ id }) => id === entry.optionId)!.label;
    });

    await databasePool.query(
      "update daily_puzzles set public_data = $1, answer_recipe = $2, base_prompt_en = $3, fixed_food_tags_en = $4 where id = $5",
      [{ slots, ingredientPool, ingredientIcons }, { ...fixtureRecipe, slots: answers },
        "white ceramic bowl, warm wooden tabletop, even neutral lighting", JSON.stringify(["sesame seeds", "sliced mushrooms"]), puzzleId],
    );
    try {
      const owner = await startSession();
      const peer = await startSession();
      const publicIngredients = ingredientPool.map(({ id, slotId, optionId }) => ({
        id,
        iconUrl: ingredientIcons[id],
        labelLength: slots.find((slot) => slot.id === slotId)!.options.find((option) => option.id === optionId)!
          .label.replaceAll(" ", "").length,
      }));
      expect(owner.body.puzzle.ingredients).toHaveLength(12);
      expect(owner.body.puzzle.ingredients).toEqual(publicIngredients);
      expect(owner.body.puzzle.slots).toEqual([]);
      const pending = await submit(owner.cookie, firstSelections);
      expect(pending.response.status).toBe(202);
      expect(pending.body).toEqual({ puzzleId, submissionId: pending.submissionId, status: "pending" });
      expect((await getToday(owner.cookie)).body.progress.attempts).toEqual([]);
      expect((await cookStatus(peer.cookie, pending.submissionId)).response.status).toBe(404);

      expect((await cookStatus(owner.cookie, pending.submissionId)).response.status).toBe(202);
      const job = lastJob();
      job.status = "completed";
      job.result = { images: [{ url: imageUrlFor(job) }] };
      await forceNextCheck(pending.submissionId);
      const result = await cookStatus(owner.cookie, pending.submissionId);
      expect(result.response.status).toBe(200);
      expect(result.body.slots.map(({ label }: { label: string }) => label).sort()).toEqual([...labels].sort());
      expect(result.body).not.toHaveProperty("recipe");
      const restored = await getToday(owner.cookie);
      expect(restored.body.progress.attempts).toEqual([result.body]);
      expect(restored.body.puzzle.ingredients).toEqual(publicIngredients);
      const outsider = await getToday(peer.cookie);
      expect(outsider.body.progress.attempts).toEqual([]);
      expect(outsider.body.puzzle.ingredients).toEqual(publicIngredients);

      const failed = await submit(peer.cookie, [pick(wrongSelections[0]), pick(answers[1]), pick(answers[2])]);
      expect(failed.response.status).toBe(202);
      expect((await cookStatus(peer.cookie, failed.submissionId)).response.status).toBe(202);
      lastJob().status = "failed";
      await forceNextCheck(failed.submissionId);
      const failedResult = await cookStatus(peer.cookie, failed.submissionId);
      expect(failedResult.response.status).toBe(502);
      expect(failedResult.body).not.toHaveProperty("slots");
      expect((await getToday(peer.cookie)).body.progress.attempts).toEqual([]);

      expect((await submit(owner.cookie, firstSelections)).response.status).toBe(400);
      const solved = await submit(owner.cookie, answers.map(pick));
      expect(solved.response.status).toBe(200);
      expect(solved.body).toMatchObject({ completed: true, success: true, stars: 2 });
      expect(solved.body.recipe.slots.map(({ optionLabel }: { optionLabel: string }) => optionLabel))
        .toEqual(answers.map(({ optionLabel }) => optionLabel));
      const correctIds = new Set(answers.map((entry) => pick(entry).optionId));
      const distractors = ingredientPool.filter(({ id }) => !correctIds.has(id)).map(({ id, slotId, optionId }) => ({
        id, label: slots.find((slot) => slot.id === slotId)!.options.find((option) => option.id === optionId)!.label,
      }));
      expect(distractors).toHaveLength(9);
      expect(solved.body.recipe.distractors).toEqual(distractors);
      expect((await getToday(owner.cookie)).body.progress.recipe.distractors).toEqual(distractors);
      expect((await getToday(peer.cookie)).body.progress.recipe).toBeUndefined();
    } finally {
      await databasePool.query(
        "update daily_puzzles set public_data = $1, answer_recipe = $2, base_prompt_en = $3, fixed_food_tags_en = $4 where id = $5",
        [snapshot.public_data, snapshot.answer_recipe, snapshot.base_prompt_en, snapshot.fixed_food_tags_en && JSON.stringify(snapshot.fixed_food_tags_en), puzzleId],
      );
    }
  });

  it.each([
    { rice: "steamed white rice" },
    { noodle: "thin wheat noodles, soft daylight" },
    { noodle: "sesame seeds." },
    { noodle: "studio lighting" },
  ])("rejects a missing or invalid food tag without spending an attempt (%j)", async (baseTags) => {
    const { cookie } = await startSession();
    const { rows: [{ option_prompts: previousTags }] } = await databasePool.query(
      "select option_prompts from daily_puzzles where id = $1", [puzzleId],
    );
    const calls = [provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length];

    await databasePool.query("update daily_puzzles set option_prompts = $1 where id = $2", [
      { ...fixtureOptionPrompts, base: baseTags }, puzzleId,
    ]);
    try {
      const rejected = await submit(cookie, wrongSelections);
      expect(rejected.response.status).toBe(502);
      expect(rejected.body.error.code).toBe("IMAGE_GENERATION_FAILED");
      const { body } = await getToday(cookie);
      expect(body.progress).toMatchObject({ attemptsUsed: 0, remainingAttempts: 3, attempts: [] });
      expect(body.progress.pending).toBeUndefined();
      expect([provider.catalogQueries.length, provider.schemaCalls.length, provider.starts.length, provider.polls.length])
        .toEqual(calls);
    } finally {
      await databasePool.query("update daily_puzzles set option_prompts = $1 where id = $2", [previousTags, puzzleId]);
    }
  });

  it("registers an actual completed cook through the leaderboard route", async () => {
    const owner = await startSession();
    const other = await startSession();
    const submission = await submit(owner.cookie, correctSelections);
    expect(submission.response.status).toBe(200);
    expect(submission.body).toMatchObject({ completed: true, success: true, attemptNumber: 1, stars: 3 });

    const url = `${baseUrl}/api/leaderboard`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({ puzzleId, nickname: "Route 셰프" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body.myEntry).toMatchObject({ nickname: "Route 셰프", attempts: 1, stars: 3, rank: 1 });
    expect(await (await fetch(url, { headers: { cookie: other.cookie } })).json()).toEqual({ ...body, myEntry: null });
    expect(await (await fetch(url, { headers: { cookie: owner.cookie } })).json()).toEqual(body);
  });

  it("restores progress without exposing it to another session", async () => {
    const owner = await startSession();
    const outsider = await startSession();
    const attempt = await submit(owner.cookie, wrongSelections);
    expect(attempt.response.status).toBe(200);
    expect(attempt.body.remainingAttempts).toBe(2);
    expect(attempt.body.recipe).toBeUndefined();
    expect(attempt.body.slots.map((slot: { slotId: string }) => slot.slotId)).toEqual(
      fixturePublicData.slots.map((slot) => slot.id),
    );

    const restored = await getToday(owner.cookie);
    const isolated = await getToday(outsider.cookie);
    expect(restored.body.progress.attemptsUsed).toBe(1);
    expect(restored.body.progress.attempts).toHaveLength(1);
    expect(restored.body.progress.recipe).toBeUndefined();
    expect(isolated.body.progress.attemptsUsed).toBe(0);
  });

  it("is idempotent and preserves replay priority across KST midnight", async () => {
    const session = await startSession();
    const submissionId = randomUUID();
    const providerBefore = [provider.catalogQueries.length, provider.starts.length, provider.polls.length];
    const [first, replay] = await Promise.all([
      submit(session.cookie, correctSelections, submissionId),
      submit(session.cookie, [...correctSelections].reverse(), submissionId),
    ]);
    expect(first.response.status).toBe(200);
    expect(replay.response.status).toBe(200);
    expect(first.body.stars).toBe(3);
    expect(first.body.imageUrl).toBe(session.body.puzzle.targetImageUrl);
    expect([provider.catalogQueries.length, provider.starts.length, provider.polls.length]).toEqual(providerBefore);
    expect(first.body.recipe.title).toBe(fixtureRecipe.title);
    expect(replay.body).toEqual(first.body);

    const { createDatabase } = await import("@/server/db/client");
    const { handleCookRequest } = await import("@/server/play");
    const { getTodayPuzzle } = await import("@/server/play/game-service");
    const directDatabase = createDatabase(testDatabaseUrl);
    const afterMidnight = new Date(`${toKstDate(new Date())}T15:00:00.000Z`);
    try {
      const midnightReplay = await handleCookRequest(
        cookRequest(session.cookie, correctSelections, submissionId),
        directDatabase.db,
        afterMidnight,
      );
      expect(midnightReplay.status).toBe(first.response.status);
      expect(await midnightReplay.json()).toEqual(first.body);

      const conflict = await handleCookRequest(
        cookRequest(session.cookie, wrongSelections, submissionId),
        directDatabase.db,
        afterMidnight,
      );
      expect(conflict.status).toBe(409);
      expect(await conflict.json()).toMatchObject({
        error: { code: "SUBMISSION_CONFLICT" },
      });
      const expired = await handleCookRequest(
        cookRequest(session.cookie, correctSelections, randomUUID()),
        directDatabase.db,
        afterMidnight,
      );
      expect(expired.status).toBe(409);
      expect(await expired.json()).toMatchObject({
        error: { code: "PUZZLE_EXPIRED", reloadToday: true },
      });
      await expect(
        getTodayPuzzle(directDatabase.db, tokenFromCookie(session.cookie), afterMidnight),
      ).resolves.toEqual({ status: "unavailable" });
    } finally {
      await directDatabase.pool.end();
    }

    const sessionId = await sessionIdForCookie(session.cookie);
    const count = await databasePool.query<{ count: string }>(
      "select count(*)::text as count from cook_attempts where session_id = $1",
      [sessionId],
    );
    expect(count.rows[0].count).toBe("1");
  });

  it("awards 2, 1, and 0 stars at the remaining boundaries", async () => {
    const secondTry = await startSession();
    await submit(secondTry.cookie, wrongSelections);
    const twoStars = await submit(secondTry.cookie, correctSelections);
    expect(twoStars.body.stars).toBe(2);

    const thirdTry = await startSession();
    await submit(thirdTry.cookie, wrongSelections);
    await submit(thirdTry.cookie, wrongSelections);
    const oneStar = await submit(thirdTry.cookie, correctSelections);
    expect(oneStar.body.stars).toBe(1);

    const failed = await startSession();
    await submit(failed.cookie, wrongSelections);
    await submit(failed.cookie, wrongSelections);
    const zeroStars = await submit(failed.cookie, wrongSelections);
    expect(zeroStars.body).toMatchObject({ completed: true, success: false, stars: 0 });
    expect(zeroStars.body.recipe.title).toBe(fixtureRecipe.title);
  });

  it("accepts only one concurrent final attempt", async () => {
    const session = await startSession();
    await submit(session.cookie, wrongSelections);
    await submit(session.cookie, wrongSelections);

    const [wrong, correct, concurrentRead] = await Promise.all([
      submit(session.cookie, wrongSelections),
      submit(session.cookie, correctSelections),
      getToday(session.cookie),
    ]);
    expect([wrong.response.status, correct.response.status].sort()).toEqual([200, 409]);
    expect(concurrentRead.response.status).toBe(200);
    const progress = concurrentRead.body.progress;
    expect([2, 3]).toContain(progress.attemptsUsed);
    expect(progress.attempts).toHaveLength(progress.attemptsUsed);
    expect(progress.remainingAttempts).toBe(3 - progress.attemptsUsed);
    expect(progress.completed).toBe(progress.attemptsUsed === 3);

    const sessionId = await sessionIdForCookie(session.cookie);
    const state = await databasePool.query<{ attempt_count: number; attempts: string }>(
      `select s.attempt_count, count(a.id)::text as attempts
       from game_sessions s
       left join cook_attempts a on a.session_id = s.id
       where s.id = $1
       group by s.id`,
      [sessionId],
    );
    expect(state.rows[0]).toEqual({ attempt_count: 3, attempts: "3" });
  });

  it("rolls back asynchronous scoring and recovers the same final result after retry", async () => {
    const session = await startSession();
    await submit(session.cookie, wrongSelections);
    await submit(session.cookie, wrongSelections);
    const selections = alternativeSelections(2);
    const accepted = await submit(session.cookie, selections);
    expect(accepted.response.status).toBe(202);
    expect((await cookStatus(session.cookie, accepted.submissionId)).response.status).toBe(202);
    const job = lastJob();
    job.status = "completed";
    job.result = { images: [{ url: imageUrlFor(job) }] };
    await forceNextCheck(accepted.submissionId);
    const sessionId = await sessionIdForCookie(session.cookie);
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);

    await databasePool.query(`
      create or replace function reject_test_session_completion()
      returns trigger as $$
      begin
        if new.id = '${sessionId}'::uuid and new.attempt_count = 3 then
          raise exception 'forced integration rollback';
        end if;
        return new;
      end;
      $$ language plpgsql;
      create trigger reject_test_session_completion
      before update on game_sessions
      for each row execute function reject_test_session_completion();
    `);

    try {
      const failed = await cookStatus(session.cookie, accepted.submissionId);
      expect(failed.response.status).toBe(500);
      expect(failed.body.error.code).toBe("INTERNAL_ERROR");

      const state = await databasePool.query<{
        attempt_count: number;
        completed: boolean;
        attempts: string;
      }>(
        `select s.attempt_count, s.completed, count(a.id)::text as attempts
         from game_sessions s
         left join cook_attempts a on a.session_id = s.id
         where s.id = $1
         group by s.id`,
        [sessionId],
      );
      expect(state.rows[0]).toEqual({ attempt_count: 2, completed: false, attempts: "2" });
      expect(await pendingCache(accepted.submissionId)).toMatchObject({ status: "ready", use_count: 0 });
    } finally {
      await databasePool.query(
        "drop trigger if exists reject_test_session_completion on game_sessions",
      );
      await databasePool.query("drop function if exists reject_test_session_completion()");
    }

    const [replay, status] = await Promise.all([
      submit(session.cookie, selections, accepted.submissionId),
      cookStatus(session.cookie, accepted.submissionId),
    ]);
    expect(replay.response.status).toBe(200);
    expect(status.response.status).toBe(200);
    expect(status.body).toEqual(replay.body);
    expect(status.body).toMatchObject({
      attemptNumber: 3, remainingAttempts: 0, completed: true, success: false, stars: 0,
      imageUrl: imageUrlFor(job), recipe: fixtureRecipe,
    });
    expect((await getToday(session.cookie)).body.progress).toMatchObject({
      attemptsUsed: 3, attempts: [expect.anything(), expect.anything(), status.body], stars: 0,
    });
    const useCount = await databasePool.query(
      "select use_count from image_cache where provider_request_id = $1", [job.requestId],
    );
    expect(useCount.rows).toEqual([{ use_count: 1 }]);
  });

  it("resends a lost start response after the HTTP timeout using the identical job key and body", async () => {
    const { cookie } = await startSession();
    const selections = alternativeSelections(3);
    const accepted = await submit(cookie, selections);
    expect(accepted.response.status).toBe(202);
    const initialStarts = provider.starts.length;
    const initialJobs = provider.jobs.size;
    const initialLookups = provider.schemaCalls.length;

    provider.nextStart("hold");
    const before = Date.now();
    expect((await cookStatus(cookie, accepted.submissionId)).response.status).toBe(202);
    expect(Date.now() - before).toBeGreaterThan(7_500);
    expect(provider.jobs.size - initialJobs).toBe(1);
    const job = lastJob();
    provider.releaseHeldResponse(job);

    expect(await pendingCache(accepted.submissionId)).toMatchObject({
      provider_request_id: null, status: "pending", start_body: provider.starts.at(-1)?.serialized,
    });
    await forceNextCheck(accepted.submissionId);
    expect((await cookStatus(cookie, accepted.submissionId)).response.status).toBe(202);
    expect(provider.starts).toHaveLength(initialStarts + 2);
    expect(provider.starts.at(-1)).toEqual(provider.starts.at(-2));
    expect(provider.jobs.size - initialJobs).toBe(1);
    expect(provider.schemaCalls.length - initialLookups).toBe(1);
    expect(await pendingCache(accepted.submissionId)).toMatchObject({
      provider_request_id: job.requestId, start_body: null,
    });
    job.status = "completed";
    job.result = { images: [{ url: imageUrlFor(job) }] };
    await forceNextCheck(accepted.submissionId);
    const done = await cookStatus(cookie, accepted.submissionId);
    expect(done.response.status).toBe(200);
    expect(done.body).toMatchObject({ imageUrl: imageUrlFor(job), attemptNumber: 1 });
  });

  it("recovers the original job after lease replacement and ignores the late owner's response", async () => {
    const { cookie } = await startSession();
    const accepted = await submit(cookie, alternativeSelections(4));
    expect(accepted.response.status).toBe(202);
    const initialStarts = provider.starts.length;
    const initialJobs = provider.jobs.size;

    provider.nextStart("hold");
    const slowOwner = cookStatus(cookie, accepted.submissionId).catch((error: unknown) => error);
    await expect.poll(() => provider.starts.length).toBe(initialStarts + 1);
    const job = lastJob();
    const cache = await pendingCache(accepted.submissionId);
    expect(cache.lease_token).not.toBeNull();
    expect(cache.provider_request_id).toBeNull();

    await databasePool.query(
      "update image_cache set lease_until = now() - interval '1 second' where id = $1", [cache.id],
    );
    expect((await cookStatus(cookie, accepted.submissionId)).response.status).toBe(202);
    provider.releaseHeldResponse({ type: "image", requestId: "discarded-late-id", status: "failed" });
    expect(await slowOwner).toMatchObject({ response: { status: 202 } });
    expect(provider.starts).toHaveLength(initialStarts + 2);
    expect(provider.starts.at(-1)).toEqual(provider.starts.at(-2));
    expect(provider.jobs.size - initialJobs).toBe(1);
    expect(await pendingCache(accepted.submissionId)).toMatchObject({
      failed: false, status: "pending", provider_request_id: job.requestId,
    });

    job.status = "completed";
    job.result = { images: [{ url: imageUrlFor(job) }] };
    await forceNextCheck(accepted.submissionId);
    expect((await cookStatus(cookie, accepted.submissionId)).body.imageUrl).toBe(imageUrlFor(job));
  });

  it("honors Retry-After and preserves the submission without spending an attempt", async () => {
    const { cookie } = await startSession();
    const accepted = await submit(cookie, alternativeSelections(3, 1));
    expect(accepted.response.status).toBe(202);
    const initialStarts = provider.starts.length;
    const initialJobs = provider.jobs.size;

    provider.nextStart("retry");
    expect((await cookStatus(cookie, accepted.submissionId)).response.status).toBe(202);
    const cache = await pendingCache(accepted.submissionId);
    expect(cache.next_check_at.getTime() - Date.now()).toBeGreaterThan(8_000);
    expect((await cookStatus(cookie, accepted.submissionId)).response.status).toBe(202);
    expect((await getToday(cookie)).body.progress.attemptsUsed).toBe(0);
    expect(provider.starts).toHaveLength(initialStarts + 1);
    expect(provider.jobs.size).toBe(initialJobs);

    await forceNextCheck(accepted.submissionId);
    expect((await cookStatus(cookie, accepted.submissionId)).response.status).toBe(202);
    expect(provider.starts.at(-1)).toEqual(provider.starts.at(-2));
    expect(provider.jobs.size).toBe(initialJobs + 1);
    const job = lastJob();
    job.status = "completed";
    job.result = { images: [{ url: imageUrlFor(job) }] };
    await forceNextCheck(accepted.submissionId);
    expect((await cookStatus(cookie, accepted.submissionId)).body.imageUrl).toBe(imageUrlFor(job));
  });

  it.each([
    { outcome: "failed", url: undefined },
    { outcome: "cancelled", url: undefined },
    { outcome: "completed", url: "data:image/png;base64,AAA" },
    { outcome: "completed", url: `https://${fakeAssetHost}/meal.png?signature=temporary` },
  ] as const)("fails an unusable provider result ($outcome, $url) without grading", async ({ outcome, url }) => {
    const owner = await startSession();
    const peer = await startSession();
    const selections = alternativeSelections(2, 2);
    const first = await submit(owner.cookie, selections);
    const second = await submit(peer.cookie, selections);
    expect(first.response.status).toBe(202);
    expect(second.response.status).toBe(202);

    const startsBefore = provider.starts.length;
    expect((await cookStatus(owner.cookie, first.submissionId)).response.status).toBe(202);
    const job = lastJob();
    job.status = outcome;
    if (url) job.result = { images: [{ url }] };
    await forceNextCheck(first.submissionId);

    const error = await cookStatus(owner.cookie, first.submissionId);
    expect(error.response.status).toBe(502);
    expect(error.body.error.code).toBe("IMAGE_GENERATION_FAILED");
    expect((await cookStatus(peer.cookie, second.submissionId)).body).toEqual(error.body);
    expect((await submit(owner.cookie, selections, first.submissionId)).body).toEqual(error.body);
    expect(provider.starts).toHaveLength(startsBefore + 1);
    for (const session of [owner, peer]) {
      const { progress } = (await getToday(session.cookie)).body;
      expect(progress).toMatchObject({ attemptsUsed: 0, remainingAttempts: 3, attempts: [], completed: false });
      expect(progress.pending).toBeUndefined();
      expect(progress.recipe).toBeUndefined();
    }
    const cache = await pendingCache(first.submissionId);
    expect(cache).toMatchObject({ failed: true, image_url: null, status: "failed", use_count: 0 });

    const next = await submit(owner.cookie, selections);
    expect(next.response.status).toBe(202);
    const nextCache = await pendingCache(next.submissionId);
    expect(nextCache.id).toBe(cache.id);
    expect(nextCache.generation_id).not.toBe(cache.generation_id);
    expect((await cookStatus(owner.cookie, first.submissionId)).body).toEqual(error.body);
  });

  it("expires a pending generation before calling the provider and allows a new submission", async () => {
    const { cookie } = await startSession();
    const selections = alternativeSelections(2, 3);
    const pending = await submit(cookie, selections);
    expect(pending.response.status).toBe(202);
    const cache = await pendingCache(pending.submissionId);
    const starts = provider.starts.length;
    await databasePool.query(
      "update image_cache set deadline_at = now() - interval '1 second' where id = $1", [cache.id],
    );

    const reply = await cookStatus(cookie, pending.submissionId);
    expect(reply.response.status).toBe(502);
    expect(reply.body.error.code).toBe("IMAGE_GENERATION_FAILED");
    expect(provider.starts).toHaveLength(starts);
    expect((await getToday(cookie)).body.progress).toMatchObject({ attemptsUsed: 0, completed: false });
    const retry = await submit(cookie, selections);
    expect(retry.response.status).toBe(202);
    expect((await cookStatus(cookie, retry.submissionId)).response.status).toBe(202);
    expect(provider.starts).toHaveLength(starts + 1);
    expect(provider.starts.at(-1)?.key).not.toBe(cache.generation_id);

    const job = lastJob();
    job.status = "completed";
    job.result = { images: [{ url: imageUrlFor(job) }] };
    await forceNextCheck(retry.submissionId);
    expect((await cookStatus(cookie, retry.submissionId)).body).toMatchObject({
      attemptNumber: 1, imageUrl: imageUrlFor(job),
    });
  });

  it("gives a new player a fresh generation when the previous player left an expired submission", async () => {
    const owner = await startSession();
    const peer = await startSession();
    const selections = alternativeSelections(4, 2);
    const abandoned = await submit(owner.cookie, selections);
    const expired = await pendingCache(abandoned.submissionId);
    const starts = provider.starts.length;
    await databasePool.query(
      "update image_cache set deadline_at = now() - interval '1 second' where id = $1",
      [expired.id],
    );

    const fresh = await submit(peer.cookie, selections);
    expect(fresh.response.status).toBe(202);
    const current = await pendingCache(fresh.submissionId);
    expect(current.id).toBe(expired.id);
    expect(current.generation_id).not.toBe(expired.generation_id);
    expect((await cookStatus(owner.cookie, abandoned.submissionId)).body.error.code)
      .toBe("IMAGE_GENERATION_FAILED");
    expect(provider.starts).toHaveLength(starts);
    expect((await cookStatus(peer.cookie, fresh.submissionId)).response.status).toBe(202);
    expect(provider.starts).toHaveLength(starts + 1);
    expect(provider.starts.at(-1)?.key).toBe(current.generation_id);
  });

  it("fences a legacy worker at migration and preserves completed results and the target image", async () => {
    const cutoverName = `${databaseName}_cutover`;
    const admin = new Pool({ connectionString: adminDatabaseUrl });
    const { createDatabase } = await import("@/server/db/client");
    const { handleCookRequest, handleCookStatus } = await import("@/server/play");
    const { getTodayPuzzle } = await import("@/server/play/game-service");
    const { advanceGeneration } = await import("@/server/play/image-cache");
    const { migrateDatabase } = await import("../../scripts/migrate");
    const cutoverUrl = databaseUrlFor(cutoverName);
    const { db, pool } = createDatabase(cutoverUrl);
    const fake = await startFakeLeesfield();
    const token = randomUUID();
    const cookie = `foodle_session=${token}`;
    let lateCheck: Promise<void> | undefined;
    vi.stubEnv("LEESFIELD_BASE_URL", fake.url);
    vi.stubEnv("LEESFIELD_ASSET_HOST", fakeAssetHost);
    vi.stubEnv("LEESFIELD_API_KEY", fakeApiKey);
    try {
      await admin.query(`create database "${cutoverName}"`);
      await applyLegacyMigrations(db, 3);
      const targetUrl = "/fixture-target.svg";
      const { rows: [{ id }] } = await pool.query<{ id: string }>(`
        insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
          internal_menu_name, generation_prompt, generation_seed, generation_model, generation_output, option_prompts)
        values ($1, 'published', $2, $3, $4, 'fixture-beef-bibimbap', $5, 20261128, $6, $7, $8)
        returning id
      `, [toKstDate(new Date()), targetUrl, fixturePublicData, fixtureRecipe,
        expectedAnswerPrompt, DEFAULT_LEESFIELD_MODEL, fixtureGenerationOutput, fixtureOptionPrompts]);
      const beforeCutover = await db.query.dailyPuzzles.findFirst({
        columns: {
          basePromptEn: false, fixedFoodTagsEn: false, generationModelId: false,
          combinationPromptVersion: false, combinationPrompts: false,
          blueprintVersion: false, blueprint: false, imageMode: false,
        },
        where: (puzzles, { eq }) => eq(puzzles.id, id),
      });
      if (!beforeCutover) throw new Error("Missing legacy puzzle fixture");
      const legacyImageUrl = `https://${fakeAssetHost}/generated/committed-before-cutover.png`;
      const completedId = randomUUID();
      const pendingId = randomUUID();
      const legacyGeneration = randomUUID();
      const pendingKey = legacyComboKey(wrongSelections);
      const completedSelections = alternativeSelections(2);
      const previousResult: CookResult = {
        puzzleId: id, submissionId: completedId, attemptNumber: 1, remainingAttempts: 2,
        slots: completedSelections.map((selection) => ({ ...selection, correct: false })),
        completed: false, success: false, stars: null, imageUrl: legacyImageUrl,
      };

      const { rows: [{ id: sessionId }] } = await pool.query(`
        insert into game_sessions (puzzle_id, token_hash, attempt_count)
        values ($1, $2, 1) returning id
      `, [id, hashSessionToken(token)]);
      await pool.query(`
        insert into cook_attempts (session_id, client_submission_id, attempt_number, selections, result)
        values ($1, $2, 1, $3, $4)
      `, [sessionId, completedId, JSON.stringify(completedSelections), previousResult]);
      const readyGeneration = randomUUID();
      const { rows: [{ id: legacyCacheId }, { id: readyCacheId }] } = await pool.query(`
        insert into image_cache (puzzle_id, combo_key, generation_id, status, image_url,
          provider_request_id, deadline_at, next_check_at)
        values ($1, $2, $3, 'pending', null, 'legacy-pending', now() + interval '2 minutes', now() - interval '1 second'),
          ($1, $4, $5, 'ready', $6, 'legacy-completed', now(), now())
        returning id
      `, [id, pendingKey, legacyGeneration, legacyComboKey(completedSelections), readyGeneration, legacyImageUrl]);
      await pool.query(`
        insert into pending_cooks (session_id, client_submission_id, selections, cache_id, generation_id)
        values ($1, $2, $3, $4, $5)
      `, [sessionId, pendingId, JSON.stringify(wrongSelections), legacyCacheId, legacyGeneration]);

      const unscoredToken = randomUUID();
      const unscoredId = randomUUID();
      await pool.query(`
        with unscored_session as (
          insert into game_sessions (puzzle_id, token_hash) values ($1, $2) returning id
        )
        insert into pending_cooks (session_id, client_submission_id, selections, cache_id, generation_id)
        select id, $3, $4, $5, $6 from unscored_session
      `, [id, hashSessionToken(unscoredToken), unscoredId, JSON.stringify(completedSelections), readyCacheId, readyGeneration]);

      const status = (submissionId: string, sessionCookie = cookie) => handleCookStatus(
        new Request(`http://127.0.0.1/api/cook/${submissionId}?puzzleId=${id}`, {
          headers: { cookie: sessionCookie },
        }),
        db, submissionId,
      );
      const post = (selections: CookSelection[], submissionId = randomUUID()) =>
        handleCookRequest(cookRequest(cookie, selections, submissionId, id), db);
      const legacyJob = {
        type: "image" as const, requestId: "legacy-pending", status: "completed" as const,
        result: { images: [{ url: `https://${fakeAssetHost}/generated/late.png` }] },
      };

      fake.jobs.set(legacyGeneration, legacyJob);
      fake.holdNextPoll();
      // Start the generation worker with the puzzle snapshot available before the cutover.
      lateCheck = advanceGeneration(db, { id: legacyCacheId, generationId: legacyGeneration }, {
        ...beforeCutover, basePromptEn: null, fixedFoodTagsEn: null, generationModelId: null, imageMode: null,
        combinationPromptVersion: null, combinationPrompts: null,
        blueprintVersion: null, blueprint: null,
      }, wrongSelections);
      await expect.poll(() => fake.polls).toEqual([legacyJob.requestId]);
      const { rows: [held] } = await pool.query(`
        select lease_token, lease_until > clock_timestamp() as lease_active from image_cache where id = $1
      `, [legacyCacheId]);
      expect(held).toMatchObject({ lease_token: expect.any(String), lease_active: true });

      await migrateDatabase(cutoverUrl);
      fake.releaseHeldResponse(legacyJob);
      await lateCheck;
      for (const response of [await status(pendingId), await post(wrongSelections, pendingId)]) {
        expect(response.status).toBe(502);
        expect(await response.json()).toMatchObject({ error: { code: "IMAGE_GENERATION_FAILED" } });
      }
      const { rows: [fenced] } = await pool.query(`
        select c.status, c.lease_token, c.lease_until, c.image_url, c.start_body, p.failed
        from image_cache c join pending_cooks p on p.cache_id = c.id where c.id = $1
      `, [legacyCacheId]);
      expect(fenced).toEqual({
        status: "failed", lease_token: null, lease_until: null, image_url: null, start_body: null, failed: true,
      });

      const { rows: [ready] } = await pool.query(`
        select status, image_url from image_cache where puzzle_id = $1 and provider_request_id = 'legacy-completed'
      `, [id]);
      expect(ready).toEqual({ status: "ready", image_url: legacyImageUrl });
      const unscored = await status(unscoredId, `foodle_session=${unscoredToken}`);
      expect(unscored.status).toBe(502);
      expect(await getTodayPuzzle(db, unscoredToken)).toMatchObject({
        progress: { attemptsUsed: 0, remainingAttempts: 3, attempts: [] },
      });
      expect(await (await status(completedId)).json()).toEqual(previousResult);
      const restored = await getTodayPuzzle(db, token);
      expect(restored).toMatchObject({
        status: "available", progress: { attemptsUsed: 1, remainingAttempts: 2, attempts: [previousResult] },
      });
      expect(restored).not.toHaveProperty("progress.pending");

      const newId = randomUUID();
      expect((await post(wrongSelections, newId)).status).toBe(202);
      expect((await status(newId)).status).toBe(202);
      expect(fake.starts).toEqual([expect.objectContaining({
        key: expect.any(String),
        body: expect.objectContaining({ dynamicParams: expect.objectContaining({ prompt: expectedWrongPrompt }) }),
      })]);
      expect(fake.starts[0].key).not.toBe(legacyGeneration);
      const newJob = fake.jobs.get(fake.starts[0].key)!;
      newJob.status = "completed";
      newJob.result = { images: [{ url: imageUrlFor(newJob) }] };
      await pool.query("update image_cache set next_check_at = now() - interval '1 second' where generation_id = $1", [fake.starts[0].key]);
      const completed = await status(newId);
      expect(completed.status).toBe(200);
      expect(await completed.json()).toMatchObject({ attemptNumber: 2, imageUrl: imageUrlFor(newJob) });

      const callsBeforeCorrect = fake.catalogQueries.length + fake.schemaCalls.length + fake.starts.length + fake.polls.length;
      const correct = await post(correctSelections);
      expect(correct.status).toBe(200);
      expect(await correct.json()).toMatchObject({ success: true, attemptNumber: 3, imageUrl: targetUrl });
      expect(fake.catalogQueries.length + fake.schemaCalls.length + fake.starts.length + fake.polls.length)
        .toBe(callsBeforeCorrect);
      expect(fake.polls).toEqual([legacyJob.requestId, newJob.requestId]);
    } finally {
      await fake.close();
      await lateCheck;
      vi.unstubAllEnvs();
      await pool.end();
      try {
        await admin.query(`drop database if exists "${cutoverName}" with (force)`);
      } finally {
        await admin.end();
      }
    }
  });

  it("finishes an accepted submission after the KST date changes and scopes caches to each puzzle", async () => {
    const { cookie } = await startSession();
    const selections = alternativeSelections(3, 2);
    const accepted = await submit(cookie, selections);
    expect(accepted.response.status).toBe(202);
    expect((await cookStatus(cookie, accepted.submissionId)).response.status).toBe(202);
    const job = lastJob();
    job.status = "completed";
    job.result = { images: [{ url: imageUrlFor(job) }] };
    await forceNextCheck(accepted.submissionId);

    const today = toKstDate(new Date());
    await databasePool.query("update daily_puzzles set puzzle_date = '2000-01-03' where id = $1", [puzzleId]);
    try {
      expect((await getToday(cookie)).body).toEqual({ status: "unavailable" });
      const pendingReplay = await submit(cookie, selections, accepted.submissionId);
      expect(pendingReplay.response.status).toBe(202);
      const oldNew = await submit(cookie, wrongSelections);
      expect(oldNew.response.status).toBe(409);
      expect(oldNew.body.error).toMatchObject({ code: "PUZZLE_EXPIRED", reloadToday: true });
      const result = await cookStatus(cookie, accepted.submissionId);
      expect(result.response.status).toBe(200);
      expect(result.body).toMatchObject({ puzzleId, imageUrl: imageUrlFor(job), attemptNumber: 1 });
      expect((await submit(cookie, selections, accepted.submissionId)).body).toEqual(result.body);

      const { createDatabase } = await import("@/server/db/client");
      const seeded = createDatabase(testDatabaseUrl);
      try {
        const { id: nextPuzzleId } = await seedDailyPuzzle(seeded.db, today);
        const next = await submit(cookie, selections, randomUUID(), nextPuzzleId);
        expect(next.response.status).toBe(202);
        const another = await pendingCache(next.submissionId);
        expect(another.puzzle_id).toBe(nextPuzzleId);
        expect(another.image_url).toBeNull();
      } finally {
        await seeded.pool.end();
      }
    } finally {
      await databasePool.query("delete from daily_puzzles where puzzle_date = $1 and id <> $2", [today, puzzleId]);
      await databasePool.query("update daily_puzzles set puzzle_date = $1 where id = $2", [today, puzzleId]);
    }
  });

  it("serves the share fixture only to the completed session and refuses selecting a previous attempt", async () => {
    const { cookie } = await startSession();
    const outsider = await startSession();
    const target = baseUrl + shareImagePath(puzzleId, "target");
    const cook = baseUrl + shareImagePath(puzzleId, "cook");
    const get = (url: string, sessionCookie = cookie) => fetch(url, { headers: { cookie: sessionCookie } });
    expect((await get(target)).status).toBe(404);
    const previous = await submit(cookie, wrongSelections);
    expect(previous.response.status).toBe(200);
    expect((await get(cook)).status).toBe(404);
    const last = await submit(cookie, correctSelections);
    expect(last.response.status).toBe(200);
    expect((await get(target, outsider.cookie)).status).toBe(404);
    expect((await get(cook, "")).status).toBe(404);
    expect((await get(cook + "&submissionId=" + previous.submissionId)).status).toBe(400);
    expect((await get(cook + "&role=target")).status).toBe(400);

    for (const url of [target, cook]) {
      const response = await get(url);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-type")).toBe("image/svg+xml");
      expect(await response.text()).toEqual(await readFile("public/fixture-target.svg", "utf8"));
    }

    await databasePool.query(
      "update cook_attempts set result = result - 'imageUrl' where client_submission_id = $1", [last.submissionId],
    );
    expect((await get(cook)).status).toBe(404);
    expect((await get(target)).status).toBe(200);
  });

  it("returns the generation limit from the real cook route without starting a provider job", async () => {
    const { cookie } = await startSession();
    await databasePool.query(`
      insert into generation_limit_buckets (scope, bucket_key, window_start, count)
      values ('global-day', 'all', date_trunc('day', now(), 'Asia/Seoul'), 100)
    `);
    const before = provider.starts.length;
    const freshSelections = correctSelections.map((selection, index) => index < 2
      ? { ...selection, optionId: fixturePublicData.slots[index].options[4].id } : selection);
    const { response, body, submissionId } = await submit(cookie, freshSelections);
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(body.error.code).toBe("GENERATION_RATE_LIMITED");
    expect((await cookStatus(cookie, submissionId)).response.status).toBe(404);
    expect((await getToday(cookie)).body.progress).toMatchObject({ attemptsUsed: 0, attempts: [], remainingAttempts: 3 });
    expect(provider.starts).toHaveLength(before);
    const buckets = await databasePool.query("select scope, count from generation_limit_buckets");
    expect(buckets.rows).toEqual([{ scope: "global-day", count: 100 }]);
  });

  it("fetches only the stored Leesfield image and rejects invalid media and oversized bodies", async () => {
    const { cookie } = await startSession();
    const { submissionId, response } = await submit(cookie, correctSelections);
    expect(response.status).toBe(200);
    const { db, pool } = (await import("@/server/db/client")).createDatabase(testDatabaseUrl);
    const { handleShareImageRequest } = await import("@/server/share-image-http");
    const request = new Request(baseUrl + shareImagePath(puzzleId, "cook"), { headers: { cookie } });
    const asset = `https://${fakeAssetHost}/generated/exact-url.png`;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGZkAAAAASUVORK5CYII=", "base64");
    const setImage = (url: string) => databasePool.query(
      "update cook_attempts set result = jsonb_set(result, '{imageUrl}', to_jsonb($1::text)) where client_submission_id = $2",
      [url, submissionId],
    );
    vi.stubEnv("LEESFIELD_ASSET_HOST", fakeAssetHost);
    const upstream = vi.spyOn(globalThis, "fetch");
    try {
      await setImage(asset);
      upstream.mockResolvedValueOnce(new Response(png, { headers: { "content-type": "image/png" } }));
      const image = await handleShareImageRequest(request, db);
      expect(image.status).toBe(200);
      expect(Buffer.from(await image.arrayBuffer())).toEqual(png);
      expect(upstream).toHaveBeenCalledExactlyOnceWith(asset, {
        cache: "no-store", credentials: "omit", redirect: "error",
        headers: { Accept: "image/png, image/jpeg, image/webp" }, signal: expect.any(AbortSignal),
      });

      const oversized = 8 * 1024 * 1024 + 1;
      const cancel = vi.fn();
      const stream = new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(oversized)); },
        cancel,
      });
      for (const fake of [
        new Response(png, { headers: { "content-type": "image/svg+xml" } }),
        new Response("<html/>", { headers: { "content-type": "image/png" } }),
        new Response(png, { headers: { "content-type": "image/png", "content-length": String(oversized) } }),
        new Response(stream, { headers: { "content-type": "image/png" } }),
        Response.redirect("https://other.example/redirected.png"),
      ]) {
        upstream.mockResolvedValueOnce(fake);
        expect((await handleShareImageRequest(request, db)).status).toBe(502);
      }
      expect(cancel).toHaveBeenCalledOnce();
      upstream.mockClear();
      for (const prohibited of [
        "https://other.example/image.png", `https://${fakeAssetHost}:443/image.png`,
        `https://${fakeAssetHost}/image.png?token=1`, "http://127.0.0.1/fixture-target.svg",
        "/private.svg",
      ]) {
        await setImage(prohibited);
        expect((await handleShareImageRequest(request, db)).status).toBe(404);
      }
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      upstream.mockRestore();
      vi.unstubAllEnvs();
      await pool.end();
    }
  });
});

describe("transactional generation limits", () => {
  let primary: ReturnType<typeof import("@/server/db/client").createDatabase>;
  let peer: typeof primary;
  let handleCookRequest: typeof import("@/server/play").handleCookRequest;
  const header = "x-foodle-test-client";
  const secret = "local-generation-limit-fixture-secret";
  const ip = "192.0.2.1";

  beforeAll(async () => {
    const { createDatabase } = await import("@/server/db/client");
    primary = createDatabase(testDatabaseUrl);
    peer = createDatabase(testDatabaseUrl);
    ({ handleCookRequest } = await import("@/server/play"));
  });

  beforeEach(() => {
    vi.stubEnv("FOODLE_TRUSTED_IP_HEADER", header);
    vi.stubEnv("FOODLE_GENERATION_LIMIT_SECRET", secret);
    vi.stubEnv("FOODLE_DAILY_GENERATION_LIMIT", undefined);
  });

  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => {
    await Promise.all([primary?.pool.end(), peer?.pool.end()]);
  });

  function combinations(index: number) {
    return fixturePublicData.slots.map(({ id, options }, slot) => ({
      slotId: id,
      optionId: options[slot === 0 ? 1 : Math.floor(index / 5 ** (slot - 1)) % 5].id,
    }));
  }

  function post(
    puzzle: string, now: Date, selections: CookSelection[], clientIp?: string,
    connection = primary, cookie = `foodle_session=${randomUUID()}`, submissionId = randomUUID(),
  ) {
    const request = cookRequest(cookie, selections, submissionId, puzzle);
    if (clientIp !== undefined) request.headers.set(header, clientIp);
    return handleCookRequest(request, connection.db, now);
  }

  async function snapshot(puzzle: string) {
    const { rows } = await databasePool.query(`
      select
        (select count(*) from game_sessions where puzzle_id = $1) as sessions,
        (select count(*) from cook_attempts a join game_sessions s on a.session_id = s.id where s.puzzle_id = $1) as attempts,
        (select count(*) from pending_cooks p join game_sessions s on p.session_id = s.id where s.puzzle_id = $1) as pending,
        (select count(*) from image_cache where puzzle_id = $1) as generations,
        (select jsonb_agg(to_jsonb(b) order by scope, bucket_key, window_start) from generation_limit_buckets b) as buckets
    `, [puzzle]);
    return rows[0];
  }

  async function expectLimited(response: Response, seconds: number) {
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe(String(seconds));
    expect(await response.json()).toMatchObject({ error: { code: "GENERATION_RATE_LIMITED" } });
  }

  it("serializes the fifth per-IP minute reservation and keeps replay, pending sharing, cache and answer exempt", async () => {
    const now = new Date("2031-01-01T10:00:25.500Z");
    const { id } = await seedDailyPuzzle(primary.db, toKstDate(now));
    const cookie = `foodle_session=${randomUUID()}`;
    const submissionId = randomUUID();
    expect((await post(id, now, combinations(0), ip, primary, cookie, submissionId)).status).toBe(202);
    for (const index of [1, 2, 3]) {
      expect((await post(id, now, combinations(index), ip)).status).toBe(202);
    }
    const starts = provider.starts.length;
    const concurrent = await Promise.all([
      post(id, now, combinations(4), ip, primary),
      post(id, now, combinations(5), ip, peer),
    ]);
    expect(concurrent.map((response) => response.status).sort()).toEqual([202, 429]);
    await expectLimited(concurrent.find((response) => response.status === 429)!, 35);
    const saturated = await snapshot(id);
    expect(saturated).toMatchObject({ sessions: "5", attempts: "0", pending: "5", generations: "5" });
    await expectLimited(await post(id, now, combinations(6), ip), 35);
    expect(await snapshot(id)).toEqual(saturated);
    expect((await post(id, now, combinations(0), ip, primary, cookie, submissionId)).status).toBe(202);
    expect((await post(id, now, combinations(0), ip, peer)).status).toBe(202);
    const storedImageUrl = `https://${fakeAssetHost}/generated/rate-cache.png`;
    await databasePool.query(`
      update image_cache set status = 'ready', provider_request_id = 'fixture-ready', image_url = $2
      where id = (select cache_id from pending_cooks where client_submission_id = $1)
    `, [submissionId, storedImageUrl]);
    for (const response of [
      await post(id, now, combinations(0), ip),
      await post(id, now, combinations(0), ip, primary, cookie, submissionId),
    ]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ imageUrl: storedImageUrl });
    }
    expect((await post(id, now, correctSelections, ip)).status).toBe(200);
    expect(await snapshot(id)).toMatchObject({ buckets: saturated.buckets, generations: "5", attempts: "3" });
    expect(provider.starts).toHaveLength(starts);
  });

  it("uses one shared bucket for missing, untrusted or invalid header values and hashes valid IPs", async () => {
    const now = new Date("2031-01-02T10:00:00Z");
    const { id } = await seedDailyPuzzle(primary.db, toKstDate(now));
    vi.stubEnv("FOODLE_TRUSTED_IP_HEADER", undefined);
    for (const [index, value] of [ip, "192.0.2.2", undefined, "2001:db8::1", "192.0.2.3"].entries()) {
      expect((await post(id, now, combinations(index), value)).status).toBe(202);
    }
    vi.stubEnv("FOODLE_TRUSTED_IP_HEADER", header);
    const full = await snapshot(id);
    for (const value of [undefined, "192.0.2.2, 192.0.2.3", "192.0.2.1:99", "fe80::1%en0", "spoofed"]) {
      await expectLimited(await post(id, now, combinations(5), value), 60);
    }
    expect(await snapshot(id)).toEqual(full);
    expect((await post(id, now, combinations(5), ip)).status).toBe(202);
    expect((await post(id, now, combinations(6), "::ffff:192.0.2.1")).status).toBe(202);
    expect((await post(id, now, combinations(7), "192.0.2.2")).status).toBe(202);
    const { rows } = await databasePool.query(`
      select bucket_key, count from generation_limit_buckets
      where scope = 'ip-minute' and window_start = $1
    `, [now]);
    const hash = (value: string) => createHmac("sha256", secret).update(value).digest("hex");
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(expect.arrayContaining([
      { bucket_key: "shared", count: 5 }, { bucket_key: hash(ip), count: 2 },
      { bucket_key: hash("192.0.2.2"), count: 1 },
    ]));
  });

  it("rejects the 21st per-IP daily reservation and resets at KST midnight", async () => {
    const start = new Date("2031-01-03T14:55:00Z");
    const midnight = new Date("2031-01-03T15:00:00Z");
    const { id } = await seedDailyPuzzle(primary.db, toKstDate(start));
    const { id: nextPuzzle } = await seedDailyPuzzle(primary.db, toKstDate(midnight));
    for (let index = 0; index < 20; index++) {
      const now = new Date(start.getTime() + 60_000 * Math.floor(index / 5));
      expect((await post(id, now, combinations(index), ip)).status).toBe(202);
    }
    const before = await snapshot(id);
    const lastSecond = new Date(midnight.getTime() - 1);
    await expectLimited(await post(id, lastSecond, combinations(20), ip), 1);
    expect(await snapshot(id)).toEqual(before);
    expect((await post(nextPuzzle, midnight, combinations(20), ip)).status).toBe(202);
    const { rows } = await databasePool.query(`
      select count from generation_limit_buckets
      where scope = 'ip-day' and window_start in ($1, $2) order by window_start
    `, [new Date(midnight.getTime() - 86_400_000), midnight]);
    expect(rows).toEqual([{ count: 20 }, { count: 1 }]);
  });

  it("serializes the final global reservation across different IPs without using their spare buckets", async () => {
    vi.stubEnv("FOODLE_DAILY_GENERATION_LIMIT", "2");
    const now = new Date("2031-01-05T14:59:21Z");
    const { id } = await seedDailyPuzzle(primary.db, toKstDate(now));
    expect((await post(id, now, combinations(0), ip)).status).toBe(202);
    const starts = provider.starts.length;
    const addresses = ["192.0.2.2", "192.0.2.3"];
    const responses = await Promise.all(addresses.map((address, index) =>
      post(id, now, combinations(index + 1), address, index ? peer : primary)));
    expect(responses.map((response) => response.status).sort()).toEqual([202, 429]);
    const loser = responses.findIndex((response) => response.status === 429);
    await expectLimited(responses[loser], 39);
    const after = await snapshot(id);
    expect(after).toMatchObject({ sessions: "2", attempts: "0", pending: "2", generations: "2" });
    const rejectedKey = createHmac("sha256", secret).update(addresses[loser]).digest("hex");
    const currentBuckets = after.buckets.filter((bucket: { window_start: string }) =>
      bucket.window_start === "2031-01-04T15:00:00+00:00" || bucket.window_start === "2031-01-05T14:59:00+00:00",
    );
    expect(currentBuckets.map((bucket: { bucket_key: string }) => bucket.bucket_key)).not.toContain(rejectedKey);
    expect(after.buckets).toEqual(expect.arrayContaining([
      expect.objectContaining({ scope: "global-day", window_start: "2031-01-04T15:00:00+00:00", count: 2 }),
    ]));
    expect(provider.starts).toHaveLength(starts);
  });

  it.each([
    { state: "expired", now: "2031-01-07T14:59:20Z", start: "2031-01-06T15:00:00+00:00" },
    { state: "failed", now: "2031-01-08T14:59:20Z", start: "2031-01-07T15:00:00+00:00" },
  ])("charges once to replace a $state generation and preserves it when full", async ({ state, now: currentTime, start }) => {
    const now = new Date(currentTime);
    vi.stubEnv("FOODLE_DAILY_GENERATION_LIMIT", "1");
    const { id } = await seedDailyPuzzle(primary.db, toKstDate(now));
    const selection = combinations(0);
    const originalSubmissionId = randomUUID();
    const cookie = `foodle_session=${randomUUID()}`;
    const starts = provider.starts.length;
    expect((await post(id, now, selection, ip, primary, cookie, originalSubmissionId)).status).toBe(202);
    const existing = await pendingCache(originalSubmissionId);
    if (state === "expired") {
      await databasePool.query("update image_cache set deadline_at = now() - interval '1 second' where id = $1", [existing.id]);
    } else {
      await databasePool.query("update image_cache set status = 'failed' where id = $1", [existing.id]);
      await databasePool.query("update pending_cooks set failed = true where client_submission_id = $1", [originalSubmissionId]);
    }
    const prior = await pendingCache(originalSubmissionId);
    const before = await snapshot(id);
    await expectLimited(await post(id, now, selection, ip, peer), 40);
    expect(await pendingCache(originalSubmissionId)).toEqual(prior);
    expect(await snapshot(id)).toEqual(before);

    vi.stubEnv("FOODLE_DAILY_GENERATION_LIMIT", "2");
    const replacementId = randomUUID();
    expect((await post(id, now, selection, ip, peer, `foodle_session=${randomUUID()}`, replacementId)).status).toBe(202);
    const replacement = await pendingCache(replacementId);
    expect(replacement).toMatchObject({ id: prior.id, status: "pending", failed: false });
    expect(replacement.generation_id).not.toBe(prior.generation_id);
    expect((await pendingCache(originalSubmissionId)).failed).toBe(true);

    const after = await snapshot(id);
    const minuteStart = currentTime.slice(0, 16) + ":00+00:00";
    const reserved = before.buckets.filter((bucket: { window_start: string }) =>
      bucket.window_start === start || bucket.window_start === minuteStart,
    );
    expect(reserved.map(({ scope, count }: { scope: string; count: number }) => [scope, count]))
      .toEqual([["global-day", 1], ["ip-day", 1], ["ip-minute", 1]]);
    expect(after.buckets).toEqual(before.buckets.map((bucket: object) =>
      reserved.includes(bucket) ? { ...bucket, count: 2 } : bucket));
    expect((await post(id, now, selection, ip, primary)).status).toBe(202);
    expect((await snapshot(id)).buckets).toEqual(after.buckets);
    expect(provider.starts).toHaveLength(starts);
  });

  it("rolls back the session, new generation and all counters when writing the pending submission fails", async () => {
    const now = new Date("2031-01-06T10:00:00Z");
    const { id } = await seedDailyPuzzle(primary.db, toKstDate(now));
    const before = await snapshot(id);
    const starts = provider.starts.length;
    await databasePool.query(`
      create function reject_test_pending_cook() returns trigger as $$
      begin raise exception 'forced reservation rollback'; end;
      $$ language plpgsql;
      create trigger reject_test_pending_cook before insert on pending_cooks
      for each row execute function reject_test_pending_cook();
    `);
    try {
      const response = await post(id, now, combinations(0), ip);
      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
      expect(await snapshot(id)).toEqual(before);
      expect(provider.starts).toHaveLength(starts);
    } finally {
      await databasePool.query("drop trigger reject_test_pending_cook on pending_cooks");
      await databasePool.query("drop function reject_test_pending_cook()");
    }
    expect((await post(id, now, combinations(0), ip)).status).toBe(202);
  });
});
