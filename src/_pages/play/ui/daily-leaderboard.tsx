import Image from "next/image";
import {
  AlarmClock, BoltLightning, ChartBar, CheckCircle, Crown, Edit,
  Refresh, Users, X,
} from "reicon-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";

import {
  LEADERBOARD_NICKNAME_LIMIT, type DailyLeaderboard, type DailyPlayStats,
  type DailyPuzzle, type LeaderboardErrorCode, type PuzzleProgress,
} from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { LeaderboardTable } from "@/widgets/leaderboard-table";

import { Reveal } from "./play-motion";

const nicknameKey = "foodle:leaderboard-nickname:v1";
const formatCount = new Intl.NumberFormat("ko-KR");
const formatPercent = new Intl.NumberFormat("ko-KR", {
  style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1,
});
const registrationErrors: Partial<Record<LeaderboardErrorCode, string>> = {
  INVALID_REGISTRATION: "닉네임은 1~20자로, 한글·영문 등 문자나 숫자를 넣어 주세요. 공백과 # . _ -도 쓸 수 있어요.",
  SESSION_REQUIRED: "플레이 세션을 찾을 수 없어요. 페이지를 새로고침해 주세요.",
  REGISTRATION_CLOSED: "오늘의 랭킹 등록이 마감됐어요.",
  REGISTRATION_INELIGIBLE: "오늘의 요리를 맞힌 세션에서 등록할 수 있어요.",
};

const requestTimeoutMs = 8_000;
type LeaderboardPayload = DailyLeaderboard | { error?: { code: LeaderboardErrorCode } };

async function requestLeaderboard(request: AbortController, init?: RequestInit) {
  const deadline = new AbortController();
  const cancel = () => deadline.abort();
  const timer = setTimeout(cancel, requestTimeoutMs);
  request.signal.addEventListener("abort", cancel, { once: true });
  if (request.signal.aborted) cancel();
  try {
    const response = await fetch("/api/leaderboard", {
      ...init, signal: deadline.signal,
    });
    const data: LeaderboardPayload | null = await response.json().catch(() => null);
    return { ok: response.ok, data };
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", cancel);
  }
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; data: DailyLeaderboard }
  | { status: "error" };

function StatsCard({ state, retry }: { state: LoadState; retry: () => void }) {
  return (
    <section className="foodle-daily-stats" aria-labelledby="foodle-stats-title">
      <h2 id="foodle-stats-title"><Users weight="Filled" aria-hidden="true" /> 오늘 다른 셰프들의 성적은?</h2>
      {state.status === "ready" ? (
        <StatsBreakdown stats={state.data.stats} />
      ) : state.status === "error" ? (
        <div className="foodle-leaderboard-message">
          <p role="status">오늘의 성적과 순위를 불러오지 못했어요.</p>
          <FoodleButton appearance="cream" onClick={retry}>
            <Refresh weight="Filled" aria-hidden="true" /> 다시 불러오기
          </FoodleButton>
        </div>
      ) : <p className="foodle-leaderboard-message" role="status">오늘의 성적을 불러오고 있어요.</p>}
    </section>
  );
}

