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
const cookbookSnapshot: CookbookSnapshot = { date: today, currentPuzzleId: record.puzzleId, dishes: [pastDish] };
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
    const stats = recordStats([...wins, failure], legacy, today);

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
    expect(recordStats(wins.slice(0, 2), legacy, today).current).toBe(1);
    expect(recordStats([...wins.slice(0, 2), { ...failure, date: today }], legacy, today).current).toBe(0);
  });

  it("keeps the highest saved stars for a date regardless of record order", () => {
    const oneStar = { ...record, puzzleId: "one-star", attempts: 3, stars: 1 };
    const failed = { ...failure, puzzleId: "failed" };
    const future = { ...record, puzzleId: "future", date: "2026-11-30" };

    for (const results of [[failed, oneStar, record, future], [record, oneStar, failed, future]]) {
      expect(recordStats(results, [], today).dates).toEqual(new Map([
        [today, { outcome: "success", stars: 3 }],
      ]));
    }
    expect(recordStats([failed], [today], today).dates.get(today)).toEqual({ outcome: "success", stars: null });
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
  it.each([record, failure])("shows a matching completion with $stars stars before the past dishes", (completed) => {
    expect(cookbookCards(cookbookSnapshot, { today, records: [completed] })).toEqual([
      {
        puzzleId: record.puzzleId, date: today, title: record.title, imageUrl: record.imageUrl,
        category: completed.menu?.category, stars: completed.stars, isToday: true,
      },
      { ...pastDish, stars: null, isToday: false },
    ]);
  });

  it("keeps the past list when the current ID, completion or date does not match", () => {
    const pastOnly = [{ ...pastDish, stars: null, isToday: false }];
    expect(cookbookCards(cookbookSnapshot)).toEqual(pastOnly);
    expect(cookbookCards(cookbookSnapshot, { today, records: [] })).toEqual(pastOnly);
    const currentDishName = { puzzleId: record.puzzleId, title: "대표 요리명", titleEn: "Verified recipe name" };
    const bilingual = { ...cookbookSnapshot, currentDishName };
    expect(cookbookCards(bilingual, { today, records: [] })).toEqual(pastOnly);
    expect(cookbookCards(bilingual, { today, records: [record] })[0]).toMatchObject(currentDishName);
    expect(record).not.toHaveProperty("titleEn");
    expect(cookbookCards({
      ...bilingual, currentDishName: { ...currentDishName, puzzleId: "wrong" },
    }, { today, records: [record] })[0]).not.toHaveProperty("titleEn");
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

  it.each([record, failure])("keeps one rollover card with $stars stars during and after refresh", (completed) => {
    const nextDate = "2026-11-30";
    const nextDayHistory = { today: nextDate, records: [completed] };
    const nextDayArchiveDish = {
      puzzleId: record.puzzleId, date: today, title: "공개된 비빔밥", imageUrl: "/published-bibimbap.webp", category: "korean" as const,
    };
    const expectedResults = [
      [record.puzzleId, completed.stars, false],
      [pastDish.puzzleId, null, false],
    ];
    const results = (snapshot: CookbookSnapshot) => cookbookCards(snapshot, nextDayHistory)
      .map(({ puzzleId, stars, isToday }) => [puzzleId, stars, isToday]);
    const refreshed = { date: nextDate, currentPuzzleId: "new-puzzle", dishes: [nextDayArchiveDish, pastDish] };

    expect(results(cookbookSnapshot)).toEqual(expectedResults);
    expect(results(refreshed)).toEqual(expectedResults);
    expect(cookbookCards(refreshed, nextDayHistory)[0]).toMatchObject(nextDayArchiveDish);
    expect(results({ ...cookbookSnapshot, dishes: refreshed.dishes })).toEqual(expectedResults);
  });
});
