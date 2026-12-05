import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import {
  BoltLightning, ChartBar, Crown, Edit,
  Refresh, Users, X,
} from "reicon-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";

import { invalidateArchiveDetail } from "@/entities/puzzle/api/archive-detail";
import { dailyLeaderboardQuery, registerForDailyLeaderboard } from "@/entities/puzzle/api/daily-leaderboard";
import { LEADERBOARD_NICKNAME_LIMIT, LEADERBOARD_PERCENT_DECIMAL_PLACES, type DailyLeaderboard, type DailyPlayStats } from "@/entities/puzzle/model/leaderboard";
import { readLeaderboardNickname, saveLeaderboardNickname } from "@/entities/puzzle/lib/leaderboard-nickname-storage";
import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { ResultShareActions } from "@/features/share-result/ui/result-share-actions";
import { JsonHttpError } from "@/shared/api/request-json";
import { usePrivateViewRevision } from "@/shared/lib/use-private-view-revision";
import { cn } from "@/shared/lib/utils";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleLoadingRegionClassName, leaderboardMessageClassName } from "@/shared/ui/foodle-layout";
import { Spinner } from "@/shared/ui/spinner";
import { LeaderboardTable } from "@/widgets/leaderboard-table/leaderboard-table";

import { Reveal } from "./play-motion";
import { resultRibbonClassName, resultRibbonTitleClassName } from "./result-ribbon";

const formatCount = new Intl.NumberFormat("ko-KR");
const formatPercent = new Intl.NumberFormat("ko-KR", {
  style: "percent",
  minimumFractionDigits: LEADERBOARD_PERCENT_DECIMAL_PLACES,
  maximumFractionDigits: LEADERBOARD_PERCENT_DECIMAL_PLACES,
});
const registrationErrors: Partial<Record<string, string>> = {
  INVALID_REGISTRATION: "닉네임은 1~20자로, 한글·영문 등 문자나 숫자를 넣어 주세요. 공백과 # . _ -도 쓸 수 있어요.",
  SESSION_REQUIRED: "플레이 세션을 찾을 수 없어요. 페이지를 새로고침해 주세요.",
  REGISTRATION_CLOSED: "오늘의 랭킹 등록이 마감됐어요.",
  REGISTRATION_INELIGIBLE: "오늘의 요리를 맞힌 세션에서 등록할 수 있어요.",
  REGISTRATION_LIMIT: "랭킹 등록 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
};

const registrationFailure = "랭킹에 등록하지 못했어요. 다시 시도해 주세요.";
const missingRank = "오늘의 순위를 확인하지 못했어요. 다시 시도해 주세요.";

const rankPanelClassName = "min-w-0 rounded-[1.1rem] border p-[clamp(.72rem,2.2vw,1.1rem)] [box-shadow:inset_0_0_0_2px_#fff8ea,0_.21rem_.45rem_#8d49161a]";
const rankHeadingClassName = "m-0 flex items-center gap-[.35em] font-brand text-[clamp(1rem,3.25vw,1.36rem)]/[1.25] font-[750] text-[#572c22] [&>svg]:size-[1.25em] [&>svg]:flex-none";
const rankInlineClassName = "flex flex-wrap items-center gap-x-[.7rem] gap-y-[.35rem]";
const rankTextClassName = "m-0 text-[.84rem]/[1.4] font-[660] text-[#6c4335]";
const statsSummaryClassName = "grid gap-[.15rem] rounded-[.82rem] border border-[#eed7bf] bg-[linear-gradient(#fff9f2,#f9eddc)] px-[.2rem] py-[.45rem] [&>dt]:text-[.75rem] [&>dt]:font-[750] [&>dt]:text-[#694638] [&>dd]:m-0 [&>dd]:wrap-anywhere [&>dd]:text-[clamp(1rem,3.3vw,1.45rem)] [&>dd]:font-[850] [&>dd]:text-[#50271e]";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; data: DailyLeaderboard }
  | { status: "unavailable" | "error" };

