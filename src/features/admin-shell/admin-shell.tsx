"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { CalendarDays } from "reicon-react/icons/CalendarDays";
import { ChefHat } from "reicon-react/icons/ChefHat";
import { Inbox } from "reicon-react/icons/Inbox";
import { Layers } from "reicon-react/icons/Layers";
import { Logout } from "reicon-react/icons/Logout";

import { cn } from "@/shared/lib/utils";
import { FoodleButton } from "@/shared/ui/foodle-button";
import {
  foodleHeaderLogoClassName, foodleHeaderLogoImageClassName, foodleHeaderSurfaceClassName,
  foodlePageClassName, foodlePageTitlePillClassName, foodleShellClassName, journalBodyClassName, journalPageClassName,
} from "@/shared/ui/foodle-layout";

import { ADMIN_FEEDBACK_PATH, ADMIN_HOME_PATH, ADMIN_INGREDIENTS_PATH, ADMIN_LOGOUT_API_PATH } from "@/shared/lib/admin-routes";

const sections = [
  { label: "월간 편성", href: ADMIN_HOME_PATH, activePath: ADMIN_HOME_PATH, Icon: CalendarDays },
  { label: "재료 조회", href: ADMIN_INGREDIENTS_PATH, activePath: ADMIN_INGREDIENTS_PATH, Icon: Layers },
  { label: "접수 의견", href: ADMIN_FEEDBACK_PATH, activePath: ADMIN_FEEDBACK_PATH, Icon: Inbox },
];

function AdminNavigation() {
  const pathname = usePathname();

  return (
    <nav aria-label="관리자 탐색" className="mx-[clamp(.75rem,2.6vw,1.3rem)] mt-2.5">
      <ul className="grid auto-cols-fr grid-flow-col rounded-[.85rem] border border-(--foodle-line) bg-(--foodle-cream) p-0.5 [box-shadow:0_2px_4px_#71401b19]">
        {sections.map(({ label, href, activePath, Icon }) => {
          const active = pathname === activePath || pathname.startsWith(`${activePath}/`);
          return (
            <li key={href}>
              <a
                href={href}
                aria-current={pathname === href ? "page" : active ? "location" : undefined}
                className={cn(
                  "flex h-full min-h-11 items-center justify-center gap-1.5 rounded-[.65rem] px-2 py-2 text-center font-brand text-sm/[1.25] font-extrabold no-underline sm:text-base/[1.25]",
                  "focus-visible:outline-2 focus-visible:-outline-offset-4",
                  active
                    ? "bg-[linear-gradient(#874e3e,#642f24)] text-white [box-shadow:inset_0_1px_#ffffff52,0_2px_4px_#67372a29] focus-visible:outline-white"
                    : "text-[#67372a] hover:bg-[#f8e6d2] focus-visible:outline-(--lm-color-focus-ring)",
                )}
              >
                <Icon weight="Filled" aria-hidden="true" className="size-5 shrink-0" />
                {label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  useEffect(() => {
    // A browser can restore a document without consulting the server or HTTP cache.
    function hideBeforeFreeze() {
      document.body.hidden = true;
    }
    function verifyAfterRestore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }

    window.addEventListener("pagehide", hideBeforeFreeze);
    window.addEventListener("pageshow", verifyAfterRestore);
    return () => {
      window.removeEventListener("pagehide", hideBeforeFreeze);
      window.removeEventListener("pageshow", verifyAfterRestore);
    };
  }, []);

  return (
    <div className={foodleShellClassName}>
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:m-2 focus:rounded-md focus:bg-(--foodle-cream) focus:p-3 focus:outline-2 focus:outline-(--lm-color-focus-ring)"
      >
        본문으로 건너뛰기
      </a>
      <div className={cn(foodlePageClassName, journalPageClassName)}>
        <header className={cn(foodleHeaderSurfaceClassName, "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] max-[359px]:grid-cols-[auto_minmax(0,1fr)]")}>
          <div className={foodleHeaderLogoClassName}>
            <FoodleButton asChild appearance="brand">
              <a href={ADMIN_HOME_PATH} aria-label="푸들 Foodle 관리자 홈">
                <Image className={foodleHeaderLogoImageClassName} src="/foodle-art/logo.webp" alt="" width={142} height={104} priority />
              </a>
            </FoodleButton>
          </div>
          <span className={cn(foodlePageTitlePillClassName, "col-start-2 row-start-1 justify-self-center max-[359px]:col-span-full max-[359px]:row-start-2")}>
            <ChefHat weight="Filled" aria-hidden="true" /> 푸들 어드민
          </span>
          <form className="col-start-3 row-start-1 justify-self-end max-[359px]:col-start-2" action={ADMIN_LOGOUT_API_PATH} method="post">
            <FoodleButton appearance="icon" type="submit" aria-label="로그아웃">
              <Logout weight="Filled" aria-hidden="true" />
            </FoodleButton>
          </form>
        </header>
        <AdminNavigation />
        <main id="admin-main" tabIndex={-1} className={cn(journalBodyClassName, "min-w-0 content-start")}>
          {children}
        </main>
      </div>
    </div>
  );
}
