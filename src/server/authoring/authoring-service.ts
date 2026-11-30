import { randomInt, randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs,
  dailyPuzzles,
  type AuthoringFailure,
  type DailyPuzzle,
  type DailyPuzzleAuthoring,
} from "@/server/db/schema";
import {
  DEFAULT_IMAGE_OUTPUT,
  DEFAULT_LEESFIELD_ASSET_HOST,
  DEFAULT_LEESFIELD_MODEL,
  DEFAULT_LEESFIELD_PIXEL_MODEL,
  isLeesfieldAssetUrl,
  type LeesfieldImageInput,
} from "@/server/generation/image-profile";
import { LEESFIELD_POLL_INTERVAL_MS, Leesfield, LeesfieldError } from "@/server/generation/leesfield";
import { publicPuzzleOptions, publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import { toKstDate } from "@/shared/lib/kst-date";

import { loadIngredientCatalog } from "./ingredient-catalog";
import {
  advanceIngredientIconJobs,
  completedIngredientIcons,
  prepareIngredientIconJobs,
  retryIngredientIconJobs,
} from "./ingredient-icon-jobs";
import { findAvailableRecipeSource, lockMenuReservations } from "./menu-reservation";
import { DEFAULT_OPENAI_MODEL, OpenAIRecipeClient, OpenAIRecipeError } from "./openai-recipe";
import {
  authoringDateSchema,
  defaultAuthoringDate,
  reviewEvidenceSchema,
  type ReviewEvidence,
} from "./recipe-contract";

const requestTimeoutMs = 25_000;
const leaseMs = 35_000;
const deadlineMs = 30 * 60_000;
const transientRetryMs = 10_000;
const clearLease = { leaseToken: null, leaseUntil: null };

type Lease = DailyPuzzleAuthoring & { leaseToken: string };
type JobUpdate = Partial<Pick<DailyPuzzleAuthoring,
  "recipe" | "startBody" | "providerRequestId" | "failure" | "status" | "nextCheckAt"
  | "targetImageUrl" | "ingredientIconJobs"
>>;
type StageResult = { update: JobUpdate } | { imageUrl: string; ingredientIcons?: Record<string, string> };
type AuthoringStatus =
  | { date: string; status: "pending" }
  | { date: string; status: "failed"; reason: AuthoringFailure }
  | { date: string; status: "draft" | "published" | "occupied"; puzzleId: string };
type AuthoringReadiness = AuthoringStatus
  | { date: string; status: "pending"; expired: true }
  | { date: string; status: "missing" };
type Claim = { summary: AuthoringStatus } | { lease: Lease; timeoutMs: number };

export class AuthoringInputError extends Error {
  constructor(readonly code: "invalid_date" | "past_date" | "invalid_review" | "invalid_rejection" | "draft_unavailable") {
    super(code);
  }
}

function requiredDate(date: string): string {
  const parsed = authoringDateSchema.safeParse(date);
  if (!parsed.success) throw new AuthoringInputError("invalid_date");
  return parsed.data;
}

function jobFilter(date: string) {
  return eq(jobs.puzzleDate, date);
}

function puzzleFilter(date: string) {
  return eq(dailyPuzzles.puzzleDate, date);
}

function dbAfter(ms: number) {
  return sql`clock_timestamp() + ${ms} * interval '1 millisecond'`;
}

function activeLease(lease: Lease) {
  return and(
    jobFilter(lease.puzzleDate),
    eq(jobs.status, "pending"),
    eq(jobs.generationId, lease.generationId),
    eq(jobs.leaseToken, lease.leaseToken),
    sql`${jobs.leaseUntil} > clock_timestamp()`,
  );
}

function summarize(job: DailyPuzzleAuthoring): AuthoringStatus {
  const date = job.puzzleDate;
  if (job.status === "failed" && job.failure) return { date, status: job.status, reason: job.failure };
  if (job.puzzleId && (job.status === "draft" || job.status === "published" || job.status === "occupied")) {
    return { date, status: job.status, puzzleId: job.puzzleId };
  }
  return { date, status: "pending" };
}

function summarizePuzzle(puzzle: Pick<DailyPuzzle, "id" | "status" | "puzzleDate">, owned: boolean): AuthoringStatus {
  return {
    date: puzzle.puzzleDate,
    status: puzzle.status === "published" ? "published" : owned ? "draft" : "occupied",
    puzzleId: puzzle.id,
  };
}

async function findPuzzle(database: FoodleDatabase, date: string) {
  const [puzzle] = await database.select({
    id: dailyPuzzles.id,
    status: dailyPuzzles.status,
    puzzleDate: dailyPuzzles.puzzleDate,
    authoringStatus: jobs.status,
  }).from(dailyPuzzles).leftJoin(jobs, and(
    eq(jobs.puzzleDate, dailyPuzzles.puzzleDate),
    eq(jobs.puzzleId, dailyPuzzles.id),
  )).where(puzzleFilter(date));
  return puzzle;
}

export async function inspectPuzzleAuthoringStatus(database: FoodleDatabase, input: string): Promise<AuthoringReadiness> {
  const date = requiredDate(input);
  const puzzle = database.select({ id: dailyPuzzles.id, status: dailyPuzzles.status, date: dailyPuzzles.puzzleDate })
    .from(dailyPuzzles).where(puzzleFilter(date)).as("scheduled_puzzle");
  const job = database.select({
    id: jobs.puzzleId,
    status: jobs.status,
    failure: jobs.failure,
    date: jobs.puzzleDate,
    expired: sql<boolean>`${jobs.deadlineAt} <= clock_timestamp()`.as("expired"),
  }).from(jobs).where(jobFilter(date)).as("scheduled_job");
  const [row] = await database.select({
    id: puzzle.id,
    status: puzzle.status,
    jobPuzzleId: job.id,
    jobStatus: job.status,
    failure: job.failure,
    expired: job.expired,
  }).from(puzzle).fullJoin(job, eq(puzzle.date, job.date));

  if (row?.id && row.status) {
    return summarizePuzzle({ id: row.id, status: row.status, puzzleDate: date },
      row.jobStatus === "draft" && row.jobPuzzleId === row.id);
  }
  if (row?.jobStatus === "pending") {
    return row.expired ? { date, status: "pending", expired: true } : { date, status: "pending" };
  }
  if (row?.jobStatus === "failed" && row.failure) return { date, status: "failed", reason: row.failure };
  return { date, status: "missing" };
}

async function claimStage(database: FoodleDatabase, date: string, today: string): Promise<Claim> {
  // The candidate query must see reservations committed while this transaction waits for the lock.
  return database.transaction(async (tx) => {
    const existing = await findPuzzle(tx, date);
    if (existing) {
      if (!existing.authoringStatus) {
        await tx.update(jobs).set({ status: "occupied", puzzleId: existing.id, ...clearLease })
          .where(and(jobFilter(date), eq(jobs.status, "pending")));
      }
      return { summary: summarizePuzzle(existing, existing.authoringStatus === "draft") };
    }

    if (date >= today) {
      await tx.insert(jobs).values({
        puzzleDate: date,
        openaiModel: process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
        generationModel: process.env.LEESFIELD_MODEL?.trim() || DEFAULT_LEESFIELD_MODEL,
        pixelModel: process.env.LEESFIELD_PIXEL_MODEL?.trim() || DEFAULT_LEESFIELD_PIXEL_MODEL,
        generationSeed: randomInt(0, 2_147_483_648),
        generationOutput: DEFAULT_IMAGE_OUTPUT,
        deadlineAt: dbAfter(deadlineMs),
      }).onConflictDoNothing({ target: jobs.puzzleDate });
    }

    const [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    if (!job) throw new AuthoringInputError("past_date");
    if (job.status !== "pending") return { summary: summarize(job) };

    // The row lock serializes acquisition. The database clock also fences writes after expiration.
    const current = await findPuzzle(tx, date);
    if (current) {
      await tx.update(jobs).set({ status: "occupied", puzzleId: current.id, ...clearLease })
        .where(jobFilter(date));
      return { summary: summarizePuzzle(current, false) };
    }
    const needsSource = !job.recipe && !job.recipeSource;
    if (needsSource) await lockMenuReservations(tx);
    const { rows: [{ nowMs }] } = await tx.execute<{ nowMs: number }>(
      sql`select (extract(epoch from clock_timestamp()) * 1000)::double precision as "nowMs"`,
    );
    const remainingMs = job.deadlineAt.getTime() - nowMs;
    if (remainingMs <= 0) {
      await tx.update(jobs).set({ status: "failed", failure: "deadline", ...clearLease })
        .where(jobFilter(date));
      return { summary: { date, status: "failed", reason: "deadline" } };
    }
    if (job.nextCheckAt.getTime() > nowMs || (job.leaseUntil && job.leaseUntil.getTime() > nowMs)) {
      return { summary: summarize(job) };
    }

    const recipeSource = needsSource ? await findAvailableRecipeSource(tx, job) : job.recipeSource;
    if (needsSource && !recipeSource) {
      await tx.update(jobs).set({ status: "failed", failure: "menu_unavailable", ...clearLease })
        .where(jobFilter(date));
      return { summary: { date, status: "failed", reason: "menu_unavailable" } };
    }

    const leaseToken = randomUUID();
    await tx.update(jobs).set({
      ...(needsSource ? { recipeSource } : {}),
      leaseToken,
      leaseUntil: sql`least(${jobs.deadlineAt}, ${dbAfter(leaseMs)})`,
    }).where(jobFilter(date));
    return {
      lease: { ...job, recipeSource: recipeSource ?? null, leaseToken },
      timeoutMs: Math.min(requestTimeoutMs, Math.ceil(remainingMs)),
    };
  }, { isolationLevel: "read committed" });
}

function failed(reason: AuthoringFailure): StageResult {
  return { update: { status: "failed", failure: reason } };
}

function pixelModelFor(job: DailyPuzzleAuthoring) {
  // Existing queued jobs have no pixel model. Non-pool sources retain their slot contract.
  return job.recipeSource?.mode === "ingredient-pool" || job.recipe?.publicData.ingredientPool
    ? job.pixelModel
    : null;
}

async function runStage(
  database: FoodleDatabase,
  job: Lease,
  openai: OpenAIRecipeClient,
  signal: AbortSignal,
): Promise<StageResult> {
  try {
    const pixelModel = pixelModelFor(job);
    if (!job.recipe) {
      if (!job.recipeSource) throw new Error("Missing stored authoring recipe source.");
      const catalog = pixelModel && job.recipeSource.slots.some(({ answer }) => answer.ingredientKey !== undefined)
        ? await loadIngredientCatalog(database)
        : undefined;
      const recipe = await openai.create(
        job.openaiModel, job.puzzleDate, job.recipeSource, signal, pixelModel !== null, catalog,
      );
      return { update: { recipe } };
    }

    const provider = new Leesfield();
    if (pixelModel && job.targetImageUrl) {
      if (!job.ingredientIconJobs) {
        const ingredientIconJobs = await prepareIngredientIconJobs(
          database, provider, pixelModel, job.generationSeed, job.recipe, signal,
        );
        return ingredientIconJobs ? { update: { ingredientIconJobs } } : failed("ingredient_icons_invalid");
      }
      if (job.ingredientIconJobs.every((icon) => icon.imageUrl)) {
        const ingredientIcons = completedIngredientIcons(job.recipe, job.ingredientIconJobs);
        return ingredientIcons
          ? { imageUrl: job.targetImageUrl, ingredientIcons }
          : failed("ingredient_icons_invalid");
      }
      return { update: await advanceIngredientIconJobs(database, provider, pixelModel, job.ingredientIconJobs, signal) };
    }

    if (!job.startBody) {
      const input = await provider.prepare(job.generationModel, {
        ...job.generationOutput,
        prompt: job.recipe.generationPrompt,
        seed: job.generationSeed,
        randomize_seed: false,
        enhance: "Off",
      }, signal);
      return { update: { startBody: JSON.stringify(input) } };
    }

    if (!job.providerRequestId) {
      const result = await provider.start(job.startBody, job.generationId, signal);
      const terminal = result.status === "failed" || result.status === "cancelled";
      return { update: {
        providerRequestId: result.requestId,
        ...(terminal
          ? { status: "failed", failure: "leesfield_failed" }
          : { nextCheckAt: new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS) }),
      } };
    }

    const image = await provider.inspect(job.providerRequestId, signal);
    if (image.status === "ready") {
      return pixelModel ? { update: { targetImageUrl: image.imageUrl } } : { imageUrl: image.imageUrl };
    }
    if (image.status === "pending") {
      return { update: { nextCheckAt: new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS) } };
    }
    const reasons = {
      provider_failed: "leesfield_failed",
      invalid_result: "leesfield_url",
      invalid_status: "leesfield_status",
    } as const;
    return failed(reasons[image.reason]);
  } catch (error) {
    if (error instanceof OpenAIRecipeError) {
      return error.retryable
        ? { update: { nextCheckAt: new Date(Date.now() + transientRetryMs) } }
        : failed(error.reason);
    }
    if (error instanceof LeesfieldError) {
      return error.retryAt ? { update: { nextCheckAt: error.retryAt } } : failed("leesfield_request");
    }
    throw error;
  }
}

