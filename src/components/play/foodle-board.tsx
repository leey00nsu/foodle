"use client";

import {
  ArrowRight,
  CalendarDays,
  ChefHat,
  Check,
  CircleHelp,
  Flame,
  ImageOff,
  LockKeyhole,
  RotateCw,
  Star,
  Utensils,
  X,
} from "lucide-react";
import Image from "next/image";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { CookResult, DailyPuzzle, PuzzleProgress } from "@/lib/contracts";
import { correctSelections } from "@/lib/play-state";

import { ResultShareActions } from "./result-share-actions";
import { LOAD_ERROR, useFoodleGame, usePlaySession } from "./use-foodle-game";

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

function HelpDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" className="foodle-help" />}>
        <CircleHelp aria-hidden="true" />
        게임 방법
      </DialogTrigger>
      <DialogContent className="foodle-dialog" showCloseButton={false}>
        <DialogTitle className="foodle-dialog-title">게임 방법</DialogTitle>
        <DialogDescription>하루에 한 문제, 최대 세 번 요리할 수 있어요.</DialogDescription>
        <ol className="foodle-help-steps">
          <li>목표 사진을 보고 다섯 종류의 재료를 하나씩 고르세요.</li>
          <li>요리하기를 누르면 내 요리 이미지와 재료별 정답 여부가 나와요.</li>
          <li>맞힌 재료는 그대로 고정돼요. 남은 재료를 바꿔 다시 요리해 보세요.</li>
        </ol>
        <DialogClose render={<Button className="foodle-dialog-button" />}>닫기</DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function ResultDialog({ puzzle, progress }: { puzzle: DailyPuzzle; progress: PuzzleProgress }) {
  if (!progress.completed) return null;

  const { success, stars, recipe } = progress;
  return (
    <Dialog>
      <DialogTrigger render={<Button className="foodle-submit" size="lg" />}>
        결과 보기 <ArrowRight aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="foodle-dialog" showCloseButton={false}>
        <DialogTitle className="foodle-dialog-title">
          {success ? "오늘의 요리 성공!" : "오늘의 요리 종료"}
        </DialogTitle>
        <DialogDescription>
          {success ? progress.attemptsUsed + "번째 시도에서 레시피를 맞혔어요." : "오늘 정답 레시피를 확인해 보세요."}
        </DialogDescription>
        {stars !== null && (
          <div className="foodle-stars" role="img" aria-label={"별 3개 중 " + stars + "개"}>
            {[1, 2, 3].map((value) => <Star key={value} data-earned={value <= stars} aria-hidden="true" />)}
          </div>
        )}
        {recipe && (
          <section className="foodle-answer" aria-label="정답 레시피">
            <h3>{recipe.title}</h3>
            <dl>
              {recipe.slots.map((slot) => (
                <div key={slot.slotId}>
                  <dt>{slot.slotLabel}</dt>
                  <dd>{slot.optionLabel}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <ResultShareActions puzzle={puzzle} progress={progress} />
        <DialogClose render={<Button className="foodle-dialog-button" />}>닫기</DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function DishImage({ src, alt, priority }: { src?: string; alt: string; priority?: boolean }) {
  const [broken, setBroken] = useState(false);

  return (
    <div className="foodle-dish-frame">
      {src && !broken ? (
        <Image
          src={src}
          alt={alt}
          fill
          unoptimized
          loading={priority ? "eager" : "lazy"}
          sizes={priority ? "(max-width: 760px) 100vw, 540px" : "240px"}
          onError={() => setBroken(true)}
        />
      ) : (
        <p className="foodle-image-empty">
          <ImageOff size={20} aria-hidden="true" />
          {broken ? "이미지를 불러오지 못했어요" : "저장된 이미지가 없어요"}
        </p>
      )}
    </div>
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

function AttemptHistory({ puzzle, attempts }: { puzzle: DailyPuzzle; attempts: CookResult[] }) {
  const [viewing, setViewing] = useState<string>();
  const attempt = attempts.find(({ submissionId }) => submissionId === viewing) ?? attempts.at(-1);

  return (
    <section className="foodle-history" aria-labelledby="foodle-history-title">
      <div className="foodle-section-head">
        <h2 id="foodle-history-title">나의 요리</h2>
        {attempt && (
          <div className="foodle-attempts" role="group" aria-label="시도 이력">
            {attempts.map(({ submissionId, attemptNumber }) => (
              <Button
                key={submissionId}
                variant="outline"
                size="sm"
                aria-pressed={attempt.submissionId === submissionId}
                onClick={() => setViewing(submissionId)}
              >
                {attemptNumber}회차
              </Button>
            ))}
          </div>
        )}
      </div>
      {!attempt ? (
        <div className="foodle-history-empty">
          <Utensils size={17} aria-hidden="true" />
          <p>시도하면 이곳에서 내 요리와 목표를 비교할 수 있어요.</p>
        </div>
      ) : (
        <>
          <div className="foodle-comparison">
            <figure>
              <DishImage src={puzzle.targetImageUrl} alt="오늘의 목표 요리" />
              <figcaption>목표 요리</figcaption>
            </figure>
            <figure>
              <DishImage key={attempt.imageUrl} src={attempt.imageUrl} alt={attempt.attemptNumber + "번째 시도에서 만든 요리"} />
              <figcaption>{attempt.attemptNumber}번째 요리</figcaption>
            </figure>
          </div>
          <dl className="foodle-feedback">
            {puzzle.slots.map((slot) => {
              const result = attempt.slots.find(({ slotId }) => slotId === slot.id);
              if (!result) return null;
              const option = slot.options.find(({ id }) => id === result.optionId);
              return (
                <div key={slot.id} data-correct={result.correct}>
                  <dt>{slot.label}</dt>
                  <dd>
                    <span>{option?.label ?? result.optionId}</span>
                    <small>{result.correct ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}{result.correct ? "맞힘" : "틀림"}</small>
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      )}
    </section>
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
