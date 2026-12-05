import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import type { FoodleDatabase } from "@/server/db/client";
import { dailyMenuPlanRevisions as revisions, dailyMenuPlans as plans,
  dailyPuzzleAuthoring as jobs, dailyPuzzleReviews as reviews, dailyPuzzles, type DailyPuzzleAuthoring } from "@/server/db/schema";

import { blueprintRecipeSources, type DailyBlueprintSource } from "./blueprint-recipe-sources";
import { normalizedMenuName, sourceNames } from "./recipe-source-names";
import { groundedRecipeSources, type GroundedRecipeSource } from "./recipe-sources";
import { hasStaticRecipeIngredients } from "./static-ingredient-catalog";
import { staticRecipeSources } from "./static-recipe-sources";

const MENU_RESERVATION_LOCK_NAMESPACE = "foodle";
const MENU_RESERVATION_LOCK = "daily-menu-reservations";

export async function lockMenuReservations(tx: FoodleDatabase) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${MENU_RESERVATION_LOCK_NAMESPACE}), hashtext(${MENU_RESERVATION_LOCK}))`);
}

const CALENDAR_MONTH_MAX_DAYS = 31;
const MENU_RESERVATION_WINDOW_DAYS = 30;

function inReservationWindow(column: AnyPgColumn, date: string) {
  // Keep the date index usable, then compare against the later date's clamped prior month.
  return sql`${column} between ${date}::date - ${CALENDAR_MONTH_MAX_DAYS}::integer
    and ${date}::date + ${CALENDAR_MONTH_MAX_DAYS}::integer
    and least(${column}, ${date}::date) >= greatest(${column}, ${date}::date) - interval '1 month'`;
}

function inPlanningWindow(column: AnyPgColumn, date: string) {
  return sql`${column} between ${date}::date - ${MENU_RESERVATION_WINDOW_DAYS}::integer
    and ${date}::date + ${MENU_RESERVATION_WINDOW_DAYS}::integer`;
}

type MenuSource = Pick<GroundedRecipeSource, "id" | "menuName" | "aliases">;

export async function readMenuReservations(
  tx: FoodleDatabase, job: Pick<DailyPuzzleAuthoring, "puzzleDate" | "rejectedDrafts">,
  planning = false,
) {
  const date = job.puzzleDate;
  const window = (column: AnyPgColumn) => sql`${column} <> ${date}::date and
    (${inReservationWindow(column, date)}
      or (${planning} and ${inPlanningWindow(column, date)}))`;
  // Read committed puzzles and active reservations in the same statement snapshot.
  const { rows } = await tx.execute<{
    menuName: string | null;
    answerTitle: string | null;
    source: MenuSource | null;
  }>(sql`
    select ${dailyPuzzles.internalMenuName} as "menuName",
           ${dailyPuzzles.answerRecipe}->>'title' as "answerTitle", ${jobs.recipeSource} as source
    from ${dailyPuzzles}
    left join ${jobs} on ${jobs.puzzleDate} = ${dailyPuzzles.puzzleDate}
      and ${jobs.puzzleId} = ${dailyPuzzles.id} and ${jobs.status} in ('draft', 'published')
    where ${window(dailyPuzzles.puzzleDate)}
    union all
    select case when ${planning} then ${jobs.blueprintRecovery}->'current'->>'menuId' end,
           ${jobs.recipe}->'answerRecipe'->>'title', ${jobs.recipeSource}
    from ${jobs}
    where ${window(jobs.puzzleDate)} and ${jobs.status} in ('pending', 'failed')
    union all
    select ${reviews.backup}->'puzzle'->>'internalMenuName', null, ${reviews.backup}->'job'->'recipeSource'
    from ${reviews}
    where ${window(reviews.puzzleDate)} and ${reviews.backup} is not null
    union all
    select ${revisions.menuId}, ${revisions.menuName}, ${revisions.source}
    from ${plans} join ${revisions} on ${plans.puzzleDate} = ${revisions.puzzleDate}
      and ${plans.revision} = ${revisions.revision}
    where ${plans.puzzleDate} <> ${date}::date and
      (${inReservationWindow(plans.puzzleDate, date)}
        or ${inPlanningWindow(plans.puzzleDate, date)})
  `);

  const usedIds = new Set<string>();
  const usedNames = new Map<string, string>();
  const addName = (name: string | null) => {
    if (name) usedNames.set(normalizedMenuName(name), name);
  };
  const addReservation = (source: MenuSource | null | undefined, title: string | null) => {
    addName(title);
    if (source) {
      usedIds.add(source.id);
      sourceNames(source).forEach(addName);
    }
  };

  for (const row of rows) {
    addName(row.menuName);
    if (row.menuName) usedIds.add(row.menuName);
    addReservation(row.source, row.answerTitle);
  }
  for (const rejection of job.rejectedDrafts) {
    addReservation(rejection.recipeSource, rejection.recipe.answerRecipe.title);
  }

  const isUsed = (source: MenuSource) => usedIds.has(source.id) ||
    sourceNames(source).some((name) => usedNames.has(normalizedMenuName(name)));
  if (planning) {
    for (const source of blueprintRecipeSources) {
      if (isUsed(source)) addReservation(source, null);
    }
  }
  return { isUsed, names: [...usedNames.values()] };
}

async function findAvailableRecipeSources<T extends MenuSource>(
  tx: FoodleDatabase, job: Pick<DailyPuzzleAuthoring, "puzzleDate" | "rejectedDrafts">, sources: readonly T[],
  planning = false,
): Promise<T[]> {
  const { isUsed } = await readMenuReservations(tx, job, planning);
  return sources.filter((source) => !isUsed(source));
}

export async function findAvailableBlueprintSources(
  tx: FoodleDatabase, job: DailyPuzzleAuthoring, sources: readonly DailyBlueprintSource[],
) {
  const excluded = new Set(job.blueprintRecovery?.excludedMenuIds);
  return findAvailableRecipeSources(tx, job, sources.filter(({ id }) => !excluded.has(id)));
}

export async function findAvailableRecipeSource(tx: FoodleDatabase, job: DailyPuzzleAuthoring) {
  const sources = job.ingredientCatalogVersion === null
    ? groundedRecipeSources
    : staticRecipeSources.filter(hasStaticRecipeIngredients);
  return (await findAvailableRecipeSources(tx, job, sources))[0];
}
