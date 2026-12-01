import type { ReactNode } from "react";

import { FoodleRouteFrame } from "@/_pages/play";

export default function PlayLayout({ children }: { children: ReactNode }) {
  return <FoodleRouteFrame>{children}</FoodleRouteFrame>;
}