function StatsCard({ state, retry }: { state: LoadState; retry: () => void }) {
  return (
    <section className={cn(rankPanelClassName, "border-[#ecd2ba] bg-[#fff9ef]")} aria-labelledby="foodle-stats-title">
      <h2 id="foodle-stats-title" className={cn(rankHeadingClassName, "[&>svg]:text-[#8e4130]")}><Users weight="Filled" aria-hidden="true" /> 오늘 다른 셰프들의 성적은?</h2>
      {state.status === "ready" ? (
        <StatsBreakdown stats={state.data.stats} />
      ) : state.status === "unavailable" ? (
        <p className={leaderboardMessageClassName} role="status">오늘은 공개된 요리가 없어요.</p>
      ) : state.status === "error" ? (
        <div className={cn(leaderboardMessageClassName, "flex flex-wrap items-center justify-center gap-x-3 gap-y-[.4rem]")}>
          <p className="m-0" role="status">오늘의 성적과 순위를 불러오지 못했어요.</p>
          <FoodleButton appearance="cream" onClick={retry}>
            <Refresh weight="Filled" aria-hidden="true" /> 다시 불러오기
          </FoodleButton>
        </div>
      ) : (
        <div className={foodleLoadingRegionClassName}>
          <Spinner label="오늘의 성적을 불러오고 있어요." size="lg" />
        </div>
      )}
    </section>
  );
}

