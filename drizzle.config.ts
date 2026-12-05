import { defineConfig } from "drizzle-kit";

import { DRIZZLE_MIGRATIONS_DIRECTORY, getDatabaseUrl } from "./src/server/db/config";

export default defineConfig({
  schema: "./src/server/db/schema.ts",
  out: DRIZZLE_MIGRATIONS_DIRECTORY,
  dialect: "postgresql",
  dbCredentials: {
    url: getDatabaseUrl(),
  },
});
