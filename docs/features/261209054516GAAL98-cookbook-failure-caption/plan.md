# Implementation Plan: cookbook-failure-caption

## 개요

- **기능 ID**: 261209054516GAAL98
- **대상 레포**: foodle
- **작성일**: 2026-12-09
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested · 두 언어의 실제 카드 마크업 검사 명시
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 26b7af11818287f64aaa097cd4f2c08f16c4c6a298d6cd37da0acd23a47730b8
- **Plan 검수 Plan Hash**: 27b31d52926f1024fb66d3261cee59cc48d676b5c8fab6a214aa8b4e17e28f79

## 기술 스택

기존 React 도감 카드, Tailwind CSS, next-intl 번역, Vitest.

## 아키텍처

두 도감 탭이 공유하는 카드에서 0개 획득 별점 아래에 붙는 실패 문구를 제거한다. 기존 별점 컴포넌트와 접근성 라벨, 카드 목록을 만드는 조건을 사용한다. 도감 전용 번역에서 참조가 사라진 실패 키만 정리한다.

## 파일 구조

- `src/_pages/cookbook/cookbook.tsx` · 공통 요리 카드
- `src/shared/i18n/messages/{ko,en}.json` · 도감 전용 번역
- `docs/prd/{foodle-prd,runtime-contract}.md`, `docs/designs/design-system.md` · 표시 계약

## Technical Decisions

- **ADR Status**: None
- **ADR Rationale**: 이미 사용하는 별점은 그대로 렌더링하며 카드의 중복 문구만 정리한다. 새로운 구성 요소나 저장 형식이 필요 없다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 제품 규칙과 런타임 계약에서 도감 카드의 실패 문구를 제거하고 0개 획득 별점 표시를 설명한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 최종 실패 카드의 별점과 접근성 표현을 맞춘다. 공용 테마, 토큰과 UI 컴포넌트는 기존 규칙을 따른다. |

## Verification Contract

### 변경 분류

- **유형**: COPY
- **위험도**: LOW

### 관찰 가능한 계약

- **지원해야 하는 동작**: 두 도감 탭의 한·영 실패 카드에서 이름·날짜·분류와 별점 0개를 보며 기존 접근성 별점 라벨을 읽을 수 있다.
- **전제조건**: 성공, 실패, 완료 기록 없음 카드가 있는 격리 자료.
- **성공 후 보장**: 실패 문구가 제거되고 완료 카드 목록·별점·빈 상태 및 다른 화면의 번역이 유지된다.
- **중요한 실패 후 보장**: 번역 누락이나 다른 화면의 실패 표현 변경을 함께 확인한다.
- **의도적으로 지원하지 않는 사례**: 기록 데이터, 채점, 다른 화면의 실패 표현 변경.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1 · 실패 문구 및 별점 | NONE | 임시 UI 검사 | 문구 잔존, 별점 숨김, 접근성 라벨 누락 | 한·영 실패·성공·미완료 카드로 화면 문구와 별점 역할·이름을 대조 |
| FR-1 · 실패 외 표시 | NONE | 소스·기존 단위 | 다른 화면의 실패 번역이나 별점 규칙 제거 | 남은 번역 참조, 도감 기록 단위 테스트, 기존 카드 표시 조건 |

### 의도적으로 제외하는 테스트

DB 데이터나 API 계약을 수정하지 않으므로 영구 테스트를 추가하지 않는다.

### 검증 실행

- **구현 중**: 도감의 번역 참조와 공통 카드 렌더링을 확인한다.
- **태스크 완료 전**: 격리 UI 또는 일회성 React 렌더링으로 두 탭의 과거 실패 기록에 문구가 없고, 별이 모두 미획득이며 기존 역할과 접근성 이름을 제공하는지 양쪽 언어에서 확인한다. 성공 카드의 획득 별과 미완료 카드의 별점 영역 부재를 함께 확인한다.
- **Feature 완료 전**: 기존 `pnpm test`, `pnpm build`, lee-spec-kit 감사.
- **수동/UI 검증**: 두 탭에서 동일한 기록 상태와 별점의 의미를 확인한다.
- **전체 테스트 필요 여부**: Yes · 저장소의 구성된 Feature 검사를 실행한다.

## 관련 문서

- [명세](spec.md)
- [결정과 근거](decisions.md)