async function saveStage(database: FoodleDatabase, lease: Lease, result: StageResult): Promise<AuthoringStatus> {
  if ("update" in result) {
    const [updated] = await database.update(jobs)
      .set({ ...result.update, ...clearLease }).where(activeLease(lease)).returning();
    if (updated) return summarize(updated);
  } else {
    const { recipe } = lease;
    if (!recipe || !lease.startBody) throw new Error("Missing stored authoring recipe or photo request.");
    // The saved request pins the model used to generate the photo, independent of the pixel model.
    const generationModelId = recipe.basePromptEn == null
      ? null
      : (JSON.parse(lease.startBody) as LeesfieldImageInput).model;

    const completed = await database.transaction(async (tx) => {
      // Fence the writer before inserting any game data. The job and draft commit together.
      const [owner] = await tx.update(jobs).set(clearLease).where(activeLease(lease))
        .returning({ puzzleDate: jobs.puzzleDate });
      if (!owner) return undefined;

      const [draft] = await tx.insert(dailyPuzzles).values({
        answerRecipe: recipe.answerRecipe,
        optionPrompts: recipe.optionPrompts,
        generationPrompt: recipe.generationPrompt,
        basePromptEn: recipe.basePromptEn,
        fixedFoodTagsEn: recipe.fixedFoodTagsEn,
        publicData: result.ingredientIcons
          ? { ...recipe.publicData, ingredientIcons: result.ingredientIcons }
          : recipe.publicData,
        puzzleDate: lease.puzzleDate,
        targetImageUrl: result.imageUrl,
        internalMenuName: recipe.answerRecipe.title,
        generationModel: lease.generationModel,
        generationModelId,
        generationSeed: lease.generationSeed,
        generationOutput: lease.generationOutput,
      }).onConflictDoNothing({ target: dailyPuzzles.puzzleDate }).returning({ id: dailyPuzzles.id });
      const puzzle = draft
        ? { ...draft, status: "draft", puzzleDate: lease.puzzleDate }
        : await findPuzzle(tx, lease.puzzleDate);
      if (!puzzle) throw new Error("Missing puzzle after date conflict.");
      await tx.update(jobs).set({ status: draft ? "draft" : "occupied", puzzleId: puzzle.id })
        .where(jobFilter(lease.puzzleDate));
      return summarizePuzzle(puzzle, Boolean(draft));
    });
    if (completed) return completed;
  }

  const current = await database.query.dailyPuzzleAuthoring.findFirst({ where: jobFilter(lease.puzzleDate) });
  return current ? summarize(current) : { date: lease.puzzleDate, status: "pending" };
}

