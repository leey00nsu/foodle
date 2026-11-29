import { isCookbookCategory, type CatalogMenu, type DailyPuzzle, type PuzzleProgress } from "@/entities/puzzle";
import { clearDates, consecutiveClears, parseCalendarDate } from "@/shared/lib/kst-date";

const recordId = /^[a-z\d][a-z\d_-]*$/i;
const dayMs = 86_400_000;

export type CompletedRecord = {
  puzzleId: string;
  date: string;
  success: boolean;
  attempts: number;
  stars: number;
  title: string;
  imageUrl: string;
  menu?: CatalogMenu;
};

function isImageUrl(value: unknown): value is string {
  if (typeof value !== "string" || /[\\\s]/.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//");
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function parseCompletedRecord(value: unknown): CompletedRecord | undefined {
  if (!value || typeof value !== "object") return;
  const { puzzleId, date, success, attempts, stars, title, imageUrl, menu } = value as Partial<CompletedRecord>;
  if (typeof puzzleId !== "string" || !recordId.test(puzzleId) || typeof date !== "string"
    || !Number.isFinite(parseCalendarDate(date)) || typeof success !== "boolean"
    || typeof attempts !== "number" || ![1, 2, 3].includes(attempts)
    || stars !== (success ? 4 - attempts : 0) || (!success && attempts !== 3)
    || typeof title !== "string" || !title.trim() || !isImageUrl(imageUrl)) return;

  const validMenu = success && menu && typeof menu.id === "string" && recordId.test(menu.id)
    && isCookbookCategory(menu.category);
  return {
    puzzleId, date, success, attempts, stars, title: title.trim(), imageUrl,
    ...(validMenu ? { menu: { id: menu.id, category: menu.category } } : {}),
  };
}

export function completedPuzzleRecord(puzzle: DailyPuzzle, progress: PuzzleProgress) {
  if (progress.completed !== true) return;
  return parseCompletedRecord({
    puzzleId: puzzle.id,
    date: puzzle.date,
    success: progress.success,
    attempts: progress.attemptsUsed,
    stars: progress.stars,
    title: progress.recipe?.title,
    imageUrl: puzzle.targetImageUrl,
    menu: progress.catalogMenu,
  });
}

export function recordStats(records: CompletedRecord[], legacyClears: string[], today: string) {
  const dates = new Map<string, "success" | "failure">();
  for (const date of clearDates(legacyClears)) {
    if (date <= today) dates.set(date, "success");
  }

  const distribution = [0, 0, 0];
  let total = 0;
  let wins = 0;
  let attempts = 0;
  for (const record of records) {
    if (record.date > today) continue;
    total++;
    if (record.success) {
      dates.set(record.date, "success");
      distribution[record.attempts - 1]++;
      wins++;
      attempts += record.attempts;
    } else if (!dates.has(record.date)) {
      dates.set(record.date, "failure");
    }
  }

  const clears = [...dates.keys()].filter((date) => dates.get(date) === "success").sort();
  let best = 0;
  let run = 0;
  let previous = -Infinity;
  for (const date of clears) {
    const day = parseCalendarDate(date);
    run = day - previous === dayMs ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }

  return {
    dates, total, wins, distribution, best,
    current: dates.get(today) === "failure" ? 0 : consecutiveClears(clears, today),
    averageAttempts: wins ? attempts / wins : null,
    successRate: total ? wins / total : 0,
  };
}

export type CollectedDish = Omit<CompletedRecord, "menu"> & { menu: CatalogMenu };

export function collectedDishes(records: CompletedRecord[]): CollectedDish[] {
  const dishes = new Map<string, CollectedDish>();
  for (const record of records) {
    if (!record.success || !record.menu) continue;
    const saved = dishes.get(record.menu.id);
    if (!saved || saved.stars < record.stars || (saved.stars === record.stars && saved.date < record.date)) {
      dishes.set(record.menu.id, { ...record, menu: record.menu });
    }
  }
  return [...dishes.values()].sort((a, b) => b.date.localeCompare(a.date) || a.menu.id.localeCompare(b.menu.id));
}
