import type { Metadata } from "next";
import type { ReactNode } from "react";

import { FOODLE_PUBLIC_ORIGIN } from "@/shared/lib/site-origin";
import { PlayCoordinator } from "@/_app/play/play-coordinator";
import { FoodleQueryProvider } from "@/_app/query/query-provider";
import "@/_app/styles/globals.css";

const chefIcon = { url: "/favicon-chef.png", type: "image/png", sizes: "256x256" };

export const metadata: Metadata = {
  metadataBase: new URL(FOODLE_PUBLIC_ORIGIN),
  title: "Foodle",
  description: "매일 한 번, 사진으로 맞히는 레시피",
  icons: {
    icon: chefIcon,
    apple: chefIcon,
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        <FoodleQueryProvider>
          <PlayCoordinator>{children}</PlayCoordinator>
        </FoodleQueryProvider>
      </body>
    </html>
  );
}
