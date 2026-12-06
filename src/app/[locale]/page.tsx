import { FoodleHome } from "@/_pages/play/ui/foodle-board";
import { FOODLE_HOME_PATH } from "@/shared/lib/foodle-routes";

import { publicMetadata } from "./metadata";

export function generateMetadata() {
  return publicMetadata(FOODLE_HOME_PATH);
}

export default function Home() {
  return <FoodleHome />;
}
