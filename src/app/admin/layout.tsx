import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "Foodle 관리자", template: "%s | Foodle 관리자" },
  robots: { index: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
