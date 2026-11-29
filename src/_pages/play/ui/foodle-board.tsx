"use client";

import {
  ArrowLeft, Bone, Bullseye, Cake, CalendarDays, ChefHat, Check, Flame, FoodTray, ForkKnife,
  Heart, Layers, Leaf, LockKeyhole, Play, RotateRight, Sliders, Sparkles, X,
} from "reicon-react";
import Image from "next/image";
import { MotionConfig, motion } from "motion/react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";
import { useRef, useState, type RefObject } from "react";

import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import {
  correctSelections, LOAD_ERROR, missedIngredientIds, requiredSelectionCount, useFoodleGame, usePlaySession,
} from "@/features/play-puzzle";
import { Card } from "@/shared/ui/card";
import { MotionButton } from "@/shared/ui/motion-button";
import { Skeleton } from "@/shared/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";

import { AttemptHistory } from "./attempt-history";
import { DishImage } from "./dish-image";
import { AttemptResultDialog, CookingDialog, HelpDialog, ResultDialog } from "./play-dialogs";
import { Reveal } from "./play-motion";

const dateFormatter = new Intl.DateTimeFormat("ko-KR", { timeZone: "UTC", month: "long", day: "numeric" });
const MotionTag = motion.create(ToggleGroupItem);

function slotIcon(label: string) {
  if (/채소|잎|과일|허브/.test(label)) return Leaf;
  if (/얼음|빙수|크림 토핑/.test(label)) return Cake;
  if (/소스|양념|국물|시럽/.test(label)) return FoodTray;
  if (/밥|면|번|빵|베이스/.test(label)) return Layers;
  if (/재료|고기|패티|해산물/.test(label)) return Bone;
  return Sparkles;
}

type Game = ReturnType<typeof useFoodleGame>;
type Available = Extract<Game["screen"], { status: "available" }>;

function DateTicket({ date }: { date: string }) {
  return (
    <span className="foodle-ticket">
      <CalendarDays weight="Filled" aria-hidden="true" />
      <span>오늘의 요리 <time dateTime={date}>{dateFormatter.format(new Date(date + "T00:00:00Z"))}</time></span>
    </span>
  );
}

