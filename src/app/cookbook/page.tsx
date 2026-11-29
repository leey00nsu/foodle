import type { Metadata } from "next";

import { Cookbook } from "@/_pages/cookbook";
import { db } from "@/server/db/client";
import { getCookbookDishes } from "@/server/puzzle-archive/archive-service";
import { toKstDate } from "@/shared/lib/kst-date";

export const metadata: Metadata = { title: "나의 요리 도감 | Foodle" };
export const dynamic = "force-dynamic";

export default async function CookbookPage() {
  const now = new Date();
  const dishes = await getCookbookDishes(db, now).catch(() => null);
  return <Cookbook dishes={dishes} snapshotDate={toKstDate(now)} />;
}
