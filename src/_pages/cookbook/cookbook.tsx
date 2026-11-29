"use client";

import Image from "next/image";
import { BookOpen, LockKeyhole, Star } from "reicon-react";
import { useEffect, useRef, useState } from "react";

import { cookbookCategories, type CatalogMenu, type CatalogTotals, type CookbookCategory } from "@/entities/puzzle";
import { collectedDishes, useChefHistory } from "@/features/chef-history";
import { Card } from "@/shared/ui/card";
import { DishImage } from "@/shared/ui/dish-image";
import { MotionButton } from "@/shared/ui/motion-button";
import { Skeleton } from "@/shared/ui/skeleton";
import { HistoryHeader } from "@/widgets/foodle-navigation";

function DishStars({ stars }: { stars?: number }) {
  return (
    <span className="foodle-cookbook-stars" role={stars === undefined ? undefined : "img"} aria-label={stars === undefined ? undefined : `별 ${stars}개`} aria-hidden={stars === undefined || undefined}>
      {[1, 2, 3].map((star) => <Star key={star} weight="Filled" data-earned={star <= (stars ?? 0)} aria-hidden="true" />)}
    </span>
  );
}

function CookbookContents({ catalog, totals, history }: {
  catalog: CatalogMenu[];
  totals: CatalogTotals;
  history: NonNullable<ReturnType<typeof useChefHistory>>;
}) {
  const [selected, setSelected] = useState<CookbookCategory | "all">("all");
  const categories = (Object.keys(cookbookCategories) as CookbookCategory[]).filter((category) => totals[category]);
  const total = categories.reduce((sum, category) => sum + (totals[category] ?? 0), 0);
  const membership = new Map(catalog.map(({ id, category }) => [id, category]));
  const dishes = collectedDishes(history.records).filter(({ menu }) => membership.get(menu.id) === menu.category);
  const filtered = selected === "all" ? dishes : dishes.filter(({ menu }) => menu.category === selected);
  const lockedCount = Math.max(0, (selected === "all" ? total : totals[selected] ?? 0) - filtered.length);
  const progress = total ? dishes.length / total * 100 : 0;

  return (
    <>
      <Card className="foodle-journal-card foodle-collection">
        <p><span>도감 수집률</span><strong>{dishes.length} / {total}</strong> <b>({progress.toFixed(1)}%)</b></p>
        <progress aria-label="도감 수집률" value={dishes.length} max={total || 1} />
      </Card>
      <div className="foodle-cookbook-filters" role="group" aria-label="요리 분류">
        {(["all", ...categories] as const).map((category) => (
          <MotionButton
            key={category}
            className="foodle-filter-pill"
            variant="outline"
            aria-pressed={selected === category}
            onClick={() => setSelected(category)}
          >
            {category === "all" ? `전체 (${total})` : `${cookbookCategories[category]} (${totals[category]})`}
          </MotionButton>
        ))}
      </div>
      <p className="sr-only" role="status">발견한 요리 {filtered.length}개, 미발견 요리 {lockedCount}개</p>
      <ul className="foodle-cookbook-grid" aria-label="요리 도감 목록">
        {filtered.map(({ menu, title, imageUrl, stars }) => (
          <li key={menu.id}>
            <Card className="foodle-journal-card foodle-dish-card">
              <DishImage key={imageUrl} src={imageUrl} alt="" />
              <p>{title}</p>
              <DishStars stars={stars} />
            </Card>
          </li>
        ))}
        {Array.from({ length: lockedCount }, (_, index) => (
          <li key={index} aria-hidden="true">
            <Card className="foodle-journal-card foodle-dish-card foodle-dish-locked">
              <div className="foodle-locked-photo"><LockKeyhole weight="Filled" aria-hidden="true" /></div>
              <p>미발견 요리</p>
              <DishStars />
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Cookbook({ catalog, totals }: { catalog: CatalogMenu[]; totals: CatalogTotals }) {
  const history = useChefHistory();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="foodle-shell">
      <div className="foodle-page foodle-journal foodle-cookbook">
        <HistoryHeader date={history?.today} current="cookbook" />
        <main className="foodle-journal-body" aria-labelledby="cookbook-title">
          <div className="foodle-cookbook-intro">
            <div>
              <h1 id="cookbook-title" ref={heading} tabIndex={-1}><BookOpen weight="Filled" aria-hidden="true" /> 나의 요리 도감</h1>
              <p>지금까지 완성한 요리를 모아보세요!</p>
            </div>
            <Image src="/foodle-art/chef-cheer.webp" width={400} height={362} alt="" priority />
          </div>
          {history ? <CookbookContents catalog={catalog} totals={totals} history={history} /> : <Skeleton className="foodle-journal-loading" aria-label="도감을 불러오는 중" role="status" />}
        </main>
      </div>
    </div>
  );
}
