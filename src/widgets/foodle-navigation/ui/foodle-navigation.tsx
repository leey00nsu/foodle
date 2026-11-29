"use client";

import { Menu } from "@base-ui/react/menu";
import Image from "next/image";
import Link from "next/link";
import { BookOpen, CalendarDays, ChefHat, Menu as MenuIcon } from "reicon-react";

import { MotionButton } from "@/shared/ui/motion-button";

const dateFormatter = new Intl.DateTimeFormat("ko-KR", { timeZone: "UTC", month: "long", day: "numeric" });
let homeStartRequested = false;

export function hasHomeStartRequest() {
  return homeStartRequested;
}

export function clearHomeStartRequest() {
  homeStartRequested = false;
}

export function HomeLogo({ onReturn }: { onReturn?: () => void }) {
  const label = "푸들 Foodle 시작 화면";
  const logo = <Image src="/foodle-art/logo.webp" alt="" width={142} height={104} priority />;

  return onReturn ? (
    <MotionButton aria-label={label} className="foodle-brand-button" variant="ghost" onClick={onReturn}>
      {logo}
    </MotionButton>
  ) : (
    <MotionButton className="foodle-brand-button" variant="ghost" asChild>
      <Link href="/" aria-label={label} onNavigate={() => { homeStartRequested = true; }}>{logo}</Link>
    </MotionButton>
  );
}

export function PageMenu({ current }: { current?: "records" | "cookbook" }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label="페이지 메뉴"
        render={<MotionButton className="foodle-menu-trigger" size="icon" variant="outline" />}
      >
        <MenuIcon weight="Filled" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="foodle-menu-positioner" sideOffset={8} align="end">
          <Menu.Popup aria-label="페이지 이동" className="foodle-page-menu">
            <Menu.LinkItem closeOnClick render={<Link href="/records" aria-current={current === "records" ? "page" : undefined} />}>
              <ChefHat weight="Filled" aria-hidden="true" /> 나의 셰프 기록
            </Menu.LinkItem>
            <Menu.LinkItem closeOnClick render={<Link href="/cookbook" aria-current={current === "cookbook" ? "page" : undefined} />}>
              <BookOpen weight="Filled" aria-hidden="true" /> 나의 요리 도감
            </Menu.LinkItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function PageControls({ date, current }: { date?: string; current?: "records" | "cookbook" }) {
  const dayLabel = date ? dateFormatter.format(new Date(date + "T00:00:00Z")).replace(/일$/, " 일") : "";

  return (
    <>
      <PageMenu current={current} />
      <MotionButton asChild variant="outline" className="foodle-ticket foodle-date-link">
        <Link href="/records" aria-current={current === "records" ? "page" : undefined}>
          <CalendarDays weight="Filled" aria-hidden="true" />
          {date ? (
            <>
              <span><time dateTime={date}>{dayLabel}</time>의 요리</span>
              <span className="sr-only"> (나의 셰프 기록)</span>
            </>
          ) : <span className="sr-only">나의 셰프 기록</span>}
        </Link>
      </MotionButton>
    </>
  );
}

export function HistoryHeader({ date, current, children }: {
  date?: string;
  current: "records" | "cookbook";
  children?: React.ReactNode;
}) {
  return (
    <header className="foodle-header foodle-history-header">
      <div className="foodle-header-logo"><HomeLogo /></div>
      <div className="foodle-header-meta"><PageControls date={date} current={current} /></div>
      {children}
    </header>
  );
}
