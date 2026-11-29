# Implementation Plan: 온보딩과 지난 요리 도감

## 개요

- **기능 ID**: RVAWFSEYVL3G
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/RVAWFSEYVL3G-onboarding-archive-polish/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 9a0b50c29f83be5ab5d94141dfe65503b681161ff7ef8a5eab51e960909df9cf
- **Plan 검수 Plan Hash**: 16a5817de48badda215cede17197277f7aa54456cad355e1c664fb4af8ebb846

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

온보딩·버튼·헤더를 정리하고 게시 이력과 날짜별 순위를 추가한다.

## 기술 스택

Next.js·React, Leement, Motion, Reicon Filled, PostgreSQL·Drizzle, localStorage.

## 아키텍처

- 투명 일러스트 4장을 온보딩에 적용하고 모바일·PC에서 내용, 에셋, 시작/연기, 닫기 배치를 확인한다.
- Leement/Motion 버튼과 Reicon Filled 기반으로 호버 및 키보드 포커스를 통일한다. 게임·결과·도감에 기록과 같은 제목 스타일을 적용하고 결과 공유는 텍스트 복사만 화면에 둔다.
- 아직 공개되지 않은 문제를 빼고 날짜별 실제 게시된 문제를 도감에서 읽는다. 원본 메뉴 제목·목표 이미지·날짜와 선택적인 개인 성적을 표시한다. 애초에 카테고리를 지정한 요리만 기존 카테고리 필터에 포함하고 전체에는 전부 나열한다.
- 기록 달력의 게시일을 표시하고 요청 시 날짜별 요리와 기존 랭킹 집계를 읽는 모달을 연다. KST 오늘은 익명 서버 세션이 완료한 경우에만 날짜의 상세 응답을 노출한다. 응답은 날짜·제목·사진과 공개 순위 및 쿠키 소유 행만 포함한다. 이전 클라이언트 기록이나 rank API의 기존 계약에는 마이그레이션이 없다.

- 시작 화면 하단의 날짜·재료·도전 안내 아이콘을 독립 투명 WebP 일러스트로 교체한다. 안내 문구와 세 칸 순서, 화면 등장 모션을 보존한다.

- Leement MotionButton의 공통 변형으로 모든 일반 버튼을 정리하고, 선택 태그·필터·날짜·목록은 해당 상호작용의 상태와 레이아웃을 갖는다. 랭킹 연기 분기를 삭제하고 미등록 상태에서도 순위 열기를 제공한다.
- 공동 순위 계산을 재사용한다. 순위표 둥근 프레임에 금·은·동 표식을 적용한다. 날짜별 상세는 공개 가능한 경우에만 표시용 한국어 태그를 반환하고 사진 바로 아래 읽기 전용 태그를 표시한다.

- 성공 제출의 서버 시간을 저장하고 같은 시도 횟수에서 오름차순으로 정렬한다. 이전 시도에 새 시각이 없으면 기존 시도 생성 시각, 시도 기록도 없으면 세션 갱신 시각을 사용한다. 공개 응답에는 종전 순위 필드만 포함한다.
- 공통 헤더 제목을 화면 중앙에 두고 날짜와 정보에 아이콘을 사용한다. 상세 정보는 실제 게임 데이터 안내로 작성한다. 랭킹 카드와 모달의 액션을 정렬하고 모달의 왼쪽 캐릭터는 제거한다.

