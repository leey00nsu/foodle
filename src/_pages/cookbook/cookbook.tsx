"use client";

import { BookOpen, Refresh, Star } from "reicon-react";
import { useEffect, useRef, useState } from "react";

import { cookbookCategories, type CookbookCategory, type CookbookDish } from "@/entities/puzzle";
import { useArchiveRefresh } from "@/features/browse-puzzle-archive";
import { useChefHistory } from "@/features/chef-history";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import {
  archiveRetryClassName, foodlePageClassName, foodleShellClassName,
  journalBodyClassName, journalCardClassName, journalPageClassName, journalTitleClassName,
} from "@/shared/ui/foodle-layout";
import { HistoryHeader } from "@/widgets/foodle-navigation";

function DishStars({ stars }: { stars: number }) {
  return (
    <span className="flex justify-center gap-[.1rem]" role="img" aria-label={`내 별점 ${stars}개`}>
      {[1, 2, 3].map((star) => (
        <Star className="h-auto w-[clamp(.9rem,3vw,1.3rem)] text-[#baa398] data-[earned=true]:foodle-star-glow" key={star} weight="Filled" data-earned={star <= stars} aria-hidden="true" />
      ))}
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
      <Card className={cn(journalCardClassName, "grid gap-2")}>
        <p className="flex flex-wrap items-center gap-[.38rem] text-[.95rem]">
          <span className="rounded-[999px] bg-[#ffebd1] px-[.58rem] py-[.24rem] font-extrabold">지난 공개 요리</span>
          <strong className="ml-1 text-[1.45rem] text-[#793d27]">{dishes.length}개</strong>
        </p>
      </Card>
      {filters.length > 0 && <div className="flex flex-wrap gap-[.4rem]" role="group" aria-label="요리 분류">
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
        <p className="py-4 text-center text-[#734a36]" role="status">아직 지난 공개 요리가 없어요.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-[.6rem] [@media(max-width:390px)]:grid-cols-2" aria-label="요리 도감 목록">
          {filtered.map(({ puzzleId, date, title, imageUrl }) => {
            const record = records.get(puzzleId);
            return (
              <li key={puzzleId}>
                <Card className={cn(journalCardClassName, "h-full gap-[.15rem] px-[.27rem] pt-[.27rem] pb-[.55rem] text-center")}>
                  <DishImage key={imageUrl} className="mb-[.2rem] aspect-[1.45] rounded-[.84rem]" src={imageUrl} alt="" />
                  <p className="px-[.2rem] font-brand text-[clamp(.82rem,2.2vw,1.1rem)] font-extrabold">{title}</p>
                  <time className="text-[.76rem] text-[#734a36] tabular-nums" dateTime={date}>{date}</time>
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
    <div className={foodleShellClassName}>
      <div className={cn(foodlePageClassName, journalPageClassName, "max-w-[45rem]")}>
        <HistoryHeader current="cookbook">
          <h1 id="cookbook-title" ref={heading} tabIndex={-1} className={journalTitleClassName}>
            <BookOpen weight="Filled" aria-hidden="true" /> 나의 요리 도감
          </h1>
        </HistoryHeader>
        <main className={journalBodyClassName} aria-labelledby="cookbook-title">
          {dishes ? <CookbookContents dishes={dishes} history={history} /> : (
            <Card className={cn(journalCardClassName, archiveRetryClassName)}>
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
