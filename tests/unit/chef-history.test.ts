import { afterEach, describe, expect, it, vi } from "vitest";

import { cookbookCards } from "@/_pages/cookbook/cookbook-cards";
import type { CookbookSnapshot } from "@/entities/puzzle/model/archive";
import { collectedDishes, completedPuzzleRecord, parseCompletedRecord, recordStats, type CompletedRecord } from "@/features/chef-history/model/history";
import { readChefHistory, saveCompletedRecord } from "@/features/chef-history/model/history-storage";
import { findCookbookMenu, getCookbookCatalog, getCookbookTotals } from "@/server/cookbook-catalog";
import { toKstDate } from "@/shared/lib/kst-date";

const now = new Date("2026-11-28T15:00:00Z");
const today = toKstDate(now);
const menu = { id: "bibimbap", category: "korean" as const };
const record: CompletedRecord = {
  puzzleId: "puzzle-1", date: today, success: true, attempts: 1, stars: 3,
  title: "비빔밥", imageUrl: "/fixture-target.svg", menu,
};
const pastDish = {
  puzzleId: "puzzle-past", date: "2026-11-28", title: "지난 요리", imageUrl: "/past.webp", category: "dessert" as const,
};
const currentDishName = { puzzleId: record.puzzleId, title: "대표 요리명", titleEn: "Verified recipe name", category: "chinese" as const };
const cookbookSnapshot: CookbookSnapshot = {
  date: today, currentPuzzleId: record.puzzleId, currentDishName, dishes: [pastDish],
};
const failure: CompletedRecord = { ...record, success: false, attempts: 3, stars: 0, menu: undefined };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("chef history", () => {
  it("accepts a completed puzzle and validates dates, result consistency and image URLs", () => {
    const puzzle = { id: record.puzzleId, date: today, targetImageUrl: record.imageUrl, slots: [] };
    const progress = {
      attemptsUsed: 1, remainingAttempts: 2, success: true, completed: true, stars: 3,
      attempts: [], recipe: { title: record.title, slots: [] }, catalogMenu: menu,
    };
    expect(completedPuzzleRecord(puzzle, progress)).toEqual(record);
    expect(completedPuzzleRecord(puzzle, { ...progress, playMode: "archive" })).toEqual({ ...record, playMode: "archive" });
    expect(completedPuzzleRecord(puzzle, { ...progress, completed: false })).toBeUndefined();
    expect(completedPuzzleRecord(puzzle, { ...progress, recipe: undefined })).toBeUndefined();

    for (const change of [
      { date: "2026-02-30" }, { attempts: 0 }, { attempts: 4 }, { stars: 1 }, { success: false },
      { title: " " }, { imageUrl: "//example.test/photo.png" }, { imageUrl: "javascript:void(0)" },
    ]) {
      expect(parseCompletedRecord({ ...record, ...change })).toBeUndefined();
    }
    const unclassified = parseCompletedRecord({ ...record, menu: { ...menu, category: "unknown" } });
    expect(unclassified).toEqual(expect.objectContaining({ puzzleId: record.puzzleId }));
    expect(unclassified).not.toHaveProperty("menu");
  });

  it("uses legacy and detailed KST dates for streaks, and only detailed records for counts", () => {
    expect(today).toBe("2026-11-29");
    const wins = [
      { ...record, date: "2026-11-25", attempts: 2, stars: 2 },
      { ...record, puzzleId: "puzzle-2", date: "2026-11-28", attempts: 3, stars: 1 },
      { ...record, puzzleId: "puzzle-3", date: "2026-11-29" },
    ];
    const failure = { ...record, puzzleId: "puzzle-4", date: "2026-11-27", attempts: 3, success: false, stars: 0 };
    const legacy = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-30", "bad"];
    const publications = [...wins, failure].map(({ date, puzzleId }) => ({ date, puzzleId }));
    publications.push(...legacy.slice(0, 4).filter((date) => !publications.some((publication) => publication.date === date))
      .map((date) => ({ date, puzzleId: "legacy-" + date })));
    const stats = recordStats([...wins, failure], legacy, today, publications);

    expect(stats).toMatchObject({ current: 2, best: 4, total: 4, wins: 3, averageAttempts: 2, successRate: .75, distribution: [1, 1, 1] });
    expect(stats.dates).toEqual(new Map([
      ["2026-11-23", { outcome: "success", stars: null }],
      ["2026-11-24", { outcome: "success", stars: null }],
      ["2026-11-25", { outcome: "success", stars: 2 }],
      ["2026-11-26", { outcome: "success", stars: null }],
      ["2026-11-27", { outcome: "failure" }],
      ["2026-11-28", { outcome: "success", stars: 1 }],
      ["2026-11-29", { outcome: "success", stars: 3 }],
    ]));
    expect(recordStats(wins.slice(0, 2), legacy, today, publications).current).toBe(1);
    expect(recordStats([...wins.slice(0, 2), { ...failure, date: today, puzzleId: "puzzle-3" }], legacy, today, publications).current).toBe(0);
  });

  it("counts eligible personal archive outcomes and keeps daily streak gaps", () => {
    const daily = { ...record, puzzleId: "daily", date: "2026-11-27", playMode: "daily" as const };
    const archiveWin = { ...record, puzzleId: "archive-win", date: "2026-11-28", playMode: "archive" as const, attempts: 2, stars: 2 };
    const archiveLoss = { ...failure, puzzleId: "archive-loss", date: "2026-11-24", playMode: "archive" as const };
    const wrongPuzzle = { ...daily, puzzleId: "wrong", date: archiveWin.date };
    const ineligible = { ...record, puzzleId: "old-format", date: "2026-11-26" };
    const legacyOnly = "2026-11-23";
    const publications = [daily, archiveWin, archiveLoss, record].map(({ date, puzzleId }) => ({ date, puzzleId }));
    publications.push({ date: legacyOnly, puzzleId: "legacy" });

    const stats = recordStats(
      [daily, archiveWin, archiveWin, archiveLoss, wrongPuzzle, ineligible, record],
      [legacyOnly, archiveLoss.date, ineligible.date, archiveWin.date], today, publications,
    );
    expect(stats).toMatchObject({ total: 4, wins: 3, current: 1, best: 1, distribution: [2, 1, 0] });
    expect(stats.dates).toEqual(new Map([
      [legacyOnly, { outcome: "success", stars: null }],
      [archiveLoss.date, { outcome: "failure", playMode: "archive" }],
      [daily.date, { outcome: "success", stars: 3 }],
      [archiveWin.date, { outcome: "success", stars: 2, playMode: "archive" }],
      [today, { outcome: "success", stars: 3 }],
    ]));
  });

  it("keeps one card per catalog menu and keeps the best stars", () => {
    const second = { ...record, puzzleId: "puzzle-2", date: "2026-11-20", attempts: 1, stars: 3, title: "소고기 비빔밥" };
    const best = { ...record, date: "2026-11-25" };
    const latest = { ...record, puzzleId: "puzzle-3", attempts: 3, stars: 1 };
    const unrelated = { ...record, puzzleId: "puzzle-4", menu: undefined };

    expect(collectedDishes([second, best, latest, unrelated])).toEqual([best]);
    const mapped = findCookbookMenu("fixture-beef-bibimbap", { menuName: "소고기 비빔밥", menuNameEn: "Beef Bibimbap" });
    expect(mapped).toEqual(findCookbookMenu("bibimbap", { menuName: "비빔밥", menuNameEn: "Bibimbap" }));
    expect(mapped?.id).toMatch(/^[0-9a-f]{64}$/);
    expect(getCookbookCatalog()).toContainEqual(mapped);
    expect(JSON.stringify(getCookbookCatalog())).not.toMatch(/bibimbap|팥빙수/);
    expect(findCookbookMenu("patbingsu", { menuName: "팥빙수", menuNameEn: "Patbingsu" })).toEqual({ id: expect.stringMatching(/^[0-9a-f]{64}$/), category: "dessert" });
    expect(Object.keys(getCookbookTotals())).toEqual(["korean", "dessert"]);
    expect(Object.values(getCookbookTotals()).every(Number.isInteger)).toBe(true);
  });

  it("uses separate keys, avoids rewriting the same completion and skips mismatched or invalid entries", () => {
    const values = new Map([
      ["foodle:clears", JSON.stringify(["2026-11-26", "2026-11-26", "broken"])],
      ["foodle:record:v1:puzzle-1", JSON.stringify({ ...record, date: "2026-11-30" })],
      ["foodle:record:v1:invalid", "{"],
      ["foodle:record:v1:mismatch", JSON.stringify({ ...record, puzzleId: "different" })],
      ["foodle:record:v1:future", JSON.stringify({ ...record, puzzleId: "future", date: "2026-11-30" })],
    ]);
    const storage = {
      get length() { return values.size; },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: vi.fn((key: string, value: string) => values.set(key, value)),
    };
    vi.stubGlobal("window", { localStorage: storage, dispatchEvent: vi.fn() });
    vi.useFakeTimers({ now });
    const second = { ...record, puzzleId: "puzzle-2" };

    saveCompletedRecord(record);
    saveCompletedRecord(second);
    saveCompletedRecord({ ...record, title: "다른 이름" });
    expect(storage.setItem).toHaveBeenCalledTimes(2);
    expect(readChefHistory(today)).toEqual({ today, records: [record, second], legacyClears: ["2026-11-26"] });

    const lateFailure: CompletedRecord = { ...failure, playMode: "archive" };
    saveCompletedRecord(lateFailure);
    expect(storage.setItem).toHaveBeenCalledTimes(2);
    const records = readChefHistory(today).records;
    expect(records).toEqual([record, second]);
    expect(recordStats(records, [], today, [{ date: today, puzzleId: record.puzzleId }]))
      .toMatchObject({ total: 1, wins: 1, current: 1, best: 1 });

    const archive = { ...record, puzzleId: "archive-only", playMode: "archive" as const };
    saveCompletedRecord(archive);
    expect(readChefHistory(today).records).toContainEqual(archive);
    const daily = { ...archive, playMode: "daily" as const };
    saveCompletedRecord(daily);
    expect(readChefHistory(today).records).toEqual([record, second, daily]);
  });

  it("keeps a completion in memory when storage throws", () => {
    const localRecord = { ...record, puzzleId: "storage-blocked" };
    vi.useFakeTimers({ now });
    vi.stubGlobal("window", {
      get localStorage() { throw new Error("storage blocked"); },
      dispatchEvent: vi.fn(),
    });
    saveCompletedRecord(localRecord);
    expect(readChefHistory(today)).toEqual({ today, records: [localRecord], legacyClears: [] });
  });
});

