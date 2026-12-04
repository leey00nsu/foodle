import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";

import * as schema from "./schema";

export const DEFAULT_DATABASE_URL =
  "postgresql://foodle:foodle@127.0.0.1:55432/foodle";

export type FoodleDatabase = NodePgDatabase<typeof schema>;

export function getDatabaseUrl(): string {
  return process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
}

export function createDatabase(
  connectionString = getDatabaseUrl(),
  poolOptions?: Omit<PoolConfig, "connectionString">,
) {
  const pool = new Pool({ connectionString, ...poolOptions });
  return {
    pool,
    db: drizzle(pool, { schema }),
  };
}

const globalDatabase = globalThis as unknown as {
  foodlePool?: Pool;
};

const pool = globalDatabase.foodlePool ?? new Pool({
  connectionString: getDatabaseUrl(),
  connectionTimeoutMillis: 5_000,
});

if (!globalDatabase.foodlePool) {
  pool.on("error", () => console.error("web_database_connection_error"));
}

if (process.env.NODE_ENV !== "production") {
  globalDatabase.foodlePool = pool;
}

export const db = drizzle(pool, { schema });
