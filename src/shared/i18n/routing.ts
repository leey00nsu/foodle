import { defineRouting } from "next-intl/routing";

import {
  FOODLE_ARCHIVE_PLAY_PATH, FOODLE_ARCHIVE_RESULT_PATH, FOODLE_COOKBOOK_PATH, FOODLE_HOME_PATH, FOODLE_PLAY_PATH, FOODLE_RECORDS_PATH, FOODLE_RESULT_PATH,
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
    [FOODLE_ARCHIVE_PLAY_PATH]: FOODLE_ARCHIVE_PLAY_PATH,
    [FOODLE_ARCHIVE_RESULT_PATH]: FOODLE_ARCHIVE_RESULT_PATH,
    [FOODLE_RECORDS_PATH]: FOODLE_RECORDS_PATH,
    [FOODLE_COOKBOOK_PATH]: FOODLE_COOKBOOK_PATH,
  },
});

export type PublicLocale = (typeof routing.locales)[number];
type ArchivePathname = typeof FOODLE_ARCHIVE_PLAY_PATH | typeof FOODLE_ARCHIVE_RESULT_PATH;
export type PublicPathname = Exclude<keyof typeof routing.pathnames, ArchivePathname>;

export function readPublicRoute(pathname: string) {
  const english = pathname === "/en" || pathname.startsWith("/en/");
  const path = english ? pathname.slice("/en".length) || "/" : pathname;
  const locale = english ? "en" : routing.defaultLocale;
  const archive = /^\/play\/archive\/(\d{4}-\d{2}-\d{2})(\/result)?$/.exec(path);
  if (archive) {
    const [, date, result] = archive;
    const pathname = result ? FOODLE_ARCHIVE_RESULT_PATH : FOODLE_ARCHIVE_PLAY_PATH;
    return { locale, path: pathname, href: { pathname, params: { date } }, archiveDate: date } as const;
  }
  if (!Object.hasOwn(routing.pathnames, path) || path.includes("[")) return null;
  return { locale, path: path as PublicPathname, href: path as PublicPathname, archiveDate: undefined } as const;
}
