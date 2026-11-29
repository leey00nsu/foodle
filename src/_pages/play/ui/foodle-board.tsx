"use client";

import {
  ArrowRight, ArrowSwapHorizontal, ChefHat, Crown,
  Heart, Play, RotateRight, Sparkles, User,
} from "reicon-react";
import Image from "next/image";
import { MotionConfig, motion } from "motion/react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import type { CookResult, DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { completedPuzzleRecord, saveCompletedRecord } from "@/features/chef-history";
import { clearHomeStartRequest, hasHomeStartRequest, HomeLogo, PageControls } from "@/widgets/foodle-navigation";
import {
  correctSelections, LOAD_ERROR, missedIngredientIds, requiredSelectionCount, useFoodleGame, usePlaySession,
  type CookFailure,
} from "@/features/play-puzzle";
import { Card } from "@/shared/ui/card";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { Skeleton } from "@/shared/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";

import { AttemptHistory } from "./attempt-history";
import { DishImage } from "@/shared/ui/dish-image";
import { FinalResult } from "./final-result";
import { IngredientSprite } from "@/shared/ui/ingredient-sprite";
import { ScoreMark } from "@/shared/ui/score-mark";
import { AttemptResultDialog, CookingDialog } from "./play-dialogs";
import { FailureDialog, HelpDialog, HelpTrigger } from "./play-guidance";
import { slotIcon } from "./play-icons";
import { Reveal } from "./play-motion";

const MotionTag = motion.create(ToggleGroupItem);
const WELCOME_KEY = "foodle:onboarding:v1";

type Game = ReturnType<typeof useFoodleGame>;
type Available = Extract<Game["screen"], { status: "available" }>;

function StartScreen({ puzzle, start, startButton, help }: {
  puzzle: DailyPuzzle;
  start: () => void;
  startButton: RefObject<HTMLButtonElement | null>;
  help: ReactNode;
}) {
  return (
    <main className="foodle-page foodle-start-page">
      <section className="foodle-start" aria-labelledby="start-title">
        {help}
        <Reveal className="foodle-start-controls"><PageControls /></Reveal>
        <Reveal className="foodle-start-brand" order={1}>
          <h1 id="start-title"><Image src="/foodle-art/logo.webp" alt="푸들 Foodle" width={700} height={513} priority /></h1>
          <p className="foodle-ribbon foodle-ribbon--intro"><Sparkles weight="Filled" aria-hidden="true" /> AI 요리 추리 게임 <Sparkles weight="Filled" aria-hidden="true" /></p>
          <p className="foodle-start-copy">오늘의 요리를 보고,<br />{puzzle.ingredients ? "재료를 골라" : "태그를 조합해"} 똑같이 재현해보세요!</p>
        </Reveal>
        <Reveal className="foodle-start-chef" order={2}>
          <Image src="/foodle-art/chef-welcome.webp" alt="" width={450} height={561} priority />
        </Reveal>
        <Reveal className="foodle-start-sample" order={3}>
          <figure><DishImage key={puzzle.targetImageUrl} src={puzzle.targetImageUrl} alt="오늘의 목표 요리" priority /></figure>
        </Reveal>
        <Reveal className="foodle-start-action" order={4}>
          <FoodleButton ref={startButton} appearance="gold" onClick={start} size="large"><Play weight="Filled" aria-hidden="true" /> 오늘의 요리 시작하기</FoodleButton>
        </Reveal>
      </section>
      <Reveal className="foodle-start-rules" order={5}>
        <div>
          <Image src="/foodle-art/start-daily.webp" alt="" width={160} height={160} unoptimized />
          <p>매일 새로운 요리</p>
        </div>
        <div>
          <Image src="/foodle-art/start-ingredients.webp" alt="" width={160} height={160} unoptimized />
          <p>{puzzle.ingredients ? "재료" : "태그"} {requiredSelectionCount(puzzle)}개를 골라요</p>
        </div>
        <div>
          <Image src="/foodle-art/start-tries.webp" alt="" width={160} height={160} unoptimized />
          <p>세 번 안에 완성해요</p>
        </div>
      </Reveal>
    </main>
  );
}

