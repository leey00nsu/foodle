import type { Metadata } from "next";

import { FoodleGamePage } from "@/_pages/play/ui/foodle-board";

export const metadata: Metadata = { title: "오늘의 요리 | Foodle" };

export default function PlayPage() {
  return <FoodleGamePage />;
}
