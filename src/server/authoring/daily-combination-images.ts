import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { AUTHORING_WORKER_POLL_INTERVAL_MS } from "@/entities/puzzle/model/authoring-schedule";
import { INGREDIENT_COMBINATION_COUNT } from "@/entities/puzzle/model/game-rules";
import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import { and, eq, inArray, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs,
  dailyPuzzleCombinationImages as images,
  imageCache,
  type AuthoringFailure,
  type DailyPuzzleAuthoring,
  type DailyPuzzleCombinationImage,
  type ImageBatchRetry,
  type ImageBatchRetryItem,
} from "@/server/db/schema";
import { assembleBlueprintPrompt, blueprintImageComboKey } from "@/server/generation/blueprint-prompt";
import {
  DAILY_IMAGE_OUTPUT,
  getLeesfieldAssetHost,
  isLeesfieldAssetUrl,
  LEGACY_DAILY_IMAGE_OUTPUT,
  PRECOMPUTED_IMAGE_MODE,
  type DailyImageOutput,
} from "@/server/generation/image-profile";
import { isConfirmedMissingBatchImage, LEESFIELD_POLL_INTERVAL_MS, Leesfield, LeesfieldError, type DailyParams } from "@/server/generation/leesfield";

import { activeAuthoringLease, dbAfter, type AuthoringLease } from "./authoring-lease";
import { createCombinationBatchRetryKey, MAX_COMBINATION_BATCH_IMAGE_ATTEMPTS } from "./combination-image-policy";
import { getPuzzleReview } from "./puzzle-review-state";

const submitIntervalMs = 6_000;
const MIN_COMBINATION_BATCH_WAIT_MS = 50;
const pollTimeoutMs = 5_000;
const maxPollsPerStage = 8;
const maxSingleImageGenerations = 3;
const submitLock = "foodle:daily-image-submission";
const clearLease = { leaseToken: null, leaseUntil: null };

type ImageWork = DailyPuzzleCombinationImage;
type ReadyImage = ImageWork & { providerRequestId: string; imageUrl: string };
type ImageUpdate = Partial<ImageWork>;
type ProviderUpdate = { image: ImageWork; update: ImageUpdate; halt?: AuthoringFailure; deferSubmissionsUntil?: Date };

export function planImages(blueprint: DailyPuzzleBlueprint) {
  const keys = blueprint.ingredients.map(({ canonicalKey }) => canonicalKey).sort();
  const prompts = new Map<string, string>();
  const ingredients = new Map<string, string[]>();
  for (const [firstIndex, first] of keys.entries()) {
    for (let secondIndex = firstIndex + 1; secondIndex < keys.length; secondIndex++) {
      for (const third of keys.slice(secondIndex + 1)) {
        const combination = assembleBlueprintPrompt(blueprint, [first, keys[secondIndex], third]);
        if (combination) {
          const comboKey = blueprintImageComboKey(combination.key);
          prompts.set(comboKey, combination.prompt);
          ingredients.set(comboKey, [first, keys[secondIndex], third]);
        }
      }
    }
  }
  const answer = assembleBlueprintPrompt(blueprint, blueprint.correctKeys);
  const answerKey = answer && blueprintImageComboKey(answer.key);
  if (!answerKey || !prompts.has(answerKey) || prompts.size !== INGREDIENT_COMBINATION_COUNT) return undefined;
  return { prompts, answerKey, ingredients };
}

function supportedOutput(output: DailyPuzzleAuthoring["generationOutput"]): DailyImageOutput | undefined {
  if (isDeepStrictEqual(output, LEGACY_DAILY_IMAGE_OUTPUT)) return LEGACY_DAILY_IMAGE_OUTPUT;
  if (isDeepStrictEqual(output, DAILY_IMAGE_OUTPUT)) return DAILY_IMAGE_OUTPUT;
  return undefined;
}

