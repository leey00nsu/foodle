import { ChefRecords } from "@/_pages/records/chef-records";
import { db } from "@/server/db/client";
import { getPublishedDates } from "@/server/puzzle-archive/archive-service";
import { toKstDate } from "@/shared/lib/kst-date";

import { FOODLE_RECORDS_PATH } from "@/shared/lib/foodle-routes";

import { publicMetadata } from "../metadata";

export function generateMetadata() {
  return publicMetadata(FOODLE_RECORDS_PATH);
}

export const dynamic = "force-dynamic";

export default async function RecordsPage() {
  const now = new Date();
  const publishedDates = await getPublishedDates(db, now).catch(() => null);
  return <ChefRecords publishedDates={publishedDates} snapshotDate={toKstDate(now)} />;
}
