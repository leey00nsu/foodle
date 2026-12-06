import { pathToFileURL } from "node:url";

import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";
import { Client } from "pg";

import { DRIZZLE_MIGRATIONS_DIRECTORY, getDatabaseUrl } from "@/server/db/config";
import { loadLocalEnvironment } from "./load-env";

const ledger = "drizzle.__drizzle_migrations";
const nameColumnsIndex = 28;
const canonicalNamesIndex = 29;

export function databaseMigrations() {
  const migrations = readMigrationFiles({ migrationsFolder: DRIZZLE_MIGRATIONS_DIRECTORY });
  return {
    migrations,
    legacy: migrations[nameColumnsIndex - 1],
    nameColumns: migrations[nameColumnsIndex],
    canonicalNames: migrations[canonicalNamesIndex],
  };
}

export async function lastMigration(client: Client) {
  const { rows: [table] } = await client.query<{ present: boolean }>(
    "select to_regclass($1) is not null as present", [ledger],
  );
  if (!table.present) return null;
  const { rows: [row] } = await client.query<{ created_at: string; hash: string }>(
    `select created_at, hash from ${ledger} order by created_at desc limit 1`,
  );
  return row ?? null;
}

export async function withMigrationTransaction<T>(
  connectionString: string, readOnly: boolean, run: (client: Client) => Promise<T>,
) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(readOnly ? "begin isolation level repeatable read read only" : "begin isolation level read committed");
    if (!readOnly) {
      await client.query("select pg_advisory_xact_lock(hashtext('foodle:drizzle-migrations'))");
    }
    const result = await run(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

export async function applyMigrations(client: Client, migrations: MigrationMeta[]) {
  for (const migration of migrations) {
    for (const statement of migration.sql) await client.query(statement);
  }
}

export async function recordMigrations(client: Client, migrations: MigrationMeta[]) {
  if (!migrations.length) return;
  await client.query("create schema if not exists drizzle");
  await client.query(`create table if not exists ${ledger} (
    id serial primary key, hash text not null, created_at bigint
  )`);
  for (const migration of migrations) {
    await client.query(`insert into ${ledger} (hash, created_at) values ($1, $2)`, [
      migration.hash, migration.folderMillis,
    ]);
  }
}

export async function assertDishNamesReady(client: Client) {
  const { rows: [row] } = await client.query<{ ready: boolean }>(
    "select foodle_dish_names_ready() as ready",
  );
  if (!row.ready) throw new Error("DISH_NAMES_BACKFILL_REQUIRED");
}

export async function migrateDatabase(connectionString = getDatabaseUrl()) {
  const { migrations, canonicalNames } = databaseMigrations();
  await withMigrationTransaction(connectionString, false, async (client) => {
    const last = await lastMigration(client);
    const pending = migrations.filter(({ folderMillis }) => folderMillis > Number(last?.created_at ?? 0));
    // The canonical-name migration verifies the backfill before installing its constraints.
    await applyMigrations(client, pending);
    if (!pending.includes(canonicalNames)) await assertDishNamesReady(client);
    await recordMigrations(client, pending);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadLocalEnvironment();
  try {
    await migrateDatabase();
    console.log("Database migrations applied.");
  } catch (error) {
    console.error(error instanceof Error && error.message === "DISH_NAMES_BACKFILL_REQUIRED"
      ? "DISH_NAMES_BACKFILL_REQUIRED. Run pnpm db:dish-names --dry-run and review the report."
      : "DATABASE_MIGRATION_FAILED");
    process.exitCode = 1;
  }
}
