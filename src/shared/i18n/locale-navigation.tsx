"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useLayoutEffect, useRef, useTransition, type ReactNode } from "react";

import { getPathname } from "./navigation";
import { readPublicRoute, routing, type PublicLocale } from "./routing";

const LocaleNavigationContext = createContext<{
  switchingLocale: boolean;
  switchLocale: (locale: PublicLocale) => void;
} | null>(null);

export function LocaleNavigationProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const locale = readPublicRoute(pathname)?.locale ?? routing.defaultLocale;
  const [switchingLocale, startLocaleSwitch] = useTransition();
  const pendingLocation = useRef<{ href: string; hash: string } | null>(null);

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useLayoutEffect(() => {
    if (switchingLocale) return;
    const destination = pendingLocation.current;
    pendingLocation.current = null;
    const { pathname, search, hash } = window.location;
    if (destination && pathname + search === destination.href && hash !== destination.hash) {
      // Adding the fragment after the route commits avoids duplicate hashes from the Next route cache.
      window.history.replaceState(null, "", destination.href + destination.hash);
    }
  }, [pathname, switchingLocale]);

  function switchLocale(nextLocale: PublicLocale) {
    const { pathname, search, hash } = window.location;
    const route = readPublicRoute(pathname);
    if (!route || route.locale === nextLocale) return;
    const href = getPathname({ href: route.href, locale: nextLocale }) + search;
    pendingLocation.current = { href, hash };
    startLocaleSwitch(() => router.push(href, { scroll: false }));
  }

  return (
    <LocaleNavigationContext.Provider value={{ switchingLocale, switchLocale }}>
      {children}
    </LocaleNavigationContext.Provider>
  );
}

export function useLocaleNavigation() {
  const navigation = useContext(LocaleNavigationContext);
  if (!navigation) throw new Error("Missing locale navigation provider");
  return navigation;
}
