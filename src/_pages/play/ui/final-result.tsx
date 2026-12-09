import { useFormatter, useLocale, useTranslations } from "next-intl";
import { displayName } from "@/shared/i18n/display-name";
import Image from "next/image";
import { AlarmClock, ArrowLeft } from "reicon-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { PublicRecipeResult } from "@/entities/puzzle/ui/recipe-result";
import type { useResultFeedback } from "@/features/result-feedback/model/use-result-feedback";
import { ResultFeedbackDialog } from "@/features/result-feedback/ui/result-feedback-dialog";
import { ResultShareActions } from "@/features/share-result/ui/result-share-actions";
import { SECOND_MS, SECONDS_PER_HOUR, SECONDS_PER_MINUTE } from "@/shared/lib/time-units";
import { msUntilNextKstDay } from "@/shared/lib/kst-date";
import { cn } from "@/shared/lib/utils";
import { PublicDishImage } from "@/shared/ui/dish-image";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodlePageClassName } from "@/shared/ui/foodle-layout";
import { Stars } from "@/entities/puzzle/ui/result-stars";

import { DailyLeaderboardResult } from "./daily-leaderboard";
import { Reveal } from "./play-motion";
import { resultRibbonClassName, resultRibbonTitleClassName } from "./result-ribbon";

const countdownDigitClassName = "min-w-[1.65em] rounded-[.36em] bg-[#fffbeb] pt-[.18em] pb-[.23em] [box-shadow:0_.1rem_.15rem_#9e572028]";

function NextDishCountdown({ date }: { date: string }) {
  const t = useTranslations("Result");
  const format = useFormatter();
  const [seconds, setSeconds] = useState(() => Math.ceil(msUntilNextKstDay(date, new Date()) / SECOND_MS));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function sync() {
      clearTimeout(timer);
      const remaining = msUntilNextKstDay(date, new Date());
      setSeconds(Math.ceil(remaining / SECOND_MS));
      if (remaining > 0) timer = setTimeout(sync, remaining % SECOND_MS || SECOND_MS);
    }

    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [date]);

  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE) % SECONDS_PER_MINUTE;
  const remainder = seconds % SECONDS_PER_MINUTE;
  const digits = (value: number) => format.number(value, { minimumIntegerDigits: 2, useGrouping: false });

  return (
    <section className={cn(
      "grid grid-cols-[1fr_auto_1fr] items-center gap-[clamp(.42rem,2vw,1.3rem)] rounded-2xl border-2 border-[#fffbef] px-[clamp(.55rem,2vw,1.2rem)] py-[.65rem] text-center",
      "bg-[linear-gradient(110deg,#fff0ba,#ffe19a_52%,#ffedc8)] [box-shadow:0_.13rem_.3rem_#9e572016]",
      "[@media(max-width:520px)]:grid-cols-[auto_auto] [@media(max-width:520px)]:justify-center [@media(max-width:520px)]:gap-x-[.6rem]",
    )} aria-labelledby="foodle-countdown-title">
      <h2 id="foodle-countdown-title" className="m-0 flex items-center justify-center gap-[.4em] text-[clamp(.87rem,2.6vw,1.26rem)] font-[850]">
        <AlarmClock className="size-[1.55em] flex-none text-[#b84428]" weight="Filled" aria-hidden="true" /> {t("nextDish")}
      </h2>
      <time
        className="flex items-center gap-[clamp(.11rem,.55vw,.31rem)] font-[family-name:var(--lm-typography-family-sans)] text-[clamp(1.28rem,4.25vw,2.15rem)]/none font-extrabold text-[#713728] tabular-nums"
        dateTime={`PT${hours}H${minutes}M${remainder}S`}
        role="timer"
        aria-label={t("timeLeft", { hours, minutes, seconds: remainder })}
      >
        <span className={countdownDigitClassName} aria-hidden="true">{digits(hours)}</span>
        <b className="text-[#a5442b]" aria-hidden="true">:</b>
        <span className={countdownDigitClassName} aria-hidden="true">{digits(minutes)}</span>
        <b className="text-[#a5442b]" aria-hidden="true">:</b>
        <span className={countdownDigitClassName} aria-hidden="true">{digits(remainder)}</span>
      </time>
      <p className="m-0 text-[clamp(.71rem,1.85vw,.92rem)]/[1.3] font-[720] [@media(max-width:520px)]:col-span-full">
        {t.rich("nextDishSchedule", { br: () => <>{" "}<br className="[@media(max-width:520px)]:hidden" /></> })}
      </p>
    </section>
  );
}

