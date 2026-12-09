import {
  ArrowRight, Clock, HelpCircle, RotateRight, TriangleWarning, X,
} from "reicon-react";
import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import { useRef, type ReactNode, type RefObject } from "react";

import { INGREDIENT_CANDIDATE_COUNT, INGREDIENT_SELECTION_COUNT, MAX_ATTEMPTS } from "@/entities/puzzle/model/game-rules";
import type { DailyPuzzle } from "@/entities/puzzle/model/contracts";
import { requiredSelectionCount, type CookFailure } from "@/features/play-puzzle/model/play-state";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { ScoreMark } from "@/shared/ui/score-mark";
import { cn } from "@/shared/lib/utils";
import { LocaleMenu } from "@/widgets/foodle-navigation/ui/locale-menu";

const guidanceDialogClassName = "w-[min(100%-1.3rem,40rem)] max-w-none";
const guidanceHeadingClassName = "grid grid-cols-[minmax(0,.63fr)_minmax(0,1.4fr)] items-center gap-[clamp(.45rem,2.3vw,1.25rem)]";
const failureDetailClassName = "flex gap-[.55rem] rounded-xl border border-[#efd5bf] px-[.7rem] py-[.62rem]";

export function HelpTrigger({ buttonRef, className = "" }: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  className?: string;
}) {
  const t = useTranslations("Guide");
  return (
    <DialogTrigger ref={buttonRef} render={<FoodleButton appearance="icon" className={className} aria-label={t("help")} />}>
      <HelpCircle weight="Filled" aria-hidden="true" />
    </DialogTrigger>
  );
}

function GuidanceClose() {
  const t = useTranslations("Common");
  return (
    <DialogClose render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label={t("close")} />}>
      <X weight="Filled" aria-hidden="true" />
    </DialogClose>
  );
}

export function HelpDialog({ puzzle, archive = false, open, onOpenChange, onStart, returnFocus, children }: {
  puzzle: DailyPuzzle;
  archive?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: () => void;
  returnFocus: () => HTMLElement | true;
  children: ReactNode;
}) {
  const t = useTranslations("Guide");
  const format = useFormatter();
  const archiveCopy = useTranslations("Archive");
  const startButton = useRef<HTMLButtonElement>(null);
  const pixelMode = puzzle.ingredients?.some((ingredient) => "iconUrl" in ingredient);
  const steps = [
    { title: t("observe"), image: "observe", description: archive ? archiveCopy("observe") : t("observeDescription") },
    {
      title: t("choose"), image: "choose",
      description: pixelMode
        ? t.rich("pixelChoose", { candidates: INGREDIENT_CANDIDATE_COUNT, count: INGREDIENT_SELECTION_COUNT, strong: (chunks) => <strong>{chunks}</strong> })
        : puzzle.ingredients
          ? t("poolChoose", { candidates: puzzle.ingredients.length, count: requiredSelectionCount(puzzle) })
          : t("slotChoose"),
    },
    {
      title: t("cook"), image: "cook",
      description: pixelMode
        ? t.rich("pixelCook", { strong: (chunks) => <strong>{chunks}</strong> })
        : t("legacyCook"),
    },
    { title: t("guess"), image: "guess", description: puzzle.ingredients
      ? t("poolRules", { count: MAX_ATTEMPTS })
      : t("slotRules", { count: MAX_ATTEMPTS }) },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children}
      <DialogContent variant="foodle" className={guidanceDialogClassName} showCloseButton={false} initialFocus={startButton} finalFocus={returnFocus}>
        <GuidanceClose />
        <div className="justify-self-start"><LocaleMenu /></div>
        <div className={cn(guidanceHeadingClassName, "pe-[2.2rem] [@media(max-width:480px)]:grid-cols-[minmax(0,.56fr)_minmax(0,1.5fr)]")}>
          <Image className="h-auto w-[min(100%,8rem)] justify-self-center" src="/foodle-art/chef-cheer.webp" alt="" width={400} height={362} />
          <div>
            <DialogTitle variant="foodle" className="text-[clamp(1.13rem,4.25vw,1.85rem)]/[1.2]">{t("welcome")}</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {archive ? archiveCopy("guide")
                : t.rich("welcomeDescription", { strong: (chunks) => <strong>{chunks}</strong>, br: () => <br /> })}
            </DialogDescription>
          </div>
        </div>
        <ol className="m-0 grid list-none grid-cols-2 gap-[clamp(.32rem,1.7vw,.65rem)] p-0">
          {steps.map(({ title, image, description }, index) => (
            <li className="grid grid-rows-[auto_1fr] gap-[.28rem] rounded-[.85rem] border border-[#edd5bd] bg-[#fff9ef] p-[clamp(.46rem,1.7vw,.75rem)] [box-shadow:0_2px_2px_#86492312]" key={title}>
              <h3 className="flex items-center gap-[.34rem] text-[clamp(.78rem,2.25vw,1.04rem)]/[1.2] font-[850]">
                <span className="grid aspect-square w-[1.4rem] flex-none place-items-center rounded-[50%] bg-[#a74823] text-[.8rem] text-[#fffaf1]" aria-hidden="true">{format.number(index + 1)}</span>
                {title}
              </h3>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,.85fr)] items-center gap-[.3rem] [@media(max-width:480px)]:grid-cols-1 [@media(max-width:480px)]:grid-rows-[auto_1fr] [@media(max-width:480px)]:gap-[.08rem]">
                <p className="wrap-anywhere text-[clamp(.76rem,2vw,.91rem)]/[1.4]">{description}</p>
                <Image className="aspect-square h-auto w-full max-w-[8.25rem] justify-self-center object-contain [@media(max-width:480px)]:w-[4.65rem] [@media(max-width:480px)]:self-end" src={`/foodle-art/guide-${image}.webp`} alt="" width={440} height={440} unoptimized />
              </div>
            </li>
          ))}
        </ol>
        <div className="grid justify-items-center gap-[.65rem]">
          <FoodleButton ref={startButton} appearance="gold" className="w-[min(100%,23rem)]" onClick={onStart}>
            {t("start")} <ArrowRight weight="Filled" aria-hidden="true" />
          </FoodleButton>
          <DialogClose render={<FoodleButton appearance="cream" />}>
            <Clock weight="Filled" aria-hidden="true" /> {t("later")}
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Failure = CookFailure | { kind: "load"; messageKey: "loadError" };

