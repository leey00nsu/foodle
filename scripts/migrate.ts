import { migrate } from "drizzle-orm/node-postgres/migrator";

import { DRIZZLE_MIGRATIONS_DIRECTORY } from "@/server/db/config";
import { createDatabase } from "@/server/db/client";
import { loadLocalEnvironment } from "./load-env";

export async function migrateDatabase(connectionString?: string) {
  const { db, pool } = createDatabase(connectionString);
  try {
    await migrate(db, { migrationsFolder: DRIZZLE_MIGRATIONS_DIRECTORY });
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  loadLocalEnvironment();
  await migrateDatabase();
  console.log("Database migrations applied.");
}