function dailyParams(output: DailyImageOutput, seed: number, prompt: string): DailyParams {
  const { width, height, advanced__cfg, advanced__steps } = output;
  const common = { seed, width, height, prompt, advanced__cfg, advanced__steps };
  return "advanced__quality" in output
    ? { ...common, advanced__quality: output.advanced__quality }
    : common;
}

function batchBody(model: string, projectId: string, items: { comboKey: string; dynamicParams: DailyParams }[]) {
  return { type: "image", model, projectIds: [projectId], items };
}

export function submissionKey(date: string, generationId: string, body: string) {
  const payloadHash = createHash("sha256").update(JSON.stringify([date, generationId, body])).digest("hex");
  return `foodle-batch-${payloadHash}`;
}

function orderedPrompts(prompts: Map<string, string>) {
  return [...prompts.keys()].sort().map((comboKey) => [comboKey, prompts.get(comboKey)!] as const);
}

function byDate(date: string) {
  return eq(images.puzzleDate, date);
}

function byImage({ puzzleDate, comboKey, generationId }: ImageWork) {
  return and(byDate(puzzleDate), eq(images.comboKey, comboKey), eq(images.generationId, generationId));
}

function failure(reason: AuthoringFailure) {
  return { status: "failed" as const, failure: reason };
}

export async function initializeCombinationImages(
  database: FoodleDatabase, lease: AuthoringLease, blueprint: DailyPuzzleBlueprint, signal: AbortSignal,
) {
  const plan = planImages(blueprint);
  const output = supportedOutput(lease.generationOutput);
  if (!plan || !output) {
    return failure("combination_prompts_invalid");
  }

  const projectId = process.env.LEESFIELD_PROJECT_ID?.trim();
  if (!projectId) return failure("leesfield_project");

  const provider = new Leesfield();
  try {
    if (!(await provider.hasFoodleProject(projectId, signal))) return failure("leesfield_project");
  } catch (error) {
    if (!(error instanceof LeesfieldError)) throw error;
    return error.retryAt ? { nextCheckAt: error.retryAt } : failure("leesfield_project");
  }

  const entries = orderedPrompts(plan.prompts);
  const params = entries.map(([, prompt]) => dailyParams(output, lease.generationSeed, prompt));
  try {
    const bodies = await provider.prepareDailyImages(lease.generationModel, params, projectId, signal);
    const model = bodies[0].model;
    const body = JSON.stringify(batchBody(model, projectId, entries.map(([comboKey], index) => ({
      comboKey, dynamicParams: bodies[index].dynamicParams,
    }))));
    await database.transaction(async (tx) => {
      const [owner] = await tx.update(jobs).set({
        imageProjectId: projectId,
        imageBatchModelId: model,
        imageBatchSubmitBody: body,
        imageBatchSubmitKey: submissionKey(lease.puzzleDate, lease.generationId, body),
        nextCheckAt: dbAfter(0),
        ...clearLease,
      }).where(activeAuthoringLease(lease)).returning({ date: jobs.puzzleDate });
      if (!owner) return;
      await tx.insert(images).values(entries.map(([comboKey], index) => ({
        puzzleDate: owner.date,
        comboKey,
        generationId: randomUUID(),
        startBody: JSON.stringify(bodies[index]),
      })));
    });
    return undefined;
  } catch (error) {
    if (!(error instanceof LeesfieldError)) throw error;
    return error.retryAt ? { nextCheckAt: error.retryAt } : failure("leesfield_request");
  }
}

export function isReadyCombinationImage(image: ImageWork): image is ReadyImage {
  return !!image.readyAt && !image.failure && !!image.providerRequestId?.trim() &&
    isLeesfieldAssetUrl(image.imageUrl, getLeesfieldAssetHost());
}

