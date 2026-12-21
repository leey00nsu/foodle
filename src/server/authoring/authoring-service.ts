import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { INGREDIENT_COMBINATION_COUNT } from "@/entities/puzzle/model/game-rules";
import { KST_AUTHORING_START_HOUR } from "@/entities/puzzle/model/authoring-schedule";
import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import { and, eq, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs,
  dailyPuzzles,
  dailyPuzzleReadiness,
  dailyPuzzleFallbacks,
  imageCache,
  type AuthoringFailure,
  type BlueprintRecoveryFailure,
  type DailyPuzzle,
  type DailyPuzzleAuthoring,
} from "@/server/db/schema";
import { assembleBlueprintPrompt } from "@/server/generation/blueprint-prompt";
import {
  buildCombinationPromptPlan,
  COMBINATION_PROMPT_VERSION,
  inspectCombinationPromptProgress,
  isCompleteCombinationPromptMap,
} from "@/server/generation/combination-prompts";
import {
  DAILY_IMAGE_OUTPUT,
  DEFAULT_DAILY_IMAGE_MODEL,
  getLeesfieldAssetHost,
  PRECOMPUTED_IMAGE_MODE,
  isLeesfieldAssetUrl,
  photoDynamicParams,
  type LeesfieldImageInput,
} from "@/server/generation/image-profile";
import { LEESFIELD_POLL_INTERVAL_MS, Leesfield, LeesfieldError } from "@/server/generation/leesfield";
import { publicPuzzleOptions, publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import type { BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";
import { HOUR_MS, startOfKstDay, toKstDate } from "@/shared/lib/kst-date";

import { sealedBlueprint } from "./sealed-blueprint";
import { selectVisualWinner } from "./blueprint-visual-quality";
import { missingVisualEvidence, promoteVisualWinner, visualCandidates, visualSnapshot } from "./visual-review-recovery";
import { releasePuzzleReserve } from "./reserve-inventory";
import { randomGenerationSeed } from "./generation-seed";
import { getPuzzleReview } from "./puzzle-review-state";
import { activeAuthoringLease as activeLease, dbAfter, type AuthoringLease as Lease } from "./authoring-lease";
import {
  combinationCacheMatches,
  deleteCombinationImages,
  initializeCombinationImages,
  loadCombinationImages,
  progressCombinationImages,
  promoteApprovedVisualReview,
  readyVisualReviewImages,
  sealedCombinationImages,
} from "./daily-combination-images";
import { blueprintRecipeSources, supportsBlueprintCatalog, type DailyBlueprintSource } from "./blueprint-recipe-sources";
import {
  buildBlueprintRecipe,
  DAILY_PUZZLE_BLUEPRINT_VERSION,
  diagnoseDailyPuzzleBlueprint,
  resolvePuzzleIngredientCatalogVersion,
} from "./daily-puzzle-blueprint";
import { loadIngredientCatalog } from "./ingredient-catalog";
import {
  advanceIngredientIconJobs,
  completedIngredientIcons,
  prepareIngredientIconJobs,
  retryIngredientIconJobs,
} from "./ingredient-icon-jobs";
import { findAvailableBlueprintSources, findAvailableRecipeSource, lockMenuReservations } from "./menu-reservation";
import {
  currentMenuPlan, isBlueprintMenu, lockMenuPlanningDate, markWorkerMenuAttempt, proposeAutomaticMenuForDate, readMenuPlanRevision,
} from "./menu-planning";
import {
  getAuthoringOpenAIModel, OpenAIBlueprintValidationError, OpenAIRecipeClient, OpenAIRecipeError,
} from "./openai-recipe";
import {
  authoringDateSchema,
  defaultAuthoringDate,
  reviewEvidenceSchema,
  type AuthoredRecipe,
  type ReviewEvidence,
} from "./recipe-contract";
import {
  getActiveIngredientCatalogVersion,
  hasStaticRecipeIngredients,
  hasStaticIngredientIconPaths,
  isStaticIngredientCatalogVersion,
  matchesStaticIngredientIcons,
  matchesStaticRecipeAnswers,
  STATIC_INGREDIENT_CATALOG_VERSION,
  staticIngredientCatalog,
  staticIngredientIcons,
  type StaticIngredientCatalogVersion,
} from "./static-ingredient-catalog";
import { initialVisualReview, PLACEMENT_REVIEW_PROFILE, restartVisualReview, type ReviewedImageAsset } from "./visual-review-state";

export { sealedBlueprint } from "./sealed-blueprint";

const requestTimeoutMs = 25_000;
const leaseMs = 35_000;
const deadlineMs = 30 * 60_000;
const staticCombinationRequestTimeoutMs = 70_000;
const staticCombinationLeaseMs = 85_000;
const staticDeadlineMs = 2 * HOUR_MS;
const transientRetryMs = 10_000;
const invalidRecipeRetryMs = 60_000;
const DRAFT_REJECTION_REASON_MAX_LENGTH = 1_000;
const clearLease = { leaseToken: null, leaseUntil: null };

type JobUpdate = Partial<Pick<DailyPuzzleAuthoring,
  "recipe" | "startBody" | "providerRequestId" | "failure" | "status" | "nextCheckAt"
  | "menuName" | "menuNameEn" | "targetImageUrl" | "ingredientIconJobs" | "combinationPrompts" | "blueprintRecovery"
  | "visualReview"
>>;
type CompletedBatch = NonNullable<ReturnType<typeof sealedCombinationImages>>;
type StageResult = { update: JobUpdate; blueprintFailure?: BlueprintRecoveryFailure } |
  { imageUrl: string; ingredientIcons?: Record<string, string>; batch?: CompletedBatch };
type AuthoringStatus =
  | { date: string; status: "pending" }
  | { date: string; status: "failed"; reason: AuthoringFailure }
  | { date: string; status: "draft" | "published" | "occupied"; puzzleId: string };
type AuthoringReadiness = (AuthoringStatus
  | { date: string; status: "pending"; expired: true }
  | { date: string; status: "missing" }) & { held?: true };
type Claim =
  | { needsMenuProposal: true }
  | { summary: AuthoringStatus; job?: DailyPuzzleAuthoring }
  | { lease: Lease; timeoutMs: number; blueprintCandidates?: readonly DailyBlueprintSource[] };

type BlueprintClient = Pick<OpenAIRecipeClient, "createDailyBlueprint" | "correctDailyBlueprint">;
type BlueprintReservationOptions = { date?: string; previewCategory?: BlueprintCuisine };
type BlueprintReservation = AuthoringStatus | {
  date: string;
  status: "reserved";
  blueprint: DailyPuzzleBlueprint;
  recipe: AuthoredRecipe;
  source: NonNullable<DailyPuzzleAuthoring["recipeSource"]>;
};

export class AuthoringInputError extends Error {
  constructor(readonly code: "invalid_date" | "past_date" | "invalid_review" | "invalid_rejection" | "draft_unavailable" |
    "outside_preparation_window" | "replacement_required" | "review_held") {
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

export function newDeadline(ingredientCatalogVersion: DailyPuzzleAuthoring["ingredientCatalogVersion"]) {
  return dbAfter(isStaticIngredientCatalogVersion(ingredientCatalogVersion) ? staticDeadlineMs : deadlineMs);
}

function dailyImageModel() {
  return process.env.LEESFIELD_DAILY_MODEL?.trim() || DEFAULT_DAILY_IMAGE_MODEL;
}

export function newGenerationSettings(ingredientCatalogVersion: StaticIngredientCatalogVersion) {
  return {
    openaiModel: getAuthoringOpenAIModel(),
    generationModel: dailyImageModel(),
    ingredientCatalogVersion,
    blueprintVersion: DAILY_PUZZLE_BLUEPRINT_VERSION,
    imageMode: PRECOMPUTED_IMAGE_MODE,
    visualReview: initialVisualReview(PLACEMENT_REVIEW_PROFILE),
    generationSeed: randomGenerationSeed(),
    generationOutput: DAILY_IMAGE_OUTPUT,
    startedAt: dbAfter(0),
    deadlineAt: newDeadline(ingredientCatalogVersion),
  } as const;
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
  return database.transaction(async (tx) => {
    const result = await inspectAuthoringStatus(tx, input);
    return (await getPuzzleReview(tx, input))?.held ? { ...result, held: true } : result;
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function inspectAuthoringStatus(database: FoodleDatabase, input: string): Promise<AuthoringReadiness> {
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
  const plan = await currentMenuPlan(database, date);
  return plan?.workerAttemptedAt && plan.failure
    ? { date, status: "failed", reason: plan.failure }
    : { date, status: "missing" };
}

export async function recordPuzzleReadiness(
  database: FoodleDatabase, date: string, result: AuthoringReadiness, checkedAt: Date,
) {
  const expired = result.status === "pending" && "expired" in result;
  const status = expired ? "failed" : result.status;
  const reason = expired ? "deadline" : result.status === "failed" ? result.reason : result.held ? "review_held" : status;
  const [inserted] = await database.insert(dailyPuzzleReadiness).values({
    puzzleDate: date, checkedAt, status, reason: status === "published" ? null : reason,
  }).onConflictDoNothing().returning({ date: dailyPuzzleReadiness.puzzleDate });
  return !!inserted;
}

async function claimStage(
  database: FoodleDatabase, date: string, clock: () => Date,
  blueprintSources: readonly DailyBlueprintSource[], reservationOnly = false, scheduled = false, reserveLease?: string,
): Promise<Claim> {
  // The candidate query must see reservations committed while this transaction waits for the lock.
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    if (reserveLease) {
      const owner = await tx.execute(sql`select 1 from public.puzzle_reserves where lease_token = ${reserveLease}
        and current_schema() = 'foodle_reserve' and submission_date = ${date} and lease_until > clock_timestamp()`);
      if (!owner.rowCount) return { summary: { date, status: "pending" } };
    }
    const existing = await findPuzzle(tx, date);
    if (existing) {
      if (!existing.authoringStatus) {
        await tx.update(jobs).set({ status: "occupied", puzzleId: existing.id, ...clearLease })
          .where(and(jobFilter(date), eq(jobs.status, "pending")));
      }
      return { summary: summarizePuzzle(existing, existing.authoringStatus === "draft") };
    }

    let [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    if (!job && !reserveLease && date >= toKstDate(clock())) {
      await lockMenuReservations(tx);
      const now = clock();
      const today = toKstDate(now);
      if (date < today) throw new AuthoringInputError("past_date");
      const preparationWindow = date === defaultAuthoringDate(now) &&
        now.getTime() - startOfKstDay(now) >= KST_AUTHORING_START_HOUR * HOUR_MS;
      const plan = await currentMenuPlan(tx, date);
      const fixed = plan?.selection?.selectedBy !== "existing" && plan?.selection;
      const manualRecovery = !scheduled && date === today;
      if ((fixed || scheduled) && !preparationWindow && !manualRecovery) {
        throw new AuthoringInputError("outside_preparation_window");
      }
      const selection = fixed || (scheduled ? plan?.selection : undefined);
      const version = getActiveIngredientCatalogVersion();
      if (scheduled && !selection) {
        if (plan?.workerAttemptedAt) return { summary: { date, status: "failed", reason: "menu_unavailable" } };
        await markWorkerMenuAttempt(tx, date, now);
        return { needsMenuProposal: true };
      }

      [job] = await tx.insert(jobs).values({
        puzzleDate: date,
        ...newGenerationSettings(version),
        menuPlanRevision: selection?.selectedBy === "existing" ? null : selection?.revision,
      }).returning();
    }

    if (!job) throw new AuthoringInputError("past_date");
    if (job.status !== "pending") return { summary: summarize(job) };
    if (!reserveLease && date < toKstDate(clock())) throw new AuthoringInputError("past_date");
    const manualReview = await getPuzzleReview(tx, date);
    if (manualReview?.repair) return { summary: summarize(job) };

    // The row lock serializes acquisition. The database clock also fences writes after expiration.
    const current = await findPuzzle(tx, date);
    if (current) {
      await tx.update(jobs).set({ status: "occupied", puzzleId: current.id, ...clearLease })
        .where(jobFilter(date));
      return { summary: summarizePuzzle(current, false) };
    }
    const usesBlueprint = job.blueprintVersion !== null || job.blueprint !== null;
    const version = job.ingredientCatalogVersion;
    if (usesBlueprint ? !isStaticIngredientCatalogVersion(version) : version !== null && version !== STATIC_INGREDIENT_CATALOG_VERSION) {
      await tx.update(jobs).set({ status: "failed", failure: "ingredient_icons_invalid", ...clearLease }).where(jobFilter(date));
      return { summary: { date, status: "failed", reason: "ingredient_icons_invalid" } };
    }
    const needsBlueprint = job.blueprintVersion === DAILY_PUZZLE_BLUEPRINT_VERSION &&
      job.blueprint === null && job.recipe === null && job.recipeSource === null;
    if (reservationOnly && !needsBlueprint) {
      return { summary: summarize(job), job };
    }
    const needsSource = !usesBlueprint && !job.recipe && !job.recipeSource;
    if (needsSource || needsBlueprint) await lockMenuReservations(tx);
    if (!reserveLease && date < toKstDate(clock())) throw new AuthoringInputError("past_date");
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

    const fixedSource = needsBlueprint && job.menuPlanRevision !== null
      ? (await readMenuPlanRevision(tx, date, job.menuPlanRevision))?.source ?? null
      : null;
    const candidates = !needsBlueprint ? undefined : job.menuPlanRevision !== null
      ? isBlueprintMenu(fixedSource) ? [fixedSource] : []
      : await findAvailableBlueprintSources(tx, job, blueprintSources);
    const available = candidates && isStaticIngredientCatalogVersion(version)
      ? candidates.filter((source) => supportsBlueprintCatalog(source, version)) : candidates;
    const recipeSource = needsSource ? await findAvailableRecipeSource(tx, job) : job.recipeSource;
    if ((needsSource && !recipeSource) || available?.length === 0) {
      await tx.update(jobs).set({ status: "failed", failure: "menu_unavailable", ...clearLease })
        .where(jobFilter(date));
      return { summary: { date, status: "failed", reason: "menu_unavailable" } };
    }

    let blueprintRecovery = job.blueprintRecovery;
    let blueprintCandidates = available;
    let menu = recipeSource;
    if (job.imageMode === PRECOMPUTED_IMAGE_MODE && available?.length) {
      const selected = available.find(({ id }) => id === blueprintRecovery?.current?.menuId);
      const source = selected ?? available[job.generationSeed % available.length];
      blueprintCandidates = [source];
      menu = source;
      if (!selected) {
        blueprintRecovery = {
          current: { menuId: source.id, phase: "initial" },
          attempt: (blueprintRecovery?.attempt ?? 0) + 1,
          excludedMenuIds: blueprintRecovery?.excludedMenuIds ?? [],
          lastFailure: blueprintRecovery?.lastFailure ?? null,
        };
      }
    }

    // The count is used only for timing. runStage validates the actual keys and prompts.
    const mayGenerateStaticPrompts = job.ingredientCatalogVersion === STATIC_INGREDIENT_CATALOG_VERSION &&
      job.combinationPromptVersion === COMBINATION_PROMPT_VERSION && job.recipe !== null && job.startBody === null &&
      Object.keys(job.combinationPrompts ?? {}).length < INGREDIENT_COMBINATION_COUNT;
    const mayReviewPhotos = job.visualReview?.stage === "preview" && job.imageBatchProviderId !== null;
    const needsLongRequest = mayGenerateStaticPrompts || needsBlueprint || mayReviewPhotos;
    const leaseToken = randomUUID();
    const names = menu ? { menuName: menu.menuName, menuNameEn: menu.menuNameEn } : {};
    await tx.update(jobs).set({
      ...names,
      ...(needsSource ? { recipeSource } : {}),
      ...(blueprintRecovery !== job.blueprintRecovery ? { blueprintRecovery } : {}),
      leaseToken,
      leaseUntil: sql`least(${jobs.deadlineAt}, ${dbAfter(needsLongRequest ? staticCombinationLeaseMs : leaseMs)})`,
    }).where(jobFilter(date));
    return {
      lease: { ...job, ...names, recipeSource: recipeSource ?? null, blueprintRecovery, leaseToken },
      blueprintCandidates,
      timeoutMs: Math.min(needsLongRequest ? staticCombinationRequestTimeoutMs : requestTimeoutMs,
        Math.ceil(remainingMs)),
    };
  }, { isolationLevel: "read committed" });
}

function failed(reason: AuthoringFailure): StageResult {
  return { update: { status: "failed", failure: reason } };
}

function pixelModelFor(job: DailyPuzzleAuthoring) {
  // Existing queued jobs have no pixel model. Non-pool sources retain their slot contract.
  return job.ingredientCatalogVersion === null &&
    ((job.recipeSource && "slots" in job.recipeSource && job.recipeSource.mode === "ingredient-pool") || job.recipe?.publicData.ingredientPool)
    ? job.pixelModel
    : null;
}

function sealedPhotoModel(job: DailyPuzzleAuthoring, prompt: string): string | undefined {
  if (!job.startBody || !("size_label" in job.generationOutput)) return undefined;
  try {
    const body = JSON.parse(job.startBody) as Partial<LeesfieldImageInput> | null;
    const params = body?.dynamicParams;
    const expected = photoDynamicParams(job.generationOutput, job.generationSeed, prompt);
    if (body?.type === "image" && typeof body.model === "string" && body.model.trim() && params &&
        Object.keys(params).length === Object.keys(expected).length &&
        Object.entries(expected).every(([key, value]) => params[key as keyof typeof params] === value)) {
      return body.model;
    }
  } catch {
    return undefined;
  }
}

function blueprintTargetPrompt(job: DailyPuzzleAuthoring): string | undefined {
  const blueprint = sealedBlueprint(job);
  return blueprint && assembleBlueprintPrompt(blueprint, blueprint.correctKeys)?.prompt;
}

function openAIErrorUpdate(error: OpenAIRecipeError, creatingRecipe: boolean): JobUpdate {
  if (!error.retryable) return { status: "failed", failure: error.reason };
  const retryMs = creatingRecipe && error.reason === "openai_invalid" ? invalidRecipeRetryMs : transientRetryMs;
  return { nextCheckAt: new Date(Date.now() + retryMs) };
}

async function runStage(
  database: FoodleDatabase,
  job: Lease,
  openai: OpenAIRecipeClient,
  signal: AbortSignal,
): Promise<StageResult> {
  try {
    const pixelModel = pixelModelFor(job);
    const usesStaticIcons = job.ingredientCatalogVersion === STATIC_INGREDIENT_CATALOG_VERSION;
    if (job.ingredientCatalogVersion !== null && !usesStaticIcons) return failed("ingredient_icons_invalid");
    const usesBlueprint = job.blueprintVersion !== null || job.blueprint !== null;
    const blueprintPrompt = usesBlueprint ? blueprintTargetPrompt(job) : undefined;
    if (usesBlueprint && (!blueprintPrompt || (job.startBody !== null && !sealedPhotoModel(job, blueprintPrompt)))) {
      return failed("combination_prompts_invalid");
    }
    if (!job.recipe) {
      if (!job.recipeSource) throw new Error("Missing stored authoring recipe source.");
      if (!("slots" in job.recipeSource)) return failed("openai_invalid");
      if (usesStaticIcons && !hasStaticRecipeIngredients(job.recipeSource)) return failed("openai_invalid");
      const catalog = usesStaticIcons ? staticIngredientCatalog
        : pixelModel && job.recipeSource.slots.some(({ answer }) => answer.ingredientKey !== undefined)
          ? await loadIngredientCatalog(database)
          : undefined;
      const recipe = await openai.create(
        job.openaiModel, job.puzzleDate, job.recipeSource, signal, pixelModel !== null, catalog,
      );
      if (usesStaticIcons) {
        const icons = staticIngredientIcons(recipe);
        if (!icons) return failed("ingredient_icons_invalid");
        recipe.publicData.ingredientIcons = icons;
      }
      return { update: { recipe } };
    }
    if (!usesBlueprint && usesStaticIcons && !matchesStaticIngredientIcons(job.recipe, job.recipe.publicData)) {
      return failed("ingredient_icons_invalid");
    }

    let prompt = blueprintPrompt ?? job.recipe.generationPrompt;
    if (!usesBlueprint && (usesStaticIcons || job.combinationPromptVersion !== null || job.combinationPrompts !== null)) {
      const plan = buildCombinationPromptPlan(job.recipe, usesStaticIcons);
      const progress = plan && inspectCombinationPromptProgress(plan, job.combinationPrompts, usesStaticIcons);
      if (job.combinationPromptVersion !== COMBINATION_PROMPT_VERSION ||
          (!usesStaticIcons && !pixelModel) || !plan || !progress) {
        return failed("combination_prompts_invalid");
      }
      if (progress.batchIndex !== -1) {
        if (job.startBody !== null) return failed("combination_prompts_invalid");
        const batch = await openai.createCombinationPrompts(
          job.openaiModel, job.puzzleDate, plan, progress.batchIndex, signal,
          usesStaticIcons ? progress.prompts : undefined,
        );
        return { update: { combinationPrompts: { ...progress.prompts, ...batch } } };
      }
      prompt = progress.prompts[plan.answerKey];
      if (job.startBody !== null && !sealedPhotoModel(job, prompt)) return failed("combination_prompts_invalid");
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
      if (!("size_label" in job.generationOutput)) return failed("leesfield_request");
      const input = await provider.prepare(
        job.generationModel, photoDynamicParams(job.generationOutput, job.generationSeed, prompt), signal,
      );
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
      return { update: openAIErrorUpdate(error, !job.recipe) };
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
    if (updated) {
      if (result.blueprintFailure) {
        const { menuId, attempt, diagnostic } = result.blueprintFailure;
        console.error(JSON.stringify({
          timestamp: new Date().toISOString(),
          event: "authoring_blueprint_validation_failed",
          date: lease.puzzleDate,
          menuId,
          attempt,
          stage: diagnostic.stage,
          code: diagnostic.code,
          fieldPath: diagnostic.fieldPath,
        }));
      }
      return summarize(updated);
    }
  } else {
    const { recipe, menuName, menuNameEn } = lease;
    const { batch } = result;
    const startBody = batch?.answer.startBody ?? lease.startBody;
    if (!recipe || !startBody || !menuName || !menuNameEn) {
      throw new Error("Missing stored authoring recipe, menu names or photo request.");
    }
    // The saved request pins the model used to generate the photo, independent of the pixel model.
    const usesSealedPrompt = lease.blueprintVersion !== null || lease.combinationPromptVersion === COMBINATION_PROMPT_VERSION;
    const photo = usesSealedPrompt || recipe.basePromptEn != null
      ? JSON.parse(startBody) as LeesfieldImageInput
      : null;

    const completed = await database.transaction(async (tx) => {
      // Fence the writer before inserting any game data. The job and draft commit together.
      const [owner] = await tx.update(jobs).set(clearLease).where(activeLease(lease))
        .returning({ puzzleDate: jobs.puzzleDate });
      if (!owner) return undefined;

      const [draft] = await tx.insert(dailyPuzzles).values({
        answerRecipe: recipe.answerRecipe,
        optionPrompts: recipe.optionPrompts,
        generationPrompt: usesSealedPrompt && photo ? photo.dynamicParams.prompt : recipe.generationPrompt,
        combinationPromptVersion: lease.combinationPromptVersion,
        combinationPrompts: lease.combinationPrompts,
        blueprintVersion: lease.blueprintVersion,
        blueprint: lease.blueprint,
        ingredientCatalogVersion: lease.blueprint ? lease.ingredientCatalogVersion : null,
        imageMode: lease.imageMode,
        basePromptEn: recipe.basePromptEn,
        fixedFoodTagsEn: recipe.fixedFoodTagsEn,
        publicData: result.ingredientIcons
          ? { ...recipe.publicData, ingredientIcons: result.ingredientIcons }
          : recipe.publicData,
        puzzleDate: lease.puzzleDate,
        targetImageUrl: result.imageUrl,
        internalMenuName: recipe.answerRecipe.title,
        menuName, menuNameEn,
        generationModel: lease.generationModel,
        generationModelId: photo?.model ?? null,
        generationSeed: lease.generationSeed,
        generationOutput: lease.generationOutput,
      }).onConflictDoNothing({ target: dailyPuzzles.puzzleDate }).returning({ id: dailyPuzzles.id });
      const puzzle = draft
        ? { ...draft, status: "draft", puzzleDate: lease.puzzleDate }
        : await findPuzzle(tx, lease.puzzleDate);
      if (!puzzle) throw new Error("Missing puzzle after date conflict.");
      if (draft && batch) {
        await tx.insert(imageCache).values([...batch.assets.values()].map((asset) => ({
          puzzleId: draft.id,
          comboKey: asset.comboKey,
          generationId: asset.generationId,
          status: "ready" as const,
          imageUrl: asset.imageUrl,
          providerRequestId: asset.providerRequestId,
          deadlineAt: lease.deadlineAt,
          nextCheckAt: asset.nextCheckAt,
        })));
      }
      await tx.update(jobs).set({
        status: draft ? "draft" : "occupied",
        puzzleId: puzzle.id,
        ...(draft && batch ? {
          startBody,
          generationId: batch.answer.generationId,
          providerRequestId: batch.answer.providerRequestId,
          imageBatchReadyAt: dbAfter(0),
        } : {}),
        ...(draft && isStaticIngredientCatalogVersion(lease.ingredientCatalogVersion)
          ? { targetImageUrl: result.imageUrl }
          : {}),
      })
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
  now?: Date,
  openai = new OpenAIRecipeClient(),
  scheduled = false,
  reserveLease?: string,
): Promise<AuthoringStatus> {
  const clock = () => now ?? new Date();
  const targetDate = requiredDate(date ?? defaultAuthoringDate(clock()));
  let claim = await claimStage(database, targetDate, clock, blueprintRecipeSources, false, scheduled, reserveLease);
  if ("needsMenuProposal" in claim) {
    await proposeAutomaticMenuForDate(database, targetDate, clock, openai);
    claim = await claimStage(database, targetDate, clock, blueprintRecipeSources, false, scheduled, reserveLease);
  }
  if ("needsMenuProposal" in claim) throw new Error("Missing scheduled menu attempt.");
  if ("summary" in claim) return claim.summary;
  if (claim.blueprintCandidates) {
    const result = await runBlueprintReservation(database, claim, blueprintRecipeSources, openai);
    return result.status === "reserved" ? { date: targetDate, status: "pending" } : result;
  }
  const signal = AbortSignal.timeout(claim.timeoutMs);
  if (claim.lease.imageMode === PRECOMPUTED_IMAGE_MODE) {
    return advanceCombinationBatch(database, claim.lease, openai, signal, clock);
  }
  const result = await runStage(database, claim.lease, openai, signal);
  return saveStage(database, claim.lease, result);
}

async function advanceCombinationBatch(
  database: FoodleDatabase, lease: Lease, openai: OpenAIRecipeClient, signal: AbortSignal, clock: () => Date,
): Promise<AuthoringStatus> {
  const review = lease.visualReview;
  if (review?.stage === "preview" && review.profile === PLACEMENT_REVIEW_PROFILE && review.rejection &&
      (review.recovery || review.attempt === 1)) {
    if (review.reassessment) {
      if (!await promoteVisualWinner(database, lease, clock)) {
        return saveStage(database, lease, failed("combination_prompts_invalid"));
      }
      return { date: lease.puzzleDate, status: "pending" };
    }
    const candidates = visualCandidates(lease, await loadCombinationImages(database, lease.puzzleDate));
    try {
      const evaluated = candidates.length ? await openai.compareBlueprintImages(lease.openaiModel, candidates, signal) : [];
      const winner = selectVisualWinner(evaluated);
      // Persist the comparison before restoring any rows. A rollback must not trigger another evaluation.
      return saveStage(database, lease, { update: {
        visualReview: { ...review, reassessment: evaluated.length ? {
          candidates: evaluated, winner: winner?.generationId ?? null, reason: winner ? "selected" : "unresolved",
        } : missingVisualEvidence },
        ...(!winner && { status: "failed", failure: "visual_quality_failed" }),
      } });
    } catch (error) {
      if (!(error instanceof OpenAIRecipeError)) throw error;
      return saveStage(database, lease, { update: openAIErrorUpdate(error, true) });
    }
  }
  const blueprint = sealedBlueprint(lease);
  if (!blueprint) return saveStage(database, lease, failed("combination_prompts_invalid"));

  if (!lease.imageBatchModelId) {
    const update = await initializeCombinationImages(database, lease, blueprint, signal);
    if (update) return saveStage(database, lease, { update });
  } else {
    const rows = await loadCombinationImages(database, lease.puzzleDate);
    const photos = readyVisualReviewImages(lease, blueprint, rows);
    if (photos) return reviewCombinationPreview(database, lease, blueprint, photos, rows, openai, signal);
    if (rows.length !== INGREDIENT_COMBINATION_COUNT || rows.every((row) => row.imageUrl !== null)) {
      const batch = sealedCombinationImages(lease, blueprint, rows);
      return saveStage(database, lease, batch ? { imageUrl: batch.answer.imageUrl, batch } : failed("combination_prompts_invalid"));
    }
    const batchSignal = lease.visualReview?.stage === "preview" && lease.imageBatchProviderId
      ? AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]) : signal;
    await progressCombinationImages(database, lease, blueprint, rows, batchSignal);
  }
  const current = await database.query.dailyPuzzleAuthoring.findFirst({ where: jobFilter(lease.puzzleDate) });
  return current ? summarize(current) : summarize(lease);
}

async function reviewCombinationPreview(
  database: FoodleDatabase, lease: Lease, blueprint: DailyPuzzleBlueprint, photos: ReviewedImageAsset[],
  rows: Awaited<ReturnType<typeof loadCombinationImages>>, openai: OpenAIRecipeClient, signal: AbortSignal,
): Promise<AuthoringStatus> {
  const review = lease.visualReview;
  if (review?.stage !== "preview") return saveStage(database, lease, failed("combination_prompts_invalid"));

  try {
    if (review.rejection?.attempt === review.attempt) {
      const version = lease.ingredientCatalogVersion;
      const source = lease.recipeSource;
      if (review.attempt !== 0 || !isStaticIngredientCatalogVersion(version) || !isBlueprintMenu(source) ||
          !isDeepStrictEqual(photos, review.rejection.images)) {
        return saveStage(database, lease, failed("combination_prompts_invalid"));
      }
      const revised = await openai.reviseBlueprintAfterVisualReview(
        lease.openaiModel, source, blueprint, photos, review.rejection.verdict, signal,
      );
      const validation = diagnoseDailyPuzzleBlueprint(revised, lease.puzzleDate, [source], version, {
        visualQuality: true, placementLayout: review.profile === PLACEMENT_REVIEW_PROFILE,
      });
      if (!validation.success) throw new OpenAIBlueprintValidationError(validation.diagnostic);
      const recipe = buildBlueprintRecipe(validation.blueprint, undefined, version);
      if (!recipe) return saveStage(database, lease, failed("ingredient_icons_invalid"));

      // An in-flight rejection from the old reviewer has no snapshot yet.
      const original = blueprint.placementPositionsEn && !review.rejection.snapshot
        ? { ...lease, visualReview: { ...review, rejection: { ...review.rejection, snapshot: visualSnapshot(lease, rows) } } }
        : lease;
      await database.transaction(async (tx) => {
        const [owner] = await tx.update(jobs).set({
          ...freshCombinationBatch(original, 1), blueprint: validation.blueprint, recipe, blueprintSavedAt: dbAfter(0),
        }).where(activeLease(lease)).returning({ date: jobs.puzzleDate });
        if (owner) await deleteCombinationImages(tx, owner.date);
      });
    } else {
      const verdict = await openai.reviewBlueprintImages(lease.openaiModel, blueprint, photos, signal);
      if (!verdict.passed) {
        return saveStage(database, lease, { update: {
          visualReview: { ...review, rejection: {
            attempt: review.attempt, verdict, images: photos,
            ...(blueprint.placementPositionsEn && { snapshot: visualSnapshot(lease, rows) }),
          } },
          ...(review.attempt === 1 && !blueprint.placementPositionsEn ? { status: "failed", failure: "visual_quality_failed" } : {}),
        } });
      }
      if (!await promoteApprovedVisualReview(database, lease, blueprint, photos, verdict)) {
        return saveStage(database, lease, failed("combination_prompts_invalid"));
      }
    }
  } catch (error) {
    if (!(error instanceof OpenAIRecipeError)) throw error;
    return saveStage(database, lease, { update: openAIErrorUpdate(error, true) });
  }

  const current = await database.query.dailyPuzzleAuthoring.findFirst({ where: jobFilter(lease.puzzleDate) });
  return current ? summarize(current) : summarize(lease);
}

function freshCombinationBatch(job: DailyPuzzleAuthoring, attempt: 0 | 1) {
  return {
    generationId: randomUUID(),
    visualReview: restartVisualReview(job, attempt),
    imageProjectId: null, imageBatchModelId: null, imageBatchSubmitBody: null,
    imageBatchSubmitKey: null, imageBatchProviderId: null, imageBatchRetry: null, imageBatchReadyAt: null,
    nextCheckAt: dbAfter(0), ...clearLease,
  };
}

// The caller holds the date and job locks. Transport retries continue through the existing path.
export async function retryFailedVisualReview(tx: FoodleDatabase, job: DailyPuzzleAuthoring) {
  const [updated] = await tx.update(jobs).set({
    ...freshCombinationBatch(job, 0), status: "pending", failure: null,
    generationSeed: randomGenerationSeed(), deadlineAt: newDeadline(job.ingredientCatalogVersion), startedAt: dbAfter(0),
  }).where(jobFilter(job.puzzleDate)).returning();
  await deleteCombinationImages(tx, job.puzzleDate);
  return updated;
}

function savedBlueprintReservation(job: DailyPuzzleAuthoring): BlueprintReservation {
  const blueprint = sealedBlueprint(job);
  const { recipe, recipeSource } = job;
  if (blueprint && recipe && recipeSource) {
    return { date: job.puzzleDate, status: "reserved", blueprint, recipe, source: recipeSource };
  }
  return summarize(job);
}

async function saveBlueprintReservation(
  database: FoodleDatabase, lease: Lease, blueprint: DailyPuzzleBlueprint, recipe: AuthoredRecipe,
  sources: readonly DailyBlueprintSource[],
): Promise<BlueprintReservation> {
  const updated = await database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, lease.puzzleDate);
    const [job] = await tx.select().from(jobs).where(activeLease(lease)).for("update");
    if (!job) return undefined;
    await lockMenuReservations(tx);

    const puzzle = await findPuzzle(tx, lease.puzzleDate);
    const fixedSource = job.menuPlanRevision !== null
      ? (await readMenuPlanRevision(tx, lease.puzzleDate, job.menuPlanRevision))?.source ?? null
      : null;
    const available = puzzle ? [] : job.menuPlanRevision !== null
      ? isBlueprintMenu(fixedSource) ? [fixedSource] : []
      : await findAvailableBlueprintSources(tx, job, sources);
    const recipeSource = available.find(({ id }) => id === blueprint.sourceId);
    const recovery = job.blueprintRecovery;
    const [row] = await tx.update(jobs).set({
      ...clearLease,
      ...(recovery ? { blueprintRecovery: { ...recovery, current: null } } : {}),
      ...(puzzle ? { status: "occupied", puzzleId: puzzle.id }
        : recipeSource ? { blueprint, recipe, recipeSource,
          menuName: recipeSource.menuName, menuNameEn: recipeSource.menuNameEn,
          ...(lease.imageMode === PRECOMPUTED_IMAGE_MODE ? { blueprintSavedAt: dbAfter(0) } : {}) }
        : { menuName: null, menuNameEn: null, ...(available.length ? { nextCheckAt: dbAfter(0) }
          : { status: "failed", failure: "menu_unavailable" }) }),
    }).where(activeLease(lease)).returning();
    if (!row) return undefined;
    return puzzle ? summarizePuzzle(puzzle, false) : savedBlueprintReservation(row);
  }, { isolationLevel: "read committed" });

  if (updated) return updated;
  const current = await database.query.dailyPuzzleAuthoring.findFirst({ where: jobFilter(lease.puzzleDate) });
  return current ? savedBlueprintReservation(current) : { date: lease.puzzleDate, status: "pending" };
}

export async function reserveDailyPuzzleBlueprint(
  database: FoodleDatabase,
  { date, previewCategory }: BlueprintReservationOptions = {},
  now?: Date,
  openai: BlueprintClient = new OpenAIRecipeClient(),
): Promise<BlueprintReservation> {
  const clock = () => now ?? new Date();
  const targetDate = requiredDate(date ?? defaultAuthoringDate(clock()));
  const sources = previewCategory
    ? blueprintRecipeSources.filter(({ category }) => category === previewCategory)
    : blueprintRecipeSources;
  const claim = await claimStage(database, targetDate, clock, sources, true);
  if ("needsMenuProposal" in claim) throw new Error("Unexpected scheduled menu attempt.");
  if ("summary" in claim) return claim.job ? savedBlueprintReservation(claim.job) : claim.summary;
  return runBlueprintReservation(database, claim, sources, openai);
}

async function runBlueprintReservation(
  database: FoodleDatabase, claim: Extract<Claim, { lease: Lease }>,
  sources: readonly DailyBlueprintSource[], openai: BlueprintClient,
): Promise<BlueprintReservation> {
  const { lease, timeoutMs, blueprintCandidates } = claim;
  const targetDate = lease.puzzleDate;
  if (!blueprintCandidates?.length) throw new Error("Missing blueprint menu candidates.");
  const version = lease.ingredientCatalogVersion;
  if (!isStaticIngredientCatalogVersion(version)) return saveStage(database, lease, failed("ingredient_icons_invalid"));

  const recovery = lease.imageMode === PRECOMPUTED_IMAGE_MODE ? lease.blueprintRecovery : null;
  const options = lease.visualReview ? {
    visualQuality: true, placementLayout: lease.visualReview.profile === PLACEMENT_REVIEW_PROFILE,
  } : { placementLayout: false };
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const result = recovery?.current?.phase === "correction" && recovery.lastFailure
      ? await openai.correctDailyBlueprint(
        lease.openaiModel, targetDate, blueprintCandidates[0], recovery.lastFailure.diagnostic, signal, version, options,
      )
      : await openai.createDailyBlueprint(lease.openaiModel, targetDate, blueprintCandidates, signal, version, options);
    const validation = diagnoseDailyPuzzleBlueprint(result, targetDate, blueprintCandidates, version, options);
    if (!validation.success) throw new OpenAIBlueprintValidationError(validation.diagnostic);
    const { blueprint } = validation;
    const recipe = buildBlueprintRecipe(blueprint, undefined, version);
    if (!recipe) return saveStage(database, lease, failed("ingredient_icons_invalid"));
    return saveBlueprintReservation(database, lease, blueprint, recipe, sources);
  } catch (error) {
    if (!(error instanceof OpenAIRecipeError)) throw error;
    const update = openAIErrorUpdate(error, true);
    if (!(error instanceof OpenAIBlueprintValidationError) || !recovery?.current) {
      return saveStage(database, lease, { update });
    }

    const { menuId, phase } = recovery.current;
    const blueprintFailure = { menuId, attempt: recovery.attempt, diagnostic: error.diagnostic };
    const blueprintRecovery = phase === "initial"
      ? { ...recovery, current: { menuId, phase: "correction" as const }, attempt: recovery.attempt + 1 }
      : { ...recovery, current: null, excludedMenuIds: [...recovery.excludedMenuIds, menuId] };
    const fixedMenuFailed = phase === "correction" && lease.menuPlanRevision !== null;
    return saveStage(database, lease, {
      update: {
        ...(fixedMenuFailed ? { status: "failed" as const, failure: "openai_invalid" as const } : update),
        blueprintRecovery: { ...blueprintRecovery, lastFailure: blueprintFailure },
        ...(blueprintRecovery.current ? {} : { menuName: null, menuNameEn: null }),
      },
      blueprintFailure,
    });
  }
}

export async function retryPuzzleAuthoring(
  database: FoodleDatabase, input: string, { fixedMenuOnly = false, now }: { fixedMenuOnly?: boolean; now?: Date } = {},
): Promise<AuthoringStatus> {
  const date = requiredDate(input);
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    if (date < toKstDate(now ?? new Date())) throw new AuthoringInputError("past_date");
    if ((await getPuzzleReview(tx, date))?.held) throw new AuthoringInputError("review_held");
    const existing = await findPuzzle(tx, date);
    if (existing) return summarizePuzzle(existing, job?.status === "draft" && job.puzzleId === existing.id);
    if (!job) throw new AuthoringInputError("draft_unavailable");
    if (fixedMenuOnly && job.menuPlanRevision === null) throw new AuthoringInputError("replacement_required");
    if (job.status !== "failed") return summarize(job);
    if (job.failure === "visual_quality_failed") return summarize(await retryFailedVisualReview(tx, job));
    if (job.imageMode === PRECOMPUTED_IMAGE_MODE &&
        (await loadCombinationImages(tx, date)).some((image) => image.failure)) return summarize(job);

    const confirmedPhotoFailure = job.imageMode === null && !job.targetImageUrl
      && (job.failure === "leesfield_failed" || job.failure === "leesfield_url");
    const pixelModel = job.ingredientCatalogVersion === null ? job.pixelModel : null;
    const ingredientIconJobs = pixelModel && job.ingredientIconJobs
      ? await retryIngredientIconJobs(tx, pixelModel, job.ingredientIconJobs)
      : job.ingredientIconJobs;
    const [updated] = await tx.update(jobs).set({
      failure: null,
      status: "pending",
      deadlineAt: newDeadline(job.ingredientCatalogVersion),
      nextCheckAt: job.imageBatchSubmitBody ? sql`greatest(${jobs.nextCheckAt}, clock_timestamp())` : dbAfter(0),
      ...(job.imageMode === PRECOMPUTED_IMAGE_MODE && !job.imageBatchModelId
        ? { generationModel: dailyImageModel() } : {}),
      ...((job.failure === "deadline" || job.menuPlanRevision !== null) &&
        job.imageMode === PRECOMPUTED_IMAGE_MODE && !job.blueprint && job.blueprintRecovery
        ? { blueprintRecovery: { ...job.blueprintRecovery, excludedMenuIds: [] } } : {}),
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
  now?: Date,
): Promise<AuthoringStatus> {
  const date = requiredDate(input);
  const reason = reasonInput?.trim();
  if (!reason || reason.length > DRAFT_REJECTION_REASON_MAX_LENGTH) throw new AuthoringInputError("invalid_rejection");
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    if (date < toKstDate(now ?? new Date())) throw new AuthoringInputError("past_date");
    if ((await getPuzzleReview(tx, date))?.held) throw new AuthoringInputError("review_held");
    if (!job || job.status !== "draft" || !job.recipe || !job.providerRequestId || !job.startBody) {
      throw new AuthoringInputError("draft_unavailable");
    }
    if (job.menuPlanRevision !== null) throw new AuthoringInputError("replacement_required");
    const version = job.ingredientCatalogVersion;
    if (job.imageMode === PRECOMPUTED_IMAGE_MODE && !isStaticIngredientCatalogVersion(version)) {
      throw new AuthoringInputError("draft_unavailable");
    }
    await lockMenuReservations(tx);
    const [draft] = await tx.select().from(dailyPuzzles)
      .where(and(ownedPuzzleFilter(date, job), eq(dailyPuzzles.status, "draft"))).for("update");
    if (!draft) throw new AuthoringInputError("draft_unavailable");
    if (date < toKstDate(now ?? new Date())) throw new AuthoringInputError("past_date");

    if (job.imageMode === PRECOMPUTED_IMAGE_MODE) await deleteCombinationImages(tx, date);
    await tx.update(jobs).set({
      status: "pending",
      puzzleId: null,
      recipe: null,
      recipeSource: null,
      menuName: null, menuNameEn: null,
      blueprint: null,
      combinationPrompts: null,
      startBody: null,
      providerRequestId: null,
      targetImageUrl: null,
      ingredientIconJobs: null,
      generationId: randomUUID(),
      generationSeed: randomGenerationSeed(),
      deadlineAt: newDeadline(job.ingredientCatalogVersion),
      ...(job.imageMode === PRECOMPUTED_IMAGE_MODE ? {
        startedAt: dbAfter(0),
        imageProjectId: null,
        imageBatchModelId: null,
        imageBatchSubmitBody: null,
        imageBatchSubmitKey: null,
        imageBatchProviderId: null,
        imageBatchRetry: null,
        visualReview: restartVisualReview(job, 0, PLACEMENT_REVIEW_PROFILE),
        blueprintSavedAt: null,
        imageBatchReadyAt: null,
      } : {}),
      nextCheckAt: dbAfter(0),
      rejectedDrafts: [...job.rejectedDrafts, {
        puzzleId: draft.id,
        menuName: draft.menuName, menuNameEn: draft.menuNameEn,
        targetImageUrl: draft.targetImageUrl,
        providerRequestId: job.providerRequestId,
        generationId: job.generationId,
        startBody: job.startBody,
        recipe: { ...job.recipe, publicData: draft.publicData },
        ...(job.recipeSource ? { recipeSource: job.recipeSource } : {}),
        ...(job.blueprint && job.blueprintVersion
          ? { blueprint: job.blueprint, blueprintVersion: job.blueprintVersion,
            ...(version && { ingredientCatalogVersion: version }) } : {}),
        reason,
        rejectedAt: (now ?? new Date()).toISOString(),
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
    ...(job.recipeSource ? { source: { id: job.recipeSource.id,
      ...("sourceUrl" in job.recipeSource ? { sourceUrl: job.recipeSource.sourceUrl } : { policy: job.recipeSource.policy }),
    } } : {}),
  };
}

export async function publishPuzzleAuthoring(
  database: FoodleDatabase,
  input: string,
  evidence: unknown,
  now?: Date,
): Promise<AuthoringStatus> {
  const date = requiredDate(input);
  const review = reviewEvidenceSchema.safeParse(evidence);
  if (!review.success) throw new AuthoringInputError("invalid_review");
  return publishOwnedPuzzle(database, date, { kind: "manual", evidence: review.data }, now);
}

export async function autoPublishPuzzleAuthoring(
  database: FoodleDatabase,
  input: string,
  now?: Date,
): Promise<AuthoringStatus> {
  return publishOwnedPuzzle(database, requiredDate(input), { kind: "automatic" }, now);
}

async function publishOwnedPuzzle(
  database: FoodleDatabase,
  date: string,
  publication: { kind: "manual"; evidence: ReviewEvidence } | { kind: "automatic" },
  now?: Date,
): Promise<AuthoringStatus> {
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [job] = await tx.select().from(jobs).where(jobFilter(date)).for("update");
    if (!job) throw new AuthoringInputError("draft_unavailable");
    const [puzzle] = await tx.select().from(dailyPuzzles).where(ownedPuzzleFilter(date, job)).for("update");
    const automatic = publication.kind === "automatic";
    if (!puzzle || (automatic && job.status !== puzzle.status)) {
      throw new AuthoringInputError("draft_unavailable");
    }
    if ((await getPuzzleReview(tx, date))?.held) {
      if (automatic) return summarizePuzzle(puzzle, true);
      throw new AuthoringInputError("review_held");
    }
    if (puzzle.status === "published") return summarizePuzzle(puzzle, true);
    if (date < toKstDate(now ?? new Date())) throw new AuthoringInputError("past_date");

    const assetHost = getLeesfieldAssetHost();
    const usesBlueprint = job.blueprintVersion !== null || job.blueprint !== null ||
      puzzle.blueprintVersion !== null || puzzle.blueprint !== null;
    const sealed = job.imageMode !== puzzle.imageMode || (!usesBlueprint && puzzle.ingredientCatalogVersion !== null) ||
      (job.visualReview !== null && job.imageMode !== PRECOMPUTED_IMAGE_MODE) ? false
      : job.imageMode === PRECOMPUTED_IMAGE_MODE ? await hasSealedBatch(tx, job, puzzle)
      : usesBlueprint ? hasSealedBlueprint(job, puzzle)
      : hasSealedCombinationPrompts(job, puzzle) &&
        (!(automatic || job.ingredientCatalogVersion !== null || pixelModelFor(job)) ||
          hasSealedIngredientIcons(job, puzzle));
    if (!isLeesfieldAssetUrl(puzzle.targetImageUrl, assetHost) || !sealed || !await hasPublicationIngredientFiles(job, puzzle)) {
      throw new AuthoringInputError("draft_unavailable");
    }
    if (date < toKstDate(now ?? new Date())) throw new AuthoringInputError("past_date");
    await tx.update(dailyPuzzles).set({ status: "published", updatedAt: dbAfter(0) })
      .where(eq(dailyPuzzles.id, puzzle.id));
    await tx.update(jobs).set({
      status: "published",
      ...(automatic ? { autoPublishedAt: dbAfter(0) } : { reviewEvidence: publication.evidence, reviewedAt: dbAfter(0) }),
    }).where(jobFilter(date));
    await releasePuzzleReserve(tx, date);
    return summarizePuzzle({ ...puzzle, status: "published" }, true);
  });
}

function matchesBlueprintDraft(job: DailyPuzzleAuthoring, puzzle: DailyPuzzle) {
  return !!job.recipe && job.targetImageUrl === puzzle.targetImageUrl &&
    resolvePuzzleIngredientCatalogVersion(puzzle) === job.ingredientCatalogVersion &&
    puzzle.blueprintVersion === job.blueprintVersion && isDeepStrictEqual(puzzle.blueprint, job.blueprint) &&
    puzzle.combinationPromptVersion === null && puzzle.combinationPrompts === null &&
    isDeepStrictEqual(puzzle.publicData, job.recipe.publicData) &&
    isDeepStrictEqual(puzzle.answerRecipe, job.recipe.answerRecipe);
}

export async function hasPublicationIngredientFiles(job: DailyPuzzleAuthoring, puzzle: DailyPuzzle) {
  const version = job.ingredientCatalogVersion;
  if (version === null) return true;
  const { publicData } = puzzle;
  if (!isStaticIngredientCatalogVersion(version) || !hasStaticIngredientIconPaths(publicData, version)) return false;
  const files = await Promise.all(Object.values(publicData.ingredientIcons!).map(async (url) => {
    try {
      return (await stat(join(process.cwd(), "public", url))).isFile();
    } catch {
      return false;
    }
  }));
  return files.every(Boolean);
}

function hasSealedBlueprint(job: DailyPuzzleAuthoring, puzzle: DailyPuzzle) {
  const prompt = blueprintTargetPrompt(job);
  return !!prompt && matchesBlueprintDraft(job, puzzle) && matchesSealedPhoto(job, puzzle, prompt);
}

export async function hasSealedBatch(database: FoodleDatabase, job: DailyPuzzleAuthoring, puzzle: DailyPuzzle) {
  const receipt = job.visualReview?.stage === "remainder" ? job.visualReview.preview : undefined;
  if (receipt?.submissionDate !== undefined) {
    const assignment = await database.query.dailyPuzzleFallbacks.findFirst({
      columns: { submissionDate: true, puzzleId: true }, where: eq(dailyPuzzleFallbacks.puzzleDate, job.puzzleDate),
    });
    if (assignment?.puzzleId !== puzzle.id || assignment.submissionDate !== receipt.submissionDate) return false;
  }
  const batch = sealedDraftBatch(job, puzzle, await loadCombinationImages(database, job.puzzleDate));
  return !!batch && await combinationCacheMatches(database, puzzle.id, batch.assets);
}

export function sealedDraftBatch(
  job: DailyPuzzleAuthoring, puzzle: DailyPuzzle, images: Awaited<ReturnType<typeof loadCombinationImages>>,
) {
  const blueprint = sealedBlueprint(job);
  if (!blueprint || !job.imageBatchReadyAt || !matchesBlueprintDraft(job, puzzle)) return;
  const batch = sealedCombinationImages(job, blueprint, images);
  const prompt = blueprintTargetPrompt(job);
  return !!batch && !!prompt && batch.answer.imageUrl === puzzle.targetImageUrl &&
    batch.answer.providerRequestId === job.providerRequestId && batch.answer.startBody === job.startBody &&
    batch.answer.generationId === job.generationId && puzzle.generationModelId === job.imageBatchModelId &&
    puzzle.generationPrompt === prompt && puzzle.generationModel === job.generationModel &&
    puzzle.generationSeed === job.generationSeed && isDeepStrictEqual(puzzle.generationOutput, job.generationOutput) ? batch : undefined;
}

function matchesSealedPhoto(job: DailyPuzzleAuthoring, puzzle: DailyPuzzle, prompt: string) {
  const model = sealedPhotoModel(job, prompt);
  return !!model && puzzle.generationModelId === model && puzzle.generationPrompt === prompt &&
    puzzle.generationModel === job.generationModel && puzzle.generationSeed === job.generationSeed &&
    isDeepStrictEqual(puzzle.generationOutput, job.generationOutput);
}

function hasSealedCombinationPrompts(job: DailyPuzzleAuthoring, puzzle: DailyPuzzle): boolean {
  const usesStaticIcons = job.ingredientCatalogVersion === STATIC_INGREDIENT_CATALOG_VERSION;
  if (!usesStaticIcons && job.combinationPromptVersion === null && puzzle.combinationPromptVersion === null) {
    return job.combinationPrompts === null && puzzle.combinationPrompts === null;
  }
  if (job.combinationPromptVersion !== COMBINATION_PROMPT_VERSION ||
      puzzle.combinationPromptVersion !== COMBINATION_PROMPT_VERSION ||
      (!usesStaticIcons && !pixelModelFor(job)) || !job.recipe) return false;

  const jobPlan = buildCombinationPromptPlan(job.recipe, usesStaticIcons);
  const puzzlePlan = buildCombinationPromptPlan(puzzle, usesStaticIcons);
  if (!jobPlan || !puzzlePlan || jobPlan.answerKey !== puzzlePlan.answerKey ||
      !isCompleteCombinationPromptMap(jobPlan, job.combinationPrompts) ||
      !isCompleteCombinationPromptMap(puzzlePlan, puzzle.combinationPrompts)) return false;

  const prompts = puzzle.combinationPrompts;
  return matchesSealedPhoto(job, puzzle, prompts[puzzlePlan.answerKey]) &&
    Object.entries(job.combinationPrompts).every(([key, value]) => prompts[key] === value);
}

function hasSealedIngredientIcons(job: DailyPuzzleAuthoring, puzzle: DailyPuzzle) {
  if (!job.recipe || job.targetImageUrl !== puzzle.targetImageUrl) return false;
  if (job.ingredientCatalogVersion !== null) {
    return job.ingredientCatalogVersion === STATIC_INGREDIENT_CATALOG_VERSION && !!job.recipeSource && "slots" in job.recipeSource &&
      matchesStaticRecipeAnswers(job.recipeSource, job.recipe, puzzle.answerRecipe) &&
      matchesStaticIngredientIcons(job.recipe, job.recipe.publicData) &&
      matchesStaticIngredientIcons(job.recipe, puzzle.publicData);
  }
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
