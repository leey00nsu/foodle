import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CookResult, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import { submitCook, type AvailableToday, type TodayKey } from "@/features/play-puzzle/api/play-requests";
import { createPlayDraftStorage } from "@/features/play-puzzle/model/play-drafts";
import { createPlayRuntime } from "@/features/play-puzzle/model/play-runtime";
import { createPlayStore } from "@/features/play-puzzle/model/play-store";

const date = "2026-12-04";
const tomorrow = "2026-12-05";
const puzzleId = "5655fb9f-13e1-4b04-bec8-63cac8ab68bb";
const submissionId = "bfd3e047-068a-46a7-8108-eedb69ee4807";
const session = "scope-a";
const draftKey = "foodle:draft:" + date + ":" + puzzleId;
const selections = ["rice", "beef", "spinach"].map((id) => ({ slotId: id, optionId: id }));
const empty: PuzzleProgress = {
  attempts: [], attemptsUsed: 0, remainingAttempts: 3, completed: false, success: false, stars: null,
};
const result: CookResult = {
  puzzleId, submissionId, slots: selections.map((choice) => ({ ...choice, correct: true })),
  attemptNumber: 1, remainingAttempts: 2, completed: true, success: true, stars: 3,
};

function snapshot(day = date, scope: string | null = session): AvailableToday {
  return {
    status: "available",
    source: { date: day, puzzleId, session: scope },
    today: {
      status: "available",
      puzzle: { date: day, id: puzzleId, slots: [], targetImageUrl: "/fixture-target.svg",
        ingredients: selections.map(({ optionId }) => ({ id: optionId, label: optionId })) },
      progress: empty,
    },
  };
}

function harness() {
  const client = new QueryClient();
  const store = createPlayStore();
  const entries = new Map<string, string>();
  const drafts = createPlayDraftStorage(() => ({
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    get length() { return entries.size; },
    key: (index) => [...entries.keys()][index] ?? null,
  } as Storage));
  let clock = date;
  let revision = 0;
  let key: TodayKey;
  const onCompletion = vi.fn();
  const onSessionChange = vi.fn();
  const runtime = createPlayRuntime({
    client, store, drafts, date: () => clock, submissionId: () => submissionId,
    currentToday: () => {
      const snapshot = key && client.getQueryData<AvailableToday>(key);
      return snapshot && { key, snapshot };
    },
    reloadToday: vi.fn(), onCompletion, onSessionChange,
  });
  return {
    client, store, entries, drafts, runtime, onCompletion, onSessionChange,
    load(next: AvailableToday, restore = true, returning = false) {
      clock = next.source.date;
      key = ["play", "today", "test-instance", clock, revision++];
      client.setQueryData(key, next);
      runtime.cancelStaleReads(key);
      runtime.sync(next, restore, returning);
    },
    current: () => client.getQueryData<AvailableToday>(key),
    send(post = submitCook) {
      const { source, request } = store.getState();
      return runtime.run(source!, request!, post);
    },
  };
}

function cookReply(data: unknown, status = 200, scope: string | null = session) {
  return Response.json(data, { status, headers: scope ? { [PLAY_SCOPE_HEADER]: scope } : undefined });
}

function mockMissing(scope: string | null) {
  return vi.fn(async () => cookReply({ error: { code: "SUBMISSION_NOT_FOUND" } }, 404, scope));
}

afterEach(() => vi.unstubAllGlobals());

