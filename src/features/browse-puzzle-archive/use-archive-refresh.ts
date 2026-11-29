"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useTransition } from "react";

export function useArchiveRefresh(snapshotDate: string, today: string | undefined) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);

  useEffect(() => {
    if (today && today > snapshotDate) refresh();
  }, [refresh, snapshotDate, today]);

  return { loading, refresh };
}
