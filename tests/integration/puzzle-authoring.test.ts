import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { runDailyPuzzleCommand } from "../../scripts/daily-puzzle";
import { migrateDatabase } from "../../scripts/migrate";
import { seedDailyPuzzle } from "../../scripts/seed-data";
import { DEFAULT_IMAGE_OUTPUT, DEFAULT_LEESFIELD_MODEL } from "@/server/generation/image-profile";
import { createDatabase } from "@/server/db/client";
import { advancePuzzleAuthoring, handlePuzzleAuthoringRequest } from "@/server/authoring";
import { getTodayPuzzle } from "@/server/play/game-service";
import { OpenAIRecipeClient } from "@/server/authoring/openai-recipe";
import { authoredAnswerPrompt, authoredPayload, completedRecipe } from "../fixtures/authored-puzzle";
import { viggleModelId } from "../fixtures/viggle-schema";
import { fakeApiKey, fakeAssetHost, imageUrlFor, startFakeLeesfield } from "./fake-leesfield";

const secret = "authoring-integration-only";
const openaiKey = "openai-integration-only";
const now = new Date("2032-06-10T03:00:00.000Z");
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
  const isolatedUrl = new URL(adminUrl);
  isolatedUrl.pathname = `/${databaseName}`;
  testDb = createDatabase(isolatedUrl.toString());
  await migrateDatabase(isolatedUrl.toString());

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

beforeEach(() => {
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
    expect(envelope.instructions).toContain("recently used menu names");
    expect(JSON.parse(envelope.input)).toMatchObject({ puzzleDate: date, recentMenuNames: [] });

    vi.stubEnv("OPENAI_MODEL", "different-model");
    vi.stubEnv("LEESFIELD_MODEL", "different-model");
    await Promise.all([request(date), request(date)]);
    const prepared = await jobFor(date);
    expect(JSON.parse(prepared.start_body)).toEqual({
      type: "image",
      model: viggleModelId,
      dynamicParams: {
        ...DEFAULT_IMAGE_OUTPUT,
        prompt: authoredAnswerPrompt,
        seed: prepared.generation_seed,
        randomize_seed: false,
        enhance: "Off",
      },
    });
    expect(prepared.openai_model).toBe("gpt-6-luna");
    expect(prepared.generation_model).toBe(DEFAULT_LEESFIELD_MODEL);
    expect(provider.catalogQueries).toEqual([`?type=image&q=${DEFAULT_LEESFIELD_MODEL}`]);
    expect(provider.schemaCalls).toHaveLength(1);
    expect(provider.starts).toHaveLength(startCount);

    await Promise.all([request(date), request(date)]);
    expect(provider.starts).toHaveLength(startCount + 1);
    const job = await submittedJob(date);
    expect((await jobFor(date)).provider_request_id).toBe(job.requestId);
    expect(provider.starts.at(-1)).toMatchObject({ key: prepared.generation_id, serialized: prepared.start_body });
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
      generation_prompt: authoredAnswerPrompt,
      generation_model: DEFAULT_LEESFIELD_MODEL,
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
    expect(requests).toHaveLength(prior + 1);
    expect(await puzzleRows(date)).toHaveLength(1);
  });

  it("replays the exact accepted request after receipt persistence fails", async () => {
    const date = "2032-06-12";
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

    const past = "2032-06-08";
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
    try {
      await vi.waitFor(() => expect(provider.polls.at(-1)).toBe(retriedJob.requestId));
      await seedDailyPuzzle(testDb.db, date);
      const seeded = await puzzleRows(date);
      provider.releaseHeldResponse(retriedJob);
      await expect(pendingPoll).resolves.toEqual({ date, status: "published", puzzleId: seeded[0].id });
      expect(await puzzleRows(date)).toEqual(seeded);
      expect((await jobFor(date)).status).toBe("occupied");
    } finally {
      await pendingPoll;
    }
  });

  it("archives only a rejected draft and starts a new generation for the same date", async () => {
    const date = "2032-06-29";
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
        providerRequestId: old.requestId, reason: "비슷한 후보" },
    ]);
    await prepare(date);
    await advance(date);
    const next = await submittedJob(date);
    expect(next.requestId).not.toBe(old.requestId);
    expect(JSON.parse(requests.at(-1)?.body ?? "{}").input).toContain(authoredPayload.menuName);
    next.status = "completed";
    next.result = { images: [{ url: imageUrlFor(next) }] };
    await makeDue(date);
    const replacement = await advance(date);
    expect(replacement.status).toBe("draft");
    expect((await puzzleRows(date))[0].target_image_url).toBe(imageUrlFor(next));
    await runDailyPuzzleCommand(testDb.db, [
      "publish", date, "--blind", "--reviewer", "테스트 검수자", "--attempts", "2", "--evidence", "검수표",
    ], now);
    await expect(runDailyPuzzleCommand(testDb.db, ["reject", date, "--reason", "변경 시도"], now))
      .rejects.toThrow("draft_unavailable");
    expect((await puzzleRows(date))[0].status).toBe("published");
  });
});
