import { defineRouting } from "next-intl/routing";

import {
  FOODLE_COOKBOOK_PATH, FOODLE_HOME_PATH, FOODLE_PLAY_PATH, FOODLE_RECORDS_PATH, FOODLE_RESULT_PATH,
} from "@/shared/lib/foodle-routes";

export const routing = defineRouting({
  locales: ["ko", "en"],
  defaultLocale: "ko",
  localePrefix: "as-needed",
  localeDetection: false,
  localeCookie: false,
  alternateLinks: false,
  pathnames: {
    [FOODLE_HOME_PATH]: FOODLE_HOME_PATH,
    [FOODLE_PLAY_PATH]: FOODLE_PLAY_PATH,
    [FOODLE_RESULT_PATH]: FOODLE_RESULT_PATH,
    [FOODLE_RECORDS_PATH]: FOODLE_RECORDS_PATH,
    [FOODLE_COOKBOOK_PATH]: FOODLE_COOKBOOK_PATH,
  },
});

export type PublicLocale = (typeof routing.locales)[number];
export type PublicPathname = keyof typeof routing.pathnames;

export function readPublicRoute(pathname: string) {
  const english = pathname === "/en" || pathname.startsWith("/en/");
  const path = english ? pathname.slice("/en".length) || "/" : pathname;
  if (!Object.hasOwn(routing.pathnames, path)) return null;
  return { locale: english ? "en" : routing.defaultLocale, path: path as PublicPathname } as const;
}
