import type { Metadata } from "next";

import { Cookbook } from "@/_pages/cookbook";
import { getCookbookCatalog, getCookbookTotals } from "@/server/cookbook-catalog";

export const metadata: Metadata = { title: "나의 요리 도감 | Foodle" };

export default function CookbookPage() {
  const catalog = getCookbookCatalog();
  return <Cookbook catalog={catalog} totals={getCookbookTotals(catalog)} />;
}
