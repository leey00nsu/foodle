import type { Metadata } from "next";

import { ChefRecords } from "@/_pages/records";

export const metadata: Metadata = { title: "나의 셰프 기록 | Foodle" };

export default function RecordsPage() {
  return <ChefRecords />;
}
