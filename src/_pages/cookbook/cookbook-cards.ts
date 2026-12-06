import type { CookbookDish, CookbookSnapshot } from "@/entities/puzzle/model/archive";
import type { CompletedRecord } from "@/features/chef-history/model/history";

type CookbookCard = CookbookDish & {
  stars: number | null;
  isToday: boolean;
};

export function cookbookCards(
  { date, currentPuzzleId, currentDishName, dishes }: CookbookSnapshot,
  history?: { today: string; records: CompletedRecord[] },
): CookbookCard[] {
  const records = new Map(history?.records.map((record) => [record.puzzleId, record]));
  const cards = dishes.map((dish) => {
    const record = records.get(dish.puzzleId);
    return { ...dish, stars: record?.date === dish.date ? record.stars : null, isToday: false };
  });

  if (!history || history.today < date || !currentPuzzleId) return cards;
  const record = records.get(currentPuzzleId);
  if (record?.date !== date || dishes.some(({ puzzleId }) => puzzleId === currentPuzzleId)) return cards;

  const name = currentDishName?.puzzleId === record.puzzleId ? currentDishName : record;
  return [{
    puzzleId: currentPuzzleId,
    date,
    title: name.title,
    ...(name.titleEn && { titleEn: name.titleEn }),
    imageUrl: record.imageUrl,
    category: record.menu?.category,
    stars: record.stars,
    isToday: history.today === date,
  }, ...cards];
}