export function sealedCombinationImages(job: DailyPuzzleAuthoring, blueprint: DailyPuzzleBlueprint, rows: ImageWork[]) {
  const plan = planImages(blueprint);
  const { imageProjectId, imageBatchModelId, generationOutput, generationSeed } = job;
  const output = supportedOutput(generationOutput);
  if (!plan || rows.length !== plan.prompts.size || !imageProjectId?.trim() || !imageBatchModelId?.trim() ||
      !output) return undefined;

  if (job.imageBatchSubmitBody !== null) {
    if (!job.imageBatchSubmitKey || !job.imageBatchProviderId || job.imageBatchRetry) return undefined;
    const items = orderedPrompts(plan.prompts).map(([comboKey, prompt]) => ({
      comboKey, dynamicParams: dailyParams(output, generationSeed, prompt),
    }));
    try {
      if (!isDeepStrictEqual(JSON.parse(job.imageBatchSubmitBody), batchBody(imageBatchModelId, imageProjectId, items))) {
        return undefined;
      }
    } catch {
      return undefined;
    }
  }

  const valid = validCombinationInputs(job, blueprint, rows);
  if (valid.size !== plan.prompts.size) return undefined;
  const assets = new Map<string, ReadyImage>();
  const requestIds = new Set<string>();
  const urls = new Set<string>();
  for (const row of rows) {
    if (!isReadyCombinationImage(row) || assets.has(row.comboKey) ||
        requestIds.has(row.providerRequestId) || urls.has(row.imageUrl)) return undefined;
    assets.set(row.comboKey, row);
    requestIds.add(row.providerRequestId);
    urls.add(row.imageUrl);
  }
  return { assets, answer: assets.get(plan.answerKey)! };
}

export function validCombinationInputs(job: DailyPuzzleAuthoring, blueprint: DailyPuzzleBlueprint, rows: ImageWork[]) {
  const plan = planImages(blueprint);
  const output = supportedOutput(job.generationOutput);
  const { imageBatchModelId: model, imageProjectId: project } = job;
  const inputs = new Map<string, DailyParams>();
  if (!plan || !output || !model || !project) return inputs;
  for (const row of rows) {
    const prompt = plan.prompts.get(row.comboKey);
    if (!prompt) continue;
    const dynamicParams = dailyParams(output, job.generationSeed, prompt);
    try {
      if (isDeepStrictEqual(JSON.parse(row.startBody), { type: "image", model, dynamicParams, projectIds: [project] })) {
        inputs.set(row.comboKey, dynamicParams);
      }
    } catch {
      // An invalid stored request is excluded from progress and repair.
    }
  }
  return inputs;
}

export function buildRepairBatchBody(job: DailyPuzzleAuthoring, inputs: Map<string, DailyParams>, keys: string[]) {
  return JSON.stringify(batchBody(job.imageBatchModelId!, job.imageProjectId!, keys.map((comboKey) => ({
    comboKey, dynamicParams: inputs.get(comboKey)!,
  }))));
}

export function loadCombinationImages(database: FoodleDatabase, date: string) {
  return database.select().from(images).where(byDate(date));
}

export function deleteCombinationImages(database: FoodleDatabase, date: string) {
  return database.delete(images).where(byDate(date));
}

export async function combinationCacheMatches(
  database: FoodleDatabase, puzzleId: string, assets: Map<string, ReadyImage>, { lock = true } = {},
) {
  const query = database.select({
    comboKey: imageCache.comboKey,
    status: imageCache.status,
    generationId: imageCache.generationId,
    providerRequestId: imageCache.providerRequestId,
    imageUrl: imageCache.imageUrl,
  }).from(imageCache).where(eq(imageCache.puzzleId, puzzleId));
  const cached = await (lock ? query.for("share") : query);
  return cached.length === assets.size && cached.every((row) => {
    const source = assets.get(row.comboKey);
    return source && row.status === "ready" && row.generationId === source.generationId &&
      row.providerRequestId === source.providerRequestId && row.imageUrl === source.imageUrl;
  });
}

