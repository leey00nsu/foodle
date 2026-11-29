import Image from "next/image";
import {
  AlarmClock, BoltLightning, ChartBar, CheckCircle, ChevronRight, Crown, Edit,
  Medal, Refresh, Trophy, Users, X,
} from "reicon-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";

import {
  LEADERBOARD_NICKNAME_LIMIT, type DailyLeaderboard, type DailyPlayStats,
  type DailyPuzzle, type LeaderboardEntry, type LeaderboardErrorCode, type PuzzleProgress,
} from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { MotionButton } from "@/shared/ui/motion-button";

import { Reveal } from "./play-motion";
import { Stars } from "./result-stars";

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
          <MotionButton variant="outline" className="foodle-result-pill" onClick={retry}>
            <Refresh weight="Filled" aria-hidden="true" /> 다시 불러오기
          </MotionButton>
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

function RankRow({ entry, mine }: { entry: LeaderboardEntry; mine?: boolean }) {
  return (
    <tr data-mine={mine || undefined}>
      <td>
        <span className="foodle-rank-position" data-medal={entry.rank <= 3 ? entry.rank : undefined}>
          {entry.rank <= 3 && <Medal weight="Filled" aria-hidden="true" />}{formatCount.format(entry.rank)}위
        </span>
      </td>
      <th scope="row">{entry.nickname}{mine && <span className="foodle-my-rank-label">내 순위</span>}</th>
      <td>{entry.attempts}회</td>
      <td><Stars count={entry.stars} /></td>
    </tr>
  );
}

function RankTable({ data }: { data: DailyLeaderboard }) {
  const mine = data.myEntry;
  const hidden = data.registeredCount - data.entries.length;
  return (
    <table className="foodle-rank-table">
      <caption className="sr-only">오늘의 셰프 순위</caption>
      <thead><tr><th scope="col">순위</th><th scope="col">닉네임</th><th scope="col">시도</th><th scope="col">획득 별</th></tr></thead>
      <tbody>
        {data.entries.map((entry, index) => <RankRow key={index} entry={entry} mine={index === mine?.topIndex} />)}
        {hidden > 0 && (
          <tr className="foodle-rank-omitted"><td colSpan={4}>상위 {data.entries.length}명 표시 · 나머지 {formatCount.format(hidden)}명</td></tr>
        )}
        {mine?.topIndex === null && <RankRow entry={mine} mine />}
      </tbody>
    </table>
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
        <DialogClose ref={closeButton} render={<MotionButton variant="outline" size="icon-sm" className="foodle-result-close foodle-result-pill" aria-label="순위 닫기" />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <div className="foodle-final-ribbon">
          <DialogTitle className="foodle-ribbon"><Crown weight="Filled" aria-hidden="true" /> 오늘의 요리 전체 순위</DialogTitle>
        </div>
        <DialogDescription className="foodle-rank-description">
          오늘 랭킹에 등록한 셰프 {formatCount.format(data.registeredCount)}명
        </DialogDescription>
        <div className="foodle-rank-body">
          <Image className="foodle-rank-art" src="/foodle-art/chef-cheer.webp" alt="" width={400} height={362} />
          {data.entries.length ? <RankTable data={data} /> : <p>오늘 랭킹에 등록한 셰프가 아직 없어요.</p>}
        </div>
        <div className="foodle-rank-footer">
          <ResultShareActions puzzle={puzzle} progress={progress} />
          <DialogClose render={<MotionButton className="foodle-cta foodle-rank-action" />}>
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
  const [deferred, setDeferred] = useState(false);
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

  const showForm = data && progress.success && !mine && !deferred;
  const showRank = () => setOpen(true);

  return (
    <>
      {data && (
        <Reveal order={1}>
          <section className="foodle-rank-card" data-registered={Boolean(mine)} aria-labelledby="foodle-rank-card-title">
            {(mine || showForm) && <Image className="foodle-rank-mascot" src="/foodle-art/chef-cheer.webp" alt="" width={400} height={362} />}
            {mine ? (
              <div className="foodle-rank-card-content">
                <h2 id="foodle-rank-card-title" className="foodle-rank-badge"><CheckCircle weight="Filled" aria-hidden="true" /> 등록 완료</h2>
                <div className="foodle-rank-inline">
                  <p className="foodle-rank-confirmation" role="status">
                    <Trophy weight="Filled" aria-hidden="true" /> <span>오늘 {formatCount.format(data.registeredCount)}명 중 <strong>{formatCount.format(mine.rank)}위</strong>예요! <small className="foodle-rank-published-name">등록 이름 {mine.nickname}</small></span>
                  </p>
                  <MotionButton ref={rankButton} variant="outline" className="foodle-result-pill" onClick={showRank}>
                    <ChartBar weight="Filled" aria-hidden="true" /> 전체 순위 보기 <ChevronRight weight="Filled" aria-hidden="true" />
                  </MotionButton>
                </div>
              </div>
            ) : showForm ? (
              <div className="foodle-rank-card-content">
                <div className="foodle-rank-intro">
                  <h2 id="foodle-rank-card-title"><Crown weight="Filled" aria-hidden="true" /> 랭킹에 등록할까요?</h2>
                  {prefilled && <span className="foodle-rank-badge foodle-rank-badge--light"><CheckCircle weight="Filled" aria-hidden="true" /> 닉네임 자동 기억</span>}
                </div>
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
                    <MotionButton type="submit" className="foodle-cta foodle-cta--gold foodle-rank-action"
                      disabled={!nickname.trim()} aria-disabled={submitting || undefined} aria-busy={submitting || undefined}>
                      {prefilled ? <BoltLightning weight="Filled" aria-hidden="true" /> : <Crown weight="Filled" aria-hidden="true" />}
                      {submitting ? "등록 중…" : registrationError ? "다시 등록하기" : prefilled ? "이 닉네임으로 등록" : "랭킹 등록"}
                    </MotionButton>
                  </div>
                  {registrationError && <p id="foodle-rank-registration-error" className="foodle-rank-error" role="alert">{registrationError}</p>}
                  <div className="foodle-rank-links">
                    <MotionButton type="button" variant="ghost" disabled={submitting} onClick={() => {
                      setDeferred(true);
                      requestAnimationFrame(() => rankButton.current?.focus());
                    }}>나중에 할게요 <ChevronRight weight="Filled" aria-hidden="true" /></MotionButton>
                    {prefilled && <MotionButton type="button" variant="ghost" disabled={submitting} onClick={() => {
                      nicknameInput.current?.focus();
                      nicknameInput.current?.select();
                    }}>다른 닉네임으로 수정하기</MotionButton>}
                  </div>
                </form>
              </div>
            ) : (
              <div className="foodle-rank-card-content foodle-rank-card-compact">
                <h2 id="foodle-rank-card-title"><Crown weight="Filled" aria-hidden="true" /> 오늘의 셰프 랭킹</h2>
                <div className="foodle-rank-links">
                  <MotionButton ref={rankButton} variant="outline" className="foodle-result-pill" onClick={showRank}>
                    <ChartBar weight="Filled" aria-hidden="true" /> 전체 순위 보기
                  </MotionButton>
                  {deferred && <MotionButton variant="outline" className="foodle-result-pill" onClick={() => {
                    setDeferred(false);
                    requestAnimationFrame(() => nicknameInput.current?.focus());
                  }}>랭킹 등록하기</MotionButton>}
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
