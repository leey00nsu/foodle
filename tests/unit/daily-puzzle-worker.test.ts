import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runDailyPuzzleWorker } from "@/server/authoring/daily-puzzle-worker";

const prepDate = "2032-06-10";
const targetDate = "2032-06-11";
const puzzleId = "published-puzzle";

type Dependencies = Parameters<typeof runDailyPuzzleWorker>[0];
const workers: { shutdown: AbortController; done: Promise<void> }[] = [];

function startWorker(at: string, overrides: Partial<Dependencies> = {}) {
  vi.setSystemTime(new Date(at));
  const shutdown = new AbortController();
  const inspect = vi.fn<Dependencies["inspect"]>(async (date) => ({ date, status: "missing" }));
  const advance = vi.fn<Dependencies["advance"]>(async (date) => ({ date, status: "pending" }));
  const publish = vi.fn<Dependencies["publish"]>(async (date) => ({ date, status: "published", puzzleId }));
  const log = vi.fn<Dependencies["log"]>();
  const done = runDailyPuzzleWorker({ inspect, advance, publish, log, ...overrides }, shutdown.signal);
  workers.push({ shutdown, done });
  return { inspect, advance, publish, log, shutdown, done };
}

beforeEach(() => vi.useFakeTimers());

afterEach(async () => {
  for (const worker of workers.splice(0)) {
    worker.shutdown.abort();
    await worker.done;
  }
  vi.useRealTimers();
});