export async function advancePuzzleAuthoring(
  database: FoodleDatabase,
  date?: string,
  now = new Date(),
  openai = new OpenAIRecipeClient(),
): Promise<AuthoringStatus> {
  const targetDate = requiredDate(date ?? defaultAuthoringDate(now));
  const claim = await claimStage(database, targetDate, toKstDate(now));
  if ("summary" in claim) return claim.summary;
  const result = await runStage(database, claim.lease, openai, AbortSignal.timeout(claim.timeoutMs));
  return saveStage(database, claim.lease, result);
}

export async function retryPuzzleAuthoring(database: FoodleDatabase, input: string): Promise<AuthoringStatus> {
  const date = requiredDate(input);
  return database.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    const existing = await findPuzzle(tx, date);
    if (existing) return summarizePuzzle(existing, job?.status === "draft" && job.puzzleId === existing.id);
    if (!job) throw new AuthoringInputError("draft_unavailable");
    if (job.status !== "failed") return summarize(job);

    const confirmedPhotoFailure = !job.targetImageUrl
      && (job.failure === "leesfield_failed" || job.failure === "leesfield_url");
    const ingredientIconJobs = job.pixelModel && job.ingredientIconJobs
      ? await retryIngredientIconJobs(tx, job.pixelModel, job.ingredientIconJobs)
      : job.ingredientIconJobs;
    const [updated] = await tx.update(jobs).set({
      failure: null,
      status: "pending",
      deadlineAt: dbAfter(deadlineMs),
      nextCheckAt: dbAfter(0),
      // A lost/ambiguous response keeps its exact key, body and any known provider ID.
      ...(confirmedPhotoFailure ? { generationId: randomUUID(), providerRequestId: null } : {}),
      ingredientIconJobs,
    }).where(jobFilter(date)).returning();
    return summarize(updated);
  });
}

