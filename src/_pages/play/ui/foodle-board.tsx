"use client";

import { CalendarDays, ChefHat, Check, Flame, LockKeyhole, RotateCw, Utensils, X } from "lucide-react";
import Image from "next/image";

import type { PuzzleProgress } from "@/entities/puzzle";
import { correctSelections, LOAD_ERROR, useFoodleGame, usePlaySession } from "@/features/play-puzzle";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Skeleton } from "@/shared/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";

import { AttemptHistory } from "./attempt-history";
import { DishImage } from "./dish-image";
import { HelpDialog, ResultDialog } from "./play-dialogs";

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
});

function Chef({ cooking = false }: { cooking?: boolean }) {
  return (
    <Image
      className={cooking ? "foodle-chef foodle-chef--cooking" : "foodle-chef"}
      src="/foodle-chef.webp"
      alt=""
      width={160}
      height={160}
      unoptimized
    />
  );
}

function AttemptsMeter({ progress }: { progress: PuzzleProgress }) {
  const total = progress.attemptsUsed + progress.remainingAttempts;
  return (
    <div className="foodle-meter">
      <span className="foodle-meter-dots" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => {
          const attempt = progress.attempts.find(({ attemptNumber }) => attemptNumber === index + 1);
          return (
            <span key={index} data-state={attempt ? (attempt.success ? "success" : "used") : "open"}>
              {attempt?.success ? <Check /> : attempt ? <X /> : <span />}
            </span>
          );
        })}
      </span>
      <span className="foodle-meter-text" aria-live="polite">남은 기회 <strong>{progress.remainingAttempts}회</strong></span>
    </div>
  );
}

type FoodleGame = ReturnType<typeof useFoodleGame>;

