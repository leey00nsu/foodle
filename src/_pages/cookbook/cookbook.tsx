"use client";

import { BookOpen, Refresh, Star } from "reicon-react";
import { useEffect, useRef, useState } from "react";

import { STAR_VALUES } from "@/entities/puzzle/model/game-rules";
import { cookbookCategories, type CookbookCategory } from "@/entities/puzzle/model/cookbook-catalog";
import type { CookbookSnapshot } from "@/entities/puzzle/model/archive";
import { useArchiveRefresh } from "@/features/browse-puzzle-archive/use-archive-refresh";
import { useChefHistory } from "@/features/chef-history/model/use-chef-history";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { DishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import {
  archiveRetryClassName, foodlePageClassName, foodleShellClassName,
  journalBodyClassName, journalCardClassName, journalPageClassName, journalTitleClassName,
} from "@/shared/ui/foodle-layout";
import { HistoryHeader } from "@/widgets/foodle-navigation/ui/foodle-navigation";

import { cookbookCards } from "./cookbook-cards";

function DishStars({ stars }: { stars: number }) {
  return (
    <span className="flex justify-center gap-[.1rem]" role="img" aria-label={`내 별점 ${stars}개`}>
      {STAR_VALUES.map((star) => (
        <Star className="h-auto w-[clamp(.9rem,3vw,1.3rem)] text-[#baa398] data-[earned=true]:foodle-star-glow" key={star} weight="Filled" data-earned={star <= stars} aria-hidden="true" />
      ))}
    </span>
  );
}

function CookbookContents({ cards, pastCount }: {
  cards: ReturnType<typeof cookbookCards>;
  pastCount: number;
}) {
  const [selected, setSelected] = useState<CookbookCategory | "all">("all");
  const filters = (Object.keys(cookbookCategories) as CookbookCategory[])
    .map((category) => ({ category, count: cards.filter((card) => card.category === category).length }))
    .filter(({ count }) => count > 0);
  const active = filters.some(({ category }) => category === selected) ? selected : "all";
  const filtered = active === "all" ? cards : cards.filter(({ category }) => category === active);

  return (
    <>
      <Card className={cn(journalCardClassName, "grid gap-2")}>
        <p className="flex flex-wrap items-center gap-[.38rem] text-[.95rem]">
          <span className="rounded-[999px] bg-[#ffebd1] px-[.58rem] py-[.24rem] font-extrabold">지난 공개 요리</span>
          <strong className="ml-1 text-[1.45rem] text-[#793d27]">{pastCount}개</strong>
        </p>
      </Card>
      {filters.length > 0 && <div className="flex flex-wrap gap-[.4rem]" role="group" aria-label="요리 분류">
        {[{ category: "all", count: cards.length } as const, ...filters].map(({ category, count }) => (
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
          {filtered.map(({ puzzleId, date, title, imageUrl, isToday, stars }) => (
            <li key={puzzleId}>
              <Card className={cn(journalCardClassName, "h-full gap-[.15rem] px-[.27rem] pt-[.27rem] pb-[.55rem] text-center")}>
                <DishImage key={imageUrl} className="mb-[.2rem] rounded-[.84rem]" src={imageUrl} alt="" />
                <p className="px-[.2rem] font-brand text-[clamp(.82rem,2.2vw,1.1rem)] font-extrabold">{title}</p>
                <p className="flex flex-wrap items-center justify-center gap-x-1 text-[.76rem] text-[#734a36]">
                  {isToday && <span className="rounded-full bg-[#ffebd1] px-1.5 font-extrabold">오늘</span>}
                  <time className="tabular-nums" dateTime={date}>{date}</time>
                </p>
                {stars !== null && <DishStars stars={stars} />}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Cookbook({ snapshot }: {
  snapshot: CookbookSnapshot | { date: string; currentPuzzleId: null; dishes: null };
}) {
  const history = useChefHistory();
  const { loading, refresh } = useArchiveRefresh(snapshot.date, history?.today);
  const retried = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!history || history.today !== snapshot.date || !snapshot.dishes || snapshot.currentPuzzleId || loading) return;

    const unseen = history.records.filter((record) =>
      record.date === snapshot.date && !retried.current.has(`${record.date}:${record.puzzleId}`),
    );
    if (unseen.length === 0) return;
    for (const record of unseen) retried.current.add(`${record.date}:${record.puzzleId}`);
    refresh();
  }, [history, snapshot, loading, refresh]);

  return (
    <div className={foodleShellClassName}>
      <div className={cn(foodlePageClassName, journalPageClassName, "max-w-[45rem]")}>
        <HistoryHeader current="cookbook">
          <h1 id="cookbook-title" ref={heading} tabIndex={-1} className={journalTitleClassName}>
            <BookOpen weight="Filled" aria-hidden="true" /> 나의 요리 도감
          </h1>
        </HistoryHeader>
        <main className={journalBodyClassName} aria-labelledby="cookbook-title">
          {snapshot.dishes ? <CookbookContents cards={cookbookCards(snapshot, history)} pastCount={snapshot.dishes.length} /> : (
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
