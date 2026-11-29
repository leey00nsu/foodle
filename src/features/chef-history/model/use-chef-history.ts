"use client";

import { useEffect, useState } from "react";

import { msUntilNextKstDay, toKstDate } from "@/shared/lib/kst-date";

import { historyChanged, isHistoryStorageEvent, readChefHistory } from "./history-storage";

export function useChefHistory() {
  const [history, setHistory] = useState<ReturnType<typeof readChefHistory>>();

  useEffect(() => {
    let midnightTimer: ReturnType<typeof setTimeout>;
    function refresh() {
      const now = new Date();
      const date = toKstDate(now);
      setHistory(readChefHistory(date));
      clearTimeout(midnightTimer);
      midnightTimer = setTimeout(refresh, msUntilNextKstDay(date, now) + 50);
    }

    function onStorage(event: StorageEvent) {
      if (isHistoryStorageEvent(event)) refresh();
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") refresh();
    }

    window.addEventListener(historyChanged, refresh);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    refresh();
    return () => {
      clearTimeout(midnightTimer);
      window.removeEventListener(historyChanged, refresh);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return history;
}