describe("cookbook completion cards", () => {
  it.each([record, failure])("puts today's $stars-star completion only in My records", (completed) => {
    expect(cookbookCards(cookbookSnapshot, { today, records: [completed] })).toEqual({
      personal: [{ ...currentDishName, date: today, imageUrl: record.imageUrl, stars: completed.stars, isToday: true }],
      past: [{ ...pastDish, stars: null, isToday: false }],
    });
  });

  it("keeps only public cards when today's local completion and server metadata do not match", () => {
    const pastOnly = { personal: [], past: [{ ...pastDish, stars: null, isToday: false }] };
    expect(cookbookCards(cookbookSnapshot)).toEqual(pastOnly);
    expect(cookbookCards(cookbookSnapshot, { today, records: [] })).toEqual(pastOnly);
    expect(cookbookCards({ ...cookbookSnapshot, currentDishName: undefined }, { today, records: [record] })).toEqual(pastOnly);
    expect(cookbookCards({
      ...cookbookSnapshot, currentDishName: { ...currentDishName, puzzleId: "wrong" },
    }, { today, records: [record] })).toEqual(pastOnly);
    expect(cookbookCards({ ...cookbookSnapshot, currentPuzzleId: null }, { today, records: [record] }))
      .toEqual(pastOnly);
    expect(cookbookCards(cookbookSnapshot, { today, records: [{ ...record, puzzleId: "wrong" }] }))
      .toEqual(pastOnly);
    expect(cookbookCards(cookbookSnapshot, { today, records: [{ ...record, date: pastDish.date }] }))
      .toEqual(pastOnly);
    expect(cookbookCards(cookbookSnapshot, { today: pastDish.date, records: [record] })).toEqual(pastOnly);
    expect(cookbookCards(cookbookSnapshot, { today, records: [{ ...record, puzzleId: pastDish.puzzleId }] }))
      .toEqual(pastOnly);
  });

  it("annotates only matching published cards with older local completions and preserves server metadata", () => {
    const olderDish = { ...pastDish, puzzleId: "older", date: "2026-11-27", category: "unclassified" as const };
    const unplayed = { ...pastDish, puzzleId: "unplayed", date: "2026-11-26" };
    const cards = cookbookCards({ ...cookbookSnapshot, dishes: [pastDish, olderDish, unplayed] }, {
      today,
      records: [
        { ...record, puzzleId: olderDish.puzzleId, date: olderDish.date, playMode: "archive" },
        { ...failure, puzzleId: pastDish.puzzleId, date: pastDish.date, playMode: "archive" },
        { ...record, puzzleId: "unpublished", date: pastDish.date },
        { ...record, puzzleId: unplayed.puzzleId, date: olderDish.date },
      ],
    });
    const completedPast = [
      { ...pastDish, stars: 0, isToday: false },
      { ...olderDish, stars: 3, isToday: false },
    ];
    expect(cards).toEqual({
      personal: completedPast,
      past: [...completedPast, { ...unplayed, stars: null, isToday: false }],
    });
  });

  it.each([record, failure])("keeps one rollover card with $stars stars during and after refresh", (completed) => {
    const nextDate = "2026-11-30";
    const nextDayHistory = { today: nextDate, records: [completed] };
    const nextDayArchiveDish = {
      puzzleId: record.puzzleId, date: today, title: "공개된 비빔밥", imageUrl: "/published-bibimbap.webp", category: "korean" as const,
    };
    const pastCard = { ...pastDish, stars: null, isToday: false };
    const publishedCard = { ...nextDayArchiveDish, stars: completed.stars, isToday: false };
    const refreshed = { date: nextDate, currentPuzzleId: "new-puzzle", dishes: [nextDayArchiveDish, pastDish] };

    expect(cookbookCards(cookbookSnapshot, nextDayHistory)).toEqual({
      personal: [{ ...currentDishName, date: today, imageUrl: record.imageUrl, stars: completed.stars, isToday: false }],
      past: [pastCard],
    });
    expect(cookbookCards(refreshed, nextDayHistory)).toEqual({
      personal: [publishedCard],
      past: [publishedCard, pastCard],
    });
  });
});
