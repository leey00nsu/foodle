import type { Metadata } from "next";
import type { ReactNode } from "react";

import "@/_app/styles/globals.css";

export const metadata: Metadata = {
  title: "Foodle",
  description: "매일 한 번, 사진으로 맞히는 레시피",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