const failureTitles = {
  "image-unavailable": "imageTitle",
  uncertain: "uncertainTitle",
  request: "requestTitle",
  load: "loadTitle",
} as const;

export function FailureDialog({ failure, open, onDismiss, action, returnFocus }: {
  failure: Failure;
  open: boolean;
  onDismiss: () => void;
  action?: { label: string; run: () => void };
  returnFocus: () => HTMLElement | boolean;
}) {
  const t = useTranslations("Play");
  const common = useTranslations("Common");
  const actionButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const load = failure.kind === "load";

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onDismiss(); }}>
      <DialogContent variant="foodle" className={guidanceDialogClassName} showCloseButton={false} initialFocus={action ? actionButton : closeButton} finalFocus={returnFocus}>
        <GuidanceClose />
        <div className="justify-self-start"><LocaleMenu /></div>
        <div className={cn(guidanceHeadingClassName, "pe-[1.35rem] text-center")}>
          <Image className="h-auto w-[min(100%,10rem)] justify-self-center" src="/foodle-art/chef-failure.webp" alt="" width={480} height={480} />
          <DialogTitle variant="foodle" className="m-0 rounded-[1.35rem_1.1rem_1.35rem_.85rem] border border-[#efc8a8] bg-[#fff0dc] px-2 py-[.6rem] text-balance">{t(failureTitles[failure.kind])}</DialogTitle>
        </div>
        <div className={cn(failureDetailClassName, "[align-items:start] bg-[#fff5e5]")}>
          <TriangleWarning className="size-[1.2rem] flex-none text-[#b44e20]" weight="Filled" aria-hidden="true" />
          <div>
            <strong className="text-[#8a3825]">{t("failureDetail")}</strong>
            <DialogDescription>{t(failure.messageKey)}</DialogDescription>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {action && (
            <FoodleButton ref={actionButton} appearance="cocoa" className="flex-[2_1_auto]" onClick={action.run}>
              <RotateRight weight="Filled" aria-hidden="true" /> {action.label}
            </FoodleButton>
          )}
          <DialogClose ref={closeButton} render={<FoodleButton appearance="cream" className="flex-auto" />}>
            {load ? common("close") : t("returnToGame")}
          </DialogClose>
        </div>
        {!load && (
          <p className={cn(failureDetailClassName, "items-center bg-[#f6f4e5] text-[.81rem] text-[#365839]")}><ScoreMark correct /> {t("continueProgress")}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
