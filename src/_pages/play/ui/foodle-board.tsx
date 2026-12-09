"use client";

import {
  ArrowRight, ArrowSwapHorizontal, Check, ChefHat, Crown,
  Heart, Play, RotateRight, Sparkles, User,
} from "reicon-react";
import { cva } from "class-variance-authority";
import Image from "next/image";
import { MotionConfig, motion } from "motion/react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { displayName } from "@/shared/i18n/display-name";
import { Link, useRouter } from "@/shared/i18n/navigation";
import { FOODLE_ARCHIVE_RESULT_PATH, FOODLE_HOME_PATH, FOODLE_PLAY_PATH, FOODLE_RECORDS_PATH, FOODLE_RESULT_PATH } from "@/shared/lib/foodle-routes";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from "react";

import type { CookResult, DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { LEGACY_FIVE_SLOT_COUNT, LEGACY_THREE_SLOT_COUNT } from "@/entities/puzzle/model/game-rules";
import { slotIcon } from "@/entities/puzzle/ui/recipe-slot-icon";
import { HeaderBrand, PageControls } from "@/widgets/foodle-navigation/ui/foodle-navigation";
import { LocaleMenu } from "@/widgets/foodle-navigation/ui/locale-menu";
import type { AvailableToday, PlayScreen } from "@/features/play-puzzle/api/play-requests";
import { useCookNetwork, usePlayActions, usePlayStore, usePlayScreen } from "@/features/play-puzzle/model/play-context";
import { correctSelections, missedIngredientIds, requiredSelectionCount, type CookFailure, type PlaySession } from "@/features/play-puzzle/model/play-state";
import { useWelcomeActions, useWelcomePending } from "@/features/play-puzzle/model/welcome";
import { useResultFeedback } from "@/features/result-feedback/model/use-result-feedback";
import { cn } from "@/shared/lib/utils";
import { Card } from "@/shared/ui/card";
import { FoodleButton } from "@/shared/ui/foodle-button";
import {
  foodleHeaderClassName, foodleHeaderControlsClassName,
  foodleLoadingRegionClassName, foodlePageClassName, foodlePageTitleClassName, foodleShellClassName,
} from "@/shared/ui/foodle-layout";
import { Spinner } from "@/shared/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";

import { AttemptHistory } from "./attempt-history";
import { PublicDishImage } from "@/shared/ui/dish-image";
import { FinalResult } from "./final-result";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { ScoreMark } from "@/shared/ui/score-mark";
import { AttemptResultDialog, CookingDialog } from "./play-dialogs";
import { FailureDialog, HelpDialog, HelpTrigger } from "./play-guidance";
import { Reveal } from "./play-motion";

const MotionTag = motion.create(ToggleGroupItem);
type PickerState = Pick<PlaySession, "progress" | "recovery" | "selections">;

const startRuleClassName = "grid content-start place-items-center gap-[.37rem] px-[.3rem] text-[.91rem]/[1.26] font-[760] [@media(max-width:520px)]:text-[.71rem]";
const startRuleImageClassName = "h-auto w-16 max-w-full [@media(max-width:720px)]:w-11";

function StartScreen({ puzzle, start, startButton, help }: {
  puzzle: DailyPuzzle;
  start: () => void;
  startButton: RefObject<HTMLButtonElement | null>;
  help: ReactNode;
}) {
  const nav = useTranslations("Navigation");
  const t = useTranslations("Play");
  return (
    <main className={cn(foodlePageClassName, "max-w-[47rem]")}>
      <section
        className={cn(
          "@container relative isolate h-[clamp(24rem,84cqw,36rem)] bg-[url('/foodle-art/kitchen.webp')] bg-cover bg-position-[center_57%] bg-no-repeat",
          "before:absolute before:inset-0 before:-z-1 before:bg-[radial-gradient(ellipse_at_50%_30%,#fff2d94a_0,transparent_56%)]",
          "[@media(520px<width<=720px)]:h-[clamp(24rem,91vw,35rem)] [@media(max-width:520px)]:h-[clamp(24rem,118vw,33rem)]",
        )}
        aria-labelledby="start-title"
      >
        <div className="absolute top-[.78rem] left-[.78rem] z-3 flex items-center gap-[.4rem]">
          {help}
          <LocaleMenu />
        </div>
        <Reveal className="absolute top-[3.2%] right-[2.8%] z-3 flex items-center gap-[.4rem] [@media(max-width:520px)]:top-[2.4%] [@media(max-width:520px)]:right-[2.5%]"><PageControls /></Reveal>
        <Reveal className="absolute top-[1%] left-[18%] z-2 grid w-[64%] justify-items-center text-center [@media(max-width:520px)]:top-[3.75rem] [@media(max-width:520px)]:left-[11%] [@media(max-width:520px)]:w-[78%]" order={1}>
          <h1 id="start-title" className="m-0 w-[min(88%,25rem)] [@media(max-width:520px)]:w-[91%]">
            <Link href={FOODLE_HOME_PATH} aria-label={nav("home")} className="block rounded-xl focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)">
              <Image className="h-auto w-full drop-shadow-[0_.34rem_.34rem_#53201360]" src="/foodle-art/logo.webp" alt="" width={700} height={513} priority />
            </Link>
          </h1>
          <p className={cn(
            "-mt-[.4rem] inline-flex items-center justify-center gap-[.45rem] rounded-[.39rem_.39rem_1rem_1rem] border-[1.5px] border-[#fff2d7] px-[.78rem] py-[.38rem]",
            "bg-[linear-gradient(#8d5035,#512718)] [box-shadow:0_.15rem_.28rem_#5b210e52]",
            "font-brand text-[clamp(.74rem,2.6cqw,1.15rem)] font-bold whitespace-nowrap text-[#fff4de] [&>svg]:size-[.95em] [&>svg]:text-[#ffd76e]",
          )}>
            <Sparkles weight="Filled" aria-hidden="true" /> {t("homeKicker")} <Sparkles weight="Filled" aria-hidden="true" />
          </p>
          <p className={cn(
            "mt-[.53rem] wrap-anywhere text-[clamp(1.075rem,5cqw,1.8rem)]/[1.42] font-extrabold text-balance text-[#3e231c] text-shadow-[0_0_2px_#fff,0_1px_3px_#fff,0_0_.55rem_#fff,0_0_1.1rem_#fff9ef]",
            "[@media(max-width:520px)]:text-[clamp(.88rem,4.4cqw,1.44rem)]/[1.28] [@media(max-width:390px)]:mt-1.5",
          )}>
            {t.rich(puzzle.ingredients ? "homeDescription" : "legacyHomeDescription", { br: () => <br /> })}
          </p>
        </Reveal>
        <Reveal className="pointer-events-none absolute bottom-[2.8%] left-[4%] z-1 w-[39%] [@media(max-width:520px)]:bottom-[5%] [@media(max-width:520px)]:left-[2%] [@media(max-width:520px)]:w-[47%]" order={2}>
          <Image className="h-auto w-full drop-shadow-[0_.27rem_.22rem_#51290c66]" src="/foodle-art/chef-welcome.webp" alt="" width={450} height={561} priority />
        </Reveal>
        <Reveal className="absolute right-[5.5%] bottom-[12.5%] z-1 w-[28%] [@media(max-width:520px)]:right-[8%] [@media(max-width:520px)]:bottom-[18%] [@media(max-width:520px)]:w-[30%]" order={3}>
          <figure className={cn(
            "m-0 rounded-[.8rem] bg-[#fff9ed] p-[.48rem] [box-shadow:.3rem_.45rem_1.1rem_#4b241e70] [transform:rotate(12deg)]",
            "[@media(max-width:520px)]:rounded-[.58rem] [@media(max-width:520px)]:p-[.28rem]",
          )}>
            <PublicDishImage key={puzzle.targetImageUrl} className="rounded-[.41rem]" src={puzzle.targetImageUrl} alt={t("target")} priority />
          </figure>
        </Reveal>
        <Reveal className="absolute inset-x-[8%] bottom-4 z-3 text-center" order={4}>
          <FoodleButton
            ref={startButton} appearance="gold" onClick={start} size="large"
            className="w-[min(100%,21rem)] px-[clamp(.6rem,4cqw,1.8rem)] py-3 text-[clamp(1.125rem,6cqw,1.6rem)]/[1.25] whitespace-nowrap [--foodle-button-large-height:clamp(3.7rem,23cqw,5.175rem)] [&_svg]:size-[1.25em]"
          >
            <Play weight="Filled" aria-hidden="true" /> {t("start")}
          </FoodleButton>
        </Reveal>
      </section>
      <Reveal className={cn(
        "relative isolate grid grid-cols-3 bg-[linear-gradient(#ffefe0,#fff7ec)] px-[1.1rem] pt-[1.8rem] pb-[1.3rem] text-center",
        "before:absolute before:inset-x-0 before:bottom-[99%] before:-z-1 before:h-4",
        "before:[background:radial-gradient(ellipse_at_bottom_center,#ffefe0_68%,transparent_72%)_repeat-x_center/3rem_1.08rem]",
        "[@media(max-width:520px)]:px-2 [@media(max-width:520px)]:pt-[1.65rem] [@media(max-width:520px)]:pb-4",
      )} order={5}>
        <div className={startRuleClassName}>
          <Image className={startRuleImageClassName} src="/foodle-art/start-daily.webp" alt="" width={160} height={160} unoptimized />
          <p className="wrap-anywhere">{t("dailyDish")}</p>
        </div>
        <div className={cn(startRuleClassName, "[border-left:1px_dashed_#d2a588]")}>
          <Image className={startRuleImageClassName} src="/foodle-art/start-ingredients.webp" alt="" width={160} height={160} unoptimized />
          <p className="wrap-anywhere">{t(puzzle.ingredients ? "chooseIngredientCount" : "chooseTagCount", { count: requiredSelectionCount(puzzle) })}</p>
        </div>
        <div className={cn(startRuleClassName, "[border-left:1px_dashed_#d2a588]")}>
          <Image className={startRuleImageClassName} src="/foodle-art/start-tries.webp" alt="" width={160} height={160} unoptimized />
          <p className="wrap-anywhere">{t("finishInThree")}</p>
        </div>
      </Reveal>
    </main>
  );
}

function AttemptsMeter({ progress }: { progress: PuzzleProgress }) {
  const t = useTranslations("Play");
  const total = progress.attemptsUsed + progress.remainingAttempts;

  return (
    <div className="flex flex-wrap items-center justify-center gap-[.46rem] text-[.86rem] text-[#49281e] [@media(max-width:520px)]:gap-[.3rem] [@media(max-width:520px)]:text-[.72rem]" aria-live="polite">
      <span className="flex flex-wrap items-center gap-[.31rem]" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <Heart className="h-auto w-[clamp(1.13rem,3.2vw,1.65rem)] text-[#baa398] data-[open=true]:text-[#df4960] data-[open=true]:drop-shadow-[0_1px_#96243a51]" weight="Filled" key={index} data-open={index < progress.remainingAttempts} />
        ))}
      </span>
      <span>{t.rich("attemptMeter", { remaining: progress.remainingAttempts, total, strong: (chunks) => <strong>{chunks}</strong> })}</span>
    </div>
  );
}

