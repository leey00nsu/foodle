import {
  ArrowRight, Clock, HelpCircle, RotateRight, TriangleWarning, X,
} from "reicon-react";
import Image from "next/image";
import { useRef, type ReactNode, type RefObject } from "react";

import { INGREDIENT_CANDIDATE_COUNT, INGREDIENT_SELECTION_COUNT, MAX_ATTEMPTS } from "@/entities/puzzle/model/game-rules";
import type { DailyPuzzle } from "@/entities/puzzle/model/contracts";
import { requiredSelectionCount, type CookFailure } from "@/features/play-puzzle/model/play-state";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { ScoreMark } from "@/shared/ui/score-mark";
import { cn } from "@/shared/lib/utils";

const guidanceDialogClassName = "w-[min(100%-1.3rem,40rem)] max-w-none";
const guidanceHeadingClassName = "grid grid-cols-[minmax(0,.63fr)_minmax(0,1.4fr)] items-center gap-[clamp(.45rem,2.3vw,1.25rem)]";
const failureDetailClassName = "flex gap-[.55rem] rounded-xl border border-[#efd5bf] px-[.7rem] py-[.62rem]";

export function HelpTrigger({ buttonRef, className = "" }: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  className?: string;
}) {
  return (
    <DialogTrigger ref={buttonRef} render={<FoodleButton appearance="icon" className={className} aria-label="게임 방법" />}>
      <HelpCircle weight="Filled" aria-hidden="true" />
    </DialogTrigger>
  );
}

function GuidanceClose() {
  return (
    <DialogClose render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="닫기" />}>
      <X weight="Filled" aria-hidden="true" />
    </DialogClose>
  );
}

