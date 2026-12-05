import type { Metadata } from "next";

import { ChefRecords } from "@/_pages/records/chef-records";
import { db } from "@/server/db/client";
import { getPublishedDates } from "@/server/puzzle-archive/archive-service";
import { toKstDate } from "@/shared/lib/kst-date";

export const metadata: Metadata = { title: "나의 셰프 기록 | Foodle" };
export const dynamic = "force-dynamic";

export default async function RecordsPage() {
  const now = new Date();
  const publishedDates = await getPublishedDates(db, now).catch(() => null);
  return <ChefRecords publishedDates={publishedDates} snapshotDate={toKstDate(now)} />;
}
