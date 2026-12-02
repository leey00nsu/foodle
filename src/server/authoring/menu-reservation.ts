import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import type { FoodleDatabase } from "@/server/db/client";
import { dailyPuzzleAuthoring as jobs, dailyPuzzles, type DailyPuzzleAuthoring } from "@/server/db/schema";

import type { BlueprintRecipeSource } from "./blueprint-recipe-sources";
import { normalizedMenuName, sourceNames } from "./recipe-source-names";
import { groundedRecipeSources, type GroundedRecipeSource } from "./recipe-sources";
import { hasStaticRecipeIngredients } from "./static-ingredient-catalog";
import { staticRecipeSources } from "./static-recipe-sources";

export async function lockMenuReservations(tx: FoodleDatabase) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('foodle'), hashtext('daily-menu-reservations'))`);
}

function inReservationWindow(column: AnyPgColumn, date: string) {
  // Keep the date index usable, then compare against the later date's clamped prior month.
  return sql`${column} between ${date}::date - 31 and ${date}::date + 31
    and least(${column}, ${date}::date) >= greatest(${column}, ${date}::date) - interval '1 month'`;
}

type MenuSource = Pick<GroundedRecipeSource, "id" | "menuName" | "aliases">;

export async function findAvailableRecipeSources<T extends MenuSource>(
  tx: FoodleDatabase, job: DailyPuzzleAuthoring, sources: readonly T[],
): Promise<T[]> {
  const date = job.puzzleDate;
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
    where ${inReservationWindow(dailyPuzzles.puzzleDate, date)}
    union all
    select null, ${jobs.recipe}->'answerRecipe'->>'title', ${jobs.recipeSource}
    from ${jobs}
    where ${inReservationWindow(jobs.puzzleDate, date)} and ${jobs.status} in ('pending', 'failed')
  `);

  const usedIds = new Set<string>();
  const usedNames = new Set<string>();
  const addName = (name: string | null) => {
    if (name) usedNames.add(normalizedMenuName(name));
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

  return sources.filter((source) => !usedIds.has(source.id) &&
    !sourceNames(source).some((name) => usedNames.has(normalizedMenuName(name))));
}

export async function findAvailableBlueprintSources(
  tx: FoodleDatabase, job: DailyPuzzleAuthoring, sources: readonly BlueprintRecipeSource[],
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