const playSurfaceClassName = "bg-transparent bg-[radial-gradient(ellipse_at_10%_10%,#fff8ee,#fff2e4)]";

function PlayHeader({ help, result, archiveDate, loading = false }: {
  help?: ReactNode;
  result?: boolean;
  archiveDate?: string;
  loading?: boolean;
}) {
  const t = useTranslations("Play");
  const archive = useTranslations("Archive");
  const format = useFormatter();
  const Header = loading ? "header" : Reveal;
  return (
    <Header className={foodleHeaderClassName}>
      <HeaderBrand plain={loading} />
      <span className={foodlePageTitleClassName}>
        {result ? <Check weight="Filled" color="#fff" aria-hidden="true" /> : <ChefHat weight="Filled" aria-hidden="true" />}
        {archiveDate ? (
          <span className="grid gap-px">
            <span>{archive(result ? "resultTitle" : "boardTitle")}</span>
            <time className="text-[.76em]" dateTime={archiveDate}>{format.dateTime(
              new Date(archiveDate + "T00:00:00Z"), { dateStyle: "medium", timeZone: "UTC" },
            )}</time>
          </span>
        ) : t(result ? "result" : "today")}
      </span>
      {!loading && (
        <div className={foodleHeaderControlsClassName}>
          <PageControls />
          {help}
        </div>
      )}
    </Header>
  );
}

