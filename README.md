<p align="center">
  <img src="./public/foodle-art/logo.webp" alt="푸들 Foodle 로고" width="280" />
</p>

<h1 align="center"><strong>푸들 Foodle</strong></h1>

<p align="center">
  <strong>음식(Food)으로 즐기는 매일의 워들(Wordle)</strong>
</p>

<p align="center">
  <a href="https://foodle.code-orangutan.site"><img src="https://img.shields.io/badge/demo-live-blue" alt="서비스 데모" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-black" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/pnpm-10.34.5-f69220" alt="pnpm 10.34.5" />
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#주요-기능">주요 기능</a> ·
  <a href="#기술-스택">기술 스택</a> ·
  <a href="https://foodle.code-orangutan.site">게임 플레이</a>
</p>

<p align="center">
  <a href="./README.md"><img src="https://img.shields.io/badge/lang-ko-blue.svg" alt="한국어" /></a>
  <a href="./README.en.md"><img src="https://img.shields.io/badge/lang-en-red.svg" alt="English" /></a>
</p>

---

매일 한국 표준시(KST) 자정에 새 문제가 공개됩니다. 목표 요리 사진을 보고 픽셀 그림으로 표시된 재료 12개 중 3개를 골라 최대 세 번 제출할 수 있습니다. 제출할 때마다 고른 재료의 이름과 정답 여부가 드러나고, 목표 요리와 내가 만든 요리 사진을 나란히 비교할 수 있습니다. 정답을 맞히거나 세 번의 기회를 모두 쓰면 정답 레시피가 공개됩니다.

## 목차

- [Quick Start](#quick-start)
- [주요 기능](#주요-기능)
- [기술 스택](#기술-스택)
- [설치 및 설정](#설치-및-설정)
- [프로젝트 구조](#프로젝트-구조)
- [테스트](#테스트)
- [문서](#문서)

## Quick Start

Node.js 22(22.12 이상) 또는 24, pnpm 10.34.5, Docker Compose가 필요합니다. 저장소에 접근할 수 있는 계정으로 복제하세요.

```bash
git clone https://github.com/leey00nsu/foodle.git
cd foodle
pnpm install --frozen-lockfile
cp .env.example .env.local

docker compose up -d --wait db
pnpm db:migrate
pnpm db:seed
pnpm dev
```

개발 서버가 뜨면 [로컬 한국어 홈](http://localhost:3000)에서 공급자 API 키 없이 비빔밥 샘플을 열 수 있습니다. 시드는 기존 5슬롯 화면을 보여 줍니다. 운영판의 일일 문제처럼 조합 사진 220장을 미리 생성하려면 [출제 워커 설정](#출제-워커)을 따르세요.

## 주요 기능

- **데일리 재료 추리** · 로그인 없이 플레이합니다. 후보는 120종 재료 카탈로그에서 고르며, 처음에는 재료 이름이 가려져 있습니다. 맞힌 재료는 고정되고 틀린 재료는 이후 선택에서 제외됩니다.
- **결과 공유와 랭킹** · 게임을 마치면 결과를 이모지로 공유하거나 의견을 남길 수 있습니다. 문제를 풀면 닉네임으로 오늘의 랭킹에 등록할 수 있습니다.
- **셰프 기록과 요리 도감** · 한·영 화면에서 달력으로 내 완료 기록을 보고, 도감에서 지난 출제 요리를 찾아볼 수 있습니다.
- **자동 출제** · OpenAI가 요리의 공통 베이스와 후보별 손질·익힘을 담은 설계도를 만듭니다. 독립 워커가 12개 중 3개를 고르는 220개 조합의 사진을 Leesfield에서 미리 생성하고, 플레이 중에는 저장한 사진을 조회합니다.
- **운영 어드민** · 월간 메뉴를 편성하고 날짜별 출제 상태와 조합 사진을 검수합니다. 재료 카탈로그와 접수된 의견도 확인할 수 있습니다.

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| 웹 | Next.js App Router, React, TypeScript, next-intl |
| UI | Tailwind CSS, Leement, Reicon, Motion |
| 상태·테이블 | TanStack Query, TanStack Table, Zustand |
| 데이터·인증 | PostgreSQL, Drizzle ORM, Zod, jose |
| 자동 출제 | Node.js 워커, OpenAI API, Leesfield |
| 배포·검증 | Docker Compose, Coolify, Cloudflare, Vitest |

## 설치 및 설정

로컬 PostgreSQL 접속값은 `.env.example`의 `DATABASE_URL`을 그대로 쓸 수 있습니다. 실제 키와 비밀번호는 `.env.local`에 저장하세요.

### 출제 워커

`OPENAI_API_KEY`, `LEESFIELD_API_KEY`, `LEESFIELD_PROJECT_ID`를 채우고 실행합니다. v2 카탈로그로 출제하려면 `FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION=static-ingredients-v2`로 설정하세요. 모델 기본값과 키 권한은 [런타임 계약](./docs/prd/runtime-contract.md#로컬-환경과-데이터베이스)을 참고하세요.

```bash
pnpm puzzle:worker
```

워커는 다음 날 문제를 KST 10:00부터 준비하고 22:00 이후 첫 점검에서 준비 상태를 기록합니다. [일일 문제 출제와 게시](./docs/prd/runtime-contract.md#일일-문제-출제와-게시)에서 출제 절차를 확인할 수 있습니다.

### 관리자

`ADMIN_PASSWORD`와 32바이트 이상의 `ADMIN_SESSION_SECRET`을 설정한 뒤 [로컬 어드민](http://localhost:3000/admin)에 접속합니다. 웹을 다른 주소에서 실행했다면 `ADMIN_ORIGIN`을 그 주소의 origin과 일치시키세요. [관리자 접근과 설정](./docs/prd/runtime-contract.md#관리자-접근)에서 세부 사항을 확인할 수 있습니다.

## 프로젝트 구조

```text
src/app/         Next.js 페이지, 관리자 경로, API Route Handler
src/_app/        앱 초기화, 전역 스타일, 프로바이더
src/_pages/      플레이·결과·기록·도감 화면
src/widgets/     내비게이션 등 화면 공용 블록
src/features/    게임 플레이와 관리자 기능
src/entities/    퍼즐 등 도메인 계약
src/shared/      공용 UI, 유틸리티, 다국어 메시지
src/server/      출제, 채점, 어드민 인증, 데이터베이스
public/          로고, 음식 이미지, 픽셀 재료 등 정적 파일
drizzle/         데이터베이스 마이그레이션
scripts/         시드, 마이그레이션, 출제 워커 진입점
```

## 테스트

```bash
pnpm test
docker compose up -d --wait db
pnpm test:integration
pnpm build
```

통합 테스트는 로컬 PostgreSQL에 일회용 DB를 만들고 모의 OpenAI·Leesfield 서버를 사용합니다. 별도 테스트 PostgreSQL을 사용한다면 `FOODLE_INTEGRATION_ADMIN_URL`을 지정하세요. 각 명령의 검사 범위는 [검증 명령](./docs/prd/runtime-contract.md#검증-명령)에서 확인할 수 있습니다.

## 문서

- [제품 요구사항](./docs/prd/foodle-prd.md)
- [시스템 구조](./docs/prd/architecture-overview.md)
- [런타임 계약과 배포](./docs/prd/runtime-contract.md)
- [디자인 시스템](./docs/designs/design-system.md)