function AttemptsMeter({ progress }: { progress: PuzzleProgress }) {
  const total = progress.attemptsUsed + progress.remainingAttempts;

  return (
    <div className="foodle-meter" aria-live="polite">
      <span className="foodle-hearts" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <Heart weight="Filled" key={index} data-open={index < progress.remainingAttempts} />
        ))}
      </span>
      <span>남은 시도 <strong>{progress.remainingAttempts} / {total}</strong></span>
    </div>
  );
}

function PlayHeader({ help, back, result }: {
  help?: ReactNode;
  back?: () => void;
  result?: boolean;
}) {
  return (
    <Reveal className="foodle-header">
      <div className="foodle-header-logo"><HomeLogo onReturn={back} /></div>
      <span className="foodle-page-title">
        {result ? <ScoreMark correct /> : <ChefHat weight="Filled" aria-hidden="true" />}
        {result ? "플레이 결과" : "오늘의 요리"}
      </span>
      <div className="foodle-header-meta">
        <PageControls />
        {help}
      </div>
    </Reveal>
  );
}

function startedKey(puzzle: DailyPuzzle) {
  return "foodle:started:" + puzzle.id;
}

function readStarted(puzzle: DailyPuzzle) {
  try {
    return window.sessionStorage.getItem(startedKey(puzzle)) === "yes";
  } catch {
    return false;
  }
}