const ingredientTagStyles = cva([
  "inline-flex h-auto w-full shrink-0 items-center justify-center gap-[.3rem] rounded-[999px] border border-(--slot-edge) px-[.55rem] py-[.35rem]",
  "wrap-anywhere text-center font-[710] whitespace-normal text-[#4e291f] outline-none [&>span]:min-w-0",
  "bg-(--tag-background) [--tag-background:#fffcf5e8] [&:hover:not(:disabled)]:bg-[var(--tag-hover,#fff0d7)]",
  "data-disabled:opacity-50 disabled:pointer-events-none disabled:opacity-50",
], {
  variants: {
    picker: {
      slot: "min-h-8 text-xs/[1.16] [@media(max-width:520px)]:min-h-[2.14rem] [@media(max-width:520px)]:text-[.72rem]/[1.16]",
      ingredient: "min-h-11 text-[.82rem]/[1.16]",
      pixel: "relative grid min-h-[5.75rem] min-w-0 grid-rows-[1fr_auto] content-center place-items-center gap-[.18rem] rounded-[.92rem] px-[.14rem] py-[.38rem] text-[.82rem]/[1.16]",
    },
    status: {
      available: "focus-visible:ring-3 focus-visible:ring-ring",
      selected: "border-[#a25834] [--tag-background:#ffe0b8] [box-shadow:inset_0_0_0_1px_#b3673b]",
      correct: "border-[#80b281] text-[#265937] [--tag-background:#e4f1df] data-disabled:opacity-100 disabled:opacity-100",
      missed: "border-[#ce8585] text-[#872e2c] [--tag-background:#fce8e3]",
      missedSelected: "border-[#87372e] text-[#872e2c] [--tag-background:#f9cbc0] [--tag-hover:var(--tag-background)] [box-shadow:inset_0_0_0_1px_#87372e]",
    },
  },
  compoundVariants: [
    { picker: ["ingredient", "pixel"], className: "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)" },
    { picker: ["ingredient", "pixel"], status: "missed", className: "data-disabled:opacity-100 disabled:opacity-100" },
    {
      status: ["selected", "missedSelected", "correct"],
      className: "[@media(hover:hover)]:[&[aria-pressed=true]:hover:not(:disabled,[aria-disabled=true])]:bg-[#ffd897]",
    },
  ],
});