function PlayBoard({ screen, game }: {
  screen: Extract<FoodleGame["screen"], { status: "available" }>;
  game: FoodleGame;
}) {
  const { puzzle } = screen.today;
  const { session, choose, submit, recheck } = usePlaySession(screen, game);
  const { selections, progress, recovery, request, error } = session;
  const locked = correctSelections(puzzle, progress);
  const latestAttempt = progress.attempts.at(-1);

  return (
    <div className="foodle-grid">
      <Card className="foodle-target">
        <figure>
          <DishImage src={puzzle.targetImageUrl} alt="오늘의 목표 요리" priority />
          <figcaption><Utensils size={16} aria-hidden="true" /> 목표 요리</figcaption>
        </figure>
      </Card>

      <Card className="foodle-recipe">
        <section aria-labelledby="foodle-recipe-title">
          <div className="foodle-recipe-head">
            <div>
              <h2 id="foodle-recipe-title">재료 고르기</h2>
              <p>사진을 보고 종류별로 하나씩 골라요.</p>
            </div>
            <AttemptsMeter progress={progress} />
          </div>
          <div className="foodle-slots">
            {puzzle.slots.map((slot, index) => {
              const selection = selections.find(({ slotId }) => slotId === slot.id)?.optionId;
              const fixed = locked.some(({ slotId }) => slotId === slot.id);
              const missed = latestAttempt?.slots.find(({ slotId, correct }) => slotId === slot.id && !correct)?.optionId;
              const labelId = "foodle-slot-" + index;

              return (
                <div className="foodle-slot" key={slot.id}>
                  <div className="foodle-slot-heading">
                    <h3 id={labelId}>{slot.label}</h3>
                    {fixed && <span className="foodle-locked"><LockKeyhole aria-hidden="true" /> 맞힘 · 고정</span>}
                  </div>
                  <ToggleGroup
                    aria-labelledby={labelId}
                    className="foodle-tags"
                    variant="outline"
                    value={selection ? [selection] : []}
                    onValueChange={([option]) => choose(slot.id, option)}
                    disabled={fixed || progress.completed || Boolean(recovery)}
                  >
                    {slot.options.map((option) => (
                      <ToggleGroupItem
                        type="button"
                        className="foodle-tag"
                        key={option.id}
                        value={option.id}
                        data-fixed={fixed && selection === option.id}
                        data-missed={!fixed && selection === option.id && missed === option.id}
                        aria-label={selection === option.id && missed === option.id && !fixed ? option.label + ", 이전 시도에서 틀림" : undefined}
                      >
                        {fixed && selection === option.id && <Check aria-hidden="true" />}
                        {!fixed && selection === option.id && missed === option.id && <X aria-hidden="true" />}
                        {option.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
              );
            })}
          </div>

          <div className="foodle-actions">
            {error && <p className="foodle-error" role="alert">{error}</p>}
            {request && (
              <div className="foodle-cooking" role="status">
                <Chef cooking />
                <div>
                  <strong>푸들 셰프가 요리하고 있어요</strong>
                  <p>요리가 완성되면 결과가 여기에 나타나요.</p>
                </div>
              </div>
            )}
            {progress.completed ? (
              <>
                <p className="foodle-selection-count" role="status">
                  {progress.success ? "오늘의 요리를 맞혔어요." : "오늘의 도전을 마쳤어요."}
                </p>
                <ResultDialog puzzle={puzzle} progress={progress} />
              </>
            ) : recovery && !request ? (
              <Button className="foodle-submit" size="lg" onClick={recheck}>
                같은 제출 다시 확인 <RotateCw aria-hidden="true" />
              </Button>
            ) : (
              <>
                <p className="foodle-selection-count" role="status">
                  {selections.length} / {puzzle.slots.length} 종류 선택 완료
                </p>
                <Button
                  className="foodle-submit"
                  size="lg"
                  disabled={Boolean(recovery) || selections.length !== 5}
                  onClick={submit}
                >
                  <ChefHat aria-hidden="true" /> {request ? "요리 중" : "요리하기"}
                </Button>
              </>
            )}
          </div>
        </section>
      </Card>

      <AttemptHistory key={latestAttempt?.submissionId} puzzle={puzzle} attempts={progress.attempts} />
    </div>
  );
}

function BoardFallback({ status, reload }: { status: "loading" | "error" | "unavailable"; reload: () => void }) {
  if (status === "loading") {
    return (
      <div className="foodle-grid" role="status">
        <span className="sr-only">오늘의 문제를 불러오는 중</span>
        <Skeleton className="foodle-loading-photo" />
        <Skeleton className="foodle-loading-recipe" />
      </div>
    );
  }

  const failed = status === "error";
  return (
    <Card className="foodle-unavailable">
      <div className="foodle-unavailable-icon">
        {failed ? <RotateCw aria-hidden="true" /> : <ChefHat aria-hidden="true" />}
      </div>
      <h2>{failed ? "문제를 불러오지 못했어요" : "오늘의 문제를 준비 중이에요"}</h2>
      <p role={failed ? "alert" : "status"}>
        {failed ? LOAD_ERROR : "문제가 공개되면 이곳에서 요리를 시작할 수 있어요."}
      </p>
      <Button variant="outline" onClick={reload}><RotateCw aria-hidden="true" /> 다시 불러오기</Button>
    </Card>
  );
}

export function FoodleBoard() {
  const game = useFoodleGame();
  const { screen, streak, reloadToday } = game;
  const date = screen.status === "available" ? screen.today.puzzle.date : screen.status === "loading" ? "" : screen.date;

  return (
    <div className="foodle-shell">
      <header className="foodle-header">
        <div className="foodle-container foodle-header-inner">
          <div className="foodle-brand">
            <span className="foodle-brand-icon"><ChefHat size={20} aria-hidden="true" /></span>
            <span>Foodle</span>
          </div>
          <HelpDialog />
        </div>
      </header>
      <main className="foodle-container foodle-main">
        <div className="foodle-intro">
          <div className="foodle-intro-copy">
            {date && (
              <time dateTime={date} className="foodle-date">
                <CalendarDays size={15} aria-hidden="true" />
                {dateFormatter.format(new Date(date + "T00:00:00Z"))}
              </time>
            )}
            <h1>오늘의 요리를 맞혀보세요</h1>
            <p>사진 한 장에서 다섯 가지 재료를 찾아보세요.</p>
          </div>
          <div className="foodle-mascot">
            <div className="foodle-mascot-portrait"><Chef /></div>
            {screen.status !== "loading" && (
              <div className="foodle-streak"><Flame size={15} aria-hidden="true" /> 연속 성공 <strong>{streak}일</strong></div>
            )}
          </div>
        </div>
        {screen.status === "available" ? (
          <PlayBoard key={screen.today.puzzle.id} screen={screen} game={game} />
        ) : <BoardFallback status={screen.status} reload={reloadToday} />}
      </main>
    </div>
  );
}
