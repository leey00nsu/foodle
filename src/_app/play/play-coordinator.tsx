"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStore } from "zustand";

import { archiveDetailKey, invalidateArchiveDetail } from "@/entities/puzzle/api/archive-detail";
import { dailyLeaderboardKey } from "@/entities/puzzle/api/daily-leaderboard";
import { completedPuzzleRecord } from "@/features/chef-history/model/history";
import { saveCompletedRecord } from "@/features/chef-history/model/history-storage";
import { cookMutationKey, playQuery, submitCook, type ArchiveKey, type TodayKey } from "@/features/play-puzzle/api/play-requests";
import { PlayActionsContext, PlayQueryContext, PlayStoreContext } from "@/features/play-puzzle/model/play-context";
import { createPlayDraftStorage } from "@/features/play-puzzle/model/play-drafts";
import { createPlayRuntime } from "@/features/play-puzzle/model/play-runtime";
import { createPlayStore } from "@/features/play-puzzle/model/play-store";
import { WelcomeProvider } from "@/features/play-puzzle/model/welcome";
import { useLocaleNavigation } from "@/shared/i18n/locale-navigation";
import { getPathname } from "@/shared/i18n/navigation";
import { readPublicRoute } from "@/shared/i18n/routing";
import { FOODLE_ARCHIVE_PLAY_PATH, FOODLE_ARCHIVE_RESULT_PATH, FOODLE_HOME_PATH, FOODLE_PLAY_PATH, FOODLE_RESULT_PATH, FOODLE_RECORDS_PATH } from "@/shared/lib/foodle-routes";
import { msUntilNextKstDay, toKstDate } from "@/shared/lib/kst-date";
import { usePrivateViewRevision } from "@/shared/lib/use-private-view-revision";

function useTodayKey(enabled: boolean, visibleRoute: boolean) {
  const client = useQueryClient();
  const instance = useId();
  const [key, setKey] = useState<TodayKey>(() => ["play", "today", instance, toKstDate(new Date()), 0]);
  const currentKey = useRef(key);
  const returnRevision = useRef<number>(-1);
  const wasVisibleRoute = useRef(visibleRoute);

  const refresh = useCallback((reason: "calendar" | "return" | "explicit") => {
    const previous = currentKey.current;
    const date = toKstDate(new Date());
    if (previous[3] === date) {
      if (reason === "calendar") return;
      if (reason === "return" && !client.getQueryState(previous)) return;
    }
    const next: TodayKey = ["play", "today", instance, date, previous[4] + 1];
    if (reason === "return" && previous[3] === date) returnRevision.current = next[4];
    currentKey.current = next;
    void client.cancelQueries({ queryKey: previous, exact: true });
    setKey(next);
  }, [client, instance]);

  useLayoutEffect(() => {
    if (visibleRoute && !wasVisibleRoute.current) refresh("return");
    wasVisibleRoute.current = visibleRoute;
  }, [refresh, visibleRoute]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let wasHidden = document.visibilityState === "hidden";
    let checkedSinceHidden = false;
    function check() {
      clearTimeout(timer);
      refresh("calendar");
      timer = setTimeout(check, msUntilNextKstDay(currentKey.current[3], new Date()));
    }
    function onHidden() {
      wasHidden = true;
      checkedSinceHidden = false;
    }
    function revalidateReturn() {
      if (visibleRoute && !checkedSinceHidden) refresh("return");
      checkedSinceHidden = true;
      wasHidden = false;
    }
    function onVisible() {
      if (document.visibilityState === "hidden") return onHidden();
      check();
      if (wasHidden) revalidateReturn();
    }
    function onPageShow(event: PageTransitionEvent) {
      check();
      if (event.persisted) revalidateReturn();
    }
    check();
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("pagehide", onHidden);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("pagehide", onHidden);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, refresh, visibleRoute]);

  const reloadToday = useCallback(() => refresh("explicit"), [refresh]);
  return { key, currentKey, returning: key[4] === returnRevision.current, reloadToday };
}

