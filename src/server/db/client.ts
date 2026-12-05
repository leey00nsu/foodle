import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";

import { getDatabaseUrl } from "./config";
import * as schema from "./schema";

const WEB_DATABASE_CONNECT_TIMEOUT_MS = 5_000;

export type FoodleDatabase = NodePgDatabase<typeof schema>;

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
  connectionTimeoutMillis: WEB_DATABASE_CONNECT_TIMEOUT_MS,
});

if (!globalDatabase.foodlePool) {
  pool.on("error", () => console.error("web_database_connection_error"));
}

if (process.env.NODE_ENV !== "production") {
  globalDatabase.foodlePool = pool;
}

export const db = drizzle(pool, { schema });
