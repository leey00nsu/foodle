import { createHash, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createServer, request as upstreamRequest } from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fixtureGenerationOutput,
  fixtureOptionPrompts,
  fixturePublicData,
  fixtureRecipe,
  seedDailyPuzzle,
} from "../../scripts/seed-data";
import { migrateDatabase } from "../../scripts/migrate";
import { PUZZLE_DISPLAY_NAMES_HEADER, type CookResult, type CookSelection } from "@/entities/puzzle/model/contracts";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import { dailyPuzzles } from "@/server/db/schema";
import { buildIngredientPool } from "@/server/ingredient-pool";
import { DAILY_IMAGE_OUTPUT, DEFAULT_DAILY_IMAGE_MODEL, DEFAULT_LEESFIELD_MODEL } from "@/server/generation/image-profile";
import { toKstDate } from "@/shared/lib/kst-date";
import { hashSessionToken } from "@/server/session";
import { seedArchivePuzzle } from "../fixtures/archive-puzzle";
import { versionedPuzzle } from "../fixtures/versioned-puzzle";
import { fakeApiKey, fakeAssetHost, startFakeLeesfield } from "./fake-leesfield";
import { applyLegacyMigrations } from "./migration-fixture";

const adminDatabaseUrl =
  process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";

const authoringSecret = "local-game-api-authoring-key";
const edgeSecret = "isolated-game-api-integration-edge-secret";
const rateLimitKey = "isolated-game-api-integration-storage-key";
const legacyStylePrompt =
  "A realistic overhead food photograph of a single plated meal, soft daylight, neutral tabletop";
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
function shareImagePath(puzzleId: string, role: "target" | "cook"): string {
  return "/api/share-image?" + new URLSearchParams({ puzzleId, role });
}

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

function legacyComboKey(selections: CookSelection[], context: unknown[] = []) {
  const pairs = selections.map(({ slotId, optionId }) => [slotId, optionId]).sort();
  const version = context.length ? "food-tags-v4" : "food-tags-v1";
  return createHash("sha256").update(JSON.stringify([version, pairs, ...context])).digest("hex");
}

async function storedCache(
  selections: CookSelection[],
  {
    comboKey = legacyComboKey(selections),
    imageUrl = `https://${fakeAssetHost}/generated/${randomUUID()}.png`,
    ready = true,
    cachePuzzleId = puzzleId,
  } = {},
) {
  const generationId = randomUUID();
  const providerRequestId = randomUUID();
  const { rows: [{ id }] } = await databasePool.query<{ id: string }>(`
    insert into image_cache (puzzle_id, combo_key, generation_id, status, image_url,
      provider_request_id, deadline_at, next_check_at)
    values ($1, $2, $3, $4, $5, $6, now() + interval '2 minutes', now() - interval '1 second')
    returning id
  `, [cachePuzzleId, comboKey, generationId, ready ? "ready" : "pending", ready ? imageUrl : null, providerRequestId]);
  return { id, imageUrl, generationId, providerRequestId };
}

async function legacyPending(
  cookie: string,
  selections: CookSelection[],
  cache: { id: string; generationId: string },
  submittedAt = new Date("2026-01-02T12:30:23Z"),
) {
  const submissionId = randomUUID();
  await databasePool.query(`
    with saved_session as (
      insert into game_sessions (puzzle_id, token_hash) values ($1, $2)
      on conflict (puzzle_id, token_hash) do update set token_hash = excluded.token_hash
      returning id
    )
    insert into pending_cooks (session_id, client_submission_id, selections, cache_id, generation_id, submitted_at)
    select id, $3, $4, $5, $6, $7 from saved_session
  `, [puzzleId, hashSessionToken(tokenFromCookie(cookie)), submissionId, JSON.stringify(selections),
    cache.id, cache.generationId, submittedAt]);
  return { submissionId, submittedAt };
}

function providerCalls() {
  return [provider.catalogQueries, provider.schemaCalls, provider.projectCalls, provider.starts, provider.polls,
    provider.batchStarts, provider.batchPolls, provider.batchRetries].reduce((total, calls) => total + calls.length, 0);
}