describe("play store and submission recovery", () => {
  it("isolates stores and rejects a stale selection action after a same-date snapshot changes", () => {
    const first = harness();
    const second = harness();
    const source = snapshot();
    first.load(source);
    second.load(snapshot());
    first.runtime.dispatch(source.source, { type: "chooseIngredients", ids: ["rice"] });
    expect(first.store.getState().selections).toEqual([selections[0]]);
    expect(second.store.getState().selections).toEqual([]);
    expect(first.store.getState()).not.toHaveProperty("progress");

    const refreshed = snapshot();
    first.load(refreshed);
    first.runtime.dispatch(source.source, { type: "chooseIngredients", ids: ["beef"] });
    expect(first.store.getState().selections).toEqual([selections[0]]);
    first.load(snapshot(date, "scope-b"));
    expect(first.store.getState().selections).toEqual([]);
    expect(first.onSessionChange).toHaveBeenCalledOnce();
  });

  it("sends one POST on duplicate clicks and GETs the same ID after a legacy 202", async () => {
    const h = harness();
    const source = snapshot();
    h.load(source);
    const requests = vi.fn()
      .mockImplementationOnce(async () => cookReply({ status: "pending", puzzleId, submissionId }, 202, null))
      .mockImplementationOnce(async () => cookReply(result, 200, null));
    vi.stubGlobal("fetch", requests);
    h.runtime.dispatch(source.source, { type: "chooseIngredients", ids: ["rice", "beef", "spinach"] });
    h.runtime.dispatch(source.source, { type: "submit" });
    h.runtime.dispatch(source.source, { type: "submit" });
    expect(JSON.parse(h.entries.get(draftKey)!)).toEqual({ selections, recovery: { submissionId, selections } });
    await Promise.all([h.send(), h.send()]);
    expect(requests).toHaveBeenCalledTimes(1);
    expect(h.current()?.today.progress).toEqual(empty);

    h.runtime.dispatch(source.source, { type: "recheck" });
    await h.send();
    expect(requests.mock.calls.map(([url, options]) => [url, options.method ?? "GET"])).toEqual([
      ["/api/cook", "POST"], ["/api/cook/" + submissionId + "?puzzleId=" + puzzleId, "GET"],
    ]);
    expect(h.current()?.today.progress.attempts).toEqual([result]);
    expect(h.onCompletion).toHaveBeenCalledOnce();
  });

  it.each([session, null, "scope-b"])("requires positive same-session proof on a restored GET 404 (%s)", async (scope) => {
    const h = harness();
    const source = snapshot();
    const draft = { selections, recovery: { submissionId, selections } };
    h.drafts.rememberPost(source, draft);
    h.load(source);
    const requests = mockMissing(scope);
    vi.stubGlobal("fetch", requests);
    await h.send();
    expect(requests.mock.calls).toHaveLength(1);
    if (scope === session) {
      expect(h.store.getState().request?.method).toBe("POST");
      const post = vi.fn(async () => ({ data: result, status: 200, headers: new Headers() }));
      await h.send(post);
      expect(post).toHaveBeenCalledExactlyOnceWith({ ...source.source, submissionId, selections });
    } else {
      expect(h.store.getState().request).toBeUndefined();
    }
  });

  it("GETs an unowned legacy draft without replaying its POST", async () => {
    const h = harness();
    h.entries.set(draftKey, JSON.stringify({ selections, recovery: { submissionId, selections } }));
    h.load(snapshot());
    vi.stubGlobal("fetch", mockMissing(session));
    await h.send();
    expect(h.store.getState()).toMatchObject({ selections, recovery: undefined, request: undefined });
  });

  it("cancels a stale status read before another same-day session is installed", async () => {
    const h = harness();
    const source = snapshot();
    h.drafts.rememberPost(source, { selections, recovery: { submissionId, selections } });
    h.load(source);
    let signal: AbortSignal | undefined;
    let reply!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn((_url, options) => {
      signal = options.signal;
      return new Promise<Response>((resolve) => { reply = resolve; });
    }));
    const request = h.send();
    h.load(snapshot(date, "scope-b"), true, true);
    expect(signal?.aborted).toBe(true);
    reply(cookReply(result));
    await request;
    expect(h.onCompletion).not.toHaveBeenCalled();
    expect(h.current()?.today.progress).toEqual(empty);
  });

  it.each([session, "scope-b"])("matches a late POST to the verified return session (%s)", async (returnedScope) => {
    const h = harness();
    const source = snapshot();
    h.load(source);
    h.runtime.dispatch(source.source, { type: "chooseIngredients", ids: ["rice", "beef", "spinach"] });
    h.runtime.dispatch(source.source, { type: "submit" });
    let reply!: (response: Awaited<ReturnType<typeof submitCook>>) => void;
    const post = vi.fn(() => new Promise<Awaited<ReturnType<typeof submitCook>>>((resolve) => { reply = resolve; }));
    const lookup = mockMissing(session);
    vi.stubGlobal("fetch", lookup);
    const sending = h.send(post);
    const revalidated = snapshot(date, returnedScope);
    h.load(revalidated, true, true);
    if (h.store.getState().request) await h.send(post);
    reply({ data: result, status: 200, headers: new Headers({ [PLAY_SCOPE_HEADER]: session }) });
    await sending;
    expect(post).toHaveBeenCalledOnce();
    expect(lookup).not.toHaveBeenCalled();
    if (returnedScope === session) {
      expect(h.current()?.today.progress.attempts).toEqual([result]);
      expect(h.onCompletion).toHaveBeenCalledExactlyOnceWith(revalidated.today.puzzle,
        expect.objectContaining({ completed: true }), "current");
    } else {
      expect(h.current()?.today.progress).toEqual(empty);
      expect(h.onCompletion).not.toHaveBeenCalled();
    }
  });

  it("shows the nonterminal feedback after a fresh snapshot already has the pending attempt", async () => {
    const h = harness();
    const source = snapshot();
    h.load(source);
    h.runtime.dispatch(source.source, { type: "chooseIngredients", ids: ["rice", "beef", "spinach"] });
    h.runtime.dispatch(source.source, { type: "submit" });
    const attempt: CookResult = { ...result, completed: false, success: false, stars: null };
    let reply!: (response: Awaited<ReturnType<typeof submitCook>>) => void;
    const post = vi.fn(() => new Promise<Awaited<ReturnType<typeof submitCook>>>((resolve) => { reply = resolve; }));
    const sending = h.send(post);
    const confirmed = snapshot();
    confirmed.today.progress = { ...empty, attempts: [attempt], attemptsUsed: 1, remainingAttempts: 2 };
    h.load(confirmed, true, true);
    expect(h.store.getState().attemptResultId).toBe(submissionId);
    reply({ data: attempt, status: 200, headers: new Headers({ [PLAY_SCOPE_HEADER]: session }) });
    await sending;
    expect(h.onCompletion).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledOnce();
    h.runtime.dispatch(confirmed.source, { type: "dismissResult" });
    expect(h.store.getState().attemptResultId).toBeUndefined();
  });

  it("rechecks an unresolved old-day commit and records it once for its original date", async () => {
    const h = harness();
    const source = snapshot();
    h.load(source);
    h.runtime.dispatch(source.source, { type: "chooseIngredients", ids: ["rice", "beef", "spinach"] });
    h.runtime.dispatch(source.source, { type: "submit" });
    let lost!: (reason: Error) => void;
    const post = vi.fn(() => new Promise<never>((_, reject) => { lost = reject; }));
    const requests = vi.fn(async () => cookReply(result))
      .mockResolvedValueOnce(cookReply({ status: "pending" }, 202));
    vi.stubGlobal("fetch", requests);
    const pending = h.send(post);
    const nextDay = snapshot(tomorrow);
    h.load(nextDay);
    h.runtime.recoverPrevious("test-instance");
    expect(requests).not.toHaveBeenCalled();
    lost(new Error("response lost"));
    await pending;
    await vi.waitFor(() => expect(h.client.isFetching()).toBe(0));
    expect(h.onCompletion).not.toHaveBeenCalled();
    h.runtime.recoverPrevious("test-instance");
    await vi.waitFor(() => expect(h.onCompletion).toHaveBeenCalledOnce());
    h.runtime.recoverPrevious("test-instance");
    expect(h.current()?.today.progress).toEqual(empty);
    expect(requests).toHaveBeenCalledTimes(2);
    expect(h.onCompletion.mock.calls[0][0]).toMatchObject({ date, id: puzzleId });
    expect(h.onCompletion.mock.calls[0][2]).toBe("previous");
    expect(h.drafts.previousCooks(tomorrow)).toEqual([]);
  });
});