function IngredientPicker({ puzzle, session, onChange }: {
  puzzle: DailyPuzzle;
  session: ReturnType<typeof usePlaySession>["session"];
  onChange: (ids: string[]) => void;
}) {
  const reduced = useReducedMotionPreference();
  const { progress, recovery, selections } = session;
  const selected = selections.map(({ optionId }) => optionId);
  const locked = correctSelections(puzzle, progress);
  const missed = missedIngredientIds(progress);
  const full = selected.length >= requiredSelectionCount(puzzle);
  const pixelMode = puzzle.ingredients?.some((ingredient) => "iconUrl" in ingredient);
  const revealedLabels = new Map(
    progress.attempts.flatMap((attempt) => attempt.slots.map(({ optionId, label }) => [optionId, label] as const)),
  );

  return (
    <Reveal className="foodle-ingredient-panel" order={3}>
      <ToggleGroup
        aria-label="재료 고르기"
        className={pixelMode ? "foodle-ingredients foodle-ingredients--pixel" : "foodle-ingredients"}
        variant="outline"
        multiple
        value={selected}
        onValueChange={onChange}
        disabled={progress.completed || Boolean(recovery)}
      >
        {puzzle.ingredients?.map((ingredient, index) => {
          const { id } = ingredient;
          const pixel = "iconUrl" in ingredient ? ingredient : undefined;
          const label = "label" in ingredient ? ingredient.label : revealedLabels.get(id);
          const name = label ?? `재료 ${index + 1}번`;
          const revealOrder = progress.attempts.at(-1)?.slots.findIndex(({ optionId }) => optionId === id) ?? 0;
          const fixed = locked.some(({ optionId }) => optionId === id);
          const wrong = missed.has(id);
          const disabled = fixed || wrong || (full && !selected.includes(id));

          return (
            <MotionTag
              type="button"
              className="foodle-tag"
              key={id}
              value={id}
              disabled={disabled}
              data-fixed={fixed}
              data-missed={wrong}
              aria-label={fixed ? name + ", 맞힘 · 고정" : wrong ? name + ", 틀림" : name}
              aria-description={pixel && !label ? `이름 ${pixel.labelLength}글자` : undefined}
              whileTap={reduced || disabled || progress.completed || recovery ? undefined : { scale: 0.94, y: 2 }}
              transition={{ type: "spring", stiffness: 540, damping: 29 }}
            >
              {(fixed || wrong) && <ScoreMark correct={fixed} />}
              {pixel ? (
                <>
                  <IngredientSprite key={pixel.iconUrl} url={pixel.iconUrl} />
                  {label ? (
                    <motion.span
                      className="foodle-ingredient-name"
                      initial={reduced ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduced ? 0 : 0.22, delay: reduced ? 0 : Math.max(0, revealOrder) * 0.045 }}
                    >
                      {label}
                    </motion.span>
                  ) : (
                    <span className="foodle-ingredient-mask" aria-hidden="true">
                      {Array.from({ length: pixel.labelLength }, (_, block) => <span key={block} />)}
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

function LegacySlotPicker({ puzzle, session, choose }: {
  puzzle: DailyPuzzle;
  session: ReturnType<typeof usePlaySession>["session"];
  choose: ReturnType<typeof usePlaySession>["choose"];
}) {
  const { progress, recovery, selections } = session;
  const locked = correctSelections(puzzle, progress);
  const latest = progress.attempts.at(-1);
  const reduced = useReducedMotionPreference();

  return (
    <section className="foodle-recipes" data-slot-count={puzzle.slots.length} aria-label="재료 고르기">
      {puzzle.slots.map((slot, index) => {
        const selection = selections.find(({ slotId }) => slotId === slot.id)?.optionId;
        const fixed = locked.some(({ slotId }) => slotId === slot.id);
        const missed = latest?.slots.find(({ slotId, correct }) => slotId === slot.id && !correct)?.optionId;
        const labelId = "foodle-slot-" + index;
        const Icon = slotIcon(slot.label);

        return (
          <Reveal className="foodle-slot-reveal" key={slot.id} order={3 + index}>
            <Card className="foodle-slot" data-slot-color={index}>
              <div className="foodle-slot-heading">
                <Icon weight="Filled" aria-hidden="true" />
                <h2 id={labelId}>{slot.label}</h2>
                {fixed && <ScoreMark correct label="맞힘 · 고정" />}
              </div>
              <ToggleGroup
                aria-labelledby={labelId}
                className="foodle-tags"
                orientation="vertical"
                variant="outline"
                value={selection ? [selection] : []}
                onValueChange={([option]) => choose(slot.id, option)}
                disabled={fixed || progress.completed || Boolean(recovery)}
              >
                {slot.options.map((option) => {
                  const selected = selection === option.id;
                  const fixedSelection = fixed && selected;
                  const wrong = !fixed && missed === option.id;

                  return (
                    <MotionTag
                      type="button"
                      className="foodle-tag"
                      key={option.id}
                      value={option.id}
                      data-fixed={fixedSelection}
                      data-missed={wrong}
                      aria-label={fixedSelection ? option.label + ", 맞힘 · 고정" : wrong ? option.label + ", 이전 시도에서 틀림" : undefined}
                      whileTap={reduced || fixed || progress.completed || recovery ? undefined : { scale: 0.94, y: 2 }}
                      transition={{ type: "spring", stiffness: 540, damping: 29 }}
                    >
                      {(fixedSelection || wrong) && <ScoreMark correct={fixedSelection} />}
                      <span>{option.label}</span>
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

function recordCompletedCook(puzzle: DailyPuzzle, result: CookResult) {
  const record = completedPuzzleRecord(puzzle, {
    attempts: [result], attemptsUsed: result.attemptNumber, remainingAttempts: result.remainingAttempts,
    completed: result.completed, success: result.success, stars: result.stars,
    recipe: result.recipe, catalogMenu: result.catalogMenu,
  });
  if (record) saveCompletedRecord(record);
}

function PlayExperience({ screen, game, welcomePending, deferWelcome, completeWelcome }: {
  screen: Available;
  game: Game;
  welcomePending: boolean;
  deferWelcome: () => void;
  completeWelcome: () => void;
}) {
  const { puzzle } = screen.today;
  const ingredientMode = Boolean(puzzle.ingredients);
  const selectionCount = requiredSelectionCount(puzzle);
  const pickerReveals = ingredientMode ? 1 : puzzle.slots.length;
  const { session, retryBlocked, choose, chooseIngredients, submit, recheck, dismissResult } = usePlaySession(screen, game, recordCompletedCook);
  const { selections, progress, recovery, request, error, attemptResultId } = session;
  const [started, setStarted] = useState(() => !hasHomeStartRequest()
    && (Boolean(progress.completed || progress.attemptsUsed || selections.length || recovery) || readStarted(puzzle)));
  const [showHistory, setShowHistory] = useState(false);
  const [manualHelp, setManualHelp] = useState(false);
  const [dismissedFailure, setDismissedFailure] = useState<CookFailure>();
  const startButton = useRef<HTMLButtonElement>(null);
  const cookButton = useRef<HTMLButtonElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const resultButton = useRef<HTMLButtonElement>(null);
  const playTitle = useRef<HTMLHeadingElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const enteringFromWelcome = useRef(false);
  const returningToStart = useRef(hasHomeStartRequest());
  const latest = progress.attempts.at(-1);
  const attemptResultOpen = Boolean(attemptResultId && latest?.submissionId === attemptResultId);
  const welcomeOpen = manualHelp || (welcomePending && !request && !error && !attemptResultOpen && !progress.completed);
  const failureOpen = Boolean(error && error !== dismissedFailure);
  const errorAction = error?.kind === "generation" && error.retryWithSelections && selections.length === selectionCount ? { label: "다시 시도하기", run: submit }
    : error?.kind === "uncertain" ? { label: "같은 제출 다시 확인", run: recheck } : undefined;

  useEffect(() => {
    if (!started && returningToStart.current) {
      clearHomeStartRequest();
      returningToStart.current = false;
      startButton.current?.focus();
    }
  }, [started]);

  useEffect(() => {
    const record = completedPuzzleRecord(puzzle, progress);
    if (record) saveCompletedRecord(record);
  }, [progress, puzzle]);

  useEffect(() => {
    if (showHistory && started) {
      resultButton.current?.scrollIntoView({ block: "center" });
      resultButton.current?.focus({ preventScroll: true });
    }
  }, [showHistory, started]);

  function focusAfterAttempt() {
    if (cookButton.current && !cookButton.current.disabled) return cookButton.current;
    const enabledChoice = choices.current?.querySelector<HTMLButtonElement>(
      'button.foodle-tag:not(:disabled):not([aria-disabled="true"])',
    );
    return enabledChoice ?? helpButton.current ?? true;
  }

  function start() {
    setStarted(true);
    try {
      window.sessionStorage.setItem(startedKey(puzzle), "yes");
    } catch {
      // The current tab can still play.
    }
  }

  function back() {
    returningToStart.current = true;
    setStarted(false);
    setShowHistory(false);
    try {
      window.sessionStorage.removeItem(startedKey(puzzle));
    } catch {
      // The current tab can still return to the start screen.
    }
  }

  function changeHelpOpen(open: boolean) {
    setManualHelp(open);
    if (!open) deferWelcome();
  }

  function startFromWelcome() {
    enteringFromWelcome.current = !started;
    completeWelcome();
    setManualHelp(false);
    start();
  }

  function focusAfterWelcome() {
    const focusTarget = enteringFromWelcome.current ? playTitle.current : helpButton.current;
    enteringFromWelcome.current = false;
    return focusTarget ?? true;
  }

  if (started && progress.completed && !showHistory) {
    return (
      <FinalResult
        puzzle={puzzle}
        progress={progress}
        header={<PlayHeader back={back} result />}
        onBack={() => setShowHistory(true)}
      />
    );
  }

  return (
    <HelpDialog puzzle={puzzle} open={welcomeOpen} onOpenChange={changeHelpOpen} onStart={startFromWelcome} returnFocus={focusAfterWelcome}>
      {!started ? (
        <StartScreen puzzle={puzzle} start={start} startButton={startButton} help={<HelpTrigger buttonRef={helpButton} className="foodle-start-help" />} />
      ) : (
        <main className="foodle-page foodle-play">
          <PlayHeader
            help={<HelpTrigger buttonRef={helpButton} />}
            back={back}
          />
          <section className="foodle-play-hero" data-comparison={Boolean(latest)} aria-labelledby="play-title">
            <Reveal className="foodle-play-instructions" order={1}>
              <div className="foodle-chef-banner">
                <Image src="/foodle-art/chef-cheer.webp" alt="" width={400} height={362} />
                <h1 id="play-title" ref={playTitle} tabIndex={-1}>이 요리를 재현해보세요!</h1>
              </div>
              <AttemptsMeter progress={progress} />
            </Reveal>
            <Reveal className={latest ? "foodle-play-photo foodle-play-photo--comparison" : "foodle-play-photo"} order={2}>
              <figure className="foodle-polaroid">
                <figcaption><Crown weight="Filled" aria-hidden="true" /> 오늘의 목표 요리</figcaption>
                <DishImage key={puzzle.targetImageUrl} src={puzzle.targetImageUrl} alt="오늘의 목표 요리" priority />
              </figure>
              {latest && (
                <>
                  <span className="foodle-photo-divider" aria-hidden="true"><ArrowSwapHorizontal weight="Filled" /></span>
                  <figure className="foodle-polaroid foodle-polaroid--latest">
                    <figcaption><User weight="Filled" aria-hidden="true" /> 내가 만든 요리 <small>{latest.attemptNumber}회차</small></figcaption>
                    <DishImage key={latest.submissionId} src={latest.imageUrl} alt={latest.attemptNumber + "번째 시도에서 만든 요리"} />
                  </figure>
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

          <Reveal className="foodle-actions" order={3 + pickerReveals}>
            {error && !failureOpen && <p className="foodle-error" role="alert">{error.message}</p>}
            {progress.completed ? (
              <FoodleButton ref={resultButton} appearance="cocoa" size="large" onClick={() => setShowHistory(false)}>
                결과 보기 <ArrowRight weight="Filled" aria-hidden="true" />
              </FoodleButton>
            ) : recovery && !request ? (
              <FoodleButton ref={cookButton} appearance="cocoa" size="large" onClick={recheck}><RotateRight weight="Filled" aria-hidden="true" /> 같은 제출 다시 확인</FoodleButton>
            ) : (
              <>
                <FoodleButton ref={cookButton} appearance="cocoa" size="large" disabled={Boolean(request || recovery) || retryBlocked || selections.length !== selectionCount} onClick={submit}>
                  <ChefHat weight="Filled" aria-hidden="true" /> {request ? "요리 중" : "요리하기"}
                </FoodleButton>
                <p role="status">{selections.length} / {selectionCount}가지 선택</p>
              </>
            )}
          </Reveal>

          <Reveal className="foodle-history-wrap" order={4 + pickerReveals}>
            <AttemptHistory key={latest?.submissionId} puzzle={puzzle} attempts={progress.attempts} />
          </Reveal>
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
            <CookingDialog open={Boolean(request)} returnFocus={cookButton} />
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
      )}
    </HelpDialog>
  );
}

function PuzzleLoadFailure({ reload }: { reload: () => void }) {
  const [open, setOpen] = useState(true);
  const retryButton = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Card className="foodle-unavailable">
        <h1>문제를 불러오지 못했어요</h1>
        <p role={open ? undefined : "alert"}>{LOAD_ERROR}</p>
        <FoodleButton ref={retryButton} appearance="cream" onClick={reload}><RotateRight weight="Filled" aria-hidden="true" /> 다시 불러오기</FoodleButton>
      </Card>
      <FailureDialog
        failure={{ kind: "load", message: LOAD_ERROR }}
        open={open}
        onDismiss={() => setOpen(false)}
        action={{ label: "다시 불러오기", run: reload }}
        returnFocus={() => retryButton.current ?? true}
      />
    </>
  );
}

function BoardFallback({ screen, reload }: { screen: Exclude<Game["screen"], Available>; reload: () => void }) {
  if (screen.status === "loading") {
    return <div className="foodle-page foodle-fallback" role="status"><span className="sr-only">오늘의 문제를 불러오는 중</span><Skeleton className="foodle-loading-photo" /></div>;
  }

  return (
    <main className="foodle-page foodle-play foodle-fallback">
      <PlayHeader />
      {screen.status === "error" ? <PuzzleLoadFailure reload={reload} /> : (
        <Card className="foodle-unavailable">
          <Image src="/foodle-art/chef-retry.webp" alt="" width={100} height={108} />
          <h1>오늘의 문제를 준비 중이에요</h1>
          <p role="status">문제가 공개되면 이곳에서 요리를 시작할 수 있어요.</p>
          <FoodleButton appearance="cream" onClick={reload}><RotateRight weight="Filled" aria-hidden="true" /> 다시 불러오기</FoodleButton>
        </Card>
      )}
    </main>
  );
}

export function FoodleBoard() {
  const game = useFoodleGame();
  const { screen } = game;
  const [welcomePending, setWelcomePending] = useState(false);

  useEffect(() => {
    try {
      setWelcomePending(window.localStorage.getItem(WELCOME_KEY) !== "yes");
    } catch {
      setWelcomePending(true);
    }
  }, []);

  function deferWelcome() {
    setWelcomePending(false);
  }

  function completeWelcome() {
    deferWelcome();
    try {
      window.localStorage.setItem(WELCOME_KEY, "yes");
    } catch {
      // This visit can still continue when browser storage is unavailable.
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="foodle-shell">
        {screen.status === "available"
          ? <PlayExperience key={screen.today.puzzle.id} screen={screen} game={game} welcomePending={welcomePending} deferWelcome={deferWelcome} completeWelcome={completeWelcome} />
          : <BoardFallback screen={screen} reload={game.reloadToday} />}
      </div>
    </MotionConfig>
  );
}
