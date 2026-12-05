import type { Metadata } from "next";

import { FoodleResultPage } from "@/_pages/play/ui/foodle-board";

export const metadata: Metadata = { title: "플레이 결과 | Foodle" };

export default function ResultPage() {
  return <FoodleResultPage />;
}