function IngredientPicker({ puzzle, session, onChange }: {
  puzzle: DailyPuzzle;
  session: PickerState;
  onChange: (ids: string[]) => void;
}) {
  const t = useTranslations("Play");
  const locale = useLocale();
  const reduced = useReducedMotionPreference();
  const { progress, recovery, selections } = session;
  const selected = selections.map(({ optionId }) => optionId);
  const locked = correctSelections(puzzle, progress);
  const missed = missedIngredientIds(progress);
  const full = selected.length >= requiredSelectionCount(puzzle);
  const pixelMode = puzzle.ingredients?.some((ingredient) => "iconUrl" in ingredient);
  const revealedLabels = new Map(
    progress.attempts.flatMap((attempt) => attempt.slots.map(({ optionId, label, labelEn }) => [
      optionId, displayName(locale, label ?? "", labelEn) || undefined,
    ] as const)),
  );

  return (
    <Reveal className="mx-[.85rem] rounded-2xl border border-(--foodle-line) bg-[#fffbf5b8] p-[.64rem] [@media(max-width:520px)]:mx-[.33rem] [@media(max-width:520px)]:p-[.36rem]" order={3}>
      <ToggleGroup
        aria-label={t("chooseIngredients")}
        className={cn(
          "grid w-full grid-cols-4 gap-[.4rem] [--slot-edge:var(--foodle-line)] [@media(max-width:520px)]:gap-[.33rem]",
          !pixelMode && "[@media(max-width:520px)]:grid-cols-3",
        )}
        multiple
        value={selected}
        onValueChange={onChange}
        disabled={progress.completed || Boolean(recovery)}
      >
        {puzzle.ingredients?.map((ingredient, index) => {
          const { id } = ingredient;
          const pixel = "iconUrl" in ingredient ? ingredient : undefined;
          const label = "label" in ingredient ? displayName(locale, ingredient.label, ingredient.labelEn) : revealedLabels.get(id);
          const name = label ?? t("ingredientNumber", { count: index + 1 });
          const revealOrder = progress.attempts.at(-1)?.slots.findIndex(({ optionId }) => optionId === id) ?? 0;
          const fixed = locked.some(({ optionId }) => optionId === id);
          const wrong = missed.has(id);
          const isSelected = selected.includes(id);
          const disabled = fixed || wrong || (full && !isSelected);

          return (
            <MotionTag
              type="button"
              unstyled
              className={ingredientTagStyles({
                picker: pixelMode ? "pixel" : "ingredient",
                status: fixed ? "correct" : wrong ? "missed" : isSelected ? "selected" : "available",
              })}
              key={id}
              value={id}
              disabled={disabled}
              data-fixed={fixed}
              data-missed={wrong}
              aria-label={fixed ? t("fixedName", { name }) : wrong ? t("wrongName", { name }) : name}
              aria-description={pixel && !label ? t("hiddenLength", { count: pixel.labelLength }) : undefined}
              whileTap={reduced || disabled || progress.completed || recovery ? undefined : { scale: 0.94, y: 2 }}
              transition={{ type: "spring", stiffness: 540, damping: 29 }}
            >
              {(fixed || wrong) && <ScoreMark correct={fixed} className={pixelMode ? "absolute top-[.35rem] right-[.35rem]" : undefined} />}
              {pixel ? (
                <>
                  <IngredientSprite key={pixel.iconUrl} url={pixel.iconUrl} />
                  {label ? (
                    <motion.span
                      className="text-xs/[1.1]"
                      initial={reduced ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduced ? 0 : 0.22, delay: reduced ? 0 : Math.max(0, revealOrder) * 0.045 }}
                    >
                      {label}
                    </motion.span>
                  ) : (
                    <span className="flex min-h-[.825rem] max-w-full flex-wrap content-center justify-center gap-[.14rem]" aria-hidden="true">
                      {Array.from({ length: pixel.labelLength }, (_, block) => <span className="size-[.38rem] rounded-[1px] bg-[#a27150]" key={block} />)}
                    </span>
                  )}
                </>
              ) : <span>{label}</span>}
            </MotionTag>
          );
        })}
      </ToggleGroup>
    </Reveal>
  );
}

const slotColors = [
  "[--slot-bg:#fbe0dc] [--slot-edge:#e5aa9f] [--slot-icon:#a54d3a]",
  "[--slot-bg:#fff0c9] [--slot-edge:#e3c979] [--slot-icon:#966409]",
  "[--slot-bg:#ffead3] [--slot-edge:#ecc5a2] [--slot-icon:#9e5e36]",
  "[--slot-bg:#f1e4f6] [--slot-edge:#c7acdb] [--slot-icon:#7e497f]",
  "[--slot-bg:#e2f0e0] [--slot-edge:#b5cdae] [--slot-icon:#46724a]",
];

