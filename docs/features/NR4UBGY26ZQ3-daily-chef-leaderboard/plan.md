# Implementation Plan: 공개 일일 랭킹과 셰프들의 성적

## 개요

- **기능 ID**: NR4UBGY26ZQ3
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/NR4UBGY26ZQ3-daily-chef-leaderboard/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: c4a65cae926f12541d4cdb3543c8f28fc6952be474401fa8bd5872bf475c9b89
- **Plan 검수 Plan Hash**: f442c9d1866776d9dd628d02882a0c48dadb0bb06a2efeb34a6346b57f26c7f8

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

익명 성공 기록을 닉네임으로 등록하고 완료 분포를 보여 준다.

## 기술 스택

Next.js GET·POST, PostgreSQL·Drizzle, Leement Dialog, 익명 쿠키.

## 아키텍처

- Drizzle 등록 테이블과 API를 추가한다. 성공한 현재 익명 세션의 인증·권한과 입력을 검증하고, 유니크 제약과 서버 검증으로 등록을 멱등 처리한다. PostgreSQL에 기존 세션을 대상으로 건수와 순위를 계산한다. API에는 완료 결과의 제목·레시피나 세션 키를 싣지 않는다. 기록·도감과 같은 둥근 버튼과 레이아웃을 사용한다.
- 현재 버튼의 둥근 형태, Reicon Filled, Leement, reduced-motion을 적용한다. 서버 데이터와 기록을 위한 fixture를 사용해 검증한다. 이상이 발생하면 기능 커밋을 되돌리고 기존 플레이 로드와 완료를 재현한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 서버와 저장소 — `drizzle/0010_daily_leaderboard.sql`, `drizzle/meta/0010_snapshot.json`, `drizzle/meta/_journal.json`
- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/daily-leaderboard.tsx`, `src/_pages/play/ui/final-result.tsx`
- Next.js 진입점 — `src/app/api/leaderboard/route.ts`
- 검증 — `tests/integration/daily-leaderboard.test.ts`, `tests/integration/game-api.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 가입 없이 검증 가능한 순위를 제공하고 전체 완료 통계에서 등록 편향을 줄인다.
- **ADR Refs**:
  - [D001 서버 완료 세션으로 랭킹 점수 검증](decisions.md#d001-서버-완료-세션으로-랭킹-점수-검증-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 신규 사용자 화면과 표시 데이터의 계약을 추가한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 새 화면과 제어의 적용 원칙을 기록한다. |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01~04 | ADD | PostgreSQL 통합과 브라우저 | 실제 PostgreSQL의 1·2·3회, 동점, 등록하지 않은 완료, 실패와 미완료, 잘못된 입력, 동시 중복, 오늘/KST 날짜 차이, 다른 익명 세션, 내 행과 비어 있는 집계까지 확인한다. 모바일·데스크톱 결과에서 등록 버튼과 메뉴를 검사한다. |
| AC-01~04 | NONE | 앱 | `pnpm test`, `pnpm build`, `git diff --check`. 브라우저는 재현 가능한 mock 결과 또는 로컬 기록을 사용하고 이미지 공급자를 호출하지 않는다. |

- 공개 응답은 날짜, 집계, 순위·닉네임·시도·별과 등록된 수만 포함한다. 내 순위는 쿠키의 세션으로 계산하고 클라이언트가 보낸 점수는 거절한다. 실패·게시 전·전날과 다른 세션을 조회해 등록 제한과 비공개 필드를 확인한다. 나중에, 지난 이름, 성공·오류 및 재시도의 UI만 HTTP fixture로 대체한다.
- 실제 PostgreSQL 테스트에서 1회 성공 2명, 2회 성공 1명, 3회 성공 1명, 실패 1명, 미완료 1명을 넣고 완료 5명, 성공 80%, 분포 2·1·1·1과 등록 순위 1·1·3 이후를 대조한다. 상위 밖의 공동 순위와 내 행, 다른 세션의 사용자 표시 제외, 자정 직전/직후, 위조 요청, 중복·동시성, 실제 저장을 확인한다.
- 배포는 신규 테이블을 추가한다. 롤백은 이전 앱으로 돌아가되 추가 테이블과 기존 랭킹 기록을 삭제하지 않는다. 이전 플레이는 같은 PostgreSQL 관계를 그대로 사용한다. 기존 구조에 새 읽기·쓰기 경로를 추가하며 운영 진입점이나 설정은 바뀌지 않는다.
- 집중 통합 테스트와 브라우저 검증을 먼저 실행하고, 전체 `pnpm test:integration`, `pnpm test`, `pnpm build`로 확인한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
