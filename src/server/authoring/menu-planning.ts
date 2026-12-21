import { and, desc, eq, sql } from "drizzle-orm";

import { MENU_PLANNING_DAYS } from "@/entities/puzzle/model/authoring-schedule";
import type { DishNames } from "@/entities/puzzle/model/menu-calendar";
import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyMenuPlanRevisions as revisions, dailyMenuPlans as plans, dailyPuzzleAuthoring as jobs,
  dailyPuzzleFallbacks as fallbacks, puzzleReserves as slots,
  dailyPuzzleReadiness as readiness, dailyPuzzleReviews as reviews, dailyPuzzles as puzzles, type DailyPuzzleAuthoring, type MenuSelectionMethod,
} from "@/server/db/schema";
import { PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";
import { blueprintCuisineCategories, type BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";
import { toIsoCalendarDate, toKstDate } from "@/shared/lib/kst-date";
import { addCalendarDays, calendarMonthEnd } from "@/shared/lib/calendar-date";

import { blueprintRecipeSources, type DailyBlueprintSource } from "./blueprint-recipe-sources";
import { LLM_MENU_POLICY, type LlmMenuRequest, type LlmMenuSource } from "./llm-menu-source";
import { lockMenuReservations, readMenuReservations } from "./menu-reservation";
import { getAuthoringOpenAIModel, OpenAIRecipeClient, OpenAIRecipeError } from "./openai-recipe";
import { getReserveStock, qualityProjection } from "./publication-diagnostics";
import { getPuzzleReview } from "./puzzle-review-state";
import { authoringDateSchema } from "./recipe-contract";
import { isKoreanMenuName, normalizedMenuName, sourceNames } from "./recipe-source-names";
import { getActiveIngredientCatalogVersion, isStaticIngredientCatalogVersion, type StaticIngredientCatalogVersion } from "./static-ingredient-catalog";

const MENU_PLANNING_DATE_LOCK = "foodle:menu-planning-date";
const categoriesPerBatch = 2;
const proposalTimeoutMs = 25_000;
const horizonBudgetMs = 45_000;
type MenuProposalClient = Pick<OpenAIRecipeClient, "proposeDailyMenus">;

export class MenuPlanningError extends Error {
  constructor(readonly code: "invalid_request" | "date_started" | "authoring_started" | "revision_conflict" |
    "duplicate_menu" | "menu_unavailable" | "recommendation_failed" | "preview_invalid" | "recipe_not_eligible") {
    super(code);
  }
}

export function isBlueprintMenu(source: typeof revisions.$inferSelect.source): source is DailyBlueprintSource {
  return source !== null && ("ingredientEvidence" in source || ("policy" in source && source.policy === LLM_MENU_POLICY));
}

export function catalogMenu(value: string) {
  const name = normalizedMenuName(value);
  return blueprintRecipeSources.find((source) => source.id === value ||
    sourceNames(source).some((candidate) => normalizedMenuName(candidate) === name));
}

// Writers that own a date take this lock before the job row and shared menu reservation lock.
export async function lockMenuPlanningDate(tx: FoodleDatabase, date: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${MENU_PLANNING_DATE_LOCK}), hashtext(${date}))`);
}

export async function currentMenuPlan(database: FoodleDatabase, date: string) {
  const [row] = await database.select({
    revision: plans.revision,
    failure: plans.failure,
    workerAttemptedAt: plans.workerAttemptedAt,
    selection: revisions,
  }).from(plans).leftJoin(revisions, and(
    eq(plans.puzzleDate, revisions.puzzleDate), eq(plans.revision, revisions.revision),
  )).where(eq(plans.puzzleDate, date));
  return row;
}

export async function readMenuPlanRevision(database: FoodleDatabase, date: string, revision: number) {
  const [row] = await database.select().from(revisions)
    .where(and(eq(revisions.puzzleDate, date), eq(revisions.revision, revision)));
  return row;
}

export async function appendSelection(
  tx: FoodleDatabase, date: string, revision: number, source: DailyBlueprintSource, selectedBy: MenuSelectionMethod,
) {
  await tx.insert(plans).values({ puzzleDate: date, revision, failure: null }).onConflictDoUpdate({
    target: plans.puzzleDate,
    set: { revision, failure: null },
  });
  const [selection] = await tx.insert(revisions).values({
    puzzleDate: date, revision, source, menuId: source.id, menuName: source.menuName, menuNameEn: source.menuNameEn, selectedBy,
  }).returning();
  return selection;
}

export async function restorePlannedMenu(tx: FoodleDatabase, date: string, job: DailyPuzzleAuthoring, menu: DishNames) {
  const current = await currentMenuPlan(tx, date);
  if (!current || current.revision === job.menuPlanRevision ||
      (current.selection?.selectedBy === "existing" && current.selection.menuName === menu.menuName &&
        current.selection.menuNameEn === menu.menuNameEn)) return job.menuPlanRevision;
  if (!isBlueprintMenu(job.recipeSource)) throw new Error("Missing original menu source.");
  const original = job.menuPlanRevision === null ? undefined : await readMenuPlanRevision(tx, date, job.menuPlanRevision);
  const selection = await appendSelection(tx, date, current.revision + 1, job.recipeSource, original?.selectedBy ?? "existing");
  return selection.revision;
}

function assertPlanningDate(date: string, now: Date) {
  if (!authoringDateSchema.safeParse(date).success) throw new MenuPlanningError("invalid_request");
  if (date <= toKstDate(now)) throw new MenuPlanningError("date_started");
}

async function planningOccupancy(tx: FoodleDatabase, date: string, lockJob = false) {
  const query = tx.select().from(jobs).where(eq(jobs.puzzleDate, date));
  const [job] = await (lockJob ? query.for("update") : query);
  const [puzzle] = await tx.select({ id: puzzles.id }).from(puzzles).where(eq(puzzles.puzzleDate, date));
  return { job, puzzleId: puzzle?.id };
}

function assignments(
  dates: string[], rows: { date: string; category?: BlueprintCuisine; recent: boolean }[],
) {
  const counts = new Map(blueprintCuisineCategories.map((category) => [category, { planned: 0, recent: 0 }]));
  for (const { category, recent } of rows) {
    if (!category) continue;
    counts.get(category)![recent ? "recent" : "planned"]++;
  }
  return dates.map((date) => {
    // Map order gives a deterministic result when both counts tie.
    const [category, count] = [...counts].sort(([, a], [, b]) => a.planned - b.planned || a.recent - b.recent)[0];
    count.planned++;
    return { date, category };
  });
}

function planningRange(now: Date) {
  const today = toKstDate(now);
  return { today, from: addCalendarDays(today, 1), until: addCalendarDays(today, MENU_PLANNING_DAYS) };
}

async function planningHistory(database: FoodleDatabase, now: Date) {
  const { today, from, until } = planningRange(now);
  const { rows } = await database.execute<{
    date: string; category: BlueprintCuisine | null; menuName: string | null; recent: boolean; failed: boolean;
  }>(sql`
    with occupied as (
      select puzzle_date from daily_puzzles where status = 'published'
        and puzzle_date between ${today}::date - interval '1 month' and ${today}
      union select puzzle_date from daily_puzzles where puzzle_date between ${from} and ${until}
      union select puzzle_date from daily_puzzle_authoring where puzzle_date between ${from} and ${until}
      union select puzzle_date from daily_menu_plans where puzzle_date between ${from} and ${until}
    )
    select occupied.puzzle_date::text as date,
           case when occupied.puzzle_date <= ${today} then j.recipe_source->>'category'
             else coalesce(r.source->>'category', j.recipe_source->>'category') end as category,
           coalesce(p.menu_name, j.menu_name, r.menu_name) as "menuName",
           occupied.puzzle_date <= ${today} as recent,
           p.id is null and j.puzzle_date is null and m.revision = 0 as failed
    from occupied
    left join daily_puzzles p on p.puzzle_date = occupied.puzzle_date
    left join daily_puzzle_authoring j on j.puzzle_date = occupied.puzzle_date
    left join daily_menu_plans m on m.puzzle_date = occupied.puzzle_date
    left join daily_menu_plan_revisions r on r.puzzle_date = m.puzzle_date and r.revision = m.revision
  `);
  return rows.map(({ category, menuName, ...row }) => ({
    ...row,
    category: category && blueprintCuisineCategories.includes(category) ? category : catalogMenu(menuName ?? "")?.category,
  }));
}

function reservationsForDate(database: FoodleDatabase, date: string) {
  return readMenuReservations(database, { puzzleDate: date, rejectedDrafts: [] }, true);
}

function requestProposals(
  openai: MenuProposalClient, requests: readonly LlmMenuRequest[], version: StaticIngredientCatalogVersion, signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(proposalTimeoutMs);
  return openai.proposeDailyMenus(getAuthoringOpenAIModel(), requests,
    signal ? AbortSignal.any([signal, timeout]) : timeout, version);
}

async function proposeAutomaticMenus(
  database: FoodleDatabase, assigned: ReturnType<typeof assignments>, openai: MenuProposalClient,
  version: StaticIngredientCatalogVersion, signal?: AbortSignal,
) {
  const requests = await Promise.all(assigned.map(async (request) => ({
    ...request,
    excludedNames: (await reservationsForDate(database, request.date)).names,
  })));
  try {
    if (signal?.aborted) return new Map<string, LlmMenuSource>();
    return await requestProposals(openai, requests, version, signal);
  } catch (error) {
    if (!(error instanceof OpenAIRecipeError)) throw error;
    return new Map<string, LlmMenuSource>();
  }
}

async function saveAutomaticMenu(
  database: FoodleDatabase, date: string, source: LlmMenuSource | undefined, clock: () => Date, signal?: AbortSignal,
) {
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const { job, puzzleId } = await planningOccupancy(tx, date);
    await lockMenuReservations(tx);
    if (signal?.aborted || date <= toKstDate(clock()) || job || puzzleId) return "occupied";
    const plan = await currentMenuPlan(tx, date);
    if (plan?.selection) return "occupied";
    if (source && !(await reservationsForDate(tx, date)).isUsed(source)) {
      if (signal?.aborted || date <= toKstDate(clock())) return "occupied";
      await appendSelection(tx, date, 1, source, "automatic");
      return "saved";
    }
    await tx.insert(plans).values({ puzzleDate: date, failure: "menu_unavailable" })
      .onConflictDoNothing({ target: plans.puzzleDate });
    return "unavailable";
  }, { isolationLevel: "read committed" });
}

export async function fillMenuPlanningHorizon(
  database: FoodleDatabase, now?: Date,
  { retryFailures = false, openai = new OpenAIRecipeClient(), clock = () => now ?? new Date(), signal }: {
    retryFailures?: boolean; openai?: MenuProposalClient; clock?: () => Date; signal?: AbortSignal;
  } = {},
) {
  const timeout = AbortSignal.timeout(horizonBudgetMs);
  const budget = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const planningAt = now ?? clock();
  const { from, until } = planningRange(planningAt);
  const history = await planningHistory(database, planningAt);
  const occupied = new Set(history.filter(({ failed }) => !failed || !retryFailures).map(({ date }) => date));
  const dates = [];
  for (let date = from; date <= until; date = addCalendarDays(date, 1)) {
    if (!occupied.has(date)) dates.push(date);
  }
  const assigned = assignments(dates, history);
  // Keep all requests for each cuisine together so the provider can diversify the dishes.
  const batches = [];
  for (let index = 0; index < blueprintCuisineCategories.length; index += categoriesPerBatch) {
    const categories = blueprintCuisineCategories.slice(index, index + categoriesPerBatch);
    const batch = assigned.filter(({ category }) => categories.includes(category));
    if (batch.length) batches.push(batch);
  }

  // Commit each successful batch as it returns. Every save checks the latest name reservations.
  const version = getActiveIngredientCatalogVersion();
  const counts = await Promise.all(batches.map(async (batch) => {
    const sources = await proposeAutomaticMenus(database, batch, openai, version, budget);
    let filled = 0;
    for (const { date } of batch) {
      if (budget.aborted) break;
      if (await saveAutomaticMenu(database, date, sources.get(date), clock, budget) === "saved") filled++;
    }
    return filled;
  }));
  return counts.reduce((total, count) => total + count, 0);
}

// The scheduled claim records one attempt while it holds the date and reservation locks.
export async function markWorkerMenuAttempt(tx: FoodleDatabase, date: string, now: Date) {
  await tx.insert(plans).values({ puzzleDate: date, failure: "menu_unavailable", workerAttemptedAt: now })
    .onConflictDoUpdate({ target: plans.puzzleDate, set: { failure: "menu_unavailable", workerAttemptedAt: now } });
}

export async function proposeAutomaticMenuForDate(
  database: FoodleDatabase, date: string, clock: () => Date, openai: MenuProposalClient,
) {
  const history = await planningHistory(database, clock());
  const sources = await proposeAutomaticMenus(database, assignments([date], history), openai, getActiveIngredientCatalogVersion());
  return saveAutomaticMenu(database, date, sources.get(date), clock);
}

export async function retryUnplannedMenu(database: FoodleDatabase, date: string, clock = () => new Date()) {
  await assertMenuEdit(database, date, 0, clock());
  const outcome = await proposeAutomaticMenuForDate(database, date, clock, new OpenAIRecipeClient());
  assertPlanningDate(date, clock());
  if (outcome === "occupied") throw new MenuPlanningError("revision_conflict");
  if (outcome === "unavailable") throw new MenuPlanningError("menu_unavailable");
}

async function assertMenuEdit(
  database: FoodleDatabase, date: string, revision: number, now: Date, replaceStarted = false, reviewVersion: string | null = null,
) {
  assertPlanningDate(date, now);
  const { job, puzzleId } = await planningOccupancy(database, date);
  if (job || puzzleId || replaceStarted) {
    if (!replaceStarted || job?.imageMode !== PRECOMPUTED_IMAGE_MODE ||
        job.status === "occupied" || (puzzleId && job.puzzleId !== puzzleId)) throw new MenuPlanningError("authoring_started");
    const review = await getPuzzleReview(database, date);
    if ((review?.version ?? null) !== reviewVersion) throw new MenuPlanningError("revision_conflict");
    if (review?.repair && !review.repair.failure) throw new MenuPlanningError("authoring_started");
  }
  const plan = await currentMenuPlan(database, date);
  if ((plan?.revision ?? 0) !== revision) throw new MenuPlanningError("revision_conflict");
  return { plan, job };
}

function dateMenuNames(plan: Awaited<ReturnType<typeof currentMenuPlan>>, job?: DailyPuzzleAuthoring) {
  return [
    ...(plan?.selection ? sourceNames(plan.selection) : []),
    ...(job?.menuName && job.menuNameEn ? sourceNames({ menuName: job.menuName, menuNameEn: job.menuNameEn }) : []),
  ];
}

function sharesName(source: DailyBlueprintSource, names: string[]) {
  const normalized = new Set(names.map(normalizedMenuName));
  return sourceNames(source).some((name) => normalized.has(normalizedMenuName(name)));
}

export async function proposeMenuEdit(
  database: FoodleDatabase, input: {
    date: string; revision: number; replaceStarted?: boolean; reviewVersion?: string | null; menuName?: string;
  }, now = new Date(), openai: MenuProposalClient = new OpenAIRecipeClient(),
) {
  const { date, revision, replaceStarted, reviewVersion, menuName } = input;
  if (menuName !== undefined && !isKoreanMenuName(menuName)) throw new MenuPlanningError("invalid_request");
  const { plan, job } = await assertMenuEdit(database, date, revision, now, replaceStarted, reviewVersion);
  const version = job ? job.ingredientCatalogVersion : getActiveIngredientCatalogVersion();
  if (!isStaticIngredientCatalogVersion(version)) throw new MenuPlanningError("authoring_started");
  const reserved = await reservationsForDate(database, date);
  const currentNames = menuName === undefined ? dateMenuNames(plan, job) : [];
  if (menuName !== undefined && reserved.isNameUsed(menuName)) {
    throw new MenuPlanningError("duplicate_menu");
  }
  const excludedNames = [...new Set([...reserved.names, ...currentNames])];
  const request = menuName === undefined ? {
    ...assignments([date], (await planningHistory(database, now)).filter((row) => row.date !== date))[0],
    excludedNames,
  } : { date, menuName, excludedNames };
  const source = (await requestProposals(openai, [request], version)).get(date);
  if (!source) throw new MenuPlanningError(menuName === undefined ? "recommendation_failed" : "recipe_not_eligible");
  if (reserved.isUsed(source) || sharesName(source, currentNames)) throw new MenuPlanningError("duplicate_menu");
  return source;
}

// An after-authoring replacement must prepare the new generation/hold within this transaction.
type StartedMenuSwitch = (tx: FoodleDatabase, input: {
  date: string; job: DailyPuzzleAuthoring | undefined; puzzleId: string | undefined;
  selection: typeof revisions.$inferSelect;
}) => Promise<void>;

export async function commitMenuSelection(
  database: FoodleDatabase, date: string, expectedRevision: number, source: DailyBlueprintSource,
  selectedBy: "recommended" | "direct", clock: () => Date = () => new Date(),
  switchStartedMenu?: StartedMenuSwitch,
) {
  assertPlanningDate(date, clock());
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const { job, puzzleId } = await planningOccupancy(tx, date, true);
    await lockMenuReservations(tx);
    assertPlanningDate(date, clock());
    if (Boolean(job || puzzleId) !== Boolean(switchStartedMenu)) throw new MenuPlanningError("authoring_started");
    const plan = await currentMenuPlan(tx, date);
    if ((plan?.revision ?? 0) !== expectedRevision) throw new MenuPlanningError("revision_conflict");
    if (selectedBy === "recommended" && sharesName(source, dateMenuNames(plan, job))) {
      throw new MenuPlanningError("duplicate_menu");
    }
    if (plan?.selection?.menuId === source.id) return plan.selection;
    if ((await reservationsForDate(tx, date)).isUsed(source)) throw new MenuPlanningError("duplicate_menu");

    const selection = await appendSelection(tx, date, expectedRevision + 1, source, selectedBy);
    if (job || puzzleId) await switchStartedMenu!(tx, { date, job, puzzleId, selection });
    assertPlanningDate(date, clock());
    return selection;
  }, { isolationLevel: "read committed" });
}

export async function getMenuCalendar(database: FoodleDatabase, month: string, today: string) {
  const tomorrow = addCalendarDays(today, 1);
  const last = toIsoCalendarDate(calendarMonthEnd(month));
  const dates = new Set([today, tomorrow]);
  for (let date = `${month}-01`; date <= last; date = addCalendarDays(date, 1)) {
    dates.add(date);
    if (date === last) break;
  }
  return menuSummaries(database, [...dates].sort());
}

async function menuSummaries(database: FoodleDatabase, dates: string[], detailed = false) {
  if (!dates.length) return [];
  return database.select({
    date: sql<string>`dates.puzzle_date::text`,
    revision: plans.revision,
    selection: { menuName: revisions.menuName, menuNameEn: revisions.menuNameEn },
    failure: plans.failure,
    puzzleStatus: puzzles.status,
    puzzleMenu: puzzles.menuName,
    puzzleMenuEn: puzzles.menuNameEn,
    jobStatus: jobs.status,
    jobPlanRevision: jobs.menuPlanRevision,
    jobFailure: jobs.failure,
    jobMenu: jobs.menuName,
    jobMenuEn: jobs.menuNameEn,
    check: readiness,
    held: reviews.held,
    quality: qualityProjection(sql`${jobs.visualReview}`, detailed),
    fallbackReason: fallbacks.reason,
    detectedAt: fallbacks.detectedAt,
    shortageAt: fallbacks.shortageAt,
    reservedAt: fallbacks.reservedAt,
    assignedAt: fallbacks.assignedAt,
    reservedFor: slots.reservedFor,
    originalMenu: sql<string | null>`${fallbacks.originalMenu}->>'menuName'`,
    finalMenu: sql<string | null>`${fallbacks.finalMenu}->>'menuName'`,
    originalFailure: detailed ? sql<string | null>`${fallbacks.originalJob}->>'failure'` : sql<null>`null`,
    originalQuality: detailed ? qualityProjection(sql`${fallbacks.originalJob}->'visualReview'`, true) : sql<null>`null`,
  }).from(sql`unnest(array[${sql.join(dates.map((date) => sql`${date}::date`), sql`, `)}]) as dates(puzzle_date)`)
    .leftJoin(plans, sql`${plans.puzzleDate} = dates.puzzle_date`)
    .leftJoin(revisions, and(eq(revisions.puzzleDate, plans.puzzleDate), eq(revisions.revision, plans.revision)))
    .leftJoin(puzzles, sql`${puzzles.puzzleDate} = dates.puzzle_date`)
    .leftJoin(jobs, sql`${jobs.puzzleDate} = dates.puzzle_date`)
    .leftJoin(reviews, sql`${reviews.puzzleDate} = dates.puzzle_date`)
    .leftJoin(fallbacks, sql`${fallbacks.puzzleDate} = dates.puzzle_date`)
    .leftJoin(slots, sql`${slots.reservedFor} = dates.puzzle_date`)
    .leftJoin(readiness, sql`${readiness.puzzleDate} = dates.puzzle_date`)
    .orderBy(sql`dates.puzzle_date`).then((rows) => rows.map((row) => ({
      date: row.date,
      revision: row.revision ?? 0,
      menuName: row.puzzleMenu ?? row.jobMenu ?? row.selection?.menuName ?? null,
      menuNameEn: row.puzzleMenuEn ?? row.jobMenuEn ?? row.selection?.menuNameEn ?? null,
      failure: row.jobFailure ?? row.failure,
      puzzleStatus: row.puzzleStatus,
      jobStatus: row.jobStatus,
      jobPlanRevision: row.jobPlanRevision,
      readiness: row.check,
      held: row.held ?? false,
      quality: row.quality,
      fallback: row.fallbackReason ? {
        reason: row.fallbackReason, detectedAt: row.detectedAt, shortageAt: row.shortageAt,
        reservedAt: row.reservedAt, assignedAt: row.assignedAt, reserved: !!row.reservedFor,
        originalMenu: row.originalMenu, finalMenu: row.finalMenu,
        originalFailure: row.originalFailure, originalQuality: row.originalQuality,
      } : null,
    })));
}

async function readDay(tx: FoodleDatabase, date: string) {
  const [summary] = await menuSummaries(tx, [date], true);
  return { summary, stock: await getReserveStock(tx) };
}

export async function getPublicationDiagnostics(database: FoodleDatabase, date: string) {
  return database.transaction(async (tx) => {
    const { summary, stock } = await readDay(tx, date);
    const { puzzleStatus, jobStatus, held, menuName, failure, quality, fallback } = summary;
    return { date, puzzleStatus, jobStatus, held, menuName, failure, quality, fallback, stock };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function getDateMenuPlanning(database: FoodleDatabase, date: string) {
  return database.transaction(async (tx) => {
    const day = await readDay(tx, date);
    const history = await tx.select().from(revisions).where(eq(revisions.puzzleDate, date))
      .orderBy(desc(revisions.revision));
    return { ...day, history };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