export function PlayCoordinator({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { switchingLocale } = useLocaleNavigation();
  const route = useMemo(() => readPublicRoute(pathname), [pathname]);
  const page = route?.path;
  const archiveDate = route?.archiveDate;
  const client = useQueryClient();
  const observesToday = page === FOODLE_HOME_PATH || page === FOODLE_PLAY_PATH || page === FOODLE_RESULT_PATH;
  const showsRecords = page === FOODLE_RECORDS_PATH;
  const [completion, setCompletion] = useState<{ date: string; archive: boolean }>();
  const requestedResult = useRef<string>(undefined);
  const [observingToday, setObservingToday] = useState(observesToday);
  if (observesToday && !observingToday) setObservingToday(true);
  const { key, currentKey, returning, reloadToday } = useTodayKey(observingToday || showsRecords, observesToday);
  const query = useQuery({ ...playQuery(key), enabled: observingToday && !archiveDate });
  const { visible, revision } = usePrivateViewRevision();
  const [archiveReloads, setArchiveReloads] = useState(0);
  const reloadArchive = useCallback(() => setArchiveReloads((current) => current + 1), []);
  const instance = key[2];
  const archiveKey = useMemo<ArchiveKey>(() => ["play", "archive", instance, archiveDate ?? "", revision + ":" + archiveReloads],
    [archiveDate, archiveReloads, instance, revision]);
  const archiveQuery = useQuery({ ...playQuery(archiveKey), enabled: Boolean(archiveDate && visible) });
  const currentArchiveKey = useRef<ArchiveKey>(undefined);
  useLayoutEffect(() => {
    currentArchiveKey.current = archiveDate && visible ? archiveKey : undefined;
  }, [archiveDate, archiveKey, visible]);
  const { mutateAsync: post } = useMutation({
    mutationFn: submitCook, mutationKey: cookMutationKey(key[2]), networkMode: "always", retry: false,
  });
  const [store] = useState(createPlayStore);
  const [runtime] = useState(() => createPlayRuntime({
    client, store, drafts: createPlayDraftStorage(), reloadToday, reloadArchive,
    currentToday() {
      const key = currentKey.current;
      const snapshot = client.getQueryData(playQuery(key).queryKey);
      if (snapshot?.status === "available" && snapshot.source.date === toKstDate(new Date())) {
        return { key, snapshot };
      }
    },
    currentArchive() {
      const key = currentArchiveKey.current;
      if (!key) return;
      const snapshot = client.getQueryData(playQuery(key).queryKey);
      if (snapshot?.status === "available") return { key, snapshot };
    },
    onCompletion(puzzle, progress, origin, source) {
      const record = completedPuzzleRecord(puzzle, progress);
      if (record) saveCompletedRecord(record);
      if (origin !== "restored") {
        if (progress.playMode !== "archive") {
          const leaderboard = { queryKey: dailyLeaderboardKey(puzzle.date, puzzle.id) };
          void client.cancelQueries(leaderboard).then(() => client.invalidateQueries(leaderboard));
        }
        void invalidateArchiveDetail(client, puzzle.date);
      }
      if (origin === "current") setCompletion({ date: puzzle.date, archive: source.mode === "archive" });
    },
    onSessionChange(source) {
      void client.resetQueries({ queryKey: dailyLeaderboardKey(source.date, source.puzzleId) });
      void client.resetQueries({ queryKey: archiveDetailKey(source.date) });
    },
  }));
  const source = useStore(store, (state) => state.source);
  const request = useStore(store, (state) => state.request);
  const snapshot = query.data;
  const archiveSnapshot = archiveQuery.data;
  const screenValue = useMemo(() => archiveDate ? { key: archiveKey, reload: reloadArchive }
    : { key, reload: reloadToday }, [archiveDate, archiveKey, key, reloadArchive, reloadToday]);

  useEffect(() => runtime.cancelStaleReads(key), [key, runtime]);
  useEffect(() => runtime.cancelStaleReads(archiveKey), [archiveKey, runtime]);
  useEffect(() => {
    if (observingToday || showsRecords) runtime.recoverPrevious(key[2]);
  }, [key, observingToday, runtime, showsRecords]);

  useEffect(() => {
    if (archiveDate || snapshot?.status !== "available" || key !== currentKey.current
      || snapshot.source.date !== toKstDate(new Date())) return;
    runtime.sync(snapshot, page === FOODLE_PLAY_PATH
      || (page === FOODLE_RESULT_PATH && snapshot.today.progress.completed), returning);
  }, [archiveDate, currentKey, key, page, returning, runtime, snapshot]);

  useEffect(() => {
    if (archiveSnapshot?.status === "available" && currentArchiveKey.current === archiveKey) {
      runtime.sync(archiveSnapshot, true);
    }
  }, [archiveKey, archiveSnapshot, runtime]);

  useEffect(() => {
    if (switchingLocale) {
      requestedResult.current = undefined;
      return;
    }
    if (window.location.pathname !== pathname) return;
    if (completion) {
      const href = route?.path === FOODLE_ARCHIVE_PLAY_PATH && completion.archive && completion.date === route.archiveDate
        ? getPathname({ href: { pathname: FOODLE_ARCHIVE_RESULT_PATH, params: { date: route.archiveDate } }, locale: route.locale })
        : route?.path === FOODLE_PLAY_PATH && !completion.archive && completion.date === toKstDate(new Date())
          ? getPathname({ href: FOODLE_RESULT_PATH, locale: route.locale }) : undefined;
      if (href) {
        // A language switch can supersede the first push.
        if (requestedResult.current !== href) {
          requestedResult.current = href;
          router.push(href);
        }
        return;
      }
      requestedResult.current = undefined;
      setCompletion(undefined);
    }
    if (route?.path === FOODLE_ARCHIVE_RESULT_PATH && archiveSnapshot?.status === "available"
      && route.archiveDate === archiveKey[3] && !archiveSnapshot.today.progress.completed) {
      const latest = client.getQueryData(playQuery(archiveKey).queryKey);
      if (latest?.status === "available" && !latest.today.progress.completed) {
        router.replace(getPathname({ href: { pathname: FOODLE_ARCHIVE_PLAY_PATH, params: { date: route.archiveDate } }, locale: route.locale }));
      }
    }
    if (route?.path === FOODLE_RESULT_PATH && snapshot?.status === "available"
      && !snapshot.today.progress.completed && key === currentKey.current
      && snapshot.source.date === toKstDate(new Date())) {
      // Check the live cache in case a status check settled after this render.
      const latest = client.getQueryData(playQuery(key).queryKey);
      if (latest?.status === "available" && !latest.today.progress.completed) {
        router.replace(getPathname({ href: FOODLE_PLAY_PATH, locale: route.locale }));
      }
    }
  }, [archiveKey, archiveSnapshot, client, completion, currentKey, key, pathname, route, router, snapshot, switchingLocale]);

  useEffect(() => {
    if (source && request) void runtime.run(source, request, post);
  }, [post, request, runtime, source]);

  return (
    <PlayQueryContext.Provider value={screenValue}>
      <PlayStoreContext.Provider value={store}>
        <PlayActionsContext.Provider value={runtime.dispatch}>
          <WelcomeProvider>{children}</WelcomeProvider>
        </PlayActionsContext.Provider>
      </PlayStoreContext.Provider>
    </PlayQueryContext.Provider>
  );
}
