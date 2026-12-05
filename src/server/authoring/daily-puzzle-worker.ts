import { AUTHORING_WORKER_POLL_INTERVAL_MS, KST_AUTHORING_START_HOUR, KST_READINESS_CHECK_HOUR } from "@/entities/puzzle/model/authoring-schedule";
import { HOUR_MS, startOfKstDay, toKstDate } from "@/shared/lib/kst-date";

import {
  AuthoringInputError,
  type advancePuzzleAuthoring,
  type autoPublishPuzzleAuthoring,
  type inspectPuzzleAuthoringStatus,
  type recordPuzzleReadiness,
} from "./authoring-service";
import { defaultAuthoringDate } from "./recipe-contract";

const RATE_LIMIT_CLEANUP_INTERVAL_MS = HOUR_MS;

type Readiness = Awaited<ReturnType<typeof inspectPuzzleAuthoringStatus>>;
type ProgressOperation = "inspect" | "advance" | "publish" | "repair";
type WorkerLog =
  | { event: "authoring_readiness"; date: string; status: Readiness["status"]; ready: boolean; reason?: string }
  | { event: "menu_planning_refresh_failed"; date: string }
  | { event: "request_rate_limit_cleanup_failed" }
  | { event: "authoring_readiness_check_failed" | "authoring_failed"; date: string; reason: string }
  | { event: "authoring_progress_error"; date: string; operation: ProgressOperation; reason: string };

type WorkerDependencies = {
  inspect: (date: string) => ReturnType<typeof inspectPuzzleAuthoringStatus>;
  advance: (date: string, now: Date) => ReturnType<typeof advancePuzzleAuthoring>;
  publish: (date: string, now: Date) => ReturnType<typeof autoPublishPuzzleAuthoring>;
  log: (entry: WorkerLog) => void;
  heldDates?: (today: string) => Promise<string[]>;
  repair?: (date: string) => Promise<void>;
  nextBatchDelay?: (dates: string[]) => Promise<number>;
  refreshPlanning?: (now: Date) => Promise<unknown>;
  recordReadiness?: (date: string, result: Readiness, now: Date) => ReturnType<typeof recordPuzzleReadiness>;
  cleanupRequestRateLimits?: () => Promise<void>;
  now?: () => Date;
};

function waitForNextTick(signal: AbortSignal, delay: number) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, delay);
    signal.addEventListener("abort", finish, { once: true });

    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
  });
}

export async function runDailyPuzzleWorker(
  { inspect, advance, publish, log, nextBatchDelay, heldDates, repair, refreshPlanning, recordReadiness,
    cleanupRequestRateLimits, now = () => new Date() }: WorkerDependencies,
  signal: AbortSignal,
) {
  const checkedDates = new Set<string>();
  const reportedFailures = new Map<string, string>();
  let refreshedDay: string | undefined;
  let nextCleanupAt = -Infinity;

  async function processDate(date: string, allowNew: boolean, checkReadiness: boolean) {
    let operation: ProgressOperation = "inspect";
    try {
      let result = await inspect(date);
      const held = result.held;
      if (checkReadiness) {
        const expired = result.status === "pending" && "expired" in result;
        const status = expired ? "failed" : result.status;
        const ready = status === "published";
        const reason = expired ? "deadline" : result.status === "failed" ? result.reason : held ? "review_held" : status;
        try {
          if (!recordReadiness || await recordReadiness(date, result, now())) {
            log({ event: "authoring_readiness", date, status, ready, ...(ready ? {} : { reason }) });
          }
          checkedDates.add(date);
        } catch {
          log({ event: "authoring_readiness_check_failed", date, reason: "unexpected_error" });
        }
      }

      const advanceAt = now();
      const currentDate = toKstDate(advanceAt);
      if (signal.aborted || date < currentDate) return;
      if (held && repair) {
        operation = "repair";
        await repair(date);
      }
      if (result.status !== "failed") reportedFailures.delete(date);
      if (result.status === "pending" || (result.status === "missing" && allowNew && date > currentDate)) {
        operation = "advance";
        result = await advance(date, advanceAt);
      }
      if (result.status === "failed" && reportedFailures.get(date) !== result.reason) {
        log({ event: "authoring_failed", date, reason: result.reason });
        reportedFailures.set(date, result.reason);
      }
      const publishAt = now();
      if (!held && result.status === "draft" && !signal.aborted && date >= toKstDate(publishAt)) {
        operation = "publish";
        await publish(date, publishAt);
      }
    } catch (error) {
      const reason = error instanceof AuthoringInputError ? error.code : "unexpected_error";
      if (operation === "inspect" && checkReadiness) {
        log({ event: "authoring_readiness_check_failed", date, reason });
      } else {
        log({ event: "authoring_progress_error", date, operation, reason });
      }
    }
  }

  while (!signal.aborted) {
    if (cleanupRequestRateLimits && now().getTime() >= nextCleanupAt) {
      nextCleanupAt = now().getTime() + RATE_LIMIT_CLEANUP_INTERVAL_MS;
      try {
        await cleanupRequestRateLimits();
      } catch {
        log({ event: "request_rate_limit_cleanup_failed" });
      }
      if (signal.aborted) break;
    }
    const tickAt = now();
    const sinceMidnight = tickAt.getTime() - startOfKstDay(tickAt);
    const today = toKstDate(tickAt);
    const dates = [today];
    await processDate(today, false, false);
    if (!signal.aborted && sinceMidnight >= KST_AUTHORING_START_HOUR * HOUR_MS) {
      const tomorrow = defaultAuthoringDate(tickAt);
      dates.push(tomorrow);
      await processDate(tomorrow, true, sinceMidnight >= KST_READINESS_CHECK_HOUR * HOUR_MS && !checkedDates.has(tomorrow));
    }
    if (!signal.aborted && heldDates) {
      try {
        for (const date of await heldDates(today)) {
          if (signal.aborted) break;
          if (!dates.includes(date)) {
            dates.push(date);
            await processDate(date, false, false);
          }
        }
      } catch {
        log({ event: "authoring_progress_error", date: today, operation: "repair", reason: "unexpected_error" });
      }
    }
    if (!signal.aborted && refreshPlanning) {
      const planningAt = now();
      const planningDay = toKstDate(planningAt);
      if (refreshedDay !== planningDay) {
        try {
          await refreshPlanning(planningAt);
          refreshedDay = planningDay;
        } catch {
          log({ event: "menu_planning_refresh_failed", date: planningDay });
        }
      }
    }
    if (signal.aborted) break;
    const delay = nextBatchDelay
      ? await nextBatchDelay(dates).catch(() => {
        log({ event: "authoring_progress_error", date: today, operation: "inspect", reason: "unexpected_error" });
        return AUTHORING_WORKER_POLL_INTERVAL_MS;
      })
      : AUTHORING_WORKER_POLL_INTERVAL_MS;
    await waitForNextTick(signal, delay);
  }
}