export function FinalResult({ puzzle, progress, header, onBack, playScope, reloadToday, feedback, archived }: {
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  header: ReactNode;
  archived: boolean;
  onBack: () => void;
  playScope: string | null;
  reloadToday: () => void;
  feedback: ReturnType<typeof useResultFeedback>;
}) {
  const t = useTranslations("Result");
  const locale = useLocale();
  const play = useTranslations("Play");
  const archive = useTranslations("Archive");
  const title = useRef<HTMLHeadingElement>(null);
  const { success, stars, attemptsUsed, recipe } = progress;
  const latest = progress.attempts.at(-1);
  const matched = new Map(
    progress.attempts.flatMap(({ slots }) => slots
      .filter(({ correct }) => correct)
      .map(({ slotId, optionId }) => [slotId, optionId])),
  );

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, []);

  return (
    <main className={cn(foodlePageClassName, "min-h-[calc(100svh-2*clamp(.75rem,2.4vw,2rem))] bg-transparent bg-[radial-gradient(ellipse_at_50%_0%,#ffeddb,#fff8ed_60%)] [@media(max-width:520px)]:min-h-[calc(100svh-.8rem)]")} data-result={success ? "success" : "failure"} aria-labelledby="foodle-final-title">
      {header}
      <div className="grid gap-[clamp(.7rem,2vw,1rem)] p-[clamp(.65rem,2.25vw,1.3rem)]">
        <Reveal>
          <div className={cn(resultRibbonClassName, "mx-auto mb-[.4rem] [@media(max-width:520px)]:mb-[.7rem]", !success && "[--ribbon-tail:linear-gradient(#6e3d2e,#a3684d)]")}>
            <h1 id="foodle-final-title" className={cn(resultRibbonTitleClassName, !success && "border-[#c99378] bg-[linear-gradient(#9a6247,#663a2b)]")} tabIndex={-1} ref={title}>
              {archived ? archive(success ? "successTitle" : "failureTitle") : t(success ? "successTitle" : "failureTitle")}
            </h1>
          </div>
          <div className="relative grid grid-cols-[minmax(4rem,.85fr)_minmax(0,2.4fr)] items-center gap-[clamp(.25rem,1.5vw,.8rem)]">
            <Image
              className="h-auto w-[min(100%,12.4rem)] self-end justify-self-center drop-shadow-[0_.2rem_.2rem_#733c261c]"
              src={success ? "/foodle-art/chef-cheer.webp" : "/foodle-art/chef-failure.webp"}
              alt=""
              width={success ? 400 : 480}
              height={success ? 362 : 480}
            />
            <div className={cn(
              "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.42fr)] items-center gap-[clamp(.45rem,2vw,1.35rem)] rounded-[clamp(.9rem,2.5vw,1.65rem)] border border-[#ecd2ba] p-[clamp(.45rem,1.6vw,.85rem)]",
              "bg-[linear-gradient(#fffdf6,#fff5e8)] [box-shadow:inset_0_0_0_2px_#fffaf3,0_.2rem_.48rem_#94502119] [@media(max-width:520px)]:grid-cols-[minmax(0,.9fr)_minmax(0,1.3fr)]",
            )}>
              <figure className="relative m-0 min-w-0">
                <PublicDishImage
                  className="rounded-[clamp(.54rem,1.65vw,.95rem)]"
                  emptyClassName="[@media(max-width:520px)]:px-[.2rem] [@media(max-width:520px)]:text-[.59rem]"
                  src={success ? puzzle.targetImageUrl : latest?.imageUrl}
                  alt={success ? archived ? archive("target") : play("target") : t("lastPhoto")}
                  priority
                />
                {!success && (
                  <figcaption className="mt-1 rounded-[.4rem] bg-[#492c21e8] px-[.12rem] py-[.23rem] text-center text-[clamp(.59rem,1.9vw,.8rem)] font-bold text-[#fffaf1]">
                    {t("lastDish")}
                  </figcaption>
                )}
              </figure>
              <div className="grid min-w-0 justify-items-start gap-[clamp(.19rem,.65vw,.4rem)]">
                {recipe?.title && <h2 className="m-0 wrap-anywhere font-brand text-[clamp(1rem,3.7vw,1.72rem)]/[1.23] font-bold text-[#723425]">{displayName(locale, recipe.title, recipe.titleEn)}</h2>}
                <Stars count={stars ?? 0} />
                <p className="m-0 wrap-anywhere text-[clamp(.76rem,2.5vw,1.15rem)]/[1.35] font-[750] text-[#57362a]">{success ? t("solved", { count: attemptsUsed }) : archived ? archive("failed") : t("failed")}</p>
                {!success && <small className="text-[clamp(.68rem,1.9vw,.88rem)] font-bold text-[#725243]">{t("attemptsUsed", { count: attemptsUsed })}</small>}
              </div>
            </div>
          </div>
        </Reveal>
        {archived && progress.playMode === "daily" && (
          <p className="m-0 text-center text-sm font-bold text-[#725243]">
            {archive("savedDaily")}
          </p>
        )}
        {!archived && (
          <DailyLeaderboardResult key={puzzle.id} puzzle={puzzle} progress={progress} playScope={playScope} reloadToday={reloadToday}
            countdown={<Reveal order={2}><NextDishCountdown date={puzzle.date} /></Reveal>}
          />
        )}
        {recipe && <Reveal order={3}><PublicRecipeResult recipe={recipe} options={puzzle} matched={matched} archived={archived} /></Reveal>}
        <Reveal className="grid w-full max-w-[34rem] grid-cols-2 justify-self-center gap-[.72rem]" order={4}>
          <ResultShareActions puzzle={puzzle} progress={progress} className="col-span-full" />
          <FoodleButton appearance="cream" className="px-2" onClick={onBack}>
            <ArrowLeft weight="Filled" aria-hidden="true" /> <span className="min-w-0 text-balance">{archived ? archive("back") : t("back")}</span>
          </FoodleButton>
          <ResultFeedbackDialog feedback={feedback} />
        </Reveal>
      </div>
    </main>
  );
}
