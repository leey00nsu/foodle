# Implementation Plan: 나의 셰프 기록과 요리 도감

## 개요

- **기능 ID**: STDZCZMTJTXH
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/STDZCZMTJTXH-chef-records-and-cookbook/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 6079231ebc8b9aebd39335220474764d04eb82552ee10b08c245c26fb6c7ce5c
- **Plan 검수 Plan Hash**: 576cc27a2d95b52c4c1e52ee723852d3375b39d14cf632e1c1b5286e1140b65d

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

브라우저의 플레이 기록과 요리 도감을 제공한다.

## 기술 스택

Next.js 페이지, React, localStorage, TypeScript, Reicon.

## 아키텍처

- 완료 상태만 저장하며 루트·기록·도감에서 저장 변화와 날짜를 일관되게 읽는다. 기록과 도감은 Next 앱 경로와 FSD 페이지로 구성한다. 공개 카탈로그라면 유효한 분류와 개수만 전송하고 날짜·정답·미발견 이름을 노출하지 않는다. 기존 출제 목록의 유효한 메뉴 ID·분류를 사용하고 이전 정답은 별칭을 대조한다. 헤더 배지와 링크는 새 실제 경로를 연다.
- 현재 버튼의 둥근 형태, Reicon Filled, Leement, reduced-motion을 적용한다. 서버 데이터와 기록을 위한 fixture를 사용해 검증한다. 이상이 발생하면 기능 커밋을 되돌리고 기존 플레이 로드와 완료를 재현한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/cookbook/cookbook.tsx`, `src/_pages/cookbook/index.ts`
- Next.js 진입점 — `src/app/cookbook/page.tsx`, `src/app/records/page.tsx`
- 서버와 저장소 — `src/server/authoring/menu-reservation.ts`, `src/server/authoring/recipe-source-names.ts`, `src/server/cookbook-catalog.ts`
- 검증 — `tests/unit/chef-history.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 별도 계정 없이 기록을 재현하고 같은 문제의 중복 완료를 막을 수 있다.
- **ADR Refs**:
  - [D001 브라우저 완료 스냅샷으로 개인 통계 산출](decisions.md#d001-브라우저-완료-스냅샷으로-개인-통계-산출-2026-11-29)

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
| AC-01~04 | NONE | 브라우저 | 신규·기존 성공 날짜·손상된 저장소·두 탭·완료 저장 재실행을 확인한다. 월 이동, 성공률/평균/최고 기록, 도감 중복과 잠금, 헤더 및 로고·페이지 전환과 브라우저 뒤로 가기를 모바일·데스크톱에서 확인한다. |
| AC-01~04 | NONE | 앱 | `pnpm test`, `pnpm build`, `git diff --check`. 브라우저는 재현 가능한 mock 결과 또는 로컬 기록을 사용하고 이미지 공급자를 호출하지 않는다. |

- 고정 KST 기준과 1·2·3회 성공, 실패, 기존 성공 날짜를 알고 있는 fixture에서 총계와 달력 및 최신·최고 streak를 독립 계산해 대조한다. 동일한 완료와 서로 다른 문제의 두 탭 저장 결과, 저장 예외와 손상, 메뉴 중복 및 최대 별점을 확인한다. 완료 정보가 없는 기존 성공을 상세 집계에 넣지 않는다.
- 요리 카탈로그가 서버에서 온다면 이름·사진·날짜 대응을 공개하지 않는 정보 경계를 응답 검사로 확인한다. 진행 중 선택을 만든 뒤 헤더의 링크·메뉴를 키보드로 열고 로고로 돌아와 같은 선택을 복원한다.
- 집중 확인에는 집계와 파싱의 회귀를 막는 최소 단위 테스트를 추가한다. 브라우저의 일시 fixture는 저장 경계·네비게이션·카드 표시에 사용한다. 앱 검사는 기존 전체 테스트와 Build를 실행하며, 롤백 검사는 완료 데이터가 있어도 이전 앱에서 게임을 열 수 있는지 확인한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