function StatsBreakdown({ stats }: { stats: DailyPlayStats }) {
  if (!stats.completed) return <p className="foodle-leaderboard-message">아직 오늘의 요리를 완료한 셰프가 없어요.</p>;

  const distribution = [
    ["1회 성공", stats.distribution.firstTry],
    ["2회 성공", stats.distribution.secondTry],
    ["3회 성공", stats.distribution.thirdTry],
    ["실패", stats.distribution.failed],
  ] as const;

  return (
    <div className="foodle-stats-details">
      <dl className="foodle-stats-summary">
        <div><dt>참여한 셰프</dt><dd>{formatCount.format(stats.completed)}명</dd></div>
        <div><dt>전체 성공률</dt><dd>{stats.successRate === null ? "—" : formatPercent.format(stats.successRate / 100)}</dd></div>
      </dl>
      <ul className="foodle-stats-distribution">
        {distribution.map(([label, count]) => {
          const share = count / stats.completed;
          return (
            <li key={label} data-failed={label === "실패"}>
              <span>{label}</span>
              <span className="foodle-stats-track" aria-hidden="true">
                <span style={{ width: `${share * 100}%` }} />
              </span>
              <span>{formatPercent.format(share)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RankDialog({ data, puzzle, progress, open, close, returnFocus }: {
  data: DailyLeaderboard;
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  open: boolean;
  close: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="foodle-dialog foodle-rank-dialog" showCloseButton={false}
        initialFocus={closeButton} finalFocus={returnFocus}>
        <DialogClose ref={closeButton} render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="순위 닫기" />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <div className="foodle-final-ribbon">
          <DialogTitle className="foodle-ribbon"><Crown weight="Filled" aria-hidden="true" /> 오늘의 요리 전체 순위</DialogTitle>
        </div>
        <DialogDescription className="foodle-rank-description">
          오늘 랭킹에 등록한 셰프 {formatCount.format(data.registeredCount)}명
        </DialogDescription>
        <div className="foodle-rank-body">
          {data.entries.length ? <LeaderboardTable data={data} caption="오늘의 셰프 순위" /> : <p>오늘 랭킹에 등록한 셰프가 아직 없어요.</p>}
        </div>
        <div className="foodle-rank-footer">
          <ResultShareActions puzzle={puzzle} progress={progress} buttonSize="default" />
          <DialogClose render={<FoodleButton appearance="cream" />}>
            <AlarmClock weight="Filled" aria-hidden="true" /> 다음 요리 기다리기
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DailyLeaderboardResult({ puzzle, progress, countdown }: {
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  countdown: ReactNode;
}) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [nickname, setNickname] = useState("");
  const [prefilled, setPrefilled] = useState(false);
  const [open, setOpen] = useState(false);
  const [registrationError, setRegistrationError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const registrationRequest = useRef<AbortController | null>(null);
  const rankButton = useRef<HTMLButtonElement>(null);
  const nicknameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const remembered = window.localStorage.getItem(nicknameKey);
      if (remembered) {
        setNickname(remembered);
        setPrefilled(true);
      }
    } catch {
      // The nickname field still works without browser storage.
    }
    return () => registrationRequest.current?.abort();
  }, []);

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      try {
        const { ok, data } = await requestLeaderboard(request);
        if (!ok || !data || !("date" in data) || data.date !== puzzle.date) throw new Error();
        if (!request.signal.aborted) setState({ status: "ready", data });
      } catch {
        if (!request.signal.aborted) setState({ status: "error" });
      }
    }
    void load();
    return () => request.abort();
  }, [loadAttempt, puzzle.date]);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (registrationRequest.current || !nickname.trim()) return;
    const request = new AbortController();
    registrationRequest.current = request;
    setSubmitting(true);
    setRegistrationError(undefined);
    const failureMessage = "랭킹에 등록하지 못했어요. 다시 시도해 주세요.";
    try {
      const { ok, data } = await requestLeaderboard(request, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ puzzleId: puzzle.id, nickname }),
      });
      if (request.signal.aborted) return;
      if (!ok) {
        const message = data && "error" in data && data.error && registrationErrors[data.error.code];
        setRegistrationError(message || failureMessage);
        return;
      }
      if (!data || !("date" in data) || data.date !== puzzle.date || !data.myEntry) {
        setRegistrationError("오늘의 순위를 확인하지 못했어요. 다시 시도해 주세요.");
        return;
      }
      setState({ status: "ready", data });
      // Move focus to the next action when the submitted form is replaced.
      requestAnimationFrame(() => rankButton.current?.focus());
    } catch {
      if (!request.signal.aborted) setRegistrationError(failureMessage);
    } finally {
      registrationRequest.current = null;
      if (!request.signal.aborted) setSubmitting(false);
    }
  }

  function retry() {
    setState({ status: "loading" });
    setLoadAttempt((attempt) => attempt + 1);
  }

  const data = state.status === "ready" ? state.data : null;
  const mine = data?.myEntry;
  const registeredNickname = mine?.nickname;
  useEffect(() => {
    if (!registeredNickname) return;
    try {
      window.localStorage.setItem(nicknameKey, registeredNickname);
    } catch {
      // Registration is already saved by the server.
    }
  }, [registeredNickname]);

  const showForm = data && progress.success && !mine;
  const rankArt = mine
    ? { src: "/foodle-art/rank-trophy.webp", width: 256, height: 256 }
    : { src: "/foodle-art/chef-cheer.webp", width: 400, height: 362 };
  const showRank = () => setOpen(true);

  return (
    <>
      {data && (
        <Reveal order={1}>
          <section className="foodle-rank-card" aria-labelledby="foodle-rank-card-title">
            <header className="foodle-rank-card-heading">
              <div className="foodle-rank-intro">
                <h2 id="foodle-rank-card-title">
                  <Crown weight="Filled" aria-hidden="true" />
                  {mine ? "랭킹에 등록됐어요" : showForm ? "랭킹에 등록할까요?" : "오늘의 셰프 랭킹"}
                </h2>
                {showForm && prefilled && (
                  <span className="foodle-rank-badge"><CheckCircle weight="Filled" aria-hidden="true" /> 닉네임 자동 기억</span>
                )}
              </div>
              <FoodleButton ref={rankButton} appearance="cream" aria-haspopup="dialog" onClick={showRank}>
                <ChartBar weight="Filled" aria-hidden="true" /> 전체 순위 보기
              </FoodleButton>
            </header>
            {(mine || showForm) && (
              <div className="foodle-rank-card-details">
                <Image className="foodle-rank-art" {...rankArt} alt="" />
                <div className="foodle-rank-card-content">
                  {mine ? (
                    <p className="foodle-rank-confirmation" role="status">
                      오늘 {formatCount.format(data.registeredCount)}명 중 <strong>{formatCount.format(mine.rank)}위</strong>예요!
                      <small className="foodle-rank-published-name">등록 이름 {mine.nickname}</small>
                    </p>
                  ) : (
                    <>
                      <p>닉네임을 공개하고 오늘의 순위에 이름을 올려요.</p>
                      <form className="foodle-rank-form" onSubmit={register}>
                        <div className="foodle-rank-inline">
                          <label className="foodle-rank-input">
                            <Edit weight="Filled" aria-hidden="true" />
                            <span className="sr-only">닉네임</span>
                            <input
                              ref={nicknameInput} autoComplete="off" required maxLength={LEADERBOARD_NICKNAME_LIMIT}
                              placeholder="닉네임 입력" value={nickname} disabled={submitting}
                              aria-invalid={registrationError !== undefined || undefined}
                              aria-describedby={registrationError ? "foodle-rank-registration-error" : undefined}
                              onChange={(event) => {
                                setNickname(event.target.value);
                                setPrefilled(false);
                                setRegistrationError(undefined);
                              }}
                            />
                          </label>
                          <FoodleButton type="submit" appearance="gold"
                            disabled={!nickname.trim()} aria-disabled={submitting || undefined} aria-busy={submitting || undefined}>
                            {prefilled ? <BoltLightning weight="Filled" aria-hidden="true" /> : <Crown weight="Filled" aria-hidden="true" />}
                            {submitting ? "등록 중…" : registrationError ? "다시 등록하기" : prefilled ? "이 닉네임으로 등록" : "랭킹 등록"}
                          </FoodleButton>
                        </div>
                        {registrationError && <p id="foodle-rank-registration-error" className="foodle-rank-error" role="alert">{registrationError}</p>}
                        {prefilled && (
                          <FoodleButton type="button" appearance="text" className="foodle-rank-edit" disabled={submitting} onClick={() => {
                            nicknameInput.current?.focus();
                            nicknameInput.current?.select();
                          }}>다른 닉네임으로 수정하기</FoodleButton>
                        )}
                      </form>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </Reveal>
      )}
      {countdown}
      <Reveal order={3}><StatsCard state={state} retry={retry} /></Reveal>
      {data && <RankDialog data={data} puzzle={puzzle} progress={progress} open={open} close={() => setOpen(false)} returnFocus={rankButton} />}
    </>
  );
}
