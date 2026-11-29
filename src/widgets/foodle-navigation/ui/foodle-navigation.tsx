"use client";

import { Menu } from "@base-ui/react/menu";
import Image from "next/image";
import Link from "next/link";
import { BookOpen, CalendarDays, ChefHat, InfoCircle, Menu as MenuIcon, X } from "reicon-react";

import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";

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
    <FoodleButton aria-label={label} appearance="brand" onClick={onReturn}>
      {logo}
    </FoodleButton>
  ) : (
    <FoodleButton appearance="brand" asChild>
      <Link href="/" aria-label={label} onNavigate={() => { homeStartRequested = true; }}>{logo}</Link>
    </FoodleButton>
  );
}

export function PageMenu({ current }: { current?: "records" | "cookbook" }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label="페이지 메뉴"
        render={<FoodleButton appearance="icon" />}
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

function PrivacyInfo() {
  return (
    <Dialog>
      <DialogTrigger render={<FoodleButton appearance="icon" aria-label="개인정보 안내" />}>
        <InfoCircle weight="Filled" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="foodle-dialog foodle-privacy-dialog" showCloseButton={false}>
        <DialogClose render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="닫기" />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <div className="foodle-privacy-heading">
          <DialogTitle className="foodle-dialog-title">개인정보 안내</DialogTitle>
          <DialogDescription>푸들에서 플레이할 때 저장하거나 공개하는 정보입니다.</DialogDescription>
        </div>
        <dl className="foodle-privacy-details">
          <div>
            <dt>플레이 기록</dt>
            <dd>서버는 익명 쿠키로 플레이를 연결하고 제출한 재료, 시도 횟수, 제출 시각과 결과를 저장합니다.</dd>
          </div>
          <div>
            <dt>브라우저 저장</dt>
            <dd>선택한 재료, 완료한 요리 기록과 마지막 등록 닉네임을 이 브라우저에 저장합니다. 브라우저 설정에서 사이트 데이터를 지우면 이 기기의 기록을 초기화할 수 있습니다.</dd>
          </div>
          <div>
            <dt>이미지 생성과 요청 제한</dt>
            <dd>새 이미지를 만들 때 음식 태그로 만든 프롬프트를 Leesfield에 보냅니다. 생성 횟수 제한에는 서버 설정에 따라 IP를 변환한 값이나 공용 카운터를 사용합니다.</dd>
          </div>
          <div>
            <dt>공개 순위</dt>
            <dd>랭킹에 등록하면 입력한 닉네임과 순위, 시도 횟수, 별점이 다른 플레이어에게 공개됩니다.</dd>
          </div>
        </dl>
      </DialogContent>
    </Dialog>
  );
}

export function PageControls({ current }: { current?: "records" | "cookbook" }) {
  return (
    <>
      <PageMenu current={current} />
      <FoodleButton asChild appearance="icon">
        <Link href="/records" aria-label="나의 셰프 기록" aria-current={current === "records" ? "page" : undefined}>
          <CalendarDays weight="Filled" aria-hidden="true" />
        </Link>
      </FoodleButton>
      <PrivacyInfo />
    </>
  );
}

export function HistoryHeader({ current, children }: {
  current: "records" | "cookbook";
  children?: React.ReactNode;
}) {
  return (
    <header className="foodle-header">
      <div className="foodle-header-logo"><HomeLogo /></div>
      {children}
      <div className="foodle-header-meta"><PageControls current={current} /></div>
    </header>
  );
}
