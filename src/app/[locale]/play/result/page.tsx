import { FoodleResultPage } from "@/_pages/play/ui/foodle-board";

import { FOODLE_RESULT_PATH } from "@/shared/lib/foodle-routes";

import { publicMetadata } from "../../metadata";

export function generateMetadata() {
  return publicMetadata(FOODLE_RESULT_PATH);
}


export default function ResultPage() {
  return <FoodleResultPage />;
}
