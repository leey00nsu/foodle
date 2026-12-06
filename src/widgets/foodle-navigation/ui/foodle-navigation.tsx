"use client";

import { Menu } from "@base-ui/react/menu";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { BookOpen, CalendarDays, ChefHat, Menu as MenuIcon } from "reicon-react";

import { Link } from "@/shared/i18n/navigation";

import { FOODLE_HOME_PATH, FOODLE_RECORDS_PATH, FOODLE_COOKBOOK_PATH } from "@/shared/lib/foodle-routes";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleHeaderClassName, foodleHeaderControlsClassName, foodleHeaderLogoClassName, foodleHeaderLogoImageClassName } from "@/shared/ui/foodle-layout";

import { LocaleMenu } from "./locale-menu";
import { foodleMenuItemClassName, foodleMenuPopupClassName } from "./menu-styles";
import { PrivacyPolicyDialog } from "./privacy-policy-dialog";

function HomeLogo({ plain }: { plain: boolean }) {
  const t = useTranslations("Navigation");
  const logo = (
    <Link href={FOODLE_HOME_PATH} aria-label={t("home")}>
      <Image className={foodleHeaderLogoImageClassName} src="/foodle-art/logo.webp" alt="" width={142} height={104} priority />
    </Link>
  );
  return plain ? logo : <FoodleButton appearance="brand" asChild>{logo}</FoodleButton>;
}

export function HeaderBrand({ plain = false }: { plain?: boolean }) {
  return (
    <div className={foodleHeaderLogoClassName}>
      <HomeLogo plain={plain} />
      <LocaleMenu />
    </div>
  );
}

function PageMenu({ current }: { current?: "records" | "cookbook" }) {
  const t = useTranslations("Navigation");
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={t("menu")}
        render={<FoodleButton appearance="icon" />}
      >
        <MenuIcon weight="Filled" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-20" sideOffset={8} align="end">
          <Menu.Popup aria-label={t("pages")} className={foodleMenuPopupClassName}>
            <Menu.LinkItem className={foodleMenuItemClassName} closeOnClick render={<Link href={FOODLE_RECORDS_PATH} aria-current={current === "records" ? "page" : undefined} />}>
              <ChefHat weight="Filled" aria-hidden="true" /> {t("records")}
            </Menu.LinkItem>
            <Menu.LinkItem className={foodleMenuItemClassName} closeOnClick render={<Link href={FOODLE_COOKBOOK_PATH} aria-current={current === "cookbook" ? "page" : undefined} />}>
              <BookOpen weight="Filled" aria-hidden="true" /> {t("cookbook")}
            </Menu.LinkItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function PageControls({ current }: { current?: "records" | "cookbook" }) {
  const t = useTranslations("Navigation");
  return (
    <>
      <PageMenu current={current} />
      <FoodleButton asChild appearance="icon">
        <Link href={FOODLE_RECORDS_PATH} aria-label={t("records")} aria-current={current === "records" ? "page" : undefined}>
          <CalendarDays weight="Filled" aria-hidden="true" />
        </Link>
      </FoodleButton>
      <PrivacyPolicyDialog />
    </>
  );
}

export function HistoryHeader({ current, children }: {
  current: "records" | "cookbook";
  children?: React.ReactNode;
}) {
  return (
    <header className={foodleHeaderClassName}>
      <HeaderBrand />
      {children}
      <div className={foodleHeaderControlsClassName}><PageControls current={current} /></div>
    </header>
  );
}
