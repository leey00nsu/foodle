import { migrate } from "drizzle-orm/node-postgres/migrator";

import { createDatabase } from "@/server/db/client";
import { loadLocalEnvironment } from "./load-env";

export async function migrateDatabase(connectionString?: string) {
  const { db, pool } = createDatabase(connectionString);
  try {
    await migrate(db, { migrationsFolder: "drizzle" });
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  loadLocalEnvironment();
  await migrateDatabase();
  console.log("Database migrations applied.");
}