async function reserveProviderWork(database: FoodleDatabase, lease: AuthoringLease, rows: ImageWork[]) {
  return database.transaction(async (tx) => {
    const [owner] = await tx.select({ date: jobs.puzzleDate }).from(jobs)
      .where(activeAuthoringLease(lease)).for("update");
    if (!owner) return undefined;

    const { rows: [{ nowMs }] } = await tx.execute<{ nowMs: number }>(sql`
      select (extract(epoch from clock_timestamp()) * 1000)::double precision as "nowMs"
    `);
    const exhausted = rows.find((image) => image.failure)?.failure;
    if (exhausted) return { polls: [], exhausted };
    const pending = rows.filter((image) => !image.failure && !image.imageUrl);
    const due = pending.filter((image) => image.nextCheckAt.getTime() <= nowMs)
      .sort((a, b) => a.nextCheckAt.getTime() - b.nextCheckAt.getTime());
    const polls = due.filter((image) => image.providerRequestId).slice(0, maxPollsPerStage);
    const starts = due.filter((image) => !image.providerRequestId);
    // Replay unacknowledged dispatches before assigning new work.
    const start = starts.find((image) => image.firstSubmittedAt) ?? starts[0];
    if (start) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${submitLock}))`);
      const { rows: [{ allowed }] } = await tx.execute<{ allowed: boolean }>(sql`
        select coalesce(max(${jobs.imageNextSubmitAt}) <= clock_timestamp(), true) as allowed from ${jobs}
      `);
      if (allowed) {
        await tx.update(jobs).set({ imageNextSubmitAt: dbAfter(submitIntervalMs) })
          .where(eq(jobs.puzzleDate, owner.date));
        await tx.update(images).set({
          submitAttempts: sql`${images.submitAttempts} + 1`,
          firstSubmittedAt: sql`coalesce(${images.firstSubmittedAt}, clock_timestamp())`,
          lastSubmittedAt: dbAfter(0),
        }).where(byImage(start));
        return { polls, start };
      }
    }
    return { polls };
  });
}

function terminalUpdate(image: ImageWork, reason: NonNullable<ImageWork["failure"]>, providerRequestId?: string) {
  if (image.generation >= maxSingleImageGenerations) {
    return {
      update: { failure: reason, ...(providerRequestId ? { providerRequestId, acceptedAt: new Date() } : {}) },
      halt: reason,
    };
  }
  return {
    update: {
      generation: image.generation + 1,
      generationId: randomUUID(),
      providerRequestId: null,
      acceptedAt: null,
      nextCheckAt: new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS),
    },
  };
}

async function checkImage(provider: Leesfield, image: ImageWork, signal: AbortSignal): Promise<ProviderUpdate> {
  const nextCheckAt = () => new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS);
  const providerRequestId = image.providerRequestId;
  try {
    if (!providerRequestId) {
      const started = await provider.start(image.startBody, image.generationId, signal);
      const update = started.status === "failed" || started.status === "cancelled"
        ? terminalUpdate(image, "leesfield_failed", started.requestId)
        : { update: { providerRequestId: started.requestId, acceptedAt: new Date(), nextCheckAt: nextCheckAt() } };
      return { image, ...update };
    }

    const result = await provider.inspect(providerRequestId, signal);
    if (result.status === "ready") return { image, update: { imageUrl: result.imageUrl, readyAt: new Date() } };
    if (result.status === "pending" || result.reason === "invalid_status") {
      return { image, update: { nextCheckAt: nextCheckAt() } };
    }
    return { image, ...terminalUpdate(image, result.reason === "provider_failed" ? "leesfield_failed" : "leesfield_url") };
  } catch (error) {
    if (!(error instanceof LeesfieldError)) throw error;
    if (!error.retryAt) {
      return { image, update: {}, halt: providerRequestId ? "leesfield_status" : error.httpStatus === 403 ? "leesfield_project" : "leesfield_request" };
    }
    return {
      image,
      update: { nextCheckAt: error.retryAt },
      ...(!providerRequestId && error.httpStatus === 429 ? { deferSubmissionsUntil: error.retryAt } : {}),
    };
  }
}

async function progressIndividualCombinationImages(
  database: FoodleDatabase, lease: AuthoringLease, rows: ImageWork[], signal: AbortSignal,
) {
  const work = await reserveProviderWork(database, lease, rows);
  if (!work) return;
  const provider = new Leesfield();
  const pollSignal = AbortSignal.any([signal, AbortSignal.timeout(pollTimeoutMs)]);
  const updates = await Promise.all([
    ...(work.start ? [checkImage(provider, work.start, signal)] : []),
    ...work.polls.map((image) => checkImage(provider, image, pollSignal)),
  ]);

  await database.transaction(async (tx) => {
    const [owner] = await tx.select({ date: jobs.puzzleDate }).from(jobs)
      .where(activeAuthoringLease(lease)).for("update");
    if (!owner) return;

    for (const { image, update } of updates) {
      if (Object.keys(update).length > 0) await tx.update(images).set(update).where(byImage(image));
    }
    const resume = updates.find((update) => update.deferSubmissionsUntil)?.deferSubmissionsUntil;
    if (resume) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${submitLock}))`);
      await tx.update(jobs).set({ imageNextSubmitAt: sql`greatest(${jobs.imageNextSubmitAt}, ${resume.toISOString()}::timestamptz)` })
        .where(eq(jobs.puzzleDate, owner.date));
    }
    const halted = work.exhausted ?? updates.find(({ halt }) => halt)?.halt;
    // A ready batch becomes due immediately for the separate atomic draft/cache transaction.
    const { rows: [{ nextMs }] } = await tx.execute<{ nextMs: number }>(sql`
      select (extract(epoch from coalesce(least(
        min(${images.nextCheckAt}) filter (where ${images.providerRequestId} is not null),
        case when count(*) filter (where ${images.providerRequestId} is null) > 0 then greatest(
          min(${images.nextCheckAt}) filter (where ${images.providerRequestId} is null),
          (select max(${jobs.imageNextSubmitAt}) from ${jobs})
        ) end
      ), clock_timestamp())) * 1000)::double precision as "nextMs"
      from ${images}
      where ${byDate(owner.date)} and ${images.imageUrl} is null and ${images.failure} is null
    `);
    await tx.update(jobs).set({
      ...(halted ? failure(halted) : { nextCheckAt: new Date(nextMs) }),
      ...clearLease,
    }).where(eq(jobs.puzzleDate, owner.date));
  });
}

