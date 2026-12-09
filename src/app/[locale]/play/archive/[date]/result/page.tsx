import { notFound } from "next/navigation";

import { FoodleResultPage } from "@/_pages/play/ui/foodle-board";
import { FOODLE_ARCHIVE_RESULT_PATH } from "@/shared/lib/foodle-routes";
import { parseCalendarDate } from "@/shared/lib/kst-date";

import { publicMetadata } from "../../../../metadata";

type PuzzlePageProps = { params: Promise<{ date: string }> };

export async function generateMetadata({ params }: PuzzlePageProps) {
  const { date } = await params;
  if (!Number.isFinite(parseCalendarDate(date))) notFound();
  return publicMetadata({ pathname: FOODLE_ARCHIVE_RESULT_PATH, params: { date } });
}

export default async function ArchiveResultPage({ params }: PuzzlePageProps) {
  const { date } = await params;
  if (!Number.isFinite(parseCalendarDate(date))) notFound();
  return <FoodleResultPage />;
}
