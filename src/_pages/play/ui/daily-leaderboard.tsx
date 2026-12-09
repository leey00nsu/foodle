import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Image from "next/image";
import {
  BoltLightning, ChartBar, Crown, Edit,
  Refresh, X,
} from "reicon-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";

import { invalidateArchiveDetail } from "@/entities/puzzle/api/archive-detail";
import { dailyLeaderboardQuery, registerForDailyLeaderboard } from "@/entities/puzzle/api/daily-leaderboard";
import { LEADERBOARD_NICKNAME_LIMIT, type DailyLeaderboard } from "@/entities/puzzle/model/leaderboard";
import { readLeaderboardNickname, saveLeaderboardNickname } from "@/entities/puzzle/lib/leaderboard-nickname-storage";
import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { ResultShareActions } from "@/features/share-result/ui/result-share-actions";
import { JsonHttpError } from "@/shared/api/request-json";
import { usePrivateViewRevision } from "@/shared/lib/use-private-view-revision";
import { cn } from "@/shared/lib/utils";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { leaderboardHeadingClassName, leaderboardMessageClassName, leaderboardPanelClassName } from "@/shared/ui/foodle-layout";
import { Skeleton } from "@/shared/ui/skeleton";
import { Spinner } from "@/shared/ui/spinner";
import { LeaderboardTable } from "@/widgets/leaderboard-table/leaderboard-table";
import { PlayStatsCard } from "@/widgets/play-stats/play-stats-card";

import { Reveal } from "./play-motion";
import { resultRibbonClassName, resultRibbonTitleClassName } from "./result-ribbon";

const registrationErrors = {
  INVALID_REGISTRATION: "invalidNickname",
  SESSION_REQUIRED: "sessionRequired",
  REGISTRATION_CLOSED: "registrationClosed",
  REGISTRATION_INELIGIBLE: "ineligible",
  REGISTRATION_LIMIT: "registrationLimit",
} as const;

type RegistrationError = (typeof registrationErrors)[keyof typeof registrationErrors] | "registrationFailure" | "missingRank";

class RankRegistrationError extends Error {
  constructor(readonly messageKey: RegistrationError) {
    super(messageKey);
  }
}

const rankBodyClassName = "flex items-center gap-[clamp(.4rem,2vw,1.2rem)]";
const trophySizeClassName = "aspect-square w-[clamp(3rem,14%,6.9rem)] flex-none";
const rankTextClassName = "m-0 text-[.84rem]/[1.4] font-[660] text-[#6c4335]";
type LoadState =
  | { status: "loading" }
  | { status: "ready"; data: DailyLeaderboard }
  | { status: "unavailable" | "error" };

