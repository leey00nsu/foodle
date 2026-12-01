"use client";

import { Menu } from "@base-ui/react/menu";
import Image from "next/image";
import Link from "next/link";
import { BookOpen, CalendarDays, ChefHat, InfoCircle, Menu as MenuIcon, X } from "reicon-react";

import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { FoodleButton } from "@/shared/ui/foodle-button";
import { foodleHeaderClassName, foodleHeaderControlsClassName, foodleHeaderLogoClassName, foodleHeaderLogoImageClassName } from "@/shared/ui/foodle-layout";

const menuLinkClassName = [
  "flex min-h-11 items-center gap-[.45rem] rounded-[.65rem] px-[.65rem] text-[.88rem] font-[760] [&>svg]:size-[1.15rem]",
  "aria-[current=page]:text-[#953e29]",
  "[&:is(:hover,[data-highlighted])]:bg-[#f8e6d2] [&:is(:hover,[data-highlighted])]:outline-2 [&:is(:hover,[data-highlighted])]:-outline-offset-2 [&:is(:hover,[data-highlighted])]:outline-(--lm-color-focus-ring)",
].join(" ");

export function HomeLogo({ plain = false }: { plain?: boolean }) {
  const logo = (
    <Link href="/" aria-label="푸들 Foodle 시작 화면">
      <Image className={foodleHeaderLogoImageClassName} src="/foodle-art/logo.webp" alt="" width={142} height={104} priority />
    </Link>
  );
  return plain ? logo : <FoodleButton appearance="brand" asChild>{logo}</FoodleButton>;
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
        <Menu.Positioner className="z-20" sideOffset={8} align="end">
          <Menu.Popup aria-label="페이지 이동" className="foodle-page-menu grid min-w-[10.5rem] gap-[.2rem] rounded-2xl border border-(--foodle-line) bg-(--foodle-cream) p-[.35rem] text-(--lm-color-foreground-default) [box-shadow:0_.45rem_1.25rem_#58281924]">
            <Menu.LinkItem className={menuLinkClassName} closeOnClick render={<Link href="/records" aria-current={current === "records" ? "page" : undefined} />}>
              <ChefHat weight="Filled" aria-hidden="true" /> 나의 셰프 기록
            </Menu.LinkItem>
            <Menu.LinkItem className={menuLinkClassName} closeOnClick render={<Link href="/cookbook" aria-current={current === "cookbook" ? "page" : undefined} />}>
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
      <DialogContent variant="foodle" className="foodle-privacy-dialog w-[min(calc(100%-1.35rem),34rem)] max-w-none" showCloseButton={false}>
        <DialogClose render={<FoodleButton appearance="icon" className="foodle-result-close" aria-label="닫기" />}>
          <X weight="Filled" aria-hidden="true" />
        </DialogClose>
        <div className="pe-[2.65rem]">
          <DialogTitle variant="foodle">개인정보 안내</DialogTitle>
          <DialogDescription>푸들에서 플레이할 때 저장하거나 공개하는 정보입니다.</DialogDescription>
        </div>
        <dl className="m-0 grid gap-[.55rem] [&>div]:rounded-[.8rem] [&>div]:border [&>div]:border-[#ecd1b6] [&>div]:bg-[#fffaf1] [&>div]:px-3 [&>div]:py-[.6rem] [&_dd]:m-0 [&_dd]:mt-[.23rem] [&_dd]:wrap-anywhere [&_dd]:text-[#6d483a] [&_dt]:font-extrabold [&_dt]:text-[#633425]">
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
    <header className={foodleHeaderClassName}>
      <div className={foodleHeaderLogoClassName}><HomeLogo /></div>
      {children}
      <div className={foodleHeaderControlsClassName}><PageControls current={current} /></div>
    </header>
  );
}
