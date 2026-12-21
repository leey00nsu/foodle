import { createDatabase } from "@/server/db/client";
import { deleteExpiredRequestRateLimits } from "@/server/rate-limit/store";
import {
  advancePuzzleAuthoring,
  autoPublishPuzzleAuthoring,
  inspectPuzzleAuthoringStatus,
  recordPuzzleReadiness,
} from "@/server/authoring/authoring-service";
import { fillMenuPlanningHorizon } from "@/server/authoring/menu-planning";
import { nextCombinationBatchDelay } from "@/server/authoring/daily-combination-images";
import { heldPuzzleDates, progressPuzzleImageRepair } from "@/server/authoring/puzzle-image-repair";
import { recoverFailedVisualReview, visualRecoveryDates } from "@/server/authoring/visual-review-recovery";
import { replenishPuzzleReserves } from "@/server/authoring/reserve-preparation";
import { reconcilePuzzleReserve } from "@/server/authoring/reserve-publication";
import { runDailyPuzzleWorker } from "@/server/authoring/daily-puzzle-worker";

import { loadLocalEnvironment } from "./load-env";

// Leave time for the longest OpenAI request and its fenced database write.
const shutdownTimeoutMs = 90_000;
const WORKER_DB_CONNECT_TIMEOUT_MS = 5_000;
const WORKER_DB_STATEMENT_TIMEOUT_MS = 4_000;
const WORKER_DB_QUERY_TIMEOUT_MS = 5_000;

function log(entry: { event: string }) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), ...entry }));
}

async function main() {
  loadLocalEnvironment();
  const { db, pool } = createDatabase(undefined, {
    allowExitOnIdle: true,
    connectionTimeoutMillis: WORKER_DB_CONNECT_TIMEOUT_MS,
    statement_timeout: WORKER_DB_STATEMENT_TIMEOUT_MS,
    query_timeout: WORKER_DB_QUERY_TIMEOUT_MS,
  });
  const shutdown = new AbortController();
  let shutdownTimer: NodeJS.Timeout | undefined;
  const stop = () => {
    if (shutdown.signal.aborted) return;
    shutdownTimer = setTimeout(() => {
      log({ event: "authoring_worker_shutdown_timeout" });
      process.exit(1);
    }, shutdownTimeoutMs);
    shutdown.abort();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  pool.on("error", () => log({ event: "authoring_worker_database_error" }));
  log({ event: "authoring_worker_started" });
  try {
    await runDailyPuzzleWorker({
      reconcileReserve: (date) => reconcilePuzzleReserve(db, date),
      replenish: (now, audit) => replenishPuzzleReserves(db, now, undefined, audit),
      cleanupRequestRateLimits: () => deleteExpiredRequestRateLimits(db),
      inspect: (date) => inspectPuzzleAuthoringStatus(db, date),
      advance: (date) => advancePuzzleAuthoring(db, date, undefined, undefined, true),
      refreshPlanning: (now) => fillMenuPlanningHorizon(db, now, { clock: () => new Date(), signal: shutdown.signal }),
      recordReadiness: (date, result, now) => recordPuzzleReadiness(db, date, result, now),
      recover: (date) => recoverFailedVisualReview(db, date),
      recoveryDates: (today) => visualRecoveryDates(db, today),
      heldDates: (today) => heldPuzzleDates(db, today),
      repair: (date) => progressPuzzleImageRepair(db, date),
      publish: (date) => autoPublishPuzzleAuthoring(db, date),
      nextBatchDelay: (dates) => nextCombinationBatchDelay(db, dates),
      log,
    }, shutdown.signal);
  } finally {
    try {
      await pool.end();
    } finally {
      clearTimeout(shutdownTimer);
      process.off("SIGTERM", stop);
      process.off("SIGINT", stop);
    }
  }
  log({ event: "authoring_worker_stopped" });
}

try {
  await main();
} catch {
  log({ event: "authoring_worker_error" });
  process.exitCode = 1;
}
