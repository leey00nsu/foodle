"use client";

import { Tabs } from "@base-ui/react/tabs";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { displayName } from "@/shared/i18n/display-name";
import { BookOpen, Refresh, Star } from "reicon-react";
import { useEffect, useRef, useState } from "react";

import { STAR_VALUES } from "@/entities/puzzle/model/game-rules";
import { cookbookDishCategories, type CookbookDishCategory, type CookbookSnapshot } from "@/entities/puzzle/model/archive";
import { useArchiveRefresh } from "@/features/browse-puzzle-archive/use-archive-refresh";
import { useChefHistory } from "@/features/chef-history/model/use-chef-history";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { PublicDishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import {
  archiveRetryClassName, foodlePageClassName, foodleShellClassName,
  journalBodyClassName, journalCardClassName, journalPageClassName, journalTitleClassName,
} from "@/shared/ui/foodle-layout";
import { HistoryHeader } from "@/widgets/foodle-navigation/ui/foodle-navigation";

import { cookbookCards } from "./cookbook-cards";

const cookbookTabClassName = "min-w-0 px-2 aria-selected:[--foodle-button-surface:#ffe0b8] aria-selected:[--foodle-button-hover:#ffd897] aria-selected:[--foodle-button-edge:#a25834]";
const cookbookPanelClassName = "grid gap-[.8rem] rounded-xl inert:hidden focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)";

function DishStars({ stars }: { stars: number }) {
  const t = useTranslations("Cookbook");
  return (
    <span className="flex justify-center gap-[.1rem]" role="img" aria-label={t("myStars", { count: stars })}>
      {STAR_VALUES.map((star) => (
        <Star className="h-auto w-[clamp(.9rem,3vw,1.3rem)] text-[#baa398] data-[earned=true]:foodle-star-glow" key={star} weight="Filled" data-earned={star <= stars} aria-hidden="true" />
      ))}
    </span>
  );
}

function CookbookContents({ cards, tab }: {
  cards: ReturnType<typeof cookbookCards>["personal"];
  tab: "personal" | "past";
}) {
  const t = useTranslations("Cookbook");
  const locale = useLocale();
  const format = useFormatter();
  const [selected, setSelected] = useState<CookbookDishCategory | "all">("all");
  const filters = cookbookDishCategories
    .map((category) => ({ category, count: cards.filter((card) => card.category === category).length }))
    .filter(({ count }) => count > 0);
  const active = filters.some(({ category }) => category === selected) ? selected : "all";
  const filtered = active === "all" ? cards : cards.filter(({ category }) => category === active);

  return (
    <>
      <Card className={cn(journalCardClassName, "grid gap-2")}>
        <p className="flex flex-wrap items-center gap-[.38rem] text-[.95rem]">
          <span className="rounded-[999px] bg-[#ffebd1] px-[.58rem] py-[.24rem] font-extrabold">{t(tab === "personal" ? "completedDishes" : "pastDishes")}</span>
          <strong className="ml-1 text-[1.45rem] text-[#793d27]">{t("dishCount", { count: cards.length })}</strong>
        </p>
      </Card>
      <div className="flex flex-wrap gap-[.4rem]" role="group" aria-label={t("categories")}>
        {[{ category: "all", count: cards.length } as const, ...filters].map(({ category, count }) => (
          <FoodleButton
            key={category}
            appearance="filter"
            aria-pressed={active === category}
            onClick={() => setSelected(category)}
          >
            {t("filter", { category: t(category), count })}
          </FoodleButton>
        ))}
      </div>
      {filtered.length === 0 ? (
        <p className="py-4 text-center text-[#734a36]" role="status">{t(tab === "personal" ? "emptyPersonal" : "emptyPast")}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-[.6rem] [@media(max-width:390px)]:grid-cols-2" aria-label={t(tab)}>
          {filtered.map(({ puzzleId, date, title, titleEn, imageUrl, category, isToday, stars }) => (
            <li key={`${date}:${puzzleId}`} className="min-w-0">
              <Card className={cn(journalCardClassName, "h-full gap-[.15rem] px-[.27rem] pt-[.27rem] pb-[.55rem] text-center")}>
                <PublicDishImage key={imageUrl} className="mb-[.2rem] rounded-[.84rem]" src={imageUrl} alt="" />
                <p className="px-[.2rem] font-brand text-[clamp(.82rem,2.2vw,1.1rem)] font-extrabold wrap-anywhere">{displayName(locale, title, titleEn)}</p>
                <p className="flex flex-wrap items-center justify-center gap-x-1 text-[.76rem] text-[#734a36]">
                  {isToday && <span className="rounded-full bg-[#ffebd1] px-1.5 font-extrabold">{t("today")}</span>}
                  <time className="tabular-nums" dateTime={date}>{format.dateTime(new Date(date + "T00:00:00Z"), { dateStyle: "medium", timeZone: "UTC" })}</time>
                </p>
                <p className="text-[.76rem] text-[#734a36]">{t(category)}</p>
                {stars !== null && <DishStars stars={stars} />}
                {stars === 0 && <p className="text-[.76rem] font-bold text-[#872f24]">{t("failed")}</p>}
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
  const t = useTranslations("Cookbook");
  const nav = useTranslations("Navigation");
  const history = useChefHistory();
  const { loading, refresh } = useArchiveRefresh(snapshot.date, history?.today);
  const [retried, setRetried] = useState<ReadonlySet<string>>(() => new Set());
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);
  const missingCompletion = history?.today === snapshot.date && snapshot.dishes && !("currentDishName" in snapshot)
    ? history.records.find((record) => record.date === snapshot.date
      && (!snapshot.currentPuzzleId || record.puzzleId === snapshot.currentPuzzleId))
    : undefined;
  const completionKey = missingCompletion && `${missingCompletion.date}:${missingCompletion.puzzleId}`;
  const needsCompletionRefresh = Boolean(completionKey && !retried.has(completionKey));
  useEffect(() => {
    if (!completionKey || !needsCompletionRefresh || loading) return;

    setRetried((current) => new Set([...current, completionKey]));
    refresh();
  }, [completionKey, needsCompletionRefresh, loading, refresh]);

  const cards = snapshot.dishes ? cookbookCards(snapshot, history) : null;
  const waitingForPersonalCards = !history || (Boolean(completionKey)
    && (needsCompletionRefresh || loading) && !cards?.personal.length);

  return (
    <div className={foodleShellClassName}>
      <div className={cn(foodlePageClassName, journalPageClassName, "max-w-[45rem]")}>
        <HistoryHeader current="cookbook">
          <h1 id="cookbook-title" ref={heading} tabIndex={-1} className={journalTitleClassName}>
            <BookOpen weight="Filled" aria-hidden="true" /> {nav("cookbook")}
          </h1>
        </HistoryHeader>
        <main className={journalBodyClassName} aria-labelledby="cookbook-title">
          {cards ? (
            <Tabs.Root defaultValue="personal" className="grid gap-[.8rem]">
              <Tabs.List aria-label={nav("cookbook")} className="grid grid-cols-2 gap-[.4rem]">
                <Tabs.Tab value="personal" render={<FoodleButton appearance="filter" className={cookbookTabClassName} />}>
                  {t("personal")}
                </Tabs.Tab>
                <Tabs.Tab value="past" render={<FoodleButton appearance="filter" className={cookbookTabClassName} />}>
                  {t("past")}
                </Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value="personal" className={cookbookPanelClassName}>
                {waitingForPersonalCards
                  ? <p className="py-4 text-center text-[#734a36]" role="status">{t("loadingPersonal")}</p>
                  : <CookbookContents tab="personal" cards={cards.personal} />}
              </Tabs.Panel>
              <Tabs.Panel value="past" className={cookbookPanelClassName}>
                <CookbookContents tab="past" cards={cards.past} />
              </Tabs.Panel>
            </Tabs.Root>
          ) : (
            <Card className={cn(journalCardClassName, archiveRetryClassName)}>
              <p role="status">{t("error")}</p>
              <FoodleButton appearance="cream" aria-disabled={loading || undefined}
                aria-busy={loading || undefined} onClick={() => { if (!loading) refresh(); }}>
                <Refresh weight="Filled" aria-hidden="true" /> {t("reload")}
              </FoodleButton>
            </Card>
          )}
        </main>
      </div>
    </div>
  );
}
