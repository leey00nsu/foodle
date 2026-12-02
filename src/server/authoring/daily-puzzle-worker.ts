import { startOfKstDay, toKstDate } from "@/shared/lib/kst-date";

import {
  AuthoringInputError,
  type advancePuzzleAuthoring,
  type autoPublishPuzzleAuthoring,
  type inspectPuzzleAuthoringStatus,
} from "./authoring-service";
import { defaultAuthoringDate } from "./recipe-contract";

const hourMs = 60 * 60_000;
const pollMs = 5_000;

type Readiness = Awaited<ReturnType<typeof inspectPuzzleAuthoringStatus>>;
type ProgressOperation = "inspect" | "advance" | "publish";
type WorkerLog =
  | { event: "authoring_readiness"; date: string; status: Readiness["status"]; ready: boolean; reason?: string }
  | { event: "authoring_readiness_check_failed" | "authoring_failed"; date: string; reason: string }
  | { event: "authoring_progress_error"; date: string; operation: ProgressOperation; reason: string };

type WorkerDependencies = {
  inspect: (date: string) => ReturnType<typeof inspectPuzzleAuthoringStatus>;
  advance: (date: string, now: Date) => ReturnType<typeof advancePuzzleAuthoring>;
  publish: (date: string, now: Date) => ReturnType<typeof autoPublishPuzzleAuthoring>;
  log: (entry: WorkerLog) => void;
  nextBatchDelay?: (dates: string[]) => Promise<number>;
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
  { inspect, advance, publish, log, nextBatchDelay, now = () => new Date() }: WorkerDependencies,
  signal: AbortSignal,
) {
  const checkedDates = new Set<string>();
  const reportedFailures = new Map<string, string>();

  async function processDate(date: string, allowNew: boolean, checkReadiness: boolean) {
    let operation: ProgressOperation = "inspect";
    try {
      let result = await inspect(date);
      if (checkReadiness) {
        const expired = result.status === "pending" && "expired" in result;
        const status = expired ? "failed" : result.status;
        const ready = status === "published";
        const reason = expired ? "deadline" : result.status === "failed" ? result.reason : status;
        log({ event: "authoring_readiness", date, status, ready, ...(ready ? {} : { reason }) });
        checkedDates.add(date);
      }

      const advanceAt = now();
      const currentDate = toKstDate(advanceAt);
      if (signal.aborted || date < currentDate) return;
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
      if (result.status === "draft" && !signal.aborted && date >= toKstDate(publishAt)) {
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
    const tickAt = now();
    const sinceMidnight = tickAt.getTime() - startOfKstDay(tickAt);
    const today = toKstDate(tickAt);
    const dates = [today];
    await processDate(today, false, false);
    if (!signal.aborted && sinceMidnight >= 10 * hourMs) {
      const tomorrow = defaultAuthoringDate(tickAt);
      dates.push(tomorrow);
      await processDate(tomorrow, true, sinceMidnight >= 22 * hourMs && !checkedDates.has(tomorrow));
    }
    if (signal.aborted) break;
    const delay = nextBatchDelay
      ? await nextBatchDelay(dates).catch(() => {
        log({ event: "authoring_progress_error", date: today, operation: "inspect", reason: "unexpected_error" });
        return pollMs;
      })
      : pollMs;
    await waitForNextTick(signal, delay);
  }
}