function ownedPuzzleFilter(date: string, job: DailyPuzzleAuthoring) {
  if (!job.puzzleId || !job.providerRequestId || (job.status !== "draft" && job.status !== "published")) {
    throw new AuthoringInputError("draft_unavailable");
  }
  return and(puzzleFilter(date), eq(dailyPuzzles.id, job.puzzleId));
}

export async function rejectPuzzleAuthoring(
  database: FoodleDatabase,
  input: string,
  reasonInput: string | undefined,
  now = new Date(),
): Promise<AuthoringStatus> {
  const date = requiredDate(input);
  const reason = reasonInput?.trim();
  if (!reason || reason.length > 1000) throw new AuthoringInputError("invalid_rejection");
  if (date < toKstDate(now)) throw new AuthoringInputError("past_date");

  return database.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    if (!job || job.status !== "draft" || !job.recipe || !job.providerRequestId) {
      throw new AuthoringInputError("draft_unavailable");
    }
    await lockMenuReservations(tx);
    const [draft] = await tx.select().from(dailyPuzzles)
      .where(and(ownedPuzzleFilter(date, job), eq(dailyPuzzles.status, "draft"))).for("update");
    if (!draft) throw new AuthoringInputError("draft_unavailable");

    await tx.update(jobs).set({
      status: "pending",
      puzzleId: null,
      recipe: null,
      recipeSource: null,
      startBody: null,
      providerRequestId: null,
      targetImageUrl: null,
      ingredientIconJobs: null,
      generationId: randomUUID(),
      generationSeed: randomInt(0, 2_147_483_648),
      deadlineAt: dbAfter(deadlineMs),
      nextCheckAt: dbAfter(0),
      rejectedDrafts: [...job.rejectedDrafts, {
        puzzleId: draft.id,
        targetImageUrl: draft.targetImageUrl,
        providerRequestId: job.providerRequestId,
        recipe: { ...job.recipe, publicData: draft.publicData },
        ...(job.recipeSource ? { recipeSource: job.recipeSource } : {}),
        reason,
        rejectedAt: now.toISOString(),
      }],
    }).where(jobFilter(date));
    await tx.delete(dailyPuzzles).where(eq(dailyPuzzles.id, draft.id));
    return { date, status: "pending" };
  });
}