async function markBatchSubmission(database: FoodleDatabase, lease: AuthoringLease) {
  return database.transaction(async (tx) => {
    const [owner] = await tx.select({ date: jobs.puzzleDate }).from(jobs)
      .where(activeAuthoringLease(lease)).for("update");
    if (!owner) return false;

    await tx.update(images).set({
      submitAttempts: sql`${images.submitAttempts} + 1`,
      firstSubmittedAt: sql`coalesce(${images.firstSubmittedAt}, clock_timestamp())`,
      lastSubmittedAt: dbAfter(0),
    }).where(byDate(owner.date));
    return true;
  });
}

async function acceptBatch(database: FoodleDatabase, lease: AuthoringLease, batchId: string) {
  await database.transaction(async (tx) => {
    const [owner] = await tx.update(jobs).set({
      imageBatchProviderId: batchId, nextCheckAt: dbAfter(LEESFIELD_POLL_INTERVAL_MS), ...clearLease,
    }).where(activeAuthoringLease(lease)).returning({ date: jobs.puzzleDate });
    if (owner) await tx.update(images).set({ acceptedAt: dbAfter(0) }).where(byDate(owner.date));
  });
}

async function retryFailedBatchItems(
  database: FoodleDatabase, lease: AuthoringLease, provider: Leesfield,
  batchId: string, plan: ImageBatchRetry, signal: AbortSignal,
) {
  const owner = await database.query.dailyPuzzleAuthoring.findFirst({
    where: activeAuthoringLease(lease), columns: { puzzleDate: true },
  });
  if (!owner) return;
  const results = await provider.retryBatch(batchId, plan.items.map(({ comboKey }) => comboKey), plan.key, signal);
  const acceptedKeys = new Set(results.filter(({ status }) => status === "accepted").map(({ comboKey }) => comboKey));
  const accepted = plan.items.filter(({ comboKey }) => acceptedKeys.has(comboKey));
  await database.transaction(async (tx) => {
    const [owner] = await tx.update(jobs).set({
      imageBatchRetry: null, nextCheckAt: dbAfter(LEESFIELD_POLL_INTERVAL_MS), ...clearLease,
    }).where(activeAuthoringLease(lease)).returning({ date: jobs.puzzleDate });
    if (!owner || !accepted.length) return;
    await tx.execute(sql`
      update ${images} as image set batch_retry_attempt = retry.attempt
      from jsonb_to_recordset(${JSON.stringify(accepted)}::jsonb) as retry("comboKey" text, attempt integer)
      where image.puzzle_date = ${owner.date} and image.combo_key = retry."comboKey"
    `);
  });
}

