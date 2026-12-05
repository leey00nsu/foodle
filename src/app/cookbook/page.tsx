import type { Metadata } from "next";

import { Cookbook } from "@/_pages/cookbook/cookbook";
import { db } from "@/server/db/client";
import { getCookbookSnapshot } from "@/server/puzzle-archive/archive-service";
import { toKstDate } from "@/shared/lib/kst-date";

export const metadata: Metadata = { title: "나의 요리 도감 | Foodle" };
export const dynamic = "force-dynamic";

export default async function CookbookPage() {
  const now = new Date();
  const snapshot = await getCookbookSnapshot(db, now).catch(() => ({
    date: toKstDate(now),
    currentPuzzleId: null,
    dishes: null,
  }));
  return <Cookbook snapshot={snapshot} />;
}
