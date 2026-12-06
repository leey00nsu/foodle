import { cookies } from "next/headers";

import { Cookbook } from "@/_pages/cookbook/cookbook";
import { db } from "@/server/db/client";
import { getCookbookSnapshot } from "@/server/puzzle-archive/archive-service";
import { hashSessionToken, SESSION_COOKIE_NAME } from "@/server/session";
import { toKstDate } from "@/shared/lib/kst-date";

import { FOODLE_COOKBOOK_PATH } from "@/shared/lib/foodle-routes";

import { publicMetadata } from "../metadata";

export function generateMetadata() {
  return publicMetadata(FOODLE_COOKBOOK_PATH);
}

export const dynamic = "force-dynamic";

export default async function CookbookPage() {
  const now = new Date();
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const snapshot = await getCookbookSnapshot(db, now, {
    tokenHash: token ? hashSessionToken(token) : undefined,
  }).catch(() => ({
    date: toKstDate(now),
    currentPuzzleId: null,
    dishes: null,
  }));
  return <Cookbook snapshot={snapshot} />;
}