async function pollBatch(
  database: FoodleDatabase, lease: AuthoringLease, rows: ImageWork[],
  provider: Leesfield, batchId: string, signal: AbortSignal,
) {
  const byKey = new Map(rows.map((row) => [row.comboKey, row]));
  const items = await provider.inspectBatch(batchId, new Set(byKey.keys()), signal);
  const ready = rows.filter(isReadyCombinationImage);
  const backup = (await getPuzzleReview(database, lease.puzzleDate))?.backup;
  const original = backup?.job.generationId === lease.generationId ? [] : backup?.images ?? [];
  const requestIds = new Set([...ready, ...original].map(({ providerRequestId }) => providerRequestId));
  const urls = new Set([...ready, ...original].map(({ imageUrl }) => imageUrl));
  const completed: { comboKey: string; attempt: number; requestId: string; imageUrl: string }[] = [];
  const failedKeys: string[] = [];
  const missingKeys: string[] = [];
  const recoveredKeys: string[] = [];
  const retries: ImageBatchRetryItem[] = [];
  let halt: AuthoringFailure | undefined;
  const assetHost = getLeesfieldAssetHost();

  for (const item of items) {
    const { comboKey, status, attempt, requestId, images: outputs, retryable } = item;
    const saved = byKey.get(comboKey)!;
    if (saved.replacementBatchId) continue;
    if (status === "completed") {
      const imageUrl = outputs?.find(({ url }) => isLeesfieldAssetUrl(url, assetHost))?.url;
      if (!imageUrl || !requestId?.trim()) {
        halt ??= imageUrl ? "leesfield_status" : "leesfield_url";
        continue;
      }
      if (isReadyCombinationImage(saved)) {
        if (saved.generation !== attempt || saved.providerRequestId !== requestId || saved.imageUrl !== imageUrl) {
          throw new LeesfieldError();
        }
        continue;
      }
      if (requestIds.has(requestId) || urls.has(imageUrl)) throw new LeesfieldError();
      requestIds.add(requestId);
      urls.add(imageUrl);
      completed.push({ comboKey, attempt, requestId, imageUrl });
    } else if (isReadyCombinationImage(saved)) {
      throw new LeesfieldError();
    } else if (status === "failed" && (!retryable || attempt >= MAX_COMBINATION_BATCH_IMAGE_ATTEMPTS)) {
      failedKeys.push(comboKey);
      if (isConfirmedMissingBatchImage(item)) missingKeys.push(comboKey);
    } else {
      if (saved.failure) recoveredKeys.push(comboKey);
      if (status === "failed" && attempt > (saved.batchRetryAttempt ?? 0)) retries.push({ comboKey, attempt });
    }
  }

  const stopped = failedKeys.length ? "leesfield_failed" : halt;
  const retry = !halt && retries.length
    ? { key: createCombinationBatchRetryKey(), items: retries.sort((a, b) => a.comboKey.localeCompare(b.comboKey)) }
    : null;
  const due = retry || ready.length + completed.length === rows.length ? 0 : LEESFIELD_POLL_INTERVAL_MS;
  await database.transaction(async (tx) => {
    const [owner] = await tx.update(jobs).set({
      ...(stopped && !retry ? failure(stopped) : { nextCheckAt: dbAfter(due) }),
      imageBatchRetry: retry,
      ...clearLease,
    }).where(activeAuthoringLease(lease)).returning({ date: jobs.puzzleDate });
    if (!owner) return;
    if (completed.length) {
      await tx.execute(sql`
        update ${images} as image
        set provider_request_id = result."requestId", image_url = result."imageUrl",
            ready_at = clock_timestamp(), generation = result.attempt, failure = null, confirmed_missing = false
        from jsonb_to_recordset(${JSON.stringify(completed)}::jsonb)
          as result("comboKey" text, attempt integer, "requestId" text, "imageUrl" text)
        where image.puzzle_date = ${owner.date} and image.combo_key = result."comboKey"
      `);
    }
    if (recoveredKeys.length) {
      await tx.update(images).set({ failure: null, confirmedMissing: false })
        .where(and(byDate(owner.date), inArray(images.comboKey, recoveredKeys)));
    }
    if (failedKeys.length) {
      await tx.update(images).set({ failure: "leesfield_failed", confirmedMissing: false })
        .where(and(byDate(owner.date), inArray(images.comboKey, failedKeys)));
    }
    if (missingKeys.length) {
      await tx.update(images).set({ confirmedMissing: true })
        .where(and(byDate(owner.date), inArray(images.comboKey, missingKeys)));
    }
  });
}

