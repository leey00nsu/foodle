"use client";

import { Menu } from "@base-ui/react/menu";
import Image from "next/image";
import Link from "next/link";
import { BookOpen, CalendarDays, ChefHat, Menu as MenuIcon } from "reicon-react";

import { FOODLE_HOME_PATH, FOODLE_RECORDS_PATH, FOODLE_COOKBOOK_PATH } from "@/shared/lib/foodle-routes";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleHeaderClassName, foodleHeaderControlsClassName, foodleHeaderLogoClassName, foodleHeaderLogoImageClassName } from "@/shared/ui/foodle-layout";

import { PrivacyPolicyDialog } from "./privacy-policy-dialog";

const menuLinkClassName = [
  "flex min-h-11 items-center gap-[.45rem] rounded-[.65rem] px-[.65rem] text-[.88rem] font-[760] [&>svg]:size-[1.15rem]",
  "aria-[current=page]:text-[#953e29]",
  "[&:is(:hover,[data-highlighted])]:bg-[#f8e6d2] [&:is(:hover,[data-highlighted])]:outline-2 [&:is(:hover,[data-highlighted])]:-outline-offset-2 [&:is(:hover,[data-highlighted])]:outline-(--lm-color-focus-ring)",
].join(" ");

export function HomeLogo({ plain = false }: { plain?: boolean }) {
  const logo = (
    <Link href={FOODLE_HOME_PATH} aria-label="푸들 Foodle 시작 화면">
      <Image className={foodleHeaderLogoImageClassName} src="/foodle-art/logo.webp" alt="" width={142} height={104} priority />
    </Link>
  );
  return plain ? logo : <FoodleButton appearance="brand" asChild>{logo}</FoodleButton>;
}

function PageMenu({ current }: { current?: "records" | "cookbook" }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label="페이지 메뉴"
        render={<FoodleButton appearance="icon" />}
      >
        <MenuIcon weight="Filled" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-20" sideOffset={8} align="end">
          <Menu.Popup aria-label="페이지 이동" className="foodle-page-menu grid min-w-[10.5rem] gap-[.2rem] rounded-2xl border border-(--foodle-line) bg-(--foodle-cream) p-[.35rem] text-(--lm-color-foreground-default) [box-shadow:0_.45rem_1.25rem_#58281924]">
            <Menu.LinkItem className={menuLinkClassName} closeOnClick render={<Link href={FOODLE_RECORDS_PATH} aria-current={current === "records" ? "page" : undefined} />}>
              <ChefHat weight="Filled" aria-hidden="true" /> 나의 셰프 기록
            </Menu.LinkItem>
            <Menu.LinkItem className={menuLinkClassName} closeOnClick render={<Link href={FOODLE_COOKBOOK_PATH} aria-current={current === "cookbook" ? "page" : undefined} />}>
              <BookOpen weight="Filled" aria-hidden="true" /> 나의 요리 도감
            </Menu.LinkItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function PageControls({ current }: { current?: "records" | "cookbook" }) {
  return (
    <>
      <PageMenu current={current} />
      <FoodleButton asChild appearance="icon">
        <Link href={FOODLE_RECORDS_PATH} aria-label="나의 셰프 기록" aria-current={current === "records" ? "page" : undefined}>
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
      <div className={foodleHeaderLogoClassName}><HomeLogo /></div>
      {children}
      <div className={foodleHeaderControlsClassName}><PageControls current={current} /></div>
    </header>
  );
}
