import { and, desc, eq, sql } from "drizzle-orm";

import { MENU_PLANNING_DAYS } from "@/entities/puzzle/model/authoring-schedule";
import type { MenuDay } from "@/entities/puzzle/model/menu-calendar";
import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyMenuPlanRevisions as revisions, dailyMenuPlans as plans, dailyPuzzleAuthoring as jobs,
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
import { getPuzzleReview } from "./puzzle-review-state";
import { authoringDateSchema } from "./recipe-contract";
import { normalizedMenuName, sourceNames } from "./recipe-source-names";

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
    sourceNames(source).some((alias) => normalizedMenuName(alias) === name));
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

async function appendSelection(
  tx: FoodleDatabase, date: string, revision: number, source: DailyBlueprintSource, selectedBy: MenuSelectionMethod,
) {
  await tx.insert(plans).values({ puzzleDate: date, revision, failure: null }).onConflictDoUpdate({
    target: plans.puzzleDate,
    set: { revision, failure: null },
  });
  const [selection] = await tx.insert(revisions).values({
    puzzleDate: date, revision, source, menuId: source.id, menuName: source.menuName, selectedBy,
  }).returning();
  return selection;
}

export async function restorePlannedMenu(tx: FoodleDatabase, date: string, job: DailyPuzzleAuthoring, menu: string) {
  const current = await currentMenuPlan(tx, date);
  if (!current || current.revision === job.menuPlanRevision ||
      (current.selection?.selectedBy === "existing" && current.selection.menuName === menu)) return job.menuPlanRevision;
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
           coalesce(p.answer_recipe->>'title', j.recipe_source->>'menuName',
             j.recipe->'answerRecipe'->>'title', j.blueprint_recovery->'current'->>'menuId', r.menu_name) as "menuName",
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

function requestProposals(openai: MenuProposalClient, requests: readonly LlmMenuRequest[], signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(proposalTimeoutMs);
  return openai.proposeDailyMenus(getAuthoringOpenAIModel(), requests,
    signal ? AbortSignal.any([signal, timeout]) : timeout);
}

async function proposeAutomaticMenus(
  database: FoodleDatabase, assigned: ReturnType<typeof assignments>, openai: MenuProposalClient, signal?: AbortSignal,
) {
  const requests = await Promise.all(assigned.map(async (request) => ({
    ...request,
    excludedNames: (await reservationsForDate(database, request.date)).names,
  })));
  try {
    if (signal?.aborted) return new Map<string, LlmMenuSource>();
    return await requestProposals(openai, requests, signal);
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

  // Commit each successful batch as it returns. Every save checks the latest alias reservations.
  const counts = await Promise.all(batches.map(async (batch) => {
    const sources = await proposeAutomaticMenus(database, batch, openai, budget);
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
  const sources = await proposeAutomaticMenus(database, assignments([date], history), openai);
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
  const selection = plan?.selection;
  const sources = [selection?.source ?? (selection ? catalogMenu(selection.menuId ?? selection.menuName) : undefined),
    job?.recipeSource ?? (job?.blueprintRecovery?.current ? catalogMenu(job.blueprintRecovery.current.menuId) : undefined)];
  return [...sources.flatMap((source) => source ? sourceNames(source) : []),
    ...(selection ? [selection.menuName] : []), ...(job?.recipe ? [job.recipe.answerRecipe.title] : [])];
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
  if (menuName !== undefined && !normalizedMenuName(menuName)) throw new MenuPlanningError("invalid_request");
  const { plan, job } = await assertMenuEdit(database, date, revision, now, replaceStarted, reviewVersion);
  const reserved = await reservationsForDate(database, date);
  const currentNames = menuName === undefined ? dateMenuNames(plan, job) : [];
  if (menuName !== undefined && reserved.isUsed({ id: "", menuName, aliases: [] })) {
    throw new MenuPlanningError("duplicate_menu");
  }
  const excludedNames = [...new Set([...reserved.names, ...currentNames])];
  const request = menuName === undefined ? {
    ...assignments([date], (await planningHistory(database, now)).filter((row) => row.date !== date))[0],
    excludedNames,
  } : { date, menuName, excludedNames };
  const source = (await requestProposals(openai, [request])).get(date);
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

async function menuSummaries(database: FoodleDatabase, dates: string[]): Promise<MenuDay[]> {
  if (!dates.length) return [];
  return database.select({
    date: sql<string>`dates.puzzle_date::text`,
    revision: plans.revision,
    selection: { menuName: revisions.menuName, menuId: revisions.menuId, selectedBy: revisions.selectedBy },
    failure: plans.failure,
    puzzleStatus: puzzles.status,
    puzzleMenu: sql<string | null>`${puzzles.answerRecipe}->>'title'`,
    jobStatus: jobs.status,
    jobPlanRevision: jobs.menuPlanRevision,
    jobFailure: jobs.failure,
    jobMenu: sql<string | null>`coalesce(${jobs.recipeSource}->>'menuName', ${jobs.recipe}->'answerRecipe'->>'title')`,
    jobMenuId: sql<string | null>`${jobs.blueprintRecovery}->'current'->>'menuId'`,
    check: readiness,
    held: reviews.held,
  }).from(sql`unnest(array[${sql.join(dates.map((date) => sql`${date}::date`), sql`, `)}]) as dates(puzzle_date)`)
    .leftJoin(plans, sql`${plans.puzzleDate} = dates.puzzle_date`)
    .leftJoin(revisions, and(eq(revisions.puzzleDate, plans.puzzleDate), eq(revisions.revision, plans.revision)))
    .leftJoin(puzzles, sql`${puzzles.puzzleDate} = dates.puzzle_date`)
    .leftJoin(jobs, sql`${jobs.puzzleDate} = dates.puzzle_date`)
    .leftJoin(reviews, sql`${reviews.puzzleDate} = dates.puzzle_date`)
    .leftJoin(readiness, sql`${readiness.puzzleDate} = dates.puzzle_date`)
    .orderBy(sql`dates.puzzle_date`).then((rows) => rows.map((row) => ({
      date: row.date,
      revision: row.revision ?? 0,
      menuName: row.puzzleMenu ?? row.jobMenu ??
        (row.jobMenuId ? catalogMenu(row.jobMenuId)?.menuName : null) ??
        (row.selection?.selectedBy === "existing" && row.selection.menuName === row.selection.menuId
          ? catalogMenu(row.selection.menuName)?.menuName : null) ?? row.selection?.menuName ?? null,
      failure: row.jobFailure ?? row.failure,
      puzzleStatus: row.puzzleStatus,
      jobStatus: row.jobStatus,
      jobPlanRevision: row.jobPlanRevision,
      readiness: row.check,
      held: row.held ?? false,
    })));
}

export async function getDateMenuPlanning(database: FoodleDatabase, date: string) {
  return database.transaction(async (tx) => {
    const [summary] = await menuSummaries(tx, [date]);
    const history = await tx.select().from(revisions).where(eq(revisions.puzzleDate, date))
      .orderBy(desc(revisions.revision));
    return { summary, history };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