function StartScreen({ puzzle, start }: { puzzle: DailyPuzzle; start: () => void }) {
  return (
    <main className="foodle-page foodle-start-page">
      <section className="foodle-start" aria-labelledby="start-title">
        <Reveal className="foodle-start-date"><DateTicket date={puzzle.date} /></Reveal>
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
          <MotionButton className="foodle-cta foodle-cta--gold" onClick={start} size="lg"><Play weight="Filled" aria-hidden="true" /> 오늘의 요리 시작하기</MotionButton>
        </Reveal>
      </section>
      <Reveal className="foodle-start-rules" order={5}>
        <div><CalendarDays weight="Filled" aria-hidden="true" /><p>매일 새로운 요리</p></div>
        <div><Sliders weight="Filled" aria-hidden="true" /><p>{puzzle.ingredients ? "재료" : "태그"} {requiredSelectionCount(puzzle)}개를 골라요</p></div>
        <div><ForkKnife weight="Filled" aria-hidden="true" /><p>세 번 안에 완성해요</p></div>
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

function PlayHeader({ date, streak, selectionCount, ingredientMode, back }: {
  date: string;
  streak: number;
  selectionCount?: number;
  ingredientMode?: boolean;
  back?: () => void;
}) {
  return (
    <Reveal className="foodle-header">
      <div className="foodle-header-logo">
        {back && <MotionButton aria-label="시작 화면" variant="ghost" size="icon-sm" onClick={back}><ArrowLeft weight="Filled" aria-hidden="true" /></MotionButton>}
        <Image src="/foodle-art/logo.webp" alt="푸들 Foodle" width={142} height={104} priority />
      </div>
      <div className="foodle-header-meta">
        <DateTicket date={date} />
        <span className="foodle-ticket foodle-streak"><Flame weight="Filled" aria-hidden="true" /> <span>연속 성공 <strong>{streak}일</strong></span></span>
        <HelpDialog selectionCount={selectionCount} ingredientMode={ingredientMode} />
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

function IngredientPicker({ puzzle, session, onChange, groupRef }: {
  puzzle: DailyPuzzle;
  session: ReturnType<typeof usePlaySession>["session"];
  onChange: (ids: string[]) => void;
  groupRef: RefObject<HTMLDivElement | null>;
}) {
  const reduced = useReducedMotionPreference();
  const { progress, recovery, selections } = session;
  const selected = selections.map(({ optionId }) => optionId);
  const locked = correctSelections(puzzle, progress);
  const missed = missedIngredientIds(progress);
  const full = selected.length >= requiredSelectionCount(puzzle);

  return (
    <Reveal className="foodle-ingredient-panel" order={3}>
      <ToggleGroup
        ref={groupRef}
        aria-label="재료 고르기"
        className="foodle-ingredients"
        variant="outline"
        multiple
        value={selected}
        onValueChange={onChange}
        disabled={progress.completed || Boolean(recovery)}
      >
        {puzzle.ingredients?.map(({ id, label }) => {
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
              aria-label={fixed ? label + ", 맞힘 · 고정" : wrong ? label + ", 틀림" : undefined}
              whileTap={reduced || disabled || progress.completed || recovery ? undefined : { scale: 0.94, y: 2 }}
              transition={{ type: "spring", stiffness: 540, damping: 29 }}
            >
              {fixed && <LockKeyhole weight="Filled" aria-hidden="true" />}
              {wrong && <X weight="Filled" aria-hidden="true" />}
              {label}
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
                {fixed && <span className="foodle-locked"><LockKeyhole weight="Filled" aria-hidden="true" /> 맞힘 · 고정</span>}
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
                  return (
                    <MotionTag
                      type="button"
                      className="foodle-tag"
                      key={option.id}
                      value={option.id}
                      data-fixed={fixed && selected}
                      data-missed={!fixed && missed === option.id}
                      aria-label={!fixed && missed === option.id ? option.label + ", 이전 시도에서 틀림" : undefined}
                      whileTap={reduced || fixed || progress.completed || recovery ? undefined : { scale: 0.94, y: 2 }}
                      transition={{ type: "spring", stiffness: 540, damping: 29 }}
                    >
                      {fixed && selected && <Check weight="Filled" aria-hidden="true" />}
                      {!fixed && missed === option.id && <X weight="Filled" aria-hidden="true" />}
                      {option.label}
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

function PlayExperience({ screen, game }: { screen: Available; game: Game }) {
  const { puzzle } = screen.today;
  const ingredientMode = Boolean(puzzle.ingredients);
  const selectionCount = requiredSelectionCount(puzzle);
  const pickerReveals = ingredientMode ? 1 : puzzle.slots.length;
  const { session, choose, chooseIngredients, submit, recheck, dismissResult } = usePlaySession(screen, game);
  const { selections, progress, recovery, request, error, attemptResultId } = session;
  const [started, setStarted] = useState(() => Boolean(progress.attemptsUsed || selections.length || recovery) || readStarted(puzzle));
  const cookButton = useRef<HTMLButtonElement>(null);
  const ingredientGroup = useRef<HTMLDivElement>(null);
  const latest = progress.attempts.at(-1);
  const attemptResultOpen = Boolean(attemptResultId && latest?.submissionId === attemptResultId);
  const comparison = ingredientMode && !attemptResultOpen ? latest : undefined;

  function focusAfterAttempt() {
    if (cookButton.current && !cookButton.current.disabled) return cookButton.current;
    const enabledIngredient = ingredientGroup.current?.querySelector<HTMLButtonElement>(
      'button:not(:disabled):not([aria-disabled="true"])',
    );
    return enabledIngredient ?? true;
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
    setStarted(false);
    try {
      window.sessionStorage.removeItem(startedKey(puzzle));
    } catch {
      // The current tab can still return to the start screen.
    }
  }

  if (!started) return <StartScreen puzzle={puzzle} start={start} />;

  return (
    <main className="foodle-page foodle-play">
      <PlayHeader
        date={puzzle.date}
        streak={game.streak}
        selectionCount={selectionCount}
        ingredientMode={ingredientMode}
        back={progress.attemptsUsed || selections.length || recovery ? undefined : back}
      />
      <section className="foodle-play-hero" data-comparison={Boolean(comparison)} aria-labelledby="play-title">
        <Reveal className={comparison ? "foodle-play-photo foodle-play-photo--comparison" : "foodle-play-photo"} order={1}>
          <figure className="foodle-polaroid">
            <DishImage key={puzzle.targetImageUrl} src={puzzle.targetImageUrl} alt="오늘의 목표 요리" priority />
            <figcaption><Bullseye weight="Filled" aria-hidden="true" /> 오늘의 목표 요리</figcaption>
          </figure>
          {comparison && (
            <figure className="foodle-polaroid foodle-polaroid--latest">
              <DishImage key={comparison.submissionId} src={comparison.imageUrl} alt={comparison.attemptNumber + "번째 시도에서 만든 요리"} />
              <figcaption><FoodTray weight="Filled" aria-hidden="true" /> {comparison.attemptNumber}번째 요리</figcaption>
            </figure>
          )}
        </Reveal>
        <Reveal className="foodle-play-instructions" order={2}>
          <h1 id="play-title">이 요리를<br className="foodle-play-break" /> 재현해보세요!</h1>
          <AttemptsMeter progress={progress} />
          <div className="foodle-tip">
            <Image src="/foodle-art/chef-cheer.webp" alt="" width={100} height={90} />
            <p>사진을 보고 {ingredientMode ? "재료" : "태그"} {selectionCount}개를 골라<br /><strong>요리하기</strong>를 눌러보세요!</p>
          </div>
        </Reveal>
      </section>

      {ingredientMode ? (
        <IngredientPicker puzzle={puzzle} session={session} onChange={chooseIngredients} groupRef={ingredientGroup} />
      ) : (
        <LegacySlotPicker puzzle={puzzle} session={session} choose={choose} />
      )}

      <Reveal className="foodle-actions" order={3 + pickerReveals}>
        {error && <p className="foodle-error" role="alert">{error}</p>}
        {progress.completed ? (
          <ResultDialog key={latest?.submissionId} puzzle={puzzle} progress={progress} />
        ) : recovery && !request ? (
          <MotionButton ref={cookButton} className="foodle-cta" size="lg" onClick={recheck}><RotateRight weight="Filled" aria-hidden="true" /> 같은 제출 다시 확인</MotionButton>
        ) : (
          <>
            <MotionButton ref={cookButton} className="foodle-cta" size="lg" disabled={Boolean(request || recovery) || selections.length !== selectionCount} onClick={submit}>
              <ChefHat weight="Filled" aria-hidden="true" /> {request ? "요리 중" : "요리하기"}
            </MotionButton>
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
          returnFocus={ingredientMode ? focusAfterAttempt : cookButton}
        />
      )}
      {/* Remove the cooking popup before the result popup takes focus. */}
      {!progress.completed && !attemptResultOpen && (
        <CookingDialog open={Boolean(request)} returnFocus={cookButton} />
      )}
    </main>
  );
}

function BoardFallback({ screen, reload }: { screen: Exclude<Game["screen"], Available>; reload: () => void }) {
  if (screen.status === "loading") {
    return <div className="foodle-page foodle-fallback" role="status"><span className="sr-only">오늘의 문제를 불러오는 중</span><Skeleton className="foodle-loading-photo" /></div>;
  }

  const failed = screen.status === "error";
  return (
    <main className="foodle-page foodle-play foodle-fallback">
      <PlayHeader date={screen.date} streak={0} />
      <Card className="foodle-unavailable">
        <Image src="/foodle-art/chef-retry.webp" alt="" width={100} height={108} />
        <h1>{failed ? "문제를 불러오지 못했어요" : "오늘의 문제를 준비 중이에요"}</h1>
        <p role={failed ? "alert" : "status"}>{failed ? LOAD_ERROR : "문제가 공개되면 이곳에서 요리를 시작할 수 있어요."}</p>
        <MotionButton variant="outline" onClick={reload}><RotateRight weight="Filled" aria-hidden="true" /> 다시 불러오기</MotionButton>
      </Card>
    </main>
  );
}

export function FoodleBoard() {
  const game = useFoodleGame();
  const { screen } = game;

  return (
    <MotionConfig reducedMotion="user">
      <div className="foodle-shell">
        {screen.status === "available"
          ? <PlayExperience key={screen.today.puzzle.id} screen={screen} game={game} />
          : <BoardFallback screen={screen} reload={game.reloadToday} />}
      </div>
    </MotionConfig>
  );
}
