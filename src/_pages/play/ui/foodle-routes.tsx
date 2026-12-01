"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import type { CookResult, DailyPuzzle } from "@/entities/puzzle";
import { completedPuzzleRecord, saveCompletedRecord } from "@/features/chef-history";
import { useFoodleGame, usePlaySession } from "@/features/play-puzzle";

const WELCOME_KEY = "foodle:onboarding:v1";

function recordCompletedCook(puzzle: DailyPuzzle, result: CookResult) {
  const record = completedPuzzleRecord(puzzle, {
    attempts: [result], attemptsUsed: result.attemptNumber, remainingAttempts: result.remainingAttempts,
    completed: result.completed, success: result.success, stars: result.stars,
    recipe: result.recipe, catalogMenu: result.catalogMenu,
  });
  if (record) saveCompletedRecord(record);
}

function useRouteController() {
  const pathname = usePathname();
  const router = useRouter();
  const isGame = pathname === "/play";
  const isResult = pathname === "/play/result";
  const observesToday = pathname === "/" || isGame || isResult;
  // Keep the query and any started cook alive across client navigation away from play.
  const [observingToday, setObservingToday] = useState(observesToday);
  if (observesToday && !observingToday) setObservingToday(true);

  const game = useFoodleGame(observingToday);
  const { screen, reloadToday } = game;
  const today = screen.status === "available" ? screen.today : undefined;
  const play = usePlaySession(game, isGame || (isResult && Boolean(today?.progress.completed)), recordCompletedCook);
  const progress = play?.session.progress ?? today?.progress;
  const restoredCompletion = today?.progress.completed ? play?.session.progress : undefined;
  const puzzle = today?.puzzle;
  const completed = progress?.completed;
  const newCompletionId = play?.newCompletionId;
  const handledCompletion = useRef<string>(undefined);
  const [welcomePending, setWelcomePending] = useState(false);

  useEffect(() => {
    try {
      setWelcomePending(window.localStorage.getItem(WELCOME_KEY) !== "yes");
    } catch {
      setWelcomePending(true);
    }
  }, []);

  useEffect(() => {
    if (!puzzle || !restoredCompletion) return;
    const record = completedPuzzleRecord(puzzle, restoredCompletion);
    if (record) saveCompletedRecord(record);
  }, [puzzle, restoredCompletion]);

  useEffect(() => {
    if (newCompletionId && newCompletionId !== handledCompletion.current) {
      handledCompletion.current = newCompletionId;
      if (isGame && window.location.pathname === pathname) router.push("/play/result");
    }
  }, [isGame, newCompletionId, pathname, router]);

  useEffect(() => {
    if (isResult && completed === false && window.location.pathname === pathname) {
      router.replace("/play");
    }
  }, [completed, isResult, pathname, router]);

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

  return { screen, reloadToday, play, progress, welcomePending, deferWelcome, completeWelcome };
}

const FoodleRoutes = createContext<ReturnType<typeof useRouteController> | null>(null);

export function FoodleRouteProvider({ children }: { children: ReactNode }) {
  const routes = useRouteController();
  return <FoodleRoutes.Provider value={routes}>{children}</FoodleRoutes.Provider>;
}

export function useFoodleRoutes() {
  const routes = useContext(FoodleRoutes);
  if (!routes) throw new Error("Foodle pages require FoodleRouteProvider");
  return routes;
}
