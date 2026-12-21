import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { lockMenuPlanningDate } from "@/server/authoring/menu-planning";
import { authoringDateSchema, defaultAuthoringDate } from "@/server/authoring/recipe-contract";
import { releasePuzzleReserve } from "@/server/authoring/reserve-inventory";
import { MAX_ATTEMPTS } from "@/entities/puzzle/model/game-rules";
import { createDatabase, type FoodleDatabase } from "@/server/db/client";
import {
  advancePuzzleAuthoring,
  AuthoringInputError,
  inspectPuzzleAuthoring,
  publishPuzzleAuthoring,
  rejectPuzzleAuthoring,
  retryPuzzleAuthoring,
} from "@/server/authoring/authoring-service";
import { loadLocalEnvironment } from "./load-env";

const MAX_COMMAND_POSITIONALS = 2;

const usage = [
  "pnpm puzzle:daily advance [YYYY-MM-DD]",
  "pnpm puzzle:daily retry YYYY-MM-DD",
  "pnpm puzzle:daily hints YYYY-MM-DD",
  "pnpm puzzle:daily answer YYYY-MM-DD",
  'pnpm puzzle:daily reject YYYY-MM-DD --reason "후보가 시각적으로 구분되지 않음"',
  'pnpm puzzle:daily publish YYYY-MM-DD --blind --reviewer "이름" --attempts 1 --evidence "검수 기록"',
].join("\n");

export async function runDailyPuzzleCommand(database: FoodleDatabase, args: string[], now?: Date) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      blind: { type: "boolean" },
      reviewer: { type: "string" },
      attempts: { type: "string" },
      evidence: { type: "string" },
      reason: { type: "string" },
    },
  });

  const [command, date] = positionals;
  const optionNames = command === "publish" ? ["blind", "reviewer", "attempts", "evidence"]
    : command === "reject" ? ["reason"] : [];
  if (positionals.length > MAX_COMMAND_POSITIONALS || Object.keys(values).some((name) => !optionNames.includes(name))) {
    throw new Error(usage);
  }
  // With the worker stopped, release any prior automatic assignment before blind review.
  const target = date ?? defaultAuthoringDate(now ?? new Date());
  if ((command === "advance" || (command === "retry" && date)) && authoringDateSchema.safeParse(target).success) {
    await database.transaction(async (tx) => {
      await lockMenuPlanningDate(tx, target);
      await releasePuzzleReserve(tx, target);
    });
  }
  if (command === "advance") return advancePuzzleAuthoring(database, target, now);
  if (!date) throw new Error(usage);

  switch (command) {
    case "retry":
      return retryPuzzleAuthoring(database, date, { now });
    case "reject":
      return rejectPuzzleAuthoring(database, date, values.reason, now);
    case "hints":
    case "answer":
      return inspectPuzzleAuthoring(database, date, command === "answer");
    case "publish": {
      const attempts = Number(values.attempts);
      const validAttempts = Number.isInteger(attempts) && attempts >= 1 && attempts <= MAX_ATTEMPTS &&
        String(attempts) === values.attempts;
      return publishPuzzleAuthoring(database, date, {
        blind: values.blind,
        reviewer: values.reviewer,
        attempts: validAttempts ? attempts : undefined,
        evidence: values.evidence,
      }, now);
    }
    default:
      throw new Error(usage);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length === 2 || process.argv[2] === "--help") {
    console.log(usage);
  } else {
    loadLocalEnvironment();
    const { db, pool } = createDatabase();
    try {
      const result = await runDailyPuzzleCommand(db, process.argv.slice(2));
      console.log(JSON.stringify(result, null, 2));
      if ("status" in result && result.status === "failed") process.exitCode = 1;
    } catch (error) {
      const code = error instanceof AuthoringInputError ? error.code : "daily_puzzle_command_failed";
      console.error(code);
      process.exitCode = 1;
    } finally {
      await pool.end();
    }
  }
}