function StatsBreakdown({ stats }: { stats: DailyPlayStats }) {
  if (!stats.completed) return <p className={leaderboardMessageClassName}>아직 오늘의 요리를 완료한 셰프가 없어요.</p>;

  const distribution = [
    ["1회 성공", stats.distribution.firstTry],
    ["2회 성공", stats.distribution.secondTry],
    ["3회 성공", stats.distribution.thirdTry],
    ["실패", stats.distribution.failed],
  ] as const;

  return (
    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-[clamp(.62rem,2.5vw,1.35rem)] [@media(max-width:570px)]:grid-cols-[1fr]">
      <dl className="m-0 grid grid-cols-2 gap-[.45rem] text-center">
        <div className={statsSummaryClassName}><dt>참여한 셰프</dt><dd>{formatCount.format(stats.completed)}명</dd></div>
        <div className={statsSummaryClassName}><dt>전체 성공률</dt><dd>{stats.successRate === null ? "—" : formatPercent.format(stats.successRate / 100)}</dd></div>
      </dl>
      <ul className="m-0 grid list-none gap-[.26rem] p-0">
        {distribution.map(([label, count]) => {
          const share = count / stats.completed;
          return (
            <li className="group/distribution grid grid-cols-[4.2em_1fr_4.4em] items-center gap-[.36rem] text-[.76rem] font-[750] text-[#57392e] tabular-nums" key={label} data-failed={label === "실패"}>
              <span>{label}</span>
              <span className="block h-[.53rem] rounded-[999px] bg-[#ecded1]" aria-hidden="true">
                <span className="block h-full rounded-[999px] bg-[linear-gradient(#9cc971,#65994e)] group-data-[failed=true]/distribution:bg-[linear-gradient(#eb9b95,#c96869)]" style={{ width: `${share * 100}%` }} />
              </span>
              <span className="text-right">{formatPercent.format(share)}</span>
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
      <DialogContent variant="foodle" className="foodle-rank-dialog w-[min(calc(100%-1.25rem),45rem)] max-w-none text-center" showCloseButton={false}
        initialFocus={closeButton} finalFocus={returnFocus}>
        <DialogClose ref={closeButton} render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="순위 닫기" />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <div className={cn(resultRibbonClassName, "foodle-final-ribbon mx-[clamp(1.75rem,7vw,3.4rem)] mt-[.12rem] justify-self-center")}>
          <DialogTitle className={cn(resultRibbonTitleClassName, "foodle-ribbon text-[clamp(1.05rem,4vw,1.7rem)]/[1.15]")}>
            <Crown className="inline-block size-[1.1em] align-[-.16em] text-[#ffe072]" weight="Filled" aria-hidden="true" /> 오늘의 요리 전체 순위
          </DialogTitle>
        </div>
        <DialogDescription className="font-[720] text-[#6b4639] [font-size:.86rem]">
          오늘 랭킹에 등록한 셰프 {formatCount.format(data.registeredCount)}명
        </DialogDescription>
        <div className="min-w-0">
          {data.entries.length ? <LeaderboardTable data={data} caption="오늘의 셰프 순위" /> : <p className="m-0 rounded-[.8rem] border border-[#eed6bc] bg-[#fff9ef] p-4">오늘 랭킹에 등록한 셰프가 아직 없어요.</p>}
        </div>
        <ResultShareActions
          puzzle={puzzle}
          progress={progress}
          layout="footer"
          className="foodle-rank-footer"
        />
      </DialogContent>
    </Dialog>
  );
}

export function DailyLeaderboardResult({ puzzle, progress, countdown, playScope, reloadToday }: {
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  countdown: ReactNode;
  playScope: string | null;
  reloadToday: () => void;
}) {
  const queryClient = useQueryClient();
  const { revision, visible } = usePrivateViewRevision();
  const options = dailyLeaderboardQuery(puzzle.date, puzzle.id, playScope, revision);
  const leaderboard = useQuery({ ...options, enabled: visible });
  const registration = useMutation({
    mutationFn: async ({ date, puzzleId, nickname, signal, scope }: {
      date: string; puzzleId: string; nickname: string; signal: AbortSignal; scope: string | null;
    }) => {
      const data = await registerForDailyLeaderboard({ puzzleId, nickname }, signal, scope).catch((error: unknown) => {
        if (error instanceof JsonHttpError && error.code === "SESSION_REQUIRED" && playScope) {
          reloadToday();
        }
        if (error instanceof JsonHttpError && error.code && Object.hasOwn(registrationErrors, error.code)) {
          throw new Error(registrationErrors[error.code]);
        }
        throw new Error(error instanceof SyntaxError ? missingRank : registrationFailure);
      });
      if (data?.date !== date || !data.myEntry) throw new Error(missingRank);
      return data;
    },
  });
  const state: LoadState = !visible || leaderboard.isFetching || !leaderboard.isFetchedAfterMount
    ? { status: "loading" }
    : leaderboard.isSuccess
      ? leaderboard.data ? { status: "ready", data: leaderboard.data.data } : { status: "unavailable" }
      : { status: "error" };
  const [nickname, setNickname] = useState("");
  const [prefilled, setPrefilled] = useState(false);
  const [open, setOpen] = useState(false);
  const [pendingLabel, setPendingLabel] = useState<string>();
  const registrationRequest = useRef<AbortController | null>(null);
  const rankButton = useRef<HTMLButtonElement>(null);
  const submitting = registration.isPending;
  const registrationError = registration.error?.message;
  const registrationLabel = submitting ? pendingLabel
    : registrationError ? "다시 등록하기" : prefilled ? "이 닉네임으로 등록" : "랭킹 등록";
  const RegistrationIcon = prefilled ? BoltLightning : Crown;

  useEffect(() => {
    const remembered = readLeaderboardNickname();
    if (remembered) {
      setNickname(remembered);
      setPrefilled(true);
    }
  }, []);
  useEffect(() => () => registrationRequest.current?.abort(), [revision, playScope]);
  useEffect(() => {
    if (playScope && leaderboard.error instanceof JsonHttpError && leaderboard.error.code === "SESSION_REQUIRED") {
      reloadToday();
    }
  }, [leaderboard.error, playScope, reloadToday]);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = queryClient.getQueryData(options.queryKey);
    if (state.status !== "ready" || registrationRequest.current || !nickname.trim() || !current || current.data.myEntry) return;
    const scope = current.scope ?? playScope;
    const request = new AbortController();
    registrationRequest.current = request;
    setPendingLabel(registrationLabel);
    try {
      const data = await registration.mutateAsync({
        date: puzzle.date, puzzleId: puzzle.id, nickname, signal: request.signal, scope,
      });
      if (request.signal.aborted) return;
      await queryClient.cancelQueries({ queryKey: options.queryKey, exact: true });
      if (request.signal.aborted) return;
      queryClient.setQueryData(options.queryKey, () => ({ data, scope }));
      void invalidateArchiveDetail(queryClient, puzzle.date);
      // Move focus to the next action when the submitted form is replaced.
      requestAnimationFrame(() => rankButton.current?.focus());
    } catch {
      // The mutation exposes the error to the form.
    } finally {
      registrationRequest.current = null;
    }
  }

  function retry() {
    void leaderboard.refetch({ cancelRefetch: false });
  }

  const data = state.status === "ready" ? state.data : null;
  const mine = data?.myEntry;
  const registeredNickname = mine?.nickname;
  useEffect(() => {
    if (registeredNickname) saveLeaderboardNickname(registeredNickname);
  }, [registeredNickname]);

  const showForm = data && progress.success && !mine;
  const showRank = () => setOpen(true);

  return (
    <>
      {data && (
        <Reveal order={1}>
          <section className={cn(rankPanelClassName, "grid gap-[.6rem] border-[#e5be95] bg-[linear-gradient(135deg,#fff7e4,#ffecd2)] text-[#572c22]")} aria-labelledby="foodle-rank-card-title">
            <header className="grid grid-cols-[minmax(0,1fr)_auto] [align-items:start] gap-[.45rem]">
              <div className={cn(rankInlineClassName, "self-center [@media(max-width:570px)]:justify-start")}>
                <h2 id="foodle-rank-card-title" className={cn(rankHeadingClassName, "[&>svg]:text-[#ac570b]")}>
                  <Crown weight="Filled" aria-hidden="true" />
                  {mine ? "랭킹에 등록됐어요" : showForm ? "랭킹에 등록할까요?" : "오늘의 셰프 랭킹"}
                </h2>
              </div>
              <FoodleButton className="justify-self-end [@media(max-width:420px)]:px-[.6rem]" ref={rankButton} appearance="cream" aria-haspopup="dialog" onClick={showRank}>
                <ChartBar weight="Filled" aria-hidden="true" /> 전체 순위 보기
              </FoodleButton>
            </header>
            {(mine || showForm) && (
              <div className="flex items-center gap-[clamp(.4rem,2vw,1.2rem)]">
                <Image className="aspect-square h-auto w-[clamp(3rem,14%,6.9rem)] flex-none object-contain" src="/foodle-art/rank-trophy.webp" width={256} height={256} alt="" />
                <div className="grid min-w-0 flex-1 gap-[.22rem]">
                  {mine ? (
                    <p className={cn(rankTextClassName, "text-[clamp(.9rem,2.8vw,1.15rem)]/[1.4] font-[780]")} role="status">
                      오늘 {formatCount.format(data.registeredCount)}명 중 <strong className="text-[1.2em] text-[#a82f19]">{formatCount.format(mine.rank)}위</strong>예요!
                      <small className="block wrap-anywhere">등록 이름 {mine.nickname}</small>
                    </p>
                  ) : (
                    <>
                      <p className={rankTextClassName}>닉네임을 공개하고 오늘의 순위에 이름을 올려요.</p>
                      <form className="mt-[.24rem] grid gap-1" onSubmit={register}>
                        <div className={cn(rankInlineClassName, "justify-center")}>
                          <label className="flex min-h-12 min-w-0 flex-[1_1_11rem] items-center gap-[.45rem] rounded-[.8rem] border border-[#d9a37d] bg-[#fffdfa] px-[.7rem] py-[.26rem] [box-shadow:inset_0_1px_2px_#8c4b2719] focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-(--lm-color-focus-ring)">
                            <Edit className="size-4 flex-none text-[#8d4d30]" weight="Filled" aria-hidden="true" />
                            <span className="sr-only">닉네임</span>
                            <input
                              className="w-full min-w-0 border-0 bg-transparent text-[1rem] font-bold text-[#4e2d23] outline-none"
                              autoComplete="off" required maxLength={LEADERBOARD_NICKNAME_LIMIT}
                              placeholder="닉네임 입력" value={nickname} disabled={submitting}
                              aria-invalid={registrationError !== undefined || undefined}
                              aria-describedby={registrationError ? "foodle-rank-registration-error" : undefined}
                              onChange={(event) => {
                                setNickname(event.target.value);
                                setPrefilled(false);
                                registration.reset();
                              }}
                            />
                          </label>
                          <FoodleButton type="submit" appearance="gold"
                            disabled={!nickname.trim()} aria-disabled={submitting || undefined} aria-busy={submitting || undefined}>
                            {submitting ? <Spinner /> : <RegistrationIcon weight="Filled" aria-hidden="true" />}
                            {registrationLabel}
                          </FoodleButton>
                        </div>
                        <span className="sr-only" role="status">{submitting && "랭킹을 등록하고 있어요."}</span>
                        {registrationError && <p id="foodle-rank-registration-error" className={cn(rankTextClassName, "mt-1 text-[#962419]")} role="alert">{registrationError}</p>}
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