export function HelpDialog({ puzzle, open, onOpenChange, onStart, returnFocus, children }: {
  puzzle: DailyPuzzle;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: () => void;
  returnFocus: () => HTMLElement | true;
  children: ReactNode;
}) {
  const startButton = useRef<HTMLButtonElement>(null);
  const pixelMode = puzzle.ingredients?.some((ingredient) => "iconUrl" in ingredient);
  const steps = [
    { title: "요리를 관찰하세요", image: "observe", description: "오늘의 목표 요리 사진을 자세히 살펴보세요." },
    {
      title: "재료를 선택하세요", image: "choose",
      description: pixelMode
        ? <>기본 요리는 준비돼 있어요. {INGREDIENT_CANDIDATE_COUNT}개의 픽셀 그림 중 <strong>핵심 재료 {INGREDIENT_SELECTION_COUNT}개</strong>를 골라요.</>
        : puzzle.ingredients
          ? `${puzzle.ingredients.length}개의 재료 중 ${requiredSelectionCount(puzzle)}개를 골라요.`
          : "슬롯마다 태그를 하나씩 골라요.",
    },
    {
      title: "직접 요리하세요", image: "cook",
      description: pixelMode
        ? <>요리하면 <strong>내 요리가 완성되고</strong>, 고른 재료의 이름과 정답 여부가 공개돼요.</>
        : "푸들 셰프가 만든 요리를 목표 사진과 비교해요.",
    },
    { title: "정답을 추리하세요", image: "guess", description: puzzle.ingredients
      ? `최대 ${MAX_ATTEMPTS}회 도전할 수 있어요. 맞힌 재료는 고정되고 틀린 재료는 다시 고를 수 없어요.`
      : `최대 ${MAX_ATTEMPTS}회 도전할 수 있어요. 맞힌 태그는 고정되고 틀린 태그는 바꿀 수 있어요.` },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children}
      <DialogContent variant="foodle" className={guidanceDialogClassName} showCloseButton={false} initialFocus={startButton} finalFocus={returnFocus}>
        <GuidanceClose />
        <div className={cn(guidanceHeadingClassName, "pe-[2.2rem] [@media(max-width:480px)]:grid-cols-[minmax(0,.56fr)_minmax(0,1.5fr)]")}>
          <Image className="h-auto w-[min(100%,8rem)] justify-self-center" src="/foodle-art/chef-cheer.webp" alt="" width={400} height={362} />
          <div>
            <DialogTitle variant="foodle" className="text-[clamp(1.13rem,4.25vw,1.85rem)]/[1.2]">푸들에 오신 것을 환영해요!</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              <strong>음식(Food)으로 즐기는 매일의 워들(Wordle)!</strong><br />{" "}
              오늘의 요리를 보고 똑같이 재현해보세요.
            </DialogDescription>
          </div>
        </div>
        <ol className="m-0 grid list-none grid-cols-2 gap-[clamp(.32rem,1.7vw,.65rem)] p-0">
          {steps.map(({ title, image, description }, index) => (
            <li className="grid grid-rows-[auto_1fr] gap-[.28rem] rounded-[.85rem] border border-[#edd5bd] bg-[#fff9ef] p-[clamp(.46rem,1.7vw,.75rem)] [box-shadow:0_2px_2px_#86492312]" key={title}>
              <h3 className="flex items-center gap-[.34rem] text-[clamp(.78rem,2.25vw,1.04rem)]/[1.2] font-[850]">
                <span className="grid aspect-square w-[1.4rem] flex-none place-items-center rounded-[50%] bg-[#a74823] text-[.8rem] text-[#fffaf1]" aria-hidden="true">{index + 1}</span>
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
            게임 시작하기 <ArrowRight weight="Filled" aria-hidden="true" />
          </FoodleButton>
          <DialogClose render={<FoodleButton appearance="cream" />}>
            <Clock weight="Filled" aria-hidden="true" /> 다음에 다시 보기
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Failure = CookFailure | { kind: "load"; message: string };

const failureTitles: Record<Failure["kind"], string> = {
  "image-unavailable": "요리 이미지를 불러올 수 없어요",
  uncertain: "제출 결과를 확인하지 못했어요",
  request: "요리 요청을 처리하지 못했어요",
  load: "문제를 불러오지 못했어요",
};

export function FailureDialog({ failure, open, onDismiss, action, returnFocus }: {
  failure: Failure;
  open: boolean;
  onDismiss: () => void;
  action?: { label: string; run: () => void };
  returnFocus: () => HTMLElement | boolean;
}) {
  const actionButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const load = failure.kind === "load";

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onDismiss(); }}>
      <DialogContent variant="foodle" className={guidanceDialogClassName} showCloseButton={false} initialFocus={action ? actionButton : closeButton} finalFocus={returnFocus}>
        <GuidanceClose />
        <div className={cn(guidanceHeadingClassName, "pe-[1.35rem] text-center")}>
          <Image className="h-auto w-[min(100%,10rem)] justify-self-center" src="/foodle-art/chef-failure.webp" alt="" width={480} height={480} />
          <DialogTitle variant="foodle" className="m-0 rounded-[1.35rem_1.1rem_1.35rem_.85rem] border border-[#efc8a8] bg-[#fff0dc] px-2 py-[.6rem] text-balance">{failureTitles[failure.kind]}</DialogTitle>
        </div>
        <div className={cn(failureDetailClassName, "[align-items:start] bg-[#fff5e5]")}>
          <TriangleWarning className="size-[1.2rem] flex-none text-[#b44e20]" weight="Filled" aria-hidden="true" />
          <div>
            <strong className="text-[#8a3825]">발생한 문제</strong>
            <DialogDescription>{failure.message}</DialogDescription>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {action && (
            <FoodleButton ref={actionButton} appearance="cocoa" className="flex-[2_1_auto]" onClick={action.run}>
              <RotateRight weight="Filled" aria-hidden="true" /> {action.label}
            </FoodleButton>
          )}
          <DialogClose ref={closeButton} render={<FoodleButton appearance="cream" className="flex-auto" />}>
            {load ? "닫기" : "게임으로 돌아가기"}
          </DialogClose>
        </div>
        {!load && (
          <p className={cn(failureDetailClassName, "items-center bg-[#f6f4e5] text-[.81rem] text-[#365839]")}><ScoreMark correct /> 지금까지 고른 재료와 시도 기록을 그대로 이어가요.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
