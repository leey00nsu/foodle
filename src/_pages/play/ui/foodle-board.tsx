"use client";

import {
  ArrowLeft, CalendarDays, ChefHat, Check, CookingPot, Drumstick, Flame, Heart,
  IceCreamBowl, Leaf, LockKeyhole, Play, RotateCw, Sandwich, SlidersHorizontal, Sparkles,
  Target, Utensils, X,
} from "lucide-react";
import Image from "next/image";
import { MotionConfig, motion } from "motion/react";
import { useReducedMotionPreference } from "@/shared/lib/use-reduced-motion-preference";
import { useRef, useState } from "react";

import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { correctSelections, LOAD_ERROR, useFoodleGame, usePlaySession } from "@/features/play-puzzle";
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
  if (/얼음|빙수|크림 토핑/.test(label)) return IceCreamBowl;
  if (/소스|양념|국물|시럽/.test(label)) return CookingPot;
  if (/밥|면|번|빵|베이스/.test(label)) return Sandwich;
  if (/재료|고기|패티|해산물/.test(label)) return Drumstick;
  return Sparkles;
}

type Game = ReturnType<typeof useFoodleGame>;
type Available = Extract<Game["screen"], { status: "available" }>;

function DateTicket({ date }: { date: string }) {
  return (
    <span className="foodle-ticket">
      <CalendarDays aria-hidden="true" />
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
          <p className="foodle-ribbon foodle-ribbon--intro"><Sparkles aria-hidden="true" /> AI 요리 추리 게임 <Sparkles aria-hidden="true" /></p>
          <p className="foodle-start-copy">오늘의 요리를 보고,<br />태그를 조합해 똑같이 재현해보세요!</p>
        </Reveal>
        <Reveal className="foodle-start-chef" order={2}>
          <Image src="/foodle-art/chef-welcome.webp" alt="" width={450} height={561} priority />
        </Reveal>
        <Reveal className="foodle-start-sample" order={3}>
          <figure><DishImage key={puzzle.targetImageUrl} src={puzzle.targetImageUrl} alt="오늘의 목표 요리" priority /></figure>
        </Reveal>
        <Reveal className="foodle-start-action" order={4}>
          <MotionButton className="foodle-cta foodle-cta--gold" onClick={start} size="lg"><Play fill="currentColor" aria-hidden="true" /> 오늘의 요리 시작하기</MotionButton>
        </Reveal>
      </section>
      <Reveal className="foodle-start-rules" order={5}>
        <div><CalendarDays aria-hidden="true" /><p>매일 새로운 요리</p></div>
        <div><SlidersHorizontal aria-hidden="true" /><p>태그 {puzzle.slots.length}개를 골라요</p></div>
        <div><Utensils aria-hidden="true" /><p>세 번 안에 완성해요</p></div>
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
          <Heart key={index} data-open={index < progress.remainingAttempts} />
        ))}
      </span>
      <span>남은 시도 <strong>{progress.remainingAttempts} / {total}</strong></span>
    </div>
  );
}

function PlayHeader({ date, streak, slotCount, back }: {
  date: string;
  streak: number;
  slotCount?: number;
  back?: () => void;
}) {
  return (
    <Reveal className="foodle-header">
      <div className="foodle-header-logo">
        {back && <MotionButton aria-label="시작 화면" variant="ghost" size="icon-sm" onClick={back}><ArrowLeft aria-hidden="true" /></MotionButton>}
        <Image src="/foodle-art/logo.webp" alt="푸들 Foodle" width={142} height={104} priority />
      </div>
      <div className="foodle-header-meta">
        <DateTicket date={date} />
        <span className="foodle-ticket foodle-streak"><Flame aria-hidden="true" /> <span>연속 성공 <strong>{streak}일</strong></span></span>
        <HelpDialog slotCount={slotCount} />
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

function PlayExperience({ screen, game }: { screen: Available; game: Game }) {
  const { puzzle } = screen.today;
  const slotCount = puzzle.slots.length;
  const { session, choose, submit, recheck, dismissResult } = usePlaySession(screen, game);
  const { selections, progress, recovery, request, error, attemptResultId } = session;
  const [started, setStarted] = useState(() => Boolean(progress.attemptsUsed || selections.length || recovery) || readStarted(puzzle));
  const cookButton = useRef<HTMLButtonElement>(null);
  const locked = correctSelections(puzzle, progress);
  const latest = progress.attempts.at(-1);
  const attemptResultOpen = Boolean(attemptResultId && latest?.submissionId === attemptResultId);
  const reduced = useReducedMotionPreference();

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
        slotCount={slotCount}
        back={progress.attemptsUsed || selections.length || recovery ? undefined : back}
      />
      <section className="foodle-play-hero" aria-labelledby="play-title">
        <Reveal className="foodle-play-photo" order={1}>
          <figure className="foodle-polaroid">
            <DishImage key={puzzle.targetImageUrl} src={puzzle.targetImageUrl} alt="오늘의 목표 요리" priority />
            <figcaption><Target aria-hidden="true" /> 오늘의 목표 요리</figcaption>
          </figure>
        </Reveal>
        <Reveal className="foodle-play-instructions" order={2}>
          <h1 id="play-title">이 요리를<br className="foodle-play-break" /> 재현해보세요!</h1>
          <AttemptsMeter progress={progress} />
          <div className="foodle-tip">
            <Image src="/foodle-art/chef-cheer.webp" alt="" width={100} height={90} />
            <p>사진을 보고 태그 {slotCount}개를 골라<br /><strong>요리하기</strong>를 눌러보세요!</p>
          </div>
        </Reveal>
      </section>

      <section className="foodle-recipes" data-slot-count={slotCount} aria-label="재료 고르기">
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
                  <Icon aria-hidden="true" />
                  <h2 id={labelId}>{slot.label}</h2>
                  {fixed && <span className="foodle-locked"><LockKeyhole aria-hidden="true" /> 맞힘 · 고정</span>}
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
                        {fixed && selected && <Check aria-hidden="true" />}
                        {!fixed && missed === option.id && <X aria-hidden="true" />}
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

      <Reveal className="foodle-actions" order={3 + slotCount}>
        {error && <p className="foodle-error" role="alert">{error}</p>}
        {progress.completed ? (
          <ResultDialog key={latest?.submissionId} puzzle={puzzle} progress={progress} />
        ) : recovery && !request ? (
          <MotionButton ref={cookButton} className="foodle-cta" size="lg" onClick={recheck}><RotateCw aria-hidden="true" /> 같은 제출 다시 확인</MotionButton>
        ) : (
          <>
            <MotionButton ref={cookButton} className="foodle-cta" size="lg" disabled={Boolean(request || recovery) || selections.length !== slotCount} onClick={submit}>
              <ChefHat aria-hidden="true" /> {request ? "요리 중" : "요리하기"}
            </MotionButton>
            <p role="status">{selections.length} / {slotCount}가지 선택</p>
          </>
        )}
      </Reveal>

      <Reveal className="foodle-history-wrap" order={4 + slotCount}>
        <AttemptHistory key={latest?.submissionId} puzzle={puzzle} attempts={progress.attempts} />
      </Reveal>
      {!progress.completed && latest && (
        <AttemptResultDialog
          key={latest.submissionId}
          puzzle={puzzle}
          attempt={latest}
          open={attemptResultOpen}
          onDismiss={dismissResult}
          cookButton={cookButton}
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
        <MotionButton variant="outline" onClick={reload}><RotateCw aria-hidden="true" /> 다시 불러오기</MotionButton>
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
