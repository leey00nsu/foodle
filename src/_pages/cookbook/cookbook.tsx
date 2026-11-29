"use client";

import { BookOpen, Refresh, Star } from "reicon-react";
import { useEffect, useRef, useState } from "react";

import { cookbookCategories, type CookbookCategory, type CookbookDish } from "@/entities/puzzle";
import { useArchiveRefresh } from "@/features/browse-puzzle-archive";
import { useChefHistory } from "@/features/chef-history";
import { Card } from "@/shared/ui/card";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { HistoryHeader } from "@/widgets/foodle-navigation";

function DishStars({ stars }: { stars: number }) {
  return (
    <span className="foodle-cookbook-stars" role="img" aria-label={`내 별점 ${stars}개`}>
      {[1, 2, 3].map((star) => <Star key={star} weight="Filled" data-earned={star <= stars} aria-hidden="true" />)}
    </span>
  );
}

function CookbookContents({ dishes, history }: {
  dishes: CookbookDish[];
  history: ReturnType<typeof useChefHistory>;
}) {
  const [selected, setSelected] = useState<CookbookCategory | "all">("all");
  const filters = (Object.keys(cookbookCategories) as CookbookCategory[])
    .map((category) => ({ category, count: dishes.filter((dish) => dish.category === category).length }))
    .filter(({ count }) => count > 0);
  const active = filters.some(({ category }) => category === selected) ? selected : "all";
  const filtered = active === "all" ? dishes : dishes.filter(({ category }) => category === active);
  const records = new Map(history?.records.map((record) => [record.puzzleId, record]));

  return (
    <>
      <Card className="foodle-journal-card foodle-collection">
        <p><span>지난 공개 요리</span><strong>{dishes.length}개</strong></p>
      </Card>
      {filters.length > 0 && <div className="foodle-cookbook-filters" role="group" aria-label="요리 분류">
        {[{ category: "all", count: dishes.length } as const, ...filters].map(({ category, count }) => (
          <FoodleButton
            key={category}
            appearance="filter"
            aria-pressed={active === category}
            onClick={() => setSelected(category)}
          >
            {category === "all" ? "전체" : cookbookCategories[category]} ({count})
          </FoodleButton>
        ))}
      </div>}
      {filtered.length === 0 ? (
        <p className="foodle-cookbook-empty" role="status">아직 지난 공개 요리가 없어요.</p>
      ) : (
        <ul className="foodle-cookbook-grid" aria-label="요리 도감 목록">
          {filtered.map(({ puzzleId, date, title, imageUrl }) => {
            const record = records.get(puzzleId);
            return (
              <li key={puzzleId}>
                <Card className="foodle-journal-card foodle-dish-card">
                  <DishImage key={imageUrl} src={imageUrl} alt="" />
                  <p>{title}</p>
                  <time className="foodle-cookbook-date" dateTime={date}>{date}</time>
                  {record?.date === date && record.success && <DishStars stars={record.stars} />}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function Cookbook({ dishes, snapshotDate }: { dishes: CookbookDish[] | null; snapshotDate: string }) {
  const history = useChefHistory();
  const { loading, refresh } = useArchiveRefresh(snapshotDate, history?.today);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="foodle-shell">
      <div className="foodle-page foodle-journal foodle-cookbook">
        <HistoryHeader current="cookbook">
          <h1 id="cookbook-title" ref={heading} tabIndex={-1} className="foodle-page-title">
            <BookOpen weight="Filled" aria-hidden="true" /> 나의 요리 도감
          </h1>
        </HistoryHeader>
        <main className="foodle-journal-body" aria-labelledby="cookbook-title">
          {dishes ? <CookbookContents dishes={dishes} history={history} /> : (
            <Card className="foodle-journal-card foodle-archive-retry">
              <p role="status">지난 공개 요리를 불러오지 못했어요.</p>
              <FoodleButton appearance="cream" aria-disabled={loading || undefined}
                aria-busy={loading || undefined} onClick={() => { if (!loading) refresh(); }}>
                <Refresh weight="Filled" aria-hidden="true" /> 지난 요리 다시 불러오기
              </FoodleButton>
            </Card>
          )}
        </main>
      </div>
    </div>
  );
}
