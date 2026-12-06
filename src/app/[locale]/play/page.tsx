import { FoodleGamePage } from "@/_pages/play/ui/foodle-board";

import { FOODLE_PLAY_PATH } from "@/shared/lib/foodle-routes";

import { publicMetadata } from "../metadata";

export function generateMetadata() {
  return publicMetadata(FOODLE_PLAY_PATH);
}


export default function PlayPage() {
  return <FoodleGamePage />;
}
