import type { Metadata } from "next";
import type { ReactNode } from "react";

import "@/_app/styles/globals.css";
import { FoodleRouteProvider } from "@/_pages/play";

export const metadata: Metadata = {
  metadataBase: new URL("https://foodle.code-orangutan.site"),
  title: "Foodle",
  description: "매일 한 번, 사진으로 맞히는 레시피",
  icons: {
    icon: { url: "/favicon-chef.png", type: "image/png", sizes: "256x256" },
    apple: { url: "/favicon-chef.png", type: "image/png", sizes: "256x256" },
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ko">
      <body><FoodleRouteProvider>{children}</FoodleRouteProvider></body>
    </html>
  );
}
