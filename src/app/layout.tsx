import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { LocaleNavigationProvider } from "@/shared/i18n/locale-navigation";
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

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <body>
        <FoodleQueryProvider>
          <LocaleNavigationProvider>
            <PlayCoordinator>{children}</PlayCoordinator>
          </LocaleNavigationProvider>
        </FoodleQueryProvider>
      </body>
    </html>
  );
}