describe("daily puzzle worker", () => {
  it.each([
    ["2032-06-10T00:59:59Z", [prepDate], false, false],
    ["2032-06-10T01:00:00Z", [prepDate, targetDate], true, false],
    ["2032-06-10T12:59:59Z", [prepDate, targetDate], true, false],
    ["2032-06-10T13:00:00Z", [prepDate, targetDate], true, true],
    ["2032-06-10T14:59:59Z", [prepDate, targetDate], true, true],
    ["2032-06-10T15:00:00Z", [targetDate], false, false],
  ])("catches up at %s within its KST date window", async (at, dates, advances, checks) => {
    const worker = startWorker(at);
    await vi.advanceTimersByTimeAsync(0);

    expect(worker.inspect.mock.calls).toEqual(dates.map((date) => [date]));
    expect(worker.advance.mock.calls).toEqual(advances ? [[targetDate, new Date(at)]] : []);
    expect(worker.log.mock.calls).toEqual(checks ? [[{
      event: "authoring_readiness", date: targetDate, status: "missing", ready: false, reason: "missing",
    }]] : []);
    expect(worker.publish).not.toHaveBeenCalled();
  });

  it("resumes a pending date after midnight and publishes as soon as advance seals the draft", async () => {
    const at = "2032-06-10T15:00:00Z";
    const inspect = vi.fn<Dependencies["inspect"]>(async (date) => ({ date, status: "pending" }));
    const advance = vi.fn<Dependencies["advance"]>(async (date) => ({ date, status: "draft", puzzleId }));
    const worker = startWorker(at, { inspect, advance });
    await vi.advanceTimersByTimeAsync(0);

    expect(inspect.mock.calls).toEqual([[targetDate]]);
    expect(advance.mock.calls).toEqual([[targetDate, new Date(at)]]);
    expect(worker.publish.mock.calls).toEqual([[targetDate, new Date(at)]]);
    expect(worker.log).not.toHaveBeenCalled();
  });

  it("checks a held draft at 22:00 and continues its repair after KST midnight without auto-publishing", async () => {
    const inspect: Dependencies["inspect"] = async (date) => date === targetDate
      ? { date, status: "draft", puzzleId, held: true }
      : { date, status: "published", puzzleId };
    const recordReadiness = vi.fn<NonNullable<Dependencies["recordReadiness"]>>(async () => true);
    const repair = vi.fn<NonNullable<Dependencies["repair"]>>(async () => {});
    const before = startWorker("2032-06-10T13:00:00Z", { inspect, repair, recordReadiness });
    await vi.advanceTimersByTimeAsync(0);
    expect(recordReadiness).toHaveBeenCalledWith(targetDate,
      { date: targetDate, status: "draft", puzzleId, held: true }, new Date("2032-06-10T13:00:00Z"));
    expect(before.log).toHaveBeenCalledWith({
      event: "authoring_readiness", date: targetDate, status: "draft", ready: false, reason: "review_held",
    });
    expect(before.publish).not.toHaveBeenCalled();
    before.shutdown.abort();
    await before.done;

    const after = startWorker("2032-06-10T15:00:00Z", { inspect, repair });
    await vi.advanceTimersByTimeAsync(0);
    expect(repair.mock.calls).toEqual([[targetDate], [targetDate]]);
    expect(after.publish).not.toHaveBeenCalled();
  });

  it("publishes a recovered draft directly and leaves an occupied date alone", async () => {
    const at = "2032-06-10T01:00:00Z";
    const inspect: Dependencies["inspect"] = async (date) => ({
      date, status: date === prepDate ? "draft" : "occupied", puzzleId,
    });
    const worker = startWorker(at, { inspect });
    await vi.advanceTimersByTimeAsync(0);

    expect(worker.advance).not.toHaveBeenCalled();
    expect(worker.publish.mock.calls).toEqual([[prepDate, new Date(at)]]);
  });

  it("logs a terminal failure once per process and sees an operator retry on the same date", async () => {
    let retried = false;
    const inspect: Dependencies["inspect"] = async (date) => {
      if (date === prepDate) return { date, status: "published", puzzleId };
      return retried ? { date, status: "pending" } : { date, status: "failed", reason: "deadline" };
    };
    const worker = startWorker("2032-06-10T13:00:00Z", { inspect });
    await vi.advanceTimersByTimeAsync(5_000);

    expect(worker.advance).not.toHaveBeenCalled();
    expect(worker.log.mock.calls).toEqual([
      [{ event: "authoring_readiness", date: targetDate, status: "failed", ready: false, reason: "deadline" }],
      [{ event: "authoring_failed", date: targetDate, reason: "deadline" }],
    ]);

    retried = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(worker.advance.mock.calls).toEqual([[targetDate, new Date("2032-06-10T13:00:10Z")]]);
    expect(worker.log).toHaveBeenCalledTimes(2);
  });

  it("reports an expired pending job as failed at the first readiness check after a restart", async () => {
    const at = "2032-06-10T13:00:00Z";
    const inspect: Dependencies["inspect"] = async (date) => date === prepDate
      ? { date, status: "missing" }
      : { date, status: "pending", expired: true };
    const advance = vi.fn<Dependencies["advance"]>(async (date) => ({
      date, status: "failed", reason: "deadline",
    }));
    const worker = startWorker(at, { inspect, advance });
    await vi.advanceTimersByTimeAsync(0);

    expect(worker.log).toHaveBeenNthCalledWith(1, {
      event: "authoring_readiness", date: targetDate, status: "failed", ready: false, reason: "deadline",
    });
    expect(advance).toHaveBeenCalledWith(targetDate, new Date(at));
    expect(worker.publish).not.toHaveBeenCalled();
  });

  it("retries a thrown readiness inspection and diagnoses the same date again only on restart", async () => {
    const at = "2032-06-10T13:00:00Z";
    let firstCheck = true;
    const inspect: Dependencies["inspect"] = async (date) => {
      if (date === prepDate) return { date, status: "missing" };
      if (firstCheck) {
        firstCheck = false;
        throw new Error("private provider or connection details");
      }
      return { date, status: "published", puzzleId };
    };
    const worker = startWorker(at, { inspect });
    await vi.advanceTimersByTimeAsync(10_000);
    const ready = { event: "authoring_readiness", date: targetDate, status: "published", ready: true };
    expect(worker.log.mock.calls).toEqual([
      [{ event: "authoring_readiness_check_failed", date: targetDate, reason: "unexpected_error" }],
      [ready],
    ]);
    expect(worker.advance).not.toHaveBeenCalled();
    worker.shutdown.abort();
    await worker.done;

    const restarted = startWorker("2032-06-10T14:59:59Z", { inspect });
    await vi.advanceTimersByTimeAsync(0);
    expect(restarted.log.mock.calls).toEqual([[ready]]);
    expect(restarted.advance).not.toHaveBeenCalled();
  });

  it("continues progress after a write error without repeating a successful readiness check", async () => {
    const advance = vi.fn<Dependencies["advance"]>()
      .mockRejectedValueOnce(new Error("private connection details"))
      .mockResolvedValueOnce({ date: targetDate, status: "draft", puzzleId });
    const worker = startWorker("2032-06-10T13:00:00Z", { advance });
    await vi.advanceTimersByTimeAsync(5_000);

    expect(advance).toHaveBeenCalledTimes(2);
    expect(worker.log.mock.calls).toEqual([
      [{ event: "authoring_readiness", date: targetDate, status: "missing", ready: false, reason: "missing" }],
      [{ event: "authoring_progress_error", date: targetDate, operation: "advance", reason: "unexpected_error" }],
    ]);
    expect(worker.publish.mock.calls).toEqual([[targetDate, new Date("2032-06-10T13:00:05Z")]]);
  });

  it("does not open a missing date if its inspection finishes after that date has begun", async () => {
    const inspect: Dependencies["inspect"] = async (date) => {
      if (date === targetDate) vi.setSystemTime(new Date("2032-06-10T15:00:00Z"));
      return { date, status: "missing" };
    };
    const worker = startWorker("2032-06-10T14:59:59Z", { inspect });
    await vi.advanceTimersByTimeAsync(0);

    expect(worker.advance).not.toHaveBeenCalled();
    expect(worker.publish).not.toHaveBeenCalled();
  });

  it("attempts cleanup on the first tick, hourly during idle authoring, and after restart", async () => {
    const at = "2032-06-10T15:00:00Z";
    const cleanupRequestRateLimits = vi.fn<NonNullable<Dependencies["cleanupRequestRateLimits"]>>()
      .mockRejectedValueOnce(new Error("private connection details"))
      .mockResolvedValue(undefined);
    const worker = startWorker(at, { cleanupRequestRateLimits });
    await vi.advanceTimersByTimeAsync(0);

    expect(cleanupRequestRateLimits).toHaveBeenCalledTimes(1);
    expect(worker.log).toHaveBeenCalledWith({ event: "request_rate_limit_cleanup_failed" });
    expect(worker.inspect).toHaveBeenCalledOnce();
    expect(worker.advance).not.toHaveBeenCalled();

    vi.setSystemTime(new Date("2032-06-10T15:59:50Z"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(cleanupRequestRateLimits).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(cleanupRequestRateLimits).toHaveBeenCalledTimes(2);
    worker.shutdown.abort();
    await worker.done;

    startWorker("2032-06-10T16:00:01Z", { cleanupRequestRateLimits });
    await vi.advanceTimersByTimeAsync(0);
    expect(cleanupRequestRateLimits).toHaveBeenCalledTimes(3);
  });

  it("serializes ticks and waits for the in-flight stage when signaled to stop", async () => {
    let finish!: () => void;
    const stage = new Promise<void>((resolve) => { finish = resolve; });
    const advance = vi.fn<Dependencies["advance"]>(async (date) => {
      await stage;
      return { date, status: "draft", puzzleId };
    });
    const worker = startWorker("2032-06-10T01:00:00Z", { advance });
    const stopped = vi.fn();
    void worker.done.then(stopped);
    try {
      await vi.advanceTimersByTimeAsync(20_000);
      expect(worker.inspect.mock.calls).toEqual([[prepDate], [targetDate]]);
      expect(advance).toHaveBeenCalledOnce();

      worker.shutdown.abort();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(stopped).not.toHaveBeenCalled();
    } finally {
      finish();
    }
    await worker.done;
    expect(stopped).toHaveBeenCalledOnce();
    expect(worker.publish).not.toHaveBeenCalled();
    expect(advance).toHaveBeenCalledOnce();
  });
});