function LegacySlotPicker({ puzzle, session, choose }: {
  puzzle: DailyPuzzle;
  session: PickerState;
  choose: (slotId: string, optionId?: string) => void;
}) {
  const t = useTranslations("Play");
  const locale = useLocale();
  const { progress, recovery, selections } = session;
  const locked = correctSelections(puzzle, progress);
  const latest = progress.attempts.at(-1);
  const reduced = useReducedMotionPreference();

  return (
    <section
      className={cn(
        "mx-[.85rem] grid grid-cols-3 items-stretch gap-[.48rem] rounded-2xl border border-[#fffaf5] bg-[#fffbf5b8] p-[.45rem]",
        "[@media(max-width:520px)]:mx-[.33rem] [@media(max-width:520px)]:gap-[.33rem] [@media(max-width:520px)]:p-[.29rem]",
        puzzle.slots.length === LEGACY_FIVE_SLOT_COUNT && "[@media(width>720px)]:grid-cols-5 [@media(max-width:360px)]:grid-cols-2",
      )}
      aria-label={t("chooseIngredients")}
    >
      {puzzle.slots.map((slot, index) => {
        const selection = selections.find(({ slotId }) => slotId === slot.id)?.optionId;
        const fixed = locked.some(({ slotId }) => slotId === slot.id);
        const missed = latest?.slots.find(({ slotId, correct }) => slotId === slot.id && !correct)?.optionId;
        const labelId = "foodle-slot-" + index;
        const Icon = slotIcon(slot.label);

        return (
          <Reveal key={slot.id} order={3 + index}>
            <Card
              className={cn(
                "h-full justify-start gap-[.4rem] rounded-[.86rem] p-[.63rem_.39rem_.45rem] text-[#4b2a20] [@media(max-width:520px)]:p-[.43rem_.27rem_.36rem]",
                "border-[color-mix(in_srgb,var(--slot-edge)_55%,white)] bg-(--slot-bg) bg-[linear-gradient(#ffffff65,transparent_65%)]",
                slotColors[index] ?? slotColors[0],
              )}
            >
              <div className="flex flex-col items-center justify-center gap-[.165rem] text-center">
                <Icon className="size-[1.36rem] text-(--slot-icon)" weight="Filled" aria-hidden="true" />
                <h2 id={labelId} className="m-0 text-[.92rem]/[1.18] font-[790] [@media(max-width:520px)]:text-[.84rem]">{displayName(locale, slot.label, slot.labelEn)}</h2>
                {fixed && <ScoreMark correct label={t("fixed")} />}
              </div>
              <ToggleGroup
                aria-labelledby={labelId}
                className="grid w-full min-w-0 gap-[.24rem]"
                orientation="vertical"
                value={selection ? [selection] : []}
                onValueChange={([option]) => choose(slot.id, option)}
                disabled={fixed || progress.completed || Boolean(recovery)}
              >
                {slot.options.map((option) => {
                  const name = displayName(locale, option.label, option.labelEn);
                  const selected = selection === option.id;
                  const fixedSelection = fixed && selected;
                  const wrong = !fixed && missed === option.id;

                  return (
                    <MotionTag
                      type="button"
                      unstyled
                      className={cn(
                        ingredientTagStyles({
                          picker: "slot",
                          status: fixedSelection ? "correct" : wrong ? selected ? "missedSelected" : "missed" : selected ? "selected" : "available",
                        }),
                        puzzle.slots.length === LEGACY_THREE_SLOT_COUNT && "[@media(max-width:520px)]:min-h-11",
                      )}
                      key={option.id}
                      value={option.id}
                      data-fixed={fixedSelection}
                      data-missed={wrong}
                      aria-label={fixedSelection ? t("fixedName", { name }) : wrong ? t("previousWrongName", { name }) : undefined}
                      whileTap={reduced || fixed || progress.completed || recovery ? undefined : { scale: 0.94, y: 2 }}
                      transition={{ type: "spring", stiffness: 540, damping: 29 }}
                    >
                      {(fixedSelection || wrong) && <ScoreMark correct={fixedSelection} />}
                      <span>{name}</span>
                    </MotionTag>
                  );
                })}
              </ToggleGroup>
            </Card>
          </Reveal>
        );
      })}
    </section>
  );
}

function DishPolaroid({ imageUrl, latest, archive }: { imageUrl?: string | null; latest?: CookResult; archive: boolean }) {
  const t = useTranslations("Play");
  const archiveCopy = useTranslations("Archive");
  const target = archive ? archiveCopy("target") : t("target");
  return (
    <figure className="relative m-0 rounded-[clamp(.72rem,2.5vw,1.35rem)] border-2 border-[#fffdf7] bg-[#fff8ed] p-[clamp(.3rem,1.15vw,.68rem)] [box-shadow:0_.17rem_#e9c6ae,0_.31rem_.6rem_#71401c24]">
      <figcaption className={cn(
        "mx-auto mb-[.36rem] flex w-fit max-w-full items-center justify-center gap-[clamp(.18rem,.7vw,.36rem)] rounded-[.78rem] border px-[clamp(.33rem,1.4vw,.8rem)] py-[.37rem]",
        "text-center text-[clamp(.66rem,2.7vw,1.05rem)]/[1.17] font-[850] text-[#522b20] [box-shadow:0_2px_4px_#57291f2f,inset_0_1px_#fff] [&>svg]:size-[1.13em] [&>svg]:flex-none",
        latest
          ? "border-[#ead3bf] bg-[linear-gradient(#fffaf5,#f8eadc)] [&>svg]:text-[#744335]"
          : "border-[#eed29b] bg-[linear-gradient(#fff9dc,#ffedbd)] [&>svg]:text-[#98600a]",
      )}>
        {latest ? (
          <><User weight="Filled" aria-hidden="true" /> {t("myDish")} <small className="text-[.78em] text-[#744335]">{t("attemptNumber", { count: latest.attemptNumber })}</small></>
        ) : (
          <><Crown weight="Filled" aria-hidden="true" /> {target}</>
        )}
      </figcaption>
      <PublicDishImage
        className="rounded-[clamp(.46rem,1.75vw,.9rem)]"
        key={latest?.submissionId ?? imageUrl}
        src={imageUrl}
        alt={latest ? t("attemptPhoto", { count: latest.attemptNumber }) : target}
        priority={!latest}
      />
    </figure>
  );
}

