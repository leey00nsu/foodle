"use client";

import { useRef } from "react";
import { InfoCircle, X } from "reicon-react";

import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { PLAYER_SESSION_MAX_AGE_DAYS } from "@/entities/puzzle/model/play-scope";
import { FoodleButton } from "@/shared/ui/foodle-button";

const email = "code.orangutan.business@gmail.com";

export function PrivacyPolicyDialog() {
  const body = useRef<HTMLDivElement>(null);

  return (
    <Dialog>
      <DialogTrigger render={<FoodleButton appearance="icon" aria-label="개인정보처리방침" />}>
        <InfoCircle weight="Filled" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent
        variant="foodle"
        className="w-[min(calc(100%-1.35rem),40rem)] max-w-none grid-rows-[auto_minmax(0,1fr)] overflow-hidden"
        showCloseButton={false}
        initialFocus={body}
      >
        <div className="flex items-center justify-between gap-3 border-b border-(--foodle-line) pb-2">
          <DialogTitle variant="foodle" className="mb-0">개인정보처리방침</DialogTitle>
          <DialogClose render={<FoodleButton appearance="icon" aria-label="닫기" />}>
            <X weight="Filled" aria-hidden="true" />
          </DialogClose>
        </div>
        <div
          ref={body}
          role="region"
          aria-label="방침 본문"
          tabIndex={0}
          className="grid min-w-0 content-start gap-4 overflow-y-auto overscroll-contain rounded-md px-1 pb-1 text-base leading-relaxed wrap-anywhere [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--lm-color-focus-ring) [&_h3]:mb-1 [&_h3]:font-bold [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:ps-5"
        >
          <p><strong>푸들(Foodle)</strong>(이하 '서비스')은 이용자의 개인정보를 소중히 다루며, 「개인정보 보호법」 등 관련 법령을 준수합니다. 본 서비스는 별도의 회원가입이나 로그인 절차가 없는 웹 게임입니다.</p>

          <section>
            <h3>1. 수집하는 개인정보 항목 및 수집 방법</h3>
            <p>서비스는 게임 이용에 이름, 이메일, 전화번호 등의 입력을 요구하지 않습니다. 다만, 서비스 제공 및 안정적인 운영을 위해 아래 정보가 처리될 수 있습니다.</p>
            <ul>
              <li><strong>브라우저 로컬 저장소(<code>localStorage</code>) 저장 정보</strong> · 게임 안내 완료 여부, 재료 선택과 제출 복원 정보, 완료한 도전 기록과 연속 성공 표시에 쓰이는 정보, 마지막으로 등록한 닉네임을 이 브라우저에 저장합니다.</li>
              <li><strong>게임 이용 시</strong> · 서버는 로그인 없는 플레이를 연결하기 위해 세션 쿠키를 발급합니다. 서버에는 쿠키 식별자의 해시, 문제와 제출 ID, 제출한 재료, 시도 횟수, 제출 시각, 완료 여부와 결과 및 별점을 저장합니다.</li>
              <li><strong>랭킹 등록 시(선택)</strong> · 입력한 닉네임과 등록 시각을 서버에 저장합니다. 등록하면 닉네임, 순위, 시도 횟수와 별점이 다른 이용자에게 공개됩니다.</li>
              <li><strong>서비스 이용 과정에서 자동으로 처리될 수 있는 정보</strong> · 서비스에 접속하거나 이미지를 불러올 때 통신에 필요한 정보(IP 주소 등)가 처리될 수 있습니다.</li>
              <li><strong>요청 제한</strong> · 관리자 로그인과 랭킹 등록의 반복 요청을 제한하기 위해 서버 키로 IP 주소에서 만든 식별값(HMAC), 요청 횟수와 만료 시각을 저장합니다. 요청 제한 기록에는 원본 IP 주소를 저장하지 않습니다.</li>
              <li><strong>이메일 문의 시</strong> · 보낸 사람의 이메일 주소와 이용자가 문의에 적은 내용을 처리합니다.</li>
            </ul>
          </section>

          <section>
            <h3>2. 개인정보의 처리 목적</h3>
            <ul>
              <li>일일 게임 서비스 제공, 이전 플레이 복원과 날짜별 랭킹 표시, 랭킹 등록 여부와 관계없이 완료한 플레이의 성공률과 시도 횟수 분포 집계</li>
              <li>비정상적인 접근(어뷰징) 방지 및 서비스 안정성 확보</li>
              <li>이용자 문의 접수 및 회신 (이메일 문의 시)</li>
            </ul>
          </section>

          <section>
            <h3>3. 보유 및 이용 기간</h3>
            <ul>
              <li><strong>브라우저 저장 데이터</strong> · 이용자가 사이트 데이터를 삭제할 때까지 기기에 보관됩니다. 플레이 세션 쿠키의 설정 기간은 발급일로부터 최대 {PLAYER_SESSION_MAX_AGE_DAYS}일이며, 이용자는 그 전에 삭제할 수 있습니다.</li>
              <li><strong>서버 플레이 기록 및 랭킹 기록</strong> · 플레이 기록은 게임 진행과 결과 복원에 필요한 동안, 날짜별 순위와 완료 통계에 필요한 플레이 항목 및 랭킹 기록은 해당 날짜의 순위와 통계를 제공하는 데 필요한 동안 보관합니다. 각 기록이 처리 목적에 더 이상 필요하지 않으면 지체 없이 파기합니다.</li>
              <li><strong>요청 제한 기록</strong> · 제한 시간이 만료된 뒤 24시간 이내에 삭제합니다.</li>
              <li><strong>문의 이메일</strong> · 문의 처리와 회신이 완료되면 파기합니다.</li>
              <li><strong>파기 방법</strong> · 목적이 끝난 서버 기록과 처리·회신이 끝난 문의 기록은 전자 기록을 삭제하는 방식으로 파기합니다.</li>
            </ul>
          </section>

          <section>
            <h3>4. 쿠키(Cookie) 및 로컬 저장소(<code>localStorage</code>) 거부 방법</h3>
            <p>이용자는 웹 브라우저의 설정을 통해 쿠키 및 로컬 저장소 저장을 거부하거나 기존 데이터를 삭제할 수 있습니다. 저장을 거부하거나 사이트 데이터를 삭제하면 플레이를 이어가거나 기존 기록을 확인하는 데 제한이 있을 수 있습니다. 서버에 저장된 플레이·랭킹 기록은 문의처에서 삭제를 요청할 수 있습니다.</p>
            <ul>
              <li>Chrome 기준 · 설정 &gt; 개인 정보 보호 및 보안 &gt; 인터넷 사용 기록 삭제 &gt; 쿠키 및 기타 사이트 데이터</li>
            </ul>
          </section>

          <section>
            <h3>5. 제3자 서비스 및 인프라 안내</h3>
            <ul>
              <li><strong>Cloudflare</strong> · 웹 요청을 전달하고 서비스 접속과 보안을 지원합니다.</li>
              <li><strong>Google Gmail</strong> · 문의 이메일을 받고 답변하는 데 사용합니다.</li>
            </ul>
          </section>

          <section>
            <h3>6. 개인정보 보호책임자 및 문의처</h3>
            <p>서비스 이용 중 개인정보와 관련한 문의, 개인정보의 열람·정정·삭제·처리정지 요청은 아래 이메일로 연락해 주시면 신속히 처리하겠습니다. 요청자와 대상 기록을 확인한 후 처리 결과를 안내합니다.</p>
            <ul>
              <li><strong>운영자(담당자)</strong> · code.orangutan</li>
              <li><strong>이메일</strong> · <a className="rounded-sm font-semibold text-[#953e29] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--lm-color-focus-ring)" href={`mailto:${email}`}>{email}</a></li>
            </ul>
          </section>

          <p><strong>시행일자</strong> · 이 방침은 공개한 날부터 시행합니다.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