function RankDialog({ data, puzzle, progress, open, close, returnFocus }: {
  data: DailyLeaderboard;
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
  open: boolean;
  close: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations("Ranking");
  const closeButton = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent variant="foodle" className="foodle-rank-dialog w-[min(calc(100%-1.25rem),45rem)] max-w-none text-center" showCloseButton={false}
        initialFocus={closeButton} finalFocus={returnFocus}>
        <DialogClose ref={closeButton} render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label={t("closeRank")} />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <div className={cn(resultRibbonClassName, "foodle-final-ribbon mx-[clamp(1.75rem,7vw,3.4rem)] mt-[.12rem] justify-self-center")}>
          <DialogTitle className={cn(resultRibbonTitleClassName, "foodle-ribbon text-[clamp(1.05rem,4vw,1.7rem)]/[1.15]")}>
            <Crown className="inline-block size-[1.1em] align-[-.16em] text-[#ffe072]" weight="Filled" aria-hidden="true" /> {t("fullRank")}
          </DialogTitle>
        </div>
        <DialogDescription className="font-[720] text-[#6b4639] [font-size:.86rem]">
          {t("registeredCount", { count: data.registeredCount })}
        </DialogDescription>
        <div className="min-w-0">
          {data.entries.length ? <LeaderboardTable data={data} caption={t("caption")} /> : <p className="m-0 rounded-[.8rem] border border-[#eed6bc] bg-[#fff9ef] p-4">{t("empty")}</p>}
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
  const t = useTranslations("Ranking");
  const play = useTranslations("Play");
  const queryClient = useQueryClient();
  const { revision, visible } = usePrivateViewRevision();
  const options = dailyLeaderboardQuery(puzzle.date, puzzle.id, playScope, revision);
  const view = JSON.stringify([playScope, revision]);
  const leaderboard = useQuery({ ...options, enabled: visible });
  const registration = useMutation({
    mutationFn: async ({ date, puzzleId, nickname, signal, scope }: {
      date: string; puzzleId: string; nickname: string; signal: AbortSignal; scope: string | null; view: string;
    }) => {
      const data = await registerForDailyLeaderboard({ puzzleId, nickname }, signal, scope).catch((error: unknown) => {
        if (error instanceof JsonHttpError && error.code === "SESSION_REQUIRED" && scope && !signal.aborted) {
          reloadToday();
        }
        if (error instanceof JsonHttpError && error.code && Object.hasOwn(registrationErrors, error.code)) {
          throw new RankRegistrationError(registrationErrors[error.code as keyof typeof registrationErrors]);
        }
        throw new RankRegistrationError(error instanceof SyntaxError ? "missingRank" : "registrationFailure");
      });
      if (data?.date !== date || !data.myEntry) throw new RankRegistrationError("missingRank");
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
  const [dialogView, setDialogView] = useState<string | null>(null);
  const [pendingLabel, setPendingLabel] = useState<"retryRegistration" | "useNickname" | "register">();
  const registrationRequest = useRef<AbortController | null>(null);
  const rankHeading = useRef<HTMLHeadingElement>(null);
  const rankButton = useRef<HTMLButtonElement>(null);
  const currentRegistration = registration.variables?.view === view;
  const submitting = currentRegistration && registration.isPending;
  const registrationError = currentRegistration && registration.error instanceof RankRegistrationError
    ? registration.error.messageKey : undefined;
  const registrationLabel = registrationError ? "retryRegistration" : prefilled ? "useNickname" : "register";
  const RegistrationIcon = prefilled ? BoltLightning : Crown;

  useEffect(() => {
    const remembered = readLeaderboardNickname();
    if (remembered) {
      setNickname(remembered);
      setPrefilled(true);
    }
  }, []);
  useEffect(() => () => registrationRequest.current?.abort(), [view, visible]);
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
        date: puzzle.date, puzzleId: puzzle.id, nickname, signal: request.signal, scope, view,
      });
      if (request.signal.aborted) return;
      await queryClient.cancelQueries({ queryKey: options.queryKey, exact: true });
      if (request.signal.aborted) return;
      queryClient.setQueryData(options.queryKey, () => ({ data, scope }));
      void invalidateArchiveDetail(queryClient, puzzle.date);
      // Move focus to the next action when the submitted form is replaced.
      requestAnimationFrame(() => {
        if (!request.signal.aborted) rankButton.current?.focus();
      });
    } catch {
      // The mutation exposes the error to the form.
    } finally {
      registrationRequest.current = null;
    }
  }

  function retry() {
    rankHeading.current?.focus({ preventScroll: true });
    void leaderboard.refetch({ cancelRefetch: false });
  }

  const data = state.status === "ready" ? state.data : null;
  const mine = data?.myEntry;
  const registeredNickname = mine?.nickname;
  useEffect(() => {
    if (registeredNickname) saveLeaderboardNickname(registeredNickname);
  }, [registeredNickname]);

  const showForm = data && progress.success && !mine;
  const loading = state.status === "loading";
  const failed = state.status === "error";
  const unavailable = state.status === "unavailable";

  return (
    <>
      <Reveal order={1}>
        <section
          className={cn(
            leaderboardPanelClassName,
            "grid content-start gap-[.6rem] border-[#e5be95] bg-[linear-gradient(135deg,#fff7e4,#ffecd2)] text-[#572c22]",
            progress.success
              ? "min-h-[13.5rem] [@media(max-width:570px)]:min-h-[18rem] [@media(max-width:420px)]:min-h-[19rem]"
              : "min-h-[8.5rem] [@media(max-width:570px)]:min-h-[9rem]",
          )}
          aria-labelledby="foodle-rank-card-title"
        >
          <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-[.45rem]">
            <h2 id="foodle-rank-card-title" className={cn(leaderboardHeadingClassName, "[&>svg]:text-[#ac570b]")} ref={rankHeading} tabIndex={-1}>
              <Crown weight="Filled" aria-hidden="true" />
              <span>{t(mine ? "registered" : showForm ? "registerPrompt" : "todayRanks")}</span>
            </h2>
            {loading && <Skeleton className="h-12 w-[clamp(5.5rem,30vw,8rem)] rounded-full" aria-hidden="true" />}
            {data && (
              <FoodleButton className="justify-self-end [@media(max-width:420px)]:px-[.6rem]" ref={rankButton} appearance="cream" aria-haspopup="dialog" onClick={() => setDialogView(view)}>
                <ChartBar weight="Filled" aria-hidden="true" /> {t("viewRank")}
              </FoodleButton>
            )}
            {failed && (
              <FoodleButton appearance="cream" onClick={retry}>
                <Refresh weight="Filled" aria-hidden="true" /> {play("reload")}
              </FoodleButton>
            )}
          </header>
          <p className={failed || unavailable ? leaderboardMessageClassName : "sr-only"} role="status">
            {failed ? t("rankError") : unavailable ? t("unavailable") : loading ? t("loadingRankAndStats") : ""}
          </p>
          {loading && progress.success && (
            <div className={rankBodyClassName} aria-hidden="true">
              <Skeleton className={cn(trophySizeClassName, "rounded-full")} />
              <div className="grid flex-1 gap-2">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-12" />
              </div>
            </div>
          )}
          {data && (mine || showForm) && (
            <div className={rankBodyClassName}>
              <Image className={cn(trophySizeClassName, "h-auto object-contain")} src="/foodle-art/rank-trophy.webp" width={256} height={256} alt="" />
              <div className="grid min-w-0 flex-1 gap-[.22rem]">
                {mine ? (
                  <p className={cn(rankTextClassName, "text-[clamp(.9rem,2.8vw,1.15rem)]/[1.4] font-[780]")} role="status">
                    {t.rich("rankSummary", {
                      count: data.registeredCount, rank: mine.rank,
                      strong: (chunks) => <strong className="text-[1.2em] text-[#a82f19]">{chunks}</strong>,
                    })}
                    <small className="block wrap-anywhere">{t("registeredName", { nickname: mine.nickname })}</small>
                  </p>
                ) : (
                  <>
                    <p className={rankTextClassName}>{t("registerDescription")}</p>
                    <form className="mt-[.24rem] grid gap-1" onSubmit={register}>
                      <div className="flex flex-wrap items-center justify-center gap-x-[.7rem] gap-y-[.35rem]">
                        <label className="flex min-h-12 min-w-0 flex-[1_1_11rem] items-center gap-[.45rem] rounded-[.8rem] border border-[#d9a37d] bg-[#fffdfa] px-[.7rem] py-[.26rem] [box-shadow:inset_0_1px_2px_#8c4b2719] focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-(--lm-color-focus-ring)">
                          <Edit className="size-4 flex-none text-[#8d4d30]" weight="Filled" aria-hidden="true" />
                          <span className="sr-only">{t("nickname")}</span>
                          <input
                            className="w-full min-w-0 border-0 bg-transparent text-[1rem] font-bold text-[#4e2d23] outline-none"
                            autoComplete="off" required maxLength={LEADERBOARD_NICKNAME_LIMIT}
                            placeholder={t("nicknamePlaceholder")} value={nickname} disabled={submitting}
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
                          {t(submitting ? pendingLabel ?? registrationLabel : registrationLabel)}
                        </FoodleButton>
                      </div>
                      <span className="sr-only" role="status">{submitting && t("registering")}</span>
                      {registrationError && <p id="foodle-rank-registration-error" className={cn(rankTextClassName, "mt-1 text-[#962419]")} role="alert">{t(registrationError, { limit: LEADERBOARD_NICKNAME_LIMIT })}</p>}
                    </form>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </Reveal>
      {countdown}
      <Reveal order={3}>
        <PlayStatsCard state={state.status === "ready" ? { status: "ready", stats: state.data.stats } : state} />
      </Reveal>
      {data && <RankDialog data={data} puzzle={puzzle} progress={progress} open={dialogView === view} close={() => setDialogView(null)} returnFocus={rankButton} />}
    </>
  );
}