const playActionButtonClassName = "min-w-[min(100%,14rem)]";
const playActionMessageClassName = "m-0 text-[.77rem] font-[650]";
const unavailableCardClassName = "grid justify-items-center gap-[.58rem] border-none border-current bg-transparent bg-position-[0px_0px] px-4 py-8 text-center has-[>img:first-child]:pt-8";
const unavailableTitleClassName = "m-0 font-brand text-[1.3rem]";

function GameBoard({ today: { puzzle, progress }, source }: AvailableToday) {
  const t = useTranslations("Play");
  const router = useRouter();
  const archive = source.mode === "archive";
  const { completeWelcome, deferWelcome } = useWelcomeActions();
  const ingredientMode = Boolean(puzzle.ingredients);
  const selectionCount = requiredSelectionCount(puzzle);
  const pickerReveals = ingredientMode ? 1 : puzzle.slots.length;
  const { choose, chooseIngredients, submit, recheck, dismissResult } = usePlayActions(source);
  const selections = usePlayStore((state) => state.selections);
  const recovery = usePlayStore((state) => state.recovery);
  const request = usePlayStore((state) => state.request);
  const { pending, failure: error } = useCookNetwork(source, recovery?.submissionId);
  const cooking = Boolean(request) || pending;
  const attemptResultId = usePlayStore((state) => state.attemptResultId);
  const session = { selections, progress, recovery };
  const [manualHelp, setManualHelp] = useState(false);
  const [dismissedFailure, setDismissedFailure] = useState<CookFailure>();
  const [comparison, setComparison] = useState<{ attempt: CookResult; trigger: HTMLButtonElement; open: boolean }>();
  const cookButton = useRef<HTMLButtonElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const resultButton = useRef<HTMLButtonElement>(null);
  const playTitle = useRef<HTMLHeadingElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const latest = progress.attempts.at(-1);
  const attemptResultOpen = Boolean(attemptResultId && latest?.submissionId === attemptResultId);
  const failureOpen = Boolean(error && error !== dismissedFailure);
  const errorAction = error?.kind === "image-unavailable" && error.retryWithSelections && selections.length === selectionCount ? { label: t("retry"), run: submit }
    : error?.kind === "uncertain" ? { label: t("recheck"), run: recheck } : undefined;

  const focusOnEntry = useEffectEvent(() => {
    if (resultButton.current) {
      resultButton.current.scrollIntoView({ block: "center" });
      resultButton.current.focus({ preventScroll: true });
    } else if (!cooking && !attemptResultOpen && !failureOpen && !comparison?.open) {
      playTitle.current?.focus({ preventScroll: true });
    }
  });
  useEffect(() => focusOnEntry(), []);

  function focusAfterAttempt() {
    if (cookButton.current && !cookButton.current.disabled) return cookButton.current;
    const enabledChoice = choices.current?.querySelector<HTMLButtonElement>(
      'button[data-slot="toggle-group-item"]:not(:disabled):not([aria-disabled="true"])',
    );
    return enabledChoice ?? helpButton.current ?? true;
  }

  function changeHelpOpen(open: boolean) {
    setManualHelp(open);
    if (!open) deferWelcome();
  }

  return (
    <HelpDialog puzzle={puzzle} archive={archive} open={manualHelp} onOpenChange={changeHelpOpen}
      onStart={() => { completeWelcome(); setManualHelp(false); }} returnFocus={() => helpButton.current ?? true}
    >
      <main className={cn(foodlePageClassName, playSurfaceClassName)}>
        <PlayHeader help={<HelpTrigger buttonRef={helpButton} />} archiveDate={archive ? source.date : undefined} />
        <section className="grid gap-[clamp(.85rem,2vw,1.2rem)] px-[clamp(.55rem,2.1vw,1.3rem)] pt-[clamp(.65rem,2vw,1.15rem)] pb-[.9rem]" aria-labelledby="play-title">
          <Reveal className="grid justify-items-center gap-[.4rem]" order={1}>
            <div className={cn(
              "relative isolate grid w-[min(100%,38rem)] grid-cols-[clamp(3.8rem,14vw,7.2rem)_minmax(0,1fr)] items-center pr-[clamp(.75rem,4.4vw,2.4rem)] pl-2",
              "before:absolute before:-z-1 before:inset-[14%_0_6%_5%] before:rounded-[2.4rem_2.1rem_2.6rem_1.8rem] before:border-2 before:border-[#fffdf5]",
              "before:bg-[linear-gradient(#fffaf0,#fff0dc)] before:[box-shadow:0_.28rem_#edc5ad,0_.5rem_.85rem_#81411814]",
            )}>
              <Image className="h-auto w-full drop-shadow-[0_2px_1px_#75401a26]" src="/foodle-art/chef-cheer.webp" alt="" width={400} height={362} />
              <h1 id="play-title" className="m-0 text-center text-balance font-brand text-[clamp(1.22rem,5.45vw,2.55rem)]/[1.16] tracking-[-.045em] text-[#57281f]" ref={playTitle} tabIndex={-1}>{t("recreate")}</h1>
            </div>
            <AttemptsMeter progress={progress} />
          </Reveal>
          <Reveal className={cn("relative justify-self-center", latest ? "grid w-full grid-cols-2 gap-[clamp(.64rem,2.5vw,1.25rem)]" : "w-[min(100%,29rem)]")} order={2}>
            <DishPolaroid archive={archive} imageUrl={puzzle.targetImageUrl} />
            {latest && (
              <>
                <span className="pointer-events-none absolute top-1/2 left-1/2 z-2 grid aspect-square w-[clamp(1.4rem,5vw,2.6rem)] -translate-1/2 place-items-center rounded-[50%] border border-[#fffdf5] bg-[linear-gradient(#fffaf3,#f6e2cb)] text-[#763e2d] [box-shadow:0_.15rem_.38rem_#5c2e1940]" aria-hidden="true">
                  <ArrowSwapHorizontal className="h-auto w-[62%]" weight="Filled" />
                </span>
                <DishPolaroid archive={archive} imageUrl={latest.imageUrl} latest={latest} />
              </>
            )}
          </Reveal>
        </section>

        <div ref={choices}>
          {ingredientMode ? (
            <IngredientPicker puzzle={puzzle} session={session} onChange={chooseIngredients} />
          ) : (
            <LegacySlotPicker puzzle={puzzle} session={session} choose={choose} />
          )}
        </div>

        <Reveal className="grid justify-items-center gap-[.35rem] px-[.9rem] pt-3 pb-[.7rem] text-center" order={3 + pickerReveals}>
          {error && !failureOpen && <p className={cn(playActionMessageClassName, "rounded-[.65rem] bg-[#ffe4df] px-[.7rem] py-2 text-[#862121]")} role="alert">{t(error.messageKey)}</p>}
          {progress.completed ? (
            <FoodleButton ref={resultButton} appearance="cocoa" size="large" className={playActionButtonClassName} onClick={() => router.push(archive
              ? { pathname: FOODLE_ARCHIVE_RESULT_PATH, params: { date: source.date } } : FOODLE_RESULT_PATH)}>
              {t("openResult")} <ArrowRight weight="Filled" aria-hidden="true" />
            </FoodleButton>
          ) : recovery && !cooking ? (
            <FoodleButton ref={cookButton} appearance="cocoa" size="large" className={playActionButtonClassName} onClick={recheck}><RotateRight weight="Filled" aria-hidden="true" /> {t("recheck")}</FoodleButton>
          ) : (
            <>
              <FoodleButton ref={cookButton} appearance="cocoa" size="large" className={playActionButtonClassName} disabled={cooking || Boolean(recovery) || selections.length !== selectionCount}
                aria-busy={cooking || undefined} onClick={submit}>
                {cooking ? <Spinner /> : <ChefHat weight="Filled" aria-hidden="true" />} {t("cook")}
              </FoodleButton>
              <p className={cn(playActionMessageClassName, "text-[#795340]")} role="status">{t("selectionCount", { selected: selections.length, count: selectionCount })}</p>
            </>
          )}
        </Reveal>

        <Reveal className="px-[.9rem] pb-[.9rem] [@media(max-width:520px)]:px-[.45rem] [@media(max-width:520px)]:pb-[.52rem]" order={4 + pickerReveals}>
          <AttemptHistory puzzle={puzzle} attempts={progress.attempts}
            onCompare={(attempt, trigger) => setComparison({ attempt, trigger, open: true })}
          />
        </Reveal>
        {comparison && (
          <AttemptResultDialog
            key={comparison.attempt.submissionId}
            puzzle={puzzle}
            attempt={comparison.attempt}
            previousAttempt
            open={comparison.open}
            onDismiss={() => setComparison({ ...comparison, open: false })}
            returnFocus={() => comparison.trigger}
          />
        )}
        {!progress.completed && latest && (
          <AttemptResultDialog
            key={latest.submissionId}
            puzzle={puzzle}
            attempt={latest}
            open={attemptResultOpen}
            onDismiss={dismissResult}
            returnFocus={focusAfterAttempt}
          />
        )}
        {!progress.completed && !attemptResultOpen && !failureOpen && (
          <CookingDialog open={cooking} returnFocus={cookButton} />
        )}
        {error && (
          <FailureDialog
            failure={error}
            open={failureOpen}
            onDismiss={() => setDismissedFailure(error)}
            action={errorAction}
            returnFocus={focusAfterAttempt}
          />
        )}
      </main>
    </HelpDialog>
  );
}

