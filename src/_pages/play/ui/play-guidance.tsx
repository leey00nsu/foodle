import {
  ArrowRight, ChefHat, CheckCircle, Clock, Eye, Heart, HelpCircle, RotateRight, Sliders, TriangleWarning, X,
} from "reicon-react";
import Image from "next/image";
import { useRef, type ReactNode, type RefObject } from "react";

import type { DailyPuzzle } from "@/entities/puzzle";
import { requiredSelectionCount, type CookFailure } from "@/features/play-puzzle";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { MotionButton } from "@/shared/ui/motion-button";

import { DishImage } from "@/shared/ui/dish-image";

export function HelpTrigger({ buttonRef, className = "" }: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  className?: string;
}) {
  return (
    <DialogTrigger ref={buttonRef} render={<MotionButton variant="outline" size="icon-sm" className={"foodle-help " + className} aria-label="게임 방법" />}>
      <HelpCircle weight="Filled" aria-hidden="true" />
    </DialogTrigger>
  );
}

function GuidanceClose() {
  return (
    <DialogClose render={<MotionButton variant="ghost" size="icon-sm" className="foodle-result-close" aria-label="닫기" />}>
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
  const steps = [
    { title: "요리를 관찰하세요", Icon: Eye, description: "오늘의 목표 요리 사진을 자세히 살펴보세요." },
    { title: "재료를 선택하세요", Icon: Sliders, description: puzzle.ingredients
      ? `${puzzle.ingredients.length}개 중 재료 ${requiredSelectionCount(puzzle)}개를 골라요.`
      : "슬롯마다 태그를 하나씩 골라요." },
    { title: "직접 요리하세요", Icon: ChefHat, description: "푸들 셰프가 만든 요리를 목표 사진과 비교해요." },
    { title: "정답을 추리하세요", Icon: Heart, description: puzzle.ingredients
      ? "최대 3회 도전할 수 있어요. 맞힌 재료는 고정되고 틀린 재료는 다시 고를 수 없어요."
      : "최대 3회 도전할 수 있어요. 맞힌 태그는 고정되고 틀린 태그는 바꿀 수 있어요." },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children}
      <DialogContent className="foodle-dialog foodle-welcome-dialog" showCloseButton={false} initialFocus={startButton} finalFocus={returnFocus}>
        <GuidanceClose />
        <div className="foodle-welcome-heading">
          <Image src="/foodle-art/chef-cheer.webp" alt="" width={400} height={362} />
          <div>
            <DialogTitle className="foodle-dialog-title">푸들에 오신 것을 환영해요!</DialogTitle>
            <DialogDescription>매일 새로운 요리를 보고 똑같이 재현해보세요.</DialogDescription>
          </div>
        </div>
        <ol className="foodle-help-steps">
          {steps.map(({ title, Icon, description }, index) => (
            <li key={title}>
              <h3><span aria-hidden="true">{index + 1}</span>{title}</h3>
              <div className="foodle-help-step-body">
                <p>{description}</p>
                {index === 0 ? <DishImage src={puzzle.targetImageUrl} alt="" /> : <Icon weight="Filled" aria-hidden="true" />}
              </div>
            </li>
          ))}
        </ol>
        <div className="foodle-guidance-actions">
          <MotionButton ref={startButton} className="foodle-cta foodle-cta--gold" onClick={onStart}>
            게임 시작하기 <ArrowRight weight="Filled" aria-hidden="true" />
          </MotionButton>
          <DialogClose render={<MotionButton variant="outline" />}>
            <Clock weight="Filled" aria-hidden="true" /> 다음에 다시 보기
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Failure = CookFailure | { kind: "load"; message: string };

const failureTitles: Record<Failure["kind"], string> = {
  generation: "앗! 요리 생성에 실패했어요!",
  uncertain: "제출 결과를 확인하지 못했어요",
  "rate-limit": "요리 이미지 생성 한도에 도달했어요",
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
      <DialogContent className="foodle-dialog foodle-failure-dialog" showCloseButton={false} initialFocus={action ? actionButton : closeButton} finalFocus={returnFocus}>
        <GuidanceClose />
        <div className="foodle-failure-heading">
          <Image src="/foodle-art/chef-failure.webp" alt="" width={480} height={480} />
          <DialogTitle className="foodle-dialog-title">{failureTitles[failure.kind]}</DialogTitle>
        </div>
        <div className="foodle-failure-reason">
          <TriangleWarning weight="Filled" aria-hidden="true" />
          <div>
            <strong>발생한 문제</strong>
            <DialogDescription>{failure.message}</DialogDescription>
          </div>
        </div>
        <div className="foodle-guidance-actions">
          {action && (
            <MotionButton ref={actionButton} className="foodle-cta foodle-cta--gold" onClick={action.run}>
              <RotateRight weight="Filled" aria-hidden="true" /> {action.label}
            </MotionButton>
          )}
          <DialogClose ref={closeButton} render={<MotionButton variant="outline" />}>
            {load ? "닫기" : "게임으로 돌아가기"}
          </DialogClose>
        </div>
        {!load && (
          <p className="foodle-failure-preserved"><CheckCircle weight="Filled" aria-hidden="true" /> 지금까지 고른 재료와 시도 기록을 그대로 이어가요.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
