import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";

import { INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import { getPathname } from "@/shared/i18n/navigation";
import type { PublicLocale, PublicPathname } from "@/shared/i18n/routing";

const pages = {
  "/": "home",
  "/play": "play",
  "/play/result": "result",
  "/records": "records",
  "/cookbook": "cookbook",
} as const satisfies Record<PublicPathname, string>;

const openGraphLocales = { ko: "ko_KR", en: "en_US" } satisfies Record<PublicLocale, string>;

export async function publicMetadata(pathname: PublicPathname): Promise<Metadata> {
  const locale = await getLocale() as PublicLocale;
  const t = await getTranslations("Metadata");
  const page = pages[pathname];
  const title = t(`${page}Title`);
  const description = t(`${page}Description`, { count: INGREDIENT_SELECTION_COUNT });
  const canonical = getPathname({ href: pathname, locale });
  const image = { url: "/foodle-og.png", alt: t("imageAlt") };

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        ko: getPathname({ href: pathname, locale: "ko" }),
        en: getPathname({ href: pathname, locale: "en" }),
      },
    },
    openGraph: {
      type: "website",
      url: canonical,
      siteName: t("siteName"),
      locale: openGraphLocales[locale],
      alternateLocale: openGraphLocales[locale === "ko" ? "en" : "ko"],
      title,
      description,
      images: [{ ...image, width: 1200, height: 630, type: "image/png" }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
