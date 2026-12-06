"use client";

import { useLocale, useTranslations } from "next-intl";
import { displayName } from "@/shared/i18n/display-name";
import { useQuery } from "@tanstack/react-query";
import { Refresh, X } from "reicon-react";
import { useRef, type RefObject } from "react";

import { archiveDetailQuery } from "@/entities/puzzle/api/archive-detail";
import { usePrivateViewRevision } from "@/shared/lib/use-private-view-revision";
import { cn } from "@/shared/lib/utils";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { PublicDishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { archiveRetryClassName, foodleLoadingRegionClassName, leaderboardMessageClassName } from "@/shared/ui/foodle-layout";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { Spinner } from "@/shared/ui/spinner";
import { LeaderboardTable } from "@/widgets/leaderboard-table/leaderboard-table";

const archivePanelClassName = "min-w-0 rounded-2xl border border-[#ecd1b6] bg-[#fffaf1] p-[.65rem]";
const archiveHeadingClassName = "m-0 font-brand text-[1.12rem]/[1.2] font-extrabold text-[#633425]";
const archiveImageClassName = "mx-auto max-w-56 rounded-[.6rem]";

export function ArchiveDialog({ date, label, open, onOpenChange, returnFocus }: {
  date: string;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations("Archive");
  const common = useTranslations("Common");
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent variant="foodle" className="foodle-archive-dialog h-[min(40rem,calc(100dvh-2rem))] w-[min(calc(100%-1.35rem),37rem)] max-w-none grid-rows-[auto_minmax(0,1fr)] overflow-hidden" showCloseButton={false} initialFocus={heading} finalFocus={returnFocus}>
        <DialogClose render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label={common("close")} />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <DialogTitle variant="foodle" className="m-0 mr-10 block min-h-11 content-center text-[clamp(1.1rem,5vw,1.68rem)]/[1.2]" ref={heading} tabIndex={-1} aria-label={t("title", { date: label })}>
          {t.rich("dateTitle", { date: label, time: (chunks) => <time dateTime={date}>{chunks}</time> })}
        </DialogTitle>
        {open && <ArchiveDetailContent key={date} date={date} label={label} heading={heading} />}
      </DialogContent>
    </Dialog>
  );
}

function ArchiveDetailContent({ date, label, heading }: {
  date: string;
  label: string;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const t = useTranslations("Archive");
  const locale = useLocale();
  const play = useTranslations("Play");
  const { revision, visible } = usePrivateViewRevision();
  const query = useQuery({ ...archiveDetailQuery(date, revision), enabled: visible });
  // A previous visit can have a different session's reveal permission.
  const loading = !visible || query.isFetching || !query.isFetchedAfterMount;
  const detail = !loading && query.isSuccess ? query.data : undefined;
  const dish = detail && !detail.locked
    ? { ...detail, title: displayName(locale, detail.title, detail.titleEn) } : undefined;

  return (
    <div className="foodle-archive-body grid grid-cols-1 content-start gap-[.76rem] overflow-y-auto [overflow-anchor:none] [scrollbar-gutter:stable]" role="region" aria-label={t("region")} tabIndex={0}>
      {(loading || detail) && (
        <>
          <div className={cn("foodle-archive-dish", archivePanelClassName)}>
            {dish ? (
              <PublicDishImage className={archiveImageClassName} src={dish.imageUrl} alt={t("targetPhoto", { title: dish.title })} priority />
            ) : (
              <PublicDishImage className={archiveImageClassName} placeholder={loading ? "loading" : "locked"} />
            )}
            {dish && (
              <>
                <h3 className={cn(archiveHeadingClassName, "mt-[.45rem] wrap-anywhere")}>{dish.title}</h3>
                {dish.ingredientLabels.length > 0 && (
                  <ul className="m-0 mt-[.58rem] flex list-none flex-wrap gap-[.36rem] p-0" role="list" aria-label={t("ingredients")}>
                    {dish.ingredientLabels.map((label, index) => {
                      const url = dish.ingredientIconUrls?.[index];
                      return (
                        <li className="flex min-w-0 max-w-full items-center gap-[.24rem] rounded-[999px] border border-[#e8ccad] bg-[#ffefda] px-[.59rem] py-[.31rem] wrap-anywhere text-[.78rem] font-[750] text-[#67372a]" key={index}>
                          {url && <IngredientSprite className="size-6" url={url} />}
                          <span>{displayName(locale, label, dish.ingredientLabelsEn?.[index])}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
            {detail?.locked === true && (
              <p className="sr-only">{t("locked")}</p>
            )}
          </div>
          <section className={cn(archivePanelClassName, "min-h-[8.5rem]")} aria-labelledby="foodle-archive-rank-title">
            <h3 className={cn(archiveHeadingClassName, "mb-[.45rem]")} id="foodle-archive-rank-title">{t("rank")}</h3>
            {detail ? (
              detail.leaderboard.entries.length ? (
                <LeaderboardTable data={detail.leaderboard} caption={t("rankCaption", { date: label })} />
              ) : (
                <p className={leaderboardMessageClassName} role="status">{t("emptyRank")}</p>
              )
            ) : (
              <div className={foodleLoadingRegionClassName}>
                <Spinner label={t("loading")} size="lg" />
              </div>
            )}
          </section>
        </>
      )}
      {detail === null && (
        <p className={leaderboardMessageClassName} role="status">{t("unavailable")}</p>
      )}
      {!loading && query.isError && (
        <div className={archiveRetryClassName}>
          <p role="status">{t("error")}</p>
          <FoodleButton appearance="cream" onClick={() => {
            heading.current?.focus({ preventScroll: true });
            void query.refetch({ cancelRefetch: false });
          }}>
            <Refresh weight="Filled" aria-hidden="true" /> {play("reload")}
          </FoodleButton>
        </div>
      )}
    </div>
  );
}
