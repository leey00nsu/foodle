const DEFAULT_DATABASE_URL = "postgresql://foodle:foodle@127.0.0.1:55432/foodle";

export const DRIZZLE_MIGRATIONS_DIRECTORY = "./drizzle";

export function getDatabaseUrl(): string {
  return process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
}
