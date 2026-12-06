import type { ReactNode } from "react";

import { FoodleRouteFrame } from "@/_pages/play/ui/foodle-board";

export default function PlayLayout({ children }: { children: ReactNode }) {
  return <FoodleRouteFrame>{children}</FoodleRouteFrame>;
}
