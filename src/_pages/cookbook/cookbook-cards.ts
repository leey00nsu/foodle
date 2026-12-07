import type { CookbookDish, CookbookSnapshot } from "@/entities/puzzle/model/archive";
import type { CompletedRecord } from "@/features/chef-history/model/history";

type CookbookCard = CookbookDish & {
  stars: number | null;
  isToday: boolean;
};

export function cookbookCards(
  { date, currentPuzzleId, currentDishName, dishes }: CookbookSnapshot,
  history?: { today: string; records: CompletedRecord[] },
): { personal: CookbookCard[]; past: CookbookCard[] } {
  const records = new Map(history?.records.map((record) => [`${record.date}:${record.puzzleId}`, record]));
  const past = dishes.map((dish) => {
    const record = records.get(`${dish.date}:${dish.puzzleId}`);
    return { ...dish, stars: record?.stars ?? null, isToday: false };
  });
  const personal = past.filter(({ stars }) => stars !== null);

  if (history && history.today >= date && currentDishName?.puzzleId === currentPuzzleId) {
    const record = records.get(`${date}:${currentPuzzleId}`);
    if (record && !past.some((dish) => dish.date === date && dish.puzzleId === currentPuzzleId)) {
      personal.unshift({
        ...currentDishName,
        date,
        imageUrl: record.imageUrl,
        stars: record.stars,
        isToday: history.today === date,
      });
    }
  }

  return { personal, past };
}
