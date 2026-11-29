# Implementation Plan: 재료 3슬롯 일일 문제

## 개요

- **기능 ID**: NUSZ9J42ALVH
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/NUSZ9J42ALVH-three-slot-recipe-puzzles/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 93b68cfde0c5b75c9b0cec69fe41a9bfb3de2dbec3a93506199634279e39a9d4
- **Plan 검수 Plan Hash**: c5a715d6540e92ab5b97cf67452e886d7e9c92ec8509bf64bba52f4e30d6e1eb

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

고정 음식·장면을 두고 음식 문제를 세 재료 역할에 집중한다.

## 기술 스택

PostgreSQL 레시피, TypeScript 문제 형식, OpenAI, Leesfield.

## 아키텍처

- 카탈로그에서 가시성과 조합의 역할을 기준으로 메뉴별 세 단서를 고른다. 나머지 음식 문구는 같은 사진에 유지할 수 있도록 분리한다. 해물순두부찌개는 출처의 홍합·대파·달걀을 슬롯으로 사용하며 흰 순두부와 붉은 국물을 고정한다. 기존 순두부찌개 계열 메뉴와 같은 중복 키를 사용한다.
- 공통 프롬프트는 요리별 그릇과 따뜻한 나무 상판, 중립적인 고른 조명으로 구성한다. 서버에서 별도 검증하고 기본 음식 문구까지 저장한 스냅샷으로 이미지 요청을 조립한다. 고정 문구와 프롬프트 버전을 새 문제의 조합 키에 포함한다.
- 출제 응답은 스냅샷의 슬롯 수에 따라 신규 3×4 또는 이전 5×5 스키마를 사용한다. 신규 옵션은 사진에 보이는 음식으로 한정한다. 서버 제출 파서와 브라우저 복원에는 3개와 5개를 지원하고, 서버 채점에서 대상 문제의 모든 슬롯을 검사한다. 브라우저는 슬롯 수에 맞춰 텍스트, 제출, 시작 화면과 그리드를 그린다.
- 기존 게시·초안·예약에서 자료가 없으면 이전 조립과 캐시 버전을 보존한다. 이미지 공급자와 검수자에 공개되는 계약은 기존 규칙을 적용한다.
- 실제 비교에서는 레시피 카탈로그와 현재 파서를 사용한다. 동일 시드·모델·출력에서 목표 1장과 슬롯별 교체 3장을 비교한다. 결과는 별도로 기록하고 게시 상태를 바꾸지 않는다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 서버와 저장소 — `drizzle/0009_three_slot_recipe_context.sql`, `drizzle/meta/0009_snapshot.json`, `drizzle/meta/_journal.json`
- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/foodle-board.tsx`, `src/_pages/play/ui/play-dialogs.tsx`
- 검증 — `tests/fixtures/authored-puzzle.ts`, `tests/integration/game-api.test.ts`, `tests/integration/puzzle-authoring.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 이전 다섯 슬롯 문제와 함께 시각적 단서 세 개가 있는 문제를 제공할 수 있다.
- **ADR Refs**:
  - [D001 문제 형식별 검증과 고정 음식·장면 저장](decisions.md#d001-문제-형식별-검증과-고정-음식장면-저장-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 플레이와 자동 출제 형태, 생성 정책 및 캐시 계약이 변경된다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 신규 슬롯의 모바일 그리드와 기존 배치를 기록한다. |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01~03 | UPDATE | 단위 | 3×4 응답의 각 그룹에 중복 없는 후보 네 개와 고정 정답 하나를 검증한다. 정답 외 63개 조합의 캐시 키가 서로 다른지 열거한다. 레거시 5×5, 로컬 복원, 카탈로그 전체도 검증한다. |
| AC-01~03 | UPDATE | PostgreSQL 통합 | 출제와 플레이 요청 비교, 시드·모델 일치, 목표 재사용, 오답 캐시, 중복·잘못된 슬롯·누락·과다·세 번 제한을 확인한다. 이전 DB에 5×5 게시·초안·예약을 넣은 뒤 정상 진입점에서 재개와 기존 캐시 재사용을 확인한다. |
| AC-03 | NONE | 브라우저 | 3×4의 12개 태그에서 슬롯당 하나 선택, 복원·잠금·이력·공유, 모바일 배치 및 기존 5×5를 확인한다. |
| AC-04 | NONE | 실제 생성·육안 | 출처를 확인한 해물순두부찌개를 운영 조합기로 생성한다. 기준과 세 비교 요청은 각각 슬롯 하나만 달라진다. URL과 바꾼 소재의 식별, 다른 재료·그릇·배경·조명 차이를 기록한다. |
| AC-01~03 | NONE | 앱 | `pnpm test`, `pnpm test:integration`, `pnpm build` |

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