- 랭킹 등록 전후에 공통 카드 겉모양과 제목 스타일을 쓴다. 등록 후에는 왼쪽에 투명 트로피 WebP를 사용한다. 순위, 닉네임, 초점과 모달 동작을 보존한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 서버와 저장소 — `drizzle/0011_cook_submission_timestamps.sql`, `drizzle/meta/0011_snapshot.json`, `drizzle/meta/_journal.json`
- 정적 자산 — `public/foodle-art/guide-choose.webp`, `public/foodle-art/guide-cook.webp`, `public/foodle-art/guide-guess.webp`
- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/cookbook/cookbook.tsx`, `src/_pages/play/ui/attempt-history.tsx`
- Next.js 진입점 — `src/app/api/puzzles/archive/[date]/route.ts`, `src/app/cookbook/page.tsx`, `src/app/records/page.tsx`
- 검증 — `tests/integration/daily-leaderboard.test.ts`, `tests/integration/puzzle-archive.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 실제로 게시한 요리를 도감에 표시하면서 진행 중인 당일 정답을 보호한다.
- **ADR Refs**:
  - [D001 실제 KST 게시 이력을 서버에서 조회](decisions.md#d001-실제-kst-게시-이력을-서버에서-조회-2026-11-29)
  - [D002 정답 접수 시각으로 동률 구분](decisions.md#d002-정답-접수-시각으로-동률-구분-2026-11-29)
  - [D003 공용 버튼 역할과 온보딩 자산](decisions.md#d003-공용-버튼-역할과-온보딩-자산-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 온보딩 UI, 기록과 도감의 공개 데이터, 공유 노출 범위를 반영한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 제목, 일러스트와 보조 버튼 상태를 기록한다. |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-04~05 | ADD | PostgreSQL 통합 | 잘못된 날짜·초안·미래·오늘 미완료는 상세가 공개되지 않는다. 지난 공개 요리 제목·표지·순위가 표시된다. 현재 문제는 도감에서 빠지고, 다른 날짜 또는 미완료 쿠키로는 오늘 상세를 읽을 수 없다. 일치한 완료 세션은 본인 순위와 함께 상세를 읽는다. |
| AC-01~05 | NONE | 실제 Chromium 및 앱 검증 | 모바일·데스크톱의 에셋 4장, 버튼 정렬과 호버·포커스, 도감의 게시 건수, 달력의 이미지와 순위, 닫기와 빈 상태를 확인한다. 재료 수·3회 안내, 시작과 연기의 시각 순서, 순위 폼과 연기 위치, 제거한 문구·저장 버튼, 이전 시도 제목, 비활성 대비, 오류 후 다시 읽기를 확인한다. 도감의 날짜순 목록과 로그인 없이 기록한 별점을 대조한다. 단위·통합 테스트와 빌드를 실행하고 기존 이미지 조회 경로를 확인한다. |

| AC-06 | NONE | 실제 Chromium | 320·390·1440px에서 세 이미지의 렌더링, 텍스트, 정렬, 넘침과 대체 텍스트를 확인한다. |

| AC-07~08 | UPDATE | Chromium과 PostgreSQL 통합 | 모바일·데스크톱 버튼 계열, 키보드·포커스·비활성·처리 중, 미등록 순위 열기, 둥근 프레임과 금·은·동, 과거 및 당일 권한과 표시용 재료 이름만 포함하는 응답을 확인한다. |

| AC-09~10 | UPDATE | Chromium과 PostgreSQL 통합 | 접수 시각과 등록 시각의 순서를 뒤집어도 랭킹을 제대로 매기고, 시도 우선·동시각 공동 순위·오래된 데이터와 마이그레이션을 확인한다. 모바일과 PC의 헤더 가운데 정렬, 아이콘만 있는 날짜 링크, 개인정보 안내와 키보드 복귀, 랭킹 버튼 위치와 정렬을 확인한다. |

| AC-11 | NONE | Chromium | 320·390·1440px에서 등록 전후 배경과 제목, 트로피 파일 로딩과 왼쪽 배치, 순위·닉네임, 순위 버튼과 초점 복귀를 확인한다. |

- 확인 데이터는 기존 로컬 데이터 또는 독립 통합 fixture를 사용한다. 이미지 생성 API를 테스트에서 호출하지 않는다. 롤백 시에는 이전 앱을 사용하며 저장 형식은 동일하다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