export async function inspectPuzzleAuthoring(database: FoodleDatabase, input: string, reveal: boolean) {
  const date = requiredDate(input);
  const job = await database.query.dailyPuzzleAuthoring.findFirst({ where: jobFilter(date) });
  if (!job) throw new AuthoringInputError("draft_unavailable");
  const puzzle = await database.query.dailyPuzzles.findFirst({ where: ownedPuzzleFilter(date, job) });
  if (!puzzle) throw new AuthoringInputError("draft_unavailable");
  const { slots, ingredients } = publicPuzzleOptions(puzzle.publicData);
  const clue = { date, targetImageUrl: puzzle.targetImageUrl, ...(ingredients ? { ingredients } : { slots }) };
  if (!reveal) return clue;
  return {
    ...clue,
    status: puzzle.status,
    answer: puzzle.answerRecipe,
    ...(puzzle.publicData.ingredientIcons
      ? { answerIngredients: publicPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe).slots.map(({ optionId, optionLabel }) => ({
        id: optionId, label: optionLabel,
      })) }
      : {}),
    foodTags: puzzle.optionPrompts,
    generationPrompt: puzzle.generationPrompt,
    providerRequestId: job.providerRequestId,
    ...(job.recipeSource ? { source: { id: job.recipeSource.id, sourceUrl: job.recipeSource.sourceUrl } } : {}),
  };
}