async function pendingCache(submissionId: string) {
  const { rows } = await databasePool.query(`
    select c.*, p.failed from pending_cooks p join image_cache c on p.cache_id = c.id
    where p.client_submission_id = $1
  `, [submissionId]);
  expect(rows).toHaveLength(1);
  return rows[0];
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
  const { migrateDishNames } = await import("../../scripts/migrate-dish-names");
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
    await migrateDishNames(testDatabaseUrl, { apply: true });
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
  await databasePool.query("update daily_puzzles set generation_output = $1 where id = $2", [DAILY_IMAGE_OUTPUT, puzzleId]);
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
        FOODLE_TRUSTED_EDGE_SECRET: edgeSecret,
        FOODLE_RATE_LIMIT_SECRET: rateLimitKey,
        FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION: process.env.FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION ?? "static-ingredients-v2",
        OPENAI_API_KEY: "",
        LEESFIELD_BASE_URL: provider.url,
        LEESFIELD_ASSET_HOST: fakeAssetHost,
        LEESFIELD_API_KEY: fakeApiKey,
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
    await databasePool.query("delete from image_cache where puzzle_id = $1", [puzzleId]);
    await storedCache(wrongSelections);
  });

  afterEach(() => expect(providerCalls()).toBe(0));

  it("serves public Korean search metadata, a fixed share card and the chef icon without a session", async () => {
    const origin = "https://foodle.code-orangutan.site";
    const title = "푸들(Foodle) | 매일 푸는 요리 추리 게임";
    const description = "오늘의 요리 사진을 보고 픽셀 재료 3개를 골라요. 세 번 안에 정답에 도전해 보세요!";
    const alt = "푸들 로고와 푸들 셰프, 예시 요리 사진이 담긴 게임 소개 카드";
    const crawlerHeaders = { "user-agent": "facebookexternalhit/1.1" };
    const response = await fetch(baseUrl, { headers: crawlerHeaders });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/html/);
    expect(response.headers.get("set-cookie")).toBeNull();

    const html = await response.text();
    const head = html.match(/<head>(.*?)<\/head>/s)?.[1];
    expect(html).toContain('<html lang="ko">');
    expect(head).toContain(`<title>${title}</title>`);
    const canonical = head?.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    expect(canonical && new URL(canonical).href).toBe(`${origin}/`);
    const icon = head?.match(/<link rel="icon"[^>]*>/)?.[0];
    for (const attribute of ['href="/favicon-chef.png"', 'sizes="256x256"', 'type="image/png"']) {
      expect(icon).toContain(attribute);
    }
    expect(head).toContain('<link rel="apple-touch-icon" href="/favicon-chef.png"');
    for (const [property, value] of Object.entries({
      "og:type": "website",
      "og:title": title,
      "og:description": description,
      "og:site_name": "푸들(Foodle)",
      "og:locale": "ko_KR",
      "og:image": `${origin}/foodle-og.png`,
      "og:image:width": "1200",
      "og:image:height": "630",
      "og:image:type": "image/png",
      "og:image:alt": alt,
    })) {
      expect(head).toContain(`<meta property="${property}" content="${value}"`);
    }
    const ogUrl = head?.match(/<meta property="og:url" content="([^"]+)"/)?.[1];
    expect(ogUrl && new URL(ogUrl).href).toBe(`${origin}/`);
    for (const [name, value] of Object.entries({
      description,
      "twitter:card": "summary_large_image",
      "twitter:title": title,
      "twitter:description": description,
      "twitter:image": `${origin}/foodle-og.png`,
      "twitter:image:alt": alt,
    })) {
      expect(head).toContain(`<meta name="${name}" content="${value}"`);
    }
    for (const value of [fixtureRecipe.title, "/fixture-target.svg", puzzleId]) {
      expect(head).not.toContain(value);
    }

    for (const [path, width, height] of [
      ["/foodle-og.png", 1200, 630],
      ["/favicon-chef.png", 256, 256],
    ] as const) {
      const asset = await fetch(baseUrl + path);
      expect(asset.status).toBe(200);
      expect(asset.headers.get("content-type")).toBe("image/png");
      expect(asset.headers.get("set-cookie")).toBeNull();
      const bytes = Buffer.from(await asset.arrayBuffer());
      expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(bytes.subarray(12, 16).toString("ascii")).toBe("IHDR");
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([width, height]);
    }

    for (const [path, pageTitle] of [
      ["/play", "오늘의 요리"],
      ["/play/result", "플레이 결과"],
      ["/records", "나의 셰프 기록"],
      ["/cookbook", "나의 요리 도감"],
    ]) {
      const page = await fetch(baseUrl + path, { headers: crawlerHeaders });
      expect(page.status).toBe(200);
      const pageHead = (await page.text()).match(/<head>(.*?)<\/head>/s)?.[1];
      expect(pageHead).toContain(`<title>${pageTitle} | Foodle</title>`);
      const pageCanonical = pageHead?.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
      expect(pageCanonical && new URL(pageCanonical).href).not.toBe(`${origin}/`);
    }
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
    expect(serialized).not.toContain("menuNameEn");
    expect(serialized).not.toContain("Beef Bibimbap");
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
        internal_menu_name, generation_prompt, generation_seed, menu_name, menu_name_en, generation_output)
      select puzzle_date - 1, 'published', $1, public_data, $2,
        internal_menu_name, generation_prompt, generation_seed, '어제의 요리', 'Public cookbook dish yesterday', generation_output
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

  it("routes archive play, cook and date-scoped retry through Next without calling the image provider", async () => {
    const { createDatabase } = await import("@/server/db/client");
    const { db, pool } = createDatabase(testDatabaseUrl);
    const date = "2000-01-03";
    const fixture = await seedArchivePuzzle(db, date, { assetHost: fakeAssetHost });
    const root = `${baseUrl}/api/puzzles/archive/${date}`;
    const calls = [provider.starts.length, provider.polls.length, provider.batchStarts.length];
    try {
      const play = await fetch(`${root}/play`);
      expect(play.status).toBe(200);
      const cookie = play.headers.get("set-cookie")!.split(";", 1)[0];
      const scope = play.headers.get(PLAY_SCOPE_HEADER)!;
      expect(await play.json()).toMatchObject({ status: "available", puzzle: { id: fixture.puzzleId, date } });
      const headers = { cookie, [PLAY_SCOPE_HEADER]: scope, [PUZZLE_DISPLAY_NAMES_HEADER]: "1" };
      const submissionId = randomUUID();
      const cook = await fetch(`${root}/cook`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ puzzleId: fixture.puzzleId, submissionId, selections: fixture.correct }),
      });
      expect(cook.status).toBe(200);
      const result = await cook.json();
      expect(result).toMatchObject({ puzzleId: fixture.puzzleId, playMode: "archive", imageUrl: fixture.targetImageUrl });
      const retryUrl = `${baseUrl}/api/cook/${submissionId}?puzzleId=${fixture.puzzleId}`;
      expect((await fetch(retryUrl, { headers })).status).toBe(404);
      const replay = await fetch(`${retryUrl}&date=${date}`, { headers });
      expect(replay.headers.get(PLAY_SCOPE_HEADER)).toBe(scope);
      expect(await replay.json()).toStrictEqual(result);
      const detail = await fetch(root);
      expect(detail.status).toBe(200);
      expect(detail.headers.get("cache-control")).toBe("private, no-store");
      expect(await detail.json()).toStrictEqual({
        date, locked: true, imageUrl: fixture.targetImageUrl, ready: true, remainingAttempts: 3,
        stats: { completed: 1, successRate: 100, distribution: { firstTry: 1, secondTry: 0, thirdTry: 0, failed: 0 } },
        leaderboard: { registeredCount: 0, entries: [], myEntry: null },
      });
      expect([provider.starts.length, provider.polls.length, provider.batchStarts.length]).toEqual(calls);
    } finally {
      await pool.query("delete from daily_puzzle_authoring where puzzle_date = $1", [date]);
      await pool.query("delete from daily_puzzles where id = $1", [fixture.puzzleId]);
      await pool.end();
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

  it("checks an optional play scope without changing scoped idempotency or legacy JSON", async () => {
    const owner = await startSession();
    const peer = await startSession();
    const scope = owner.response.headers.get(PLAY_SCOPE_HEADER)!;
    const token = owner.cookie.slice("foodle_session=".length);
    expect(scope).toMatch(/^[a-f0-9]{64}$/);
    expect(scope).not.toBe(token);
    expect(scope).not.toBe(hashSessionToken(token));
    expect(peer.response.headers.get(PLAY_SCOPE_HEADER)).not.toBe(scope);
    expect((await getToday(owner.cookie)).response.headers.get(PLAY_SCOPE_HEADER)).toBe(scope);
    const id = randomUUID();
    const body = JSON.stringify({ puzzleId, submissionId: id, selections: correctSelections });
    const send = (cookie: string) => fetch(baseUrl + "/api/cook", {
      method: "POST", body, headers: { cookie, "content-type": "application/json", [PLAY_SCOPE_HEADER]: scope },
    });
    const status = (cookie: string) => fetch(baseUrl + "/api/cook/" + id + "?puzzleId=" + puzzleId, {
      headers: { cookie, [PLAY_SCOPE_HEADER]: scope },
    });

    const refused = await send(peer.cookie);
    expect(refused.status).toBe(428);
    expect((await refused.json()).error).toMatchObject({ code: "SESSION_REQUIRED", reloadToday: true });
    expect((await status(peer.cookie)).status).toBe(428);
    expect((await getToday(peer.cookie)).body.progress.attemptsUsed).toBe(0);

    const missing = await status(owner.cookie);
    expect(missing.status).toBe(404);
    expect(missing.headers.get(PLAY_SCOPE_HEADER)).toBe(scope);
    const first = await send(owner.cookie);
    expect(first.status).toBe(200);
    const recorded = await first.json();
    const retry = await send(owner.cookie);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual(recorded);
    expect((await cookStatus(owner.cookie, id)).body).toEqual(recorded);
    expect((await getToday(owner.cookie)).body.progress.attemptsUsed).toBe(1);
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
      expect(reply.body).toEqual({ ...result, playMode: "daily" });
      expect(reply.body).not.toHaveProperty("imageUrl");
    }
  });

  it("shares a validated stored combination across isolated sessions and replays it once per session", async () => {
    const owner = await startSession();
    const peer = await startSession();
    const outsider = await startSession();
    const { rows: [{ image_url: imageUrl }] } = await databasePool.query(
      "select image_url from image_cache where puzzle_id = $1", [puzzleId],
    );
    // The pre-food-tag key remains stored but must never satisfy a current lookup.
    const oldPairs = wrongSelections.map(({ slotId, optionId }) => [slotId, optionId]).sort();
    const oldKey = createHash("sha256").update(JSON.stringify(oldPairs)).digest("hex");
    const oldImage = await storedCache(wrongSelections, { comboKey: oldKey });
    const [first, second] = await Promise.all([
      submit(owner.cookie, [...wrongSelections].reverse()), submit(peer.cookie, wrongSelections),
    ]);
    for (const reply of [first, second]) {
      expect(reply.response.status).toBe(200);
      expect(reply.response.headers.get("cache-control")).toBe("private, no-store");
      expect(reply.body).toMatchObject({
        imageUrl, attemptNumber: 1, remainingAttempts: 2, success: false, completed: false,
      });
      expect(reply.body).not.toHaveProperty("recipe");
    }

    const replay = await submit(owner.cookie, wrongSelections, first.submissionId);
    expect(replay.body).toEqual(first.body);
    expect((await cookStatus(owner.cookie, first.submissionId)).body).toEqual(first.body);
    expect((await cookStatus(outsider.cookie, first.submissionId)).response.status).toBe(404);
    expect((await submit(owner.cookie, correctSelections, first.submissionId)).body.error.code)
      .toBe("SUBMISSION_CONFLICT");
    expect((await getToday(owner.cookie)).body.progress).toMatchObject({ attemptsUsed: 1, attempts: [first.body] });
    expect((await getToday(outsider.cookie)).body.progress.attempts).toEqual([]);
    expect((await databasePool.query(
      "select image_url, use_count from image_cache where puzzle_id = $1 order by use_count desc", [puzzleId],
    )).rows).toEqual([{ image_url: imageUrl, use_count: 2 }, { image_url: oldImage.imageUrl, use_count: 0 }]);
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
      const displayHeaders = (cookie: string, locale: string) => ({
        cookie, "Accept-Language": locale, [PUZZLE_DISPLAY_NAMES_HEADER]: "1",
      });
      const localizedToday = async (cookie: string, locale: string) => {
        const response = await fetch(`${baseUrl}/api/puzzles/today`, { headers: displayHeaders(cookie, locale) });
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        return response.json();
      };
      for (const locale of ["ko", "en"]) {
        expect(await localizedToday(owner.cookie, locale)).toEqual(owner.body);
        const locked = await fetch(`${baseUrl}/api/puzzles/archive/${owner.body.puzzle.date}`, {
          headers: displayHeaders(owner.cookie, locale),
        });
        expect(locked.headers.get("cache-control")).toBe("private, no-store");
        expect(await locked.json()).toStrictEqual({
          date: owner.body.puzzle.date, locked: true, imageUrl: owner.body.puzzle.targetImageUrl,
          stats: expect.objectContaining({ completed: expect.any(Number), distribution: expect.any(Object) }),
          leaderboard: expect.objectContaining({ entries: expect.any(Array), myEntry: null }),
        });
        const cookbook = await fetch(`${baseUrl}${locale === "ko" ? "" : "/en"}/cookbook`, {
          headers: displayHeaders(owner.cookie, locale),
        });
        expect(await cookbook.text()).not.toContain("currentDishName");
      }

      const imageUrl = (await storedCache(firstSelections, {
        comboKey: legacyComboKey(firstSelections, [
          "white ceramic bowl, warm wooden tabletop, even neutral lighting", ["sesame seeds", "sliced mushrooms"],
        ]),
      })).imageUrl;
      const result = await submit(owner.cookie, firstSelections);
      expect(result.response.status).toBe(200);
      expect(result.body.imageUrl).toBe(imageUrl);
      expect((await cookStatus(peer.cookie, result.submissionId)).response.status).toBe(404);
      expect(result.body.slots.map(({ label }: { label: string }) => label).sort()).toEqual([...labels].sort());
      expect(result.body).not.toHaveProperty("recipe");
      const restored = await getToday(owner.cookie);
      expect(restored.body.progress.attempts).toEqual([result.body]);
      expect(restored.body.puzzle.ingredients).toEqual(publicIngredients);
      for (const locale of ["ko", "en"]) {
        const recovered = await localizedToday(owner.cookie, locale);
        expect(recovered.progress).toMatchObject({ attemptsUsed: 1, completed: false, attempts: [expect.objectContaining({
          submissionId: result.submissionId, imageUrl,
          slots: expect.arrayContaining([
            expect.objectContaining({ label: "당근", labelEn: "carrot" }),
            expect.objectContaining({ label: "흰밥" }),
          ]),
        })] });
        expect(recovered.progress).not.toHaveProperty("recipe");
        expect(recovered.progress.attempts[0]).not.toHaveProperty("recipe");
        expect(recovered.progress.attempts[0].slots.find(({ label }: { label: string }) => label === "흰밥"))
          .not.toHaveProperty("labelEn");
        expect(recovered.puzzle.ingredients).toEqual(publicIngredients);
        const replay = await fetch(`${baseUrl}/api/cook/${result.submissionId}?puzzleId=${puzzleId}`, {
          headers: displayHeaders(owner.cookie, locale),
        });
        expect(replay.headers.get("cache-control")).toBe("private, no-store");
        expect(await replay.json()).toEqual(recovered.progress.attempts[0]);
      }
      expect((await databasePool.query(
        "select result from cook_attempts where client_submission_id = $1", [result.submissionId],
      )).rows).toEqual([{ result: result.body }]);
      const outsider = await getToday(peer.cookie);
      expect(outsider.body.progress.attempts).toEqual([]);
      expect(outsider.body.puzzle.ingredients).toEqual(publicIngredients);

      const failed = await submit(peer.cookie, [pick(wrongSelections[0]), pick(answers[1]), pick(answers[2])]);
      expect(failed.response.status).toBe(502);
      expect(failed.body).not.toHaveProperty("slots");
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

      for (const locale of ["ko", "en"]) {
        const ownerToday = await localizedToday(owner.cookie, locale);
        expect(ownerToday.progress.recipe).toMatchObject({ title: fixtureRecipe.title, titleEn: "Beef Bibimbap" });
        const peerToday = await localizedToday(peer.cookie, locale);
        expect(peerToday.progress).not.toHaveProperty("recipe");
        expect(peerToday.progress.attempts).toEqual([]);
        const archive = await fetch(`${baseUrl}/api/puzzles/archive/${owner.body.puzzle.date}`, {
          headers: displayHeaders(owner.cookie, locale),
        });
        expect(await archive.json()).toMatchObject({
          title: fixtureRecipe.title, titleEn: "Beef Bibimbap", ingredientLabelsEn: [null, null, "spinach"],
        });
        const cookbook = await fetch(`${baseUrl}${locale === "ko" ? "" : "/en"}/cookbook`, {
          headers: displayHeaders(owner.cookie, locale),
        });
        expect(await cookbook.text()).toMatch(/currentDishName[^}]+Beef Bibimbap/);
      }
    } finally {
      await databasePool.query(
        "update daily_puzzles set public_data = $1, answer_recipe = $2, base_prompt_en = $3, fixed_food_tags_en = $4 where id = $5",
        [snapshot.public_data, snapshot.answer_recipe, snapshot.base_prompt_en, snapshot.fixed_food_tags_en && JSON.stringify(snapshot.fixed_food_tags_en), puzzleId],
      );
    }
  });

  it.each(["v1", "v2"] as const)("plays and replays saved %s blueprint combinations with session-scoped disclosure", async (revision) => {
    const { rows: [{ date }] } = await databasePool.query<{ date: string }>(
      "select puzzle_date::text as date from daily_puzzles where id = $1", [puzzleId],
    );
    const targetImageUrl = `https://${fakeAssetHost}/generated/target-${revision}.webp`;
    const wrongImageUrl = `https://${fakeAssetHost}/generated/wrong-${revision}.webp`;
    const { puzzle, ingredients, answers, correctKey, wrongKey } = versionedPuzzle(revision, date, targetImageUrl);
    const id = randomUUID();
    const select = ({ id }: { id: string }) => ({ slotId: id, optionId: id });
    const correct = answers.map(select);
    const wrong = [ingredients[3], ...answers.slice(0, 2)].map(select);
    const headers = (cookie?: string) => ({
      [PUZZLE_DISPLAY_NAMES_HEADER]: "1", ...(cookie && { cookie }),
    });
    const today = (cookie?: string) => fetch(`${baseUrl}/api/puzzles/today`, { headers: headers(cookie) });
    const replay = (cookie: string, submissionId: string) =>
      fetch(`${baseUrl}/api/cook/${submissionId}?puzzleId=${id}`, { headers: headers(cookie) });
    const cook = (cookie: string, selections: CookSelection[], submissionId = randomUUID()) => {
      const request = cookRequest(cookie, selections, submissionId, id);
      request.headers.set(PUZZLE_DISPLAY_NAMES_HEADER, "1");
      return fetch(request);
    };
    const assertPrivate = (value: unknown, cookie: string) => {
      const json = JSON.stringify(value);
      expect(json).not.toMatch(/private |private-|canonicalKey|correctKeys|blueprint|ingredientCatalogVersion|generationSeed|comboKey|tokenHash|sessionId/);
      expect(json).not.toContain(tokenFromCookie(cookie));
      expect(json).not.toContain(hashSessionToken(tokenFromCookie(cookie)));
      for (const { key, optionId } of ingredients) {
        if (key.includes("_")) expect(json).not.toContain(key);
        expect(json).not.toContain(`"${optionId}"`);
      }
    };

    await databasePool.query("update daily_puzzles set puzzle_date = '2000-01-03' where id = $1", [puzzleId]);
    try {
      await drizzle(databasePool).insert(dailyPuzzles).values({ ...puzzle, id });
      await storedCache(wrong, { comboKey: wrongKey, imageUrl: wrongImageUrl, cachePuzzleId: id });
      await storedCache(correct, { comboKey: correctKey, imageUrl: targetImageUrl, cachePuzzleId: id });
      const load = await today();
      const cookie = load.headers.get("set-cookie")!.split(";", 1)[0];
      const initial = await load.json();
      expect(load.headers.get("cache-control")).toBe("private, no-store");
      expect(initial.puzzle).toEqual({
        id, date, targetImageUrl, slots: [],
        ingredients: [...ingredients].reverse().map(({ id, label, iconUrl }) => ({
          id, iconUrl, labelLength: label.replaceAll(" ", "").length,
        })),
      });
      expect(initial.progress).toMatchObject({ attempts: [], completed: false });
      expect(initial.progress).not.toHaveProperty("recipe");
      assertPrivate(initial, cookie);

      const submissionId = randomUUID();
      const first = await cook(cookie, wrong, submissionId);
      expect(first.status).toBe(200);
      const attempt = await first.json();
      expect(attempt).toMatchObject({ imageUrl: wrongImageUrl, attemptNumber: 1, completed: false });
      expect(attempt.slots).toHaveLength(3);
      expect(attempt.slots).toEqual(expect.arrayContaining([ingredients[3], ...answers.slice(0, 2)].map(
        ({ id, label, labelEn }) => ({ slotId: id, optionId: id, label, labelEn, correct: id !== ingredients[3].id }),
      )));
      expect(attempt).not.toHaveProperty("recipe");
      assertPrivate(attempt, cookie);
      expect(await (await cook(cookie, [...wrong].reverse(), submissionId)).json()).toStrictEqual(attempt);
      expect(await (await replay(cookie, submissionId)).json()).toStrictEqual(attempt);

      const peer = await startSession();
      expect((await replay(peer.cookie, submissionId)).status).toBe(404);
      const finish = await cook(cookie, [...correct].reverse());
      expect(finish.status).toBe(200);
      const result = await finish.json();
      expect(result).toMatchObject({
        imageUrl: targetImageUrl, attemptNumber: 2, completed: true, success: true, stars: 2,
        recipe: {
          title: puzzle.menuName, titleEn: puzzle.menuNameEn,
          slots: answers.map(({ id, label, labelEn }) => ({ optionId: id, optionLabel: label, optionLabelEn: labelEn })),
          distractors: [...ingredients.slice(3)].reverse().map(({ id, label, labelEn }) => ({ id, label, labelEn })),
        },
      });
      assertPrivate(result, cookie);
      expect((await (await today(cookie)).json()).progress).toMatchObject({ attemptsUsed: 2, attempts: [attempt, result], recipe: result.recipe });
      expect(await (await replay(cookie, result.submissionId)).json()).toStrictEqual(result);
      const peerProgress = (await (await today(peer.cookie)).json()).progress;
      expect(peerProgress).toEqual(initial.progress);

      for (const graded of [attempt, result]) {
        const response = await cookStatus(cookie, graded.submissionId, id);
        expect(response.response.status).toBe(200);
        expect(response.body.slots.every((slot: object) => !Object.hasOwn(slot, "labelEn"))).toBe(true);
        const { rows } = await databasePool.query(
          "select result from cook_attempts where client_submission_id = $1", [graded.submissionId],
        );
        expect(rows).toStrictEqual([{ result: response.body }]);
      }

      if (revision === "v2") {
        for (const [rowVersion, embeddedVersion] of [
          [null, "static-ingredients-v2"],
          ["future-catalog", "static-ingredients-v2"],
          ["static-ingredients-v2", "future-catalog"],
        ]) {
          await databasePool.query("update daily_puzzles set ingredient_catalog_version = $1, blueprint = $2 where id = $3",
            [rowVersion, { ...puzzle.blueprint, ingredientCatalogVersion: embeddedVersion }, id]);
          const failure = await cook(peer.cookie, wrong);
          expect(failure.status).toBe(502);
          expect(await failure.json()).toMatchObject({ error: { code: "IMAGE_GENERATION_FAILED" } });
          expect((await (await today(peer.cookie)).json()).progress).toStrictEqual(peerProgress);
        }
      }
      expect((await databasePool.query(
        "select image_url, use_count from image_cache where puzzle_id = $1 order by image_url", [id],
      )).rows).toStrictEqual([
        { image_url: targetImageUrl, use_count: 1 }, { image_url: wrongImageUrl, use_count: 1 },
      ]);
    } finally {
      await databasePool.query("delete from daily_puzzles where id = $1", [id]);
      await databasePool.query("update daily_puzzles set puzzle_date = $1 where id = $2", [date, puzzleId]);
    }
  });

  it("rejects unsupported catalog metadata on a procedural puzzle without spending an attempt", async () => {
    const { cookie } = await startSession();
    const selections = alternativeSelections(2);
    const pending = await legacyPending(cookie, selections, await storedCache(selections));
    await databasePool.query("update daily_puzzles set ingredient_catalog_version = 'future-catalog' where id = $1", [puzzleId]);
    try {
      for (const selections of [correctSelections, wrongSelections]) {
        const response = await submit(cookie, selections);
        expect(response.response.status).toBe(502);
        expect(response.body).toMatchObject({ error: { code: "IMAGE_GENERATION_FAILED" } });
      }
      expect((await cookStatus(cookie, pending.submissionId)).body.error.code).toBe("IMAGE_GENERATION_FAILED");
      expect(await pendingCache(pending.submissionId)).toMatchObject({ failed: true, use_count: 0 });
      expect((await getToday(cookie)).body.progress).toMatchObject({ attemptsUsed: 0, attempts: [] });
    } finally {
      await databasePool.query("update daily_puzzles set ingredient_catalog_version = null where id = $1", [puzzleId]);
    }
    expect((await submit(cookie, correctSelections)).body).toMatchObject({ attemptNumber: 1, completed: true, success: true });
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

  it("registers an actual completed cook through the leaderboard route via the trusted edge", async () => {
    const owner = await startSession();
    const other = await startSession();
    const submission = await submit(owner.cookie, correctSelections);
    expect(submission.response.status).toBe(200);
    expect(submission.body).toMatchObject({ completed: true, success: true, attemptNumber: 1, stars: 3 });

    const url = `${baseUrl}/api/leaderboard`;
    const registration = {
      method: "POST",
      headers: {
        "content-type": "application/json", cookie: owner.cookie,
        "X-Foodle-Edge-Auth": "untrusted", "CF-Connecting-IP": "invalid",
      },
      body: JSON.stringify({ puzzleId, nickname: "Route 셰프" }),
    };
    const direct = await fetch(url, registration);
    expect(direct.status).toBe(403);
    expect(await direct.json()).toEqual({ error: { code: "REGISTRATION_EDGE_FORBIDDEN" } });

    const edgePort = await availablePort();
    const edge = createServer((incoming, outgoing) => {
      const upstream = upstreamRequest(url, {
        method: "POST",
        headers: {
          ...incoming.headers,
          "x-foodle-edge-auth": edgeSecret,
          "cf-connecting-ip": "192.0.2.25",
        },
      }, (response) => {
        outgoing.writeHead(response.statusCode!, response.headers);
        response.pipe(outgoing);
      });
      upstream.on("error", () => outgoing.writeHead(502).end());
      incoming.pipe(upstream);
    });
    await new Promise<void>((resolve, reject) => {
      edge.once("error", reject);
      edge.listen(edgePort, "127.0.0.1", resolve);
    });
    try {
      const response = await fetch(`http://127.0.0.1:${edgePort}/api/leaderboard`, registration);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const body = await response.json();
      expect(body.myEntry).toMatchObject({ nickname: "Route 셰프", attempts: 1, stars: 3, rank: 1 });
      expect(await (await fetch(url, { headers: { cookie: other.cookie } })).json()).toEqual({ ...body, myEntry: null });
      expect(await (await fetch(url, { headers: { cookie: owner.cookie } })).json()).toEqual(body);

      const home = await fetch(baseUrl, { headers: { cookie: owner.cookie } });
      expect(home.status).toBe(200);
      const head = (await home.text()).match(/<head>(.*?)<\/head>/s)?.[1];
      expect(head).toContain('property="og:image" content="https://foodle.code-orangutan.site/foodle-og.png"');
      expect(head).not.toContain(body.myEntry.nickname);
      expect(head).not.toContain(fixtureRecipe.title);
    } finally {
      await new Promise<void>((resolve, reject) => edge.close((error) => error ? reject(error) : resolve()));
    }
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
    const savedWebpUrl = `https://${fakeAssetHost}/generated/saved-correct.webp`;
    const { rows: [{ target_image_url: originalTargetImageUrl }] } = await databasePool.query<{ target_image_url: string }>(
      "select target_image_url from daily_puzzles where id = $1", [puzzleId],
    );
    await databasePool.query("update daily_puzzles set target_image_url = $1 where id = $2", [savedWebpUrl, puzzleId]);
    const session = await startSession();
    const submissionId = randomUUID();
    const providerBefore = providerCalls();
    const [first, replay] = await Promise.all([
      submit(session.cookie, correctSelections, submissionId),
      submit(session.cookie, [...correctSelections].reverse(), submissionId),
    ]);
    expect(first.response.status).toBe(200);
    expect(replay.response.status).toBe(200);
    expect(first.body.stars).toBe(3);
    expect(first.body.imageUrl).toBe(savedWebpUrl);
    expect(first.body.imageUrl).toBe(session.body.puzzle.targetImageUrl);
    expect(first.body.recipe.title).toBe(fixtureRecipe.title);
    expect(replay.body).toEqual(first.body);
    const status = await cookStatus(session.cookie, submissionId);
    expect(status.response.status).toBe(200);
    expect(status.body).toEqual(first.body);
    expect(providerCalls()).toBe(providerBefore);

    const { createDatabase } = await import("@/server/db/client");
    const { handleCookRequest } = await import("@/server/play/cook-http");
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
    await databasePool.query("update daily_puzzles set target_image_url = $1 where id = $2", [originalTargetImageUrl, puzzleId]);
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

  it("rolls back legacy pending scoring and recovers the same final result after retry", async () => {
    const session = await startSession();
    await submit(session.cookie, wrongSelections);
    await submit(session.cookie, wrongSelections);
    const selections = alternativeSelections(2);
    const cache = await storedCache(selections);
    const accepted = await legacyPending(session.cookie, selections, cache);
    const readProgress = async (locale: string) => {
      const response = await fetch(`${baseUrl}/api/puzzles/today`, { headers: {
        cookie: session.cookie, [PUZZLE_DISPLAY_NAMES_HEADER]: "1", "Accept-Language": locale,
      } });
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      return (await response.json()).progress;
    };
    for (const locale of ["en", "ko"]) {
      expect(await readProgress(locale)).toMatchObject({
        pending: { puzzleId, submissionId: accepted.submissionId }, attemptsUsed: 2,
      });
    }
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
      imageUrl: cache.imageUrl, recipe: fixtureRecipe,
    });
    expect((await getToday(session.cookie)).body.progress).toMatchObject({
      attemptsUsed: 3, attempts: [expect.anything(), expect.anything(), status.body], stars: 0,
    });
    const restored = await readProgress("en");
    expect(restored).toMatchObject({
      completed: true, attemptsUsed: 3, recipe: { titleEn: "Beef Bibimbap" },
      attempts: [expect.anything(), expect.anything(), expect.objectContaining({ submissionId: accepted.submissionId })],
    });
    expect(restored).not.toHaveProperty("pending");
    const useCount = await databasePool.query(
      "select use_count from image_cache where provider_request_id = $1", [cache.providerRequestId],
    );
    expect(useCount.rows).toEqual([{ use_count: 1 }]);
  });

  it.each(["status", "same submission", "new valid submission"])(
    "releases an unresolved legacy submission through %s without generating an image",
    async (request) => {
      const { cookie } = await startSession();
      const selections = alternativeSelections(2);
      const stored = await storedCache(selections, { ready: false });
      const { submissionId } = await legacyPending(cookie, selections, stored);
      expect((await getToday(cookie)).body.progress).toMatchObject({
        pending: { puzzleId, submissionId, status: "pending" }, attemptsUsed: 0,
      });
      const initial = await pendingCache(submissionId);

      if (request !== "new valid submission") {
        const failure = request === "status"
          ? await cookStatus(cookie, submissionId)
          : await submit(cookie, selections, submissionId);
        expect(failure.response.status).toBe(502);
        expect(failure.body.error.code).toBe("IMAGE_GENERATION_FAILED");
        const { body } = await getToday(cookie);
        expect(body.progress).toMatchObject({ attemptsUsed: 0, remainingAttempts: 3, attempts: [] });
        expect(body.progress.pending).toBeUndefined();
      }
      expect((await submit(cookie, correctSelections)).body).toMatchObject({
        attemptNumber: 1, success: true, remainingAttempts: 2,
      });
      expect(await pendingCache(submissionId)).toEqual({ ...initial, failed: true });
      expect((await cookStatus(cookie, submissionId)).response.status).toBe(502);
      expect((await submit(cookie, correctSelections, submissionId)).body.error.code).toBe("SUBMISSION_CONFLICT");
    },
  );

  it.each([
    { imageUrl: `https://${fakeAssetHost}/generated/signed.png?token=fixture`, mismatched: false },
    { imageUrl: "https://wrong-host.invalid/image.png", mismatched: false },
    { imageUrl: `https://${fakeAssetHost}/generated/stale.png`, mismatched: true },
  ])("rejects an unusable legacy image reference (%j)", async ({ imageUrl, mismatched }) => {
    const { cookie } = await startSession();
    const selections = alternativeSelections(2);
    const cache = await storedCache(selections, { imageUrl });
    const { submissionId } = await legacyPending(cookie, selections, {
      ...cache, generationId: mismatched ? randomUUID() : cache.generationId,
    });

    expect((await cookStatus(cookie, submissionId)).body.error.code).toBe("IMAGE_GENERATION_FAILED");
    expect((await getToday(cookie)).body.progress).toMatchObject({ attemptsUsed: 0, attempts: [] });
    expect(await pendingCache(submissionId)).toMatchObject({ failed: true, use_count: 0 });
    if (!mismatched) {
      expect((await submit(cookie, selections)).body.error.code).toBe("IMAGE_GENERATION_FAILED");
    }
    expect((await submit(cookie, wrongSelections)).body).toMatchObject({ attemptNumber: 1, success: false });
  });

  it("drops only the generation counters and preserves stored play and ranking rows", async () => {
    const cutoverName = `foodle_cutover_${randomUUID().replaceAll("-", "")}`;
    const admin = new Pool({ connectionString: adminDatabaseUrl });
    const { createDatabase } = await import("@/server/db/client");
    const { handleCookStatus } = await import("@/server/play/cook-http");
    const { migrateDishNames } = await import("../../scripts/migrate-dish-names");
    const cutoverUrl = databaseUrlFor(cutoverName);
    const { db, pool } = createDatabase(cutoverUrl);
    const token = randomUUID();
    const pendingToken = randomUUID();
    const completedId = randomUUID();
    const pendingId = randomUUID();
    const tables = ["daily_puzzles", "image_cache", "game_sessions", "cook_attempts", "pending_cooks", "leaderboard_entries"];
    const snapshot = () => Promise.all(tables.map(async (table) => (
      await pool.query(`select to_jsonb(t) - 'menu_name' - 'menu_name_en' - 'ingredient_catalog_version' - 'play_mode' as row
        from ${table} t order by row`)
    ).rows));

    vi.stubEnv("LEESFIELD_BASE_URL", provider.url);
    vi.stubEnv("LEESFIELD_ASSET_HOST", fakeAssetHost);
    vi.stubEnv("LEESFIELD_API_KEY", fakeApiKey);
    try {
      await admin.query(`create database "${cutoverName}"`);
      await applyLegacyMigrations(db, 23);
      const { rows: [{ id }] } = await pool.query(`
        insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
          internal_menu_name, generation_prompt, generation_seed)
        values ('2031-01-02', 'published', '/fixture-target.svg', $1, $2,
          'fixture-beef-bibimbap', 'legacy fixture', 20261128) returning id
      `, [fixturePublicData, fixtureRecipe]);
      const result: CookResult = {
        puzzleId: id, submissionId: completedId, attemptNumber: 1, remainingAttempts: 2,
        slots: correctSelections.map((selection) => ({ ...selection, correct: true })),
        completed: true, success: true, stars: 3, imageUrl: "/fixture-target.svg", recipe: fixtureRecipe,
      };
      const { rows: [{ id: sessionId }] } = await pool.query(`
        insert into game_sessions (puzzle_id, token_hash, attempt_count, completed, success, stars)
        values ($1, $2, 1, true, true, 3) returning id
      `, [id, hashSessionToken(token)]);
      await pool.query(`
        insert into cook_attempts (session_id, client_submission_id, attempt_number, selections, result, submitted_at)
        values ($1, $2, 1, $3, $4, '2031-01-02T06:00:00Z')
      `, [sessionId, completedId, JSON.stringify(correctSelections), result]);
      await pool.query("insert into leaderboard_entries (session_id, nickname) values ($1, '이전 셰프')", [sessionId]);
      await pool.query(`
        with pending_session as (
          insert into game_sessions (puzzle_id, token_hash) values ($1, $2) returning id
        ), cached as (
          insert into image_cache (puzzle_id, combo_key, generation_id, status, image_url,
            provider_request_id, deadline_at, next_check_at)
          values ($1, $3, gen_random_uuid(), 'pending', null, 'previous-job', now() + interval '2 minutes', now()),
            ($1, $4, gen_random_uuid(), 'ready', $5, 'stored-job', now(), now())
          returning id, generation_id, status
        )
        insert into pending_cooks (session_id, client_submission_id, selections, cache_id, generation_id)
        select pending_session.id, $6, $7, cached.id, cached.generation_id
        from pending_session cross join cached where cached.status = 'pending'
      `, [id, hashSessionToken(pendingToken), legacyComboKey(wrongSelections), legacyComboKey(alternativeSelections(2)),
        `https://${fakeAssetHost}/generated/ready.png`, pendingId, JSON.stringify(wrongSelections)]);
      await pool.query(`
        insert into generation_limit_buckets (scope, bucket_key, window_start, count)
        values ('ip-minute', 'hashed-fixture', '2031-01-02T06:00:00Z', 5)
      `);
      const rowsBefore = await snapshot();

      await migrateDishNames(cutoverUrl, { apply: true });
      await migrateDatabase(cutoverUrl);
      expect((await pool.query("select ingredient_catalog_version from daily_puzzles where id = $1", [id])).rows)
        .toEqual([{ ingredient_catalog_version: null }]);
      expect((await pool.query("select to_regclass('public.generation_limit_buckets') as table_name")).rows)
        .toEqual([{ table_name: null }]);
      expect((await pool.query("select distinct play_mode from game_sessions")).rows).toEqual([{ play_mode: "daily" }]);
      expect(await snapshot()).toEqual(rowsBefore);

      const status = (submissionId: string, sessionToken: string) => handleCookStatus(
        new Request(`http://127.0.0.1/api/cook/${submissionId}?puzzleId=${id}`, {
          headers: { cookie: `foodle_session=${sessionToken}` },
        }), db, submissionId,
      );
      expect(await (await status(completedId, token)).json()).toEqual({ ...result, playMode: "daily" });
      const late = await status(pendingId, pendingToken);
      expect(late.status).toBe(502);
      expect(await late.json()).toMatchObject({ error: { code: "IMAGE_GENERATION_FAILED" } });
      const rowsAfter = await snapshot();
      expect(rowsAfter).toEqual(rowsBefore.map((rows, index) => tables[index] === "pending_cooks"
        ? rows.map(({ row }) => ({ row: { ...row, failed: true } })) : rows));
    } finally {
      vi.unstubAllEnvs();
      await pool.end();
      try {
        // Let PostgreSQL wait for the closing pool connections.
        await admin.query(`drop database if exists "${cutoverName}"`);
      } finally {
        await admin.end();
      }
    }
  });

  it("finishes an accepted submission after the KST date changes and scopes caches to each puzzle", async () => {
    const { cookie } = await startSession();
    const selections = alternativeSelections(3, 2);
    const cache = await storedCache(selections);
    const accepted = await legacyPending(cookie, selections, cache);
    expect((await submit(cookie, wrongSelections)).body.error.code).toBe("COOK_PENDING");

    const today = toKstDate(new Date());
    await databasePool.query("update daily_puzzles set puzzle_date = '2000-01-03' where id = $1", [puzzleId]);
    try {
      expect((await getToday(cookie)).body).toEqual({ status: "unavailable" });
      const oldNew = await submit(cookie, wrongSelections);
      expect(oldNew.response.status).toBe(409);
      expect(oldNew.body.error).toMatchObject({ code: "PUZZLE_EXPIRED", reloadToday: true });
      const result = await cookStatus(cookie, accepted.submissionId);
      expect(result.response.status).toBe(200);
      expect(result.body).toMatchObject({ puzzleId, imageUrl: cache.imageUrl, attemptNumber: 1 });
      expect((await submit(cookie, selections, accepted.submissionId)).body).toEqual(result.body);
      expect((await databasePool.query(
        "select submitted_at from cook_attempts where client_submission_id = $1", [accepted.submissionId],
      )).rows).toEqual([{ submitted_at: accepted.submittedAt }]);

      const { createDatabase } = await import("@/server/db/client");
      const seeded = createDatabase(testDatabaseUrl);
      try {
        const { id: nextPuzzleId } = await seedDailyPuzzle(seeded.db, today);
        const next = await submit(cookie, selections, randomUUID(), nextPuzzleId);
        expect(next.response.status).toBe(502);
        expect((await databasePool.query("select * from image_cache where puzzle_id = $1", [nextPuzzleId])).rows)
          .toEqual([]);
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

  it("leaves no submission or cache writes for a fresh cache miss and allows a later valid cook", async () => {
    const { cookie } = await startSession();
    const before = await databasePool.query("select * from image_cache where puzzle_id = $1", [puzzleId]);
    const { response, body, submissionId } = await submit(cookie, alternativeSelections(4));
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(body.error.code).toBe("IMAGE_GENERATION_FAILED");
    expect((await cookStatus(cookie, submissionId)).response.status).toBe(404);
    expect((await getToday(cookie)).body.progress).toMatchObject({ attemptsUsed: 0, attempts: [], remainingAttempts: 3 });
    expect((await databasePool.query("select * from image_cache where puzzle_id = $1", [puzzleId])).rows)
      .toEqual(before.rows);
    expect((await databasePool.query("select * from pending_cooks")).rows).toEqual([]);
    expect((await databasePool.query("select * from game_sessions where token_hash = $1", [
      hashSessionToken(tokenFromCookie(cookie)),
    ])).rows).toEqual([]);
    expect((await submit(cookie, correctSelections)).body).toMatchObject({ attemptNumber: 1, success: true });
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