function PuzzleLoadFailure({ reload, archive }: { reload: () => void; archive: boolean }) {
  const t = useTranslations("Play");
  const [open, setOpen] = useState(true);
  const archiveCopy = useTranslations("Archive");
  const retryButton = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Card className={unavailableCardClassName}>
        <h1 className={unavailableTitleClassName}>{t("loadTitle")}</h1>
        <p role={open && !archive ? undefined : "alert"}>{archive ? archiveCopy("loadError") : t("loadError")}</p>
        <FoodleButton ref={retryButton} appearance="cream" onClick={reload}><RotateRight weight="Filled" aria-hidden="true" /> {t("reload")}</FoodleButton>
      </Card>
      {!archive && <FailureDialog
        failure={{ kind: "load", messageKey: "loadError" }}
        open={open}
        onDismiss={() => setOpen(false)}
        action={{ label: t("reload"), run: reload }}
        returnFocus={() => retryButton.current ?? true}
      />}
    </>
  );
}

function BoardFallback({ page, screen, reload, archiveDate }: {
  page: "home" | "game" | "result";
  screen: Exclude<PlayScreen, AvailableToday>;
  archiveDate?: string;
  reload: () => void;
}) {
  const t = useTranslations("Play");
  const archive = useTranslations("Archive");
  return (
    <main className={cn(foodlePageClassName, playSurfaceClassName, "flex min-h-[21rem] flex-col")}>
      {page === "home" ? (
        <header className={foodleHeaderClassName}>
          <HeaderBrand plain />
        </header>
      ) : (
        <PlayHeader result={page === "result"} archiveDate={archiveDate} loading={screen.status === "loading"} />
      )}
      {screen.status === "loading" ? (
        <div className={`${foodleLoadingRegionClassName} flex-1`}>
          <Spinner label={archiveDate ? archive("loadingPlay") : t("loading")} size="lg" />
        </div>
      ) : screen.status === "error" ? <PuzzleLoadFailure reload={reload} archive={Boolean(archiveDate)} /> : (
        <Card className={unavailableCardClassName}>
          <Image src="/foodle-art/chef-retry.webp" alt="" width={100} height={108} />
          {archiveDate ? (
            <h1 className={unavailableTitleClassName}>{archive(screen.status === "not-ready" ? "notReady" : "playUnavailable")}</h1>
          ) : (
            <>
              <h1 className={unavailableTitleClassName}>{t("unavailableTitle")}</h1>
              <p role="status">{t("unavailable")}</p>
              <FoodleButton appearance="cream" onClick={reload}><RotateRight weight="Filled" aria-hidden="true" /> {t("reload")}</FoodleButton>
            </>
          )}
        </Card>
      )}
      {archiveDate && screen.status !== "loading" && (
        <FoodleButton appearance="cream" className="mx-auto mb-5" asChild>
          <Link href={FOODLE_RECORDS_PATH}>{archive("back")}</Link>
        </FoodleButton>
      )}
    </main>
  );
}

