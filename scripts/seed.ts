import { createDatabase } from "@/server/db/client";
import { toKstDate } from "@/shared/lib/kst-date";
import { loadLocalEnvironment } from "./load-env";
import { seedDailyPuzzle } from "./seed-data";

loadLocalEnvironment();

const puzzleDate = process.env.FOODLE_SEED_DATE ?? toKstDate(new Date());
const { db, pool } = createDatabase();

try {
  const result = await seedDailyPuzzle(db, puzzleDate);
  console.log(
    result.inserted
      ? `Fixture puzzle created for ${puzzleDate}.`
      : `Fixture puzzle already exists for ${puzzleDate}; preserved existing row.`,
  );
} finally {
  await pool.end();
}