export async function progressCombinationImages(
  database: FoodleDatabase, lease: AuthoringLease, rows: ImageWork[], signal: AbortSignal,
) {
  const { imageBatchSubmitBody: body, imageBatchSubmitKey: key, imageBatchProviderId: batchId, imageBatchRetry } = lease;
  if (body === null) return progressIndividualCombinationImages(database, lease, rows, signal);

  const provider = new Leesfield();
  try {
    if (!batchId) {
      if (!key) throw new LeesfieldError();
      if (await markBatchSubmission(database, lease)) {
        await acceptBatch(database, lease, await provider.startBatch(body, key, signal));
      }
    } else if (imageBatchRetry) {
      await retryFailedBatchItems(database, lease, provider, batchId, imageBatchRetry, signal);
    } else {
      await pollBatch(database, lease, rows, provider, batchId, signal);
    }
  } catch (error) {
    if (!(error instanceof LeesfieldError)) throw error;
    const reason = error.httpStatus === 403 && (!batchId || imageBatchRetry) ? "leesfield_project"
      : batchId ? "leesfield_status" : "leesfield_request";
    const retryAt = !batchId && error.httpStatus === 400 ? undefined : error.retryAt;
    await database.update(jobs).set({
      ...(retryAt ? { nextCheckAt: retryAt } : failure(reason)),
      ...clearLease,
    }).where(activeAuthoringLease(lease));
  }
}

export async function nextCombinationBatchDelay(database: FoodleDatabase, dates: string[], maxWaitMs = AUTHORING_WORKER_POLL_INTERVAL_MS) {
  if (!dates.length) return maxWaitMs;
  const { rows: [{ wait }] } = await database.execute<{ wait: number | null }>(sql`
    select extract(epoch from (min(least(${jobs.deadlineAt},
      greatest(${jobs.nextCheckAt}, ${jobs.leaseUntil}))) - clock_timestamp()))::double precision * 1000 as wait
    from ${jobs}
    where ${inArray(jobs.puzzleDate, dates)} and ${jobs.status} = 'pending'
      and ${jobs.imageMode} = ${PRECOMPUTED_IMAGE_MODE} and ${jobs.imageBatchModelId} is not null
  `);
  return wait === null ? maxWaitMs : Math.min(maxWaitMs, Math.max(MIN_COMBINATION_BATCH_WAIT_MS, wait));
}
