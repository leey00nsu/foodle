"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useTransition } from "react";

const dateRefreshIntervalMs = 15_000;

export function useArchiveRefresh(snapshotDate: string, today: string | undefined) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);
  const refreshIfIdle = useEffectEvent(() => {
    if (!loading) refresh();
  });

  useEffect(() => {
    if (!today || today <= snapshotDate) return;

    // The browser can cross midnight before the server clock changes dates.
    refreshIfIdle();
    const interval = setInterval(refreshIfIdle, dateRefreshIntervalMs);
    return () => clearInterval(interval);
  }, [snapshotDate, today]);

  return { loading, refresh };
}
