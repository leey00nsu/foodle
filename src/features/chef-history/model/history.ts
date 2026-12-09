import type { EligiblePublication } from "@/entities/puzzle/model/archive";
import { MAX_ATTEMPTS, starsForSuccess } from "@/entities/puzzle/model/game-rules";
import { isCookbookCategory, type CatalogMenu } from "@/entities/puzzle/model/cookbook-catalog";
import type { DailyPuzzle, PlayMode, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { clearDates, consecutiveClears, DAY_MS, parseCalendarDate } from "@/shared/lib/kst-date";

const recordId = /^[a-z\d][a-z\d_-]*$/i;

export type CompletedRecord = {
  puzzleId: string;
  date: string;
  success: boolean;
  playMode?: PlayMode;
  attempts: number;
  stars: number;
  title: string;
  titleEn?: string;
  imageUrl: string;
  menu?: CatalogMenu;
};

export type CalendarDayResult =
  | { outcome: "success"; stars: number | null; playMode?: PlayMode }
  | { outcome: "failure"; playMode?: PlayMode };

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
  const { puzzleId, date, success, attempts, stars, title, titleEn, imageUrl, menu, playMode } = value as Partial<CompletedRecord>;
  if (typeof puzzleId !== "string" || !recordId.test(puzzleId) || typeof date !== "string"
    || !Number.isFinite(parseCalendarDate(date)) || typeof success !== "boolean"
    || typeof attempts !== "number" || (!Number.isInteger(attempts) || attempts < 1 || attempts > MAX_ATTEMPTS)
    || stars !== (success ? starsForSuccess(attempts) : 0) || (!success && attempts !== MAX_ATTEMPTS)
    || (playMode !== undefined && playMode !== "daily" && playMode !== "archive")
    || typeof title !== "string" || !title.trim() || !isImageUrl(imageUrl)) return;

  const validMenu = success && menu && typeof menu.id === "string" && recordId.test(menu.id)
    && isCookbookCategory(menu.category);
  return {
    puzzleId, date, success, attempts, stars, title: title.trim(), imageUrl,
    ...(playMode && { playMode }),
    ...(typeof titleEn === "string" && titleEn.trim() && { titleEn: titleEn.trim() }),
    ...(validMenu ? { menu: { id: menu.id, category: menu.category } } : {}),
  };
}

export function completedPuzzleRecord(puzzle: Pick<DailyPuzzle, "id" | "date" | "targetImageUrl">, progress: PuzzleProgress) {
  if (progress.completed !== true) return;
  return parseCompletedRecord({
    puzzleId: puzzle.id,
    date: puzzle.date,
    success: progress.success,
    playMode: progress.playMode,
    attempts: progress.attemptsUsed,
    stars: progress.stars,
    title: progress.recipe?.title,
    titleEn: progress.recipe?.titleEn,
    imageUrl: puzzle.targetImageUrl,
    menu: progress.catalogMenu,
  });
}

export function recordStats(
  records: CompletedRecord[], legacyClears: string[], today: string, publications: EligiblePublication[],
) {
  const eligible = new Map(publications.map(({ date, puzzleId }) => [date, puzzleId]));
  const completed = new Map<string, CompletedRecord>();
  for (const record of records) {
    if (record.date <= today && eligible.get(record.date) === record.puzzleId) completed.set(record.date, record);
  }

  const dates = new Map<string, CalendarDayResult>();
  const dailyClears = new Set<string>();
  for (const date of clearDates(legacyClears)) {
    if (date <= today && eligible.has(date) && completed.get(date)?.playMode !== "archive") {
      dates.set(date, { outcome: "success", stars: null });
      dailyClears.add(date);
    }
  }

  const distribution = Array<number>(MAX_ATTEMPTS).fill(0);
  let wins = 0;
  let attempts = 0;
  for (const record of completed.values()) {
    const mode = record.playMode === "archive" ? { playMode: record.playMode } : {};
    if (record.success) {
      dates.set(record.date, { outcome: "success", stars: record.stars, ...mode });
      if (record.playMode !== "archive") dailyClears.add(record.date);
      distribution[record.attempts - 1]++;
      wins++;
      attempts += record.attempts;
    } else if (!dates.has(record.date)) {
      dates.set(record.date, { outcome: "failure", ...mode });
    }
  }

  const total = completed.size;
  const clears = [...dailyClears].sort();
  const currentRecord = completed.get(today);
  const failedToday = currentRecord?.success === false && currentRecord.playMode !== "archive" && !dailyClears.has(today);
  let best = 0;
  let run = 0;
  let previous = -Infinity;
  for (const date of clears) {
    const day = parseCalendarDate(date);
    run = day - previous === DAY_MS ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }

  return {
    dates, total, wins, distribution, best,
    current: failedToday ? 0 : consecutiveClears(clears, today),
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
