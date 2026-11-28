import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { migrate } from "drizzle-orm/node-postgres/migrator";

import type { FoodleDatabase } from "@/server/db/client";

export async function applyLegacyMigrations(db: FoodleDatabase, count: number) {
  const directory = await mkdtemp(join(tmpdir(), "foodle-legacy-"));
  try {
    const journal: { entries: Array<{ tag: string }> } = JSON.parse(
      await readFile("drizzle/meta/_journal.json", "utf8"),
    );
    await mkdir(join(directory, "meta"));
    const entries = journal.entries.slice(0, count);
    await writeFile(join(directory, "meta", "_journal.json"), JSON.stringify({ ...journal, entries }));
    await Promise.all(entries.map(({ tag }) => cp(`drizzle/${tag}.sql`, join(directory, `${tag}.sql`))));
    await migrate(db, { migrationsFolder: directory });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