export function FoodleRouteFrame({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className={foodleShellClassName}>{children}</div>
    </MotionConfig>
  );
}

function HomeStart({ puzzle, completed }: { puzzle: DailyPuzzle; completed: boolean }) {
  const router = useRouter();
  const welcomePending = useWelcomePending();
  const { completeWelcome, deferWelcome } = useWelcomeActions();
  const [manualHelp, setManualHelp] = useState(false);
  const startButton = useRef<HTMLButtonElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const open = manualHelp || (welcomePending && !completed);

  const focusOnEntry = useEffectEvent(() => {
    if (!open) startButton.current?.focus({ preventScroll: true });
  });
  useEffect(() => focusOnEntry(), []);

  function start() {
    router.push(completed ? FOODLE_RESULT_PATH : FOODLE_PLAY_PATH);
  }

  return (
    <HelpDialog
      puzzle={puzzle}
      open={open}
      onOpenChange={(next) => { setManualHelp(next); if (!next) deferWelcome(); }}
      onStart={() => { completeWelcome(); setManualHelp(false); start(); }}
      returnFocus={() => helpButton.current ?? true}
    >
      <StartScreen puzzle={puzzle} start={start} startButton={startButton}
        help={<HelpTrigger buttonRef={helpButton} />}
      />
    </HelpDialog>
  );
}

export function FoodleHome() {
  const { screen, reload, archiveDate } = usePlayScreen();

  return (
    <FoodleRouteFrame>
      {screen.status === "available"
        ? <HomeStart key={screen.today.puzzle.id} puzzle={screen.today.puzzle} completed={screen.today.progress.completed} />
        : <BoardFallback page="home" screen={screen} reload={reload} archiveDate={archiveDate} />}
    </FoodleRouteFrame>
  );
}

export function FoodleGamePage() {
  const { screen, reload, archiveDate } = usePlayScreen();
  const ready = usePlayStore((state) => screen.status === "available" && screen.source === state.source);
  if (screen.status !== "available") return <BoardFallback page="game" screen={screen} reload={reload} archiveDate={archiveDate} />;
  if (!ready) return <BoardFallback page="game" screen={{ status: "loading" }} reload={reload} archiveDate={archiveDate} />;
  return <GameBoard key={screen.source.puzzleId + ":" + screen.source.session} {...screen} />;
}

export function FoodleResultPage() {
  const router = useRouter();
  const { screen, reload, archiveDate } = usePlayScreen();
  const feedback = useResultFeedback(screen.status === "available" && screen.today.progress.completed
    ? { puzzleId: screen.today.puzzle.id, playScope: screen.source.session }
    : undefined);
  if (screen.status !== "available") return <BoardFallback page="result" screen={screen} reload={reload} archiveDate={archiveDate} />;
  const { puzzle, progress } = screen.today;
  if (!progress.completed) return <BoardFallback page="result" screen={{ status: "loading" }} reload={reload} archiveDate={archiveDate} />;

  return (
    <FinalResult
      key={screen.source.puzzleId + ":" + screen.source.session}
      puzzle={puzzle}
      progress={progress}
      playScope={screen.source.session}
      reloadToday={reload}
      archived={Boolean(archiveDate)}
      feedback={feedback}
      header={<PlayHeader result archiveDate={archiveDate} />}
      onBack={() => router.push(archiveDate ? FOODLE_RECORDS_PATH : FOODLE_PLAY_PATH)}
    />
  );
}