export async function publishPuzzleAuthoring(
  database: FoodleDatabase,
  input: string,
  evidence: unknown,
  now = new Date(),
): Promise<AuthoringStatus> {
  const date = requiredDate(input);
  const review = reviewEvidenceSchema.safeParse(evidence);
  if (!review.success) throw new AuthoringInputError("invalid_review");
  return publishOwnedPuzzle(database, date, { kind: "manual", evidence: review.data }, now);
}

export async function autoPublishPuzzleAuthoring(
  database: FoodleDatabase,
  input: string,
  now = new Date(),
): Promise<AuthoringStatus> {
  return publishOwnedPuzzle(database, requiredDate(input), { kind: "automatic" }, now);
}

async function publishOwnedPuzzle(
  database: FoodleDatabase,
  date: string,
  publication: { kind: "manual"; evidence: ReviewEvidence } | { kind: "automatic" },
  now: Date,
): Promise<AuthoringStatus> {
  return database.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    if (!job) throw new AuthoringInputError("draft_unavailable");
    const [puzzle] = await tx.select().from(dailyPuzzles).where(ownedPuzzleFilter(date, job)).for("update");
    const automatic = publication.kind === "automatic";
    if (!puzzle || (automatic && job.status !== puzzle.status)) {
      throw new AuthoringInputError("draft_unavailable");
    }
    if (puzzle.status === "published") return summarizePuzzle(puzzle, true);
    if (date < toKstDate(now)) throw new AuthoringInputError("past_date");

    const assetHost = process.env.LEESFIELD_ASSET_HOST || DEFAULT_LEESFIELD_ASSET_HOST;
    if (!isLeesfieldAssetUrl(puzzle.targetImageUrl, assetHost) ||
      ((automatic || pixelModelFor(job)) && !hasSealedIngredientIcons(job, puzzle))) {
      throw new AuthoringInputError("draft_unavailable");
    }
    await tx.update(dailyPuzzles).set({ status: "published", updatedAt: dbAfter(0) })
      .where(eq(dailyPuzzles.id, puzzle.id));
    await tx.update(jobs).set({
      status: "published",
      ...(automatic ? { autoPublishedAt: dbAfter(0) } : { reviewEvidence: publication.evidence, reviewedAt: dbAfter(0) }),
    }).where(jobFilter(date));
    return summarizePuzzle({ ...puzzle, status: "published" }, true);
  });
}

function hasSealedIngredientIcons(job: DailyPuzzleAuthoring, puzzle: DailyPuzzle) {
  if (!job.recipe || job.targetImageUrl !== puzzle.targetImageUrl) return false;
  const sealed = completedIngredientIcons(job.recipe, job.ingredientIconJobs);
  const { ingredientIcons, ingredientPool } = puzzle.publicData;
  const recipePool = job.recipe.publicData.ingredientPool;
  if (!sealed || !ingredientIcons || !Array.isArray(ingredientPool) || !recipePool ||
    Object.keys(ingredientIcons).length !== recipePool.length || ingredientPool.length !== recipePool.length) {
    return false;
  }
  return recipePool.every(({ id, slotId, optionId }, index) => {
    const actual = ingredientPool[index];
    return actual?.id === id && actual.slotId === slotId && actual.optionId === optionId &&
      ingredientIcons[id] === sealed[id];
  });
}
