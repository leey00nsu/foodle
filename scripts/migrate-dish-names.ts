import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import { getDatabaseUrl } from "@/server/db/config";

import { applyDishNameChanges, dishNameReviewSchema, planDishNameBackfill } from "./dish-name-backfill";
import { loadLocalEnvironment } from "./load-env";
import { applyMigrations, assertDishNamesReady, databaseMigrations, lastMigration, recordMigrations, withMigrationTransaction } from "./migrate";

export async function migrateDishNames(
  connectionString: string, { apply = false, review = dishNameReviewSchema.parse({}) } = {},
) {
  const { migrations, legacy, nameColumns, canonicalNames } = databaseMigrations();
  return withMigrationTransaction(connectionString, !apply, async (client) => {
    const last = await lastMigration(client);
    const version = Number(last?.created_at ?? 0);
    if (version >= canonicalNames.folderMillis) {
      await assertDishNamesReady(client);
      return { state: "already_applied", ready: true, changes: 0, rows: [], issues: [], collisions: [] };
    }
    if (!apply && version < legacy.folderMillis) {
      const { rows: [schema] } = await client.query<{ empty: boolean }>(
        "select to_regclass('public.daily_puzzles') is null as empty",
      );
      if (version === 0 && schema.empty) {
        return { state: "empty", ready: true, changes: 0, rows: [], issues: [], collisions: [] };
      }
      throw new Error("DISH_NAMES_PRIOR_SCHEMA_REQUIRED");
    }
    const pendingLegacy = migrations.filter(({ folderMillis }) =>
      folderMillis > version && folderMillis <= legacy.folderMillis,
    );
    if (apply) {
      await applyMigrations(client, pendingLegacy);
      await client.query(`lock table daily_menu_plans, daily_menu_plan_revisions, daily_puzzles,
        daily_puzzle_authoring, daily_puzzle_reviews in share row exclusive mode`);
    }

    const { changes, report } = await planDishNameBackfill(client, review);
    if (!apply) return { state: "preflight", ...report };
    // A rejected review rolls back any legacy schema steps too.
    if (!report.ready) throw new DishNamesReviewRequired(report);
    const pendingColumns = version < nameColumns.folderMillis ? [nameColumns] : [];
    await applyMigrations(client, pendingColumns);
    await applyDishNameChanges(client, changes);
    await applyMigrations(client, [canonicalNames]);
    await recordMigrations(client, [...pendingLegacy, ...pendingColumns, canonicalNames]);
    return { state: "applied", ...report };
  });
}

export class DishNamesReviewRequired extends Error {
  constructor(readonly report: Awaited<ReturnType<typeof planDishNameBackfill>>["report"]) {
    super("DISH_NAMES_REVIEW_REQUIRED");
  }
}

async function run() {
  const { values } = parseArgs({ options: {
    "dry-run": { type: "boolean" }, apply: { type: "boolean" }, review: { type: "string" },
  } });
  if (Boolean(values["dry-run"]) === Boolean(values.apply)) {
    throw new Error("DISH_NAMES_MODE_REQUIRED");
  }
  let review = dishNameReviewSchema.parse({});
  if (values.review) {
    try {
      review = dishNameReviewSchema.parse(JSON.parse(await readFile(values.review, "utf8")));
    } catch {
      throw new Error("DISH_NAMES_INVALID_REVIEW_FILE");
    }
  }
  loadLocalEnvironment();
  return migrateDishNames(getDatabaseUrl(), { apply: values.apply, review });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = await run();
    console.log(JSON.stringify(report, null, 2));
    if (!report.ready) process.exitCode = 1;
  } catch (error) {
    if (error instanceof DishNamesReviewRequired) {
      console.log(JSON.stringify({ state: "review_required", ...error.report }, null, 2));
    } else {
      const message = error instanceof Error && /^DISH_NAMES_[A-Z_]+$/.test(error.message)
        ? error.message : "DISH_NAMES_MIGRATION_FAILED";
      console.error(message);
    }
    process.exitCode = 1;
  }
}
