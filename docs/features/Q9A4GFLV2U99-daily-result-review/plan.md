# Implementation Plan: 최종 결과, 정답 레시피와 다음 요리

## 개요

- **기능 ID**: Q9A4GFLV2U99
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/Q9A4GFLV2U99-daily-result-review/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 096f7207e164dcba5d59e4f0bc2f3d316291a2a1289e3511454191757cf71aa7
- **Plan 검수 Plan Hash**: 1df41724213ea23a551cb2205cd75bec2400dcd4bbb404f7e2abb427696ce0bf

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

정답 요리와 다음 공개까지 남은 시간을 종료 후 바로 보여 준다.

## 기술 스택

Next.js·React, Leement, Reicon, 서버 완료 응답, KST 헬퍼.

## 아키텍처

- 완료 진행을 기존 사용 훅에서 받고 루트의 결과 상태에 연결한다. 공통 사진과 Filled 별 및 실패 푸들 아트를 재사용한다. 기존 KST 유틸, 공유 피처를 재사용한다. 상태 전환을 통해 보드의 기록에서 다시 비교할 수 있게 한다. 헤더의 날짜 문구·로고 정책을 따른다. 데이터베이스와 기존 채점 계약을 유지한다.
- 현재 버튼의 둥근 형태, Reicon Filled, Leement, reduced-motion을 적용한다. 서버 데이터와 기록을 위한 fixture를 사용해 검증한다. 이상이 발생하면 기능 커밋을 되돌리고 기존 플레이 로드와 완료를 재현한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/attempt-history.tsx`, `src/_pages/play/ui/final-result.tsx`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 새 결과 URL이나 중복 완료 상태 없이 이전 시도까지 확인할 수 있다.
- **ADR Refs**:
  - [D001 동일 경로에서 서버 상태로 결과 복구](decisions.md#d001-동일-경로에서-서버-상태로-결과-복구-2026-11-29)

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
| AC-01~04 | NONE | 브라우저 | 390px 및 1440px에서 1·2·3회 성공과 최종 실패를 mock해 별·문구·대표 이미지·레시피 조건을 대조한다. 게임 복귀·새로고침·이모지 복사·PNG, 하나의 KST 경계에서 기존 날짜 갱신을 검증한다. |
| AC-01~04 | NONE | 앱 | `pnpm test`, `pnpm build`, `git diff --check`. 브라우저는 재현 가능한 mock 결과 또는 로컬 기록을 사용하고 이미지 공급자를 호출하지 않는다. |

- 전환 검사는 완료를 미리 로드한 결과와 실제 마지막 제출을 모두 실행한다. 마지막 조리 응답의 회차·별·승패·사진·레시피를 고정하고 같은 URL에서 결과를 연 뒤 새로고침, 이력 복귀 및 다시 결과 보기를 대조한다. 구형 레시피의 슬롯별 값과 시도 전 음식명·정답 비노출을 확인한다.
- 브라우저 시간을 KST 자정 직전으로 고정해 예상 시각과 다음 날 교체를 대조한다. 결과 복사본의 정오답과 제목 비노출, PNG의 실제 파일과 이미지 크기 및 실패 시 상태 문구를 확인한다. 기존 서버 계약을 바꾸지 않으므로 UI 상태를 집중 브라우저로 검사하고, 테스트 및 build를 통합 전 재실행한다. 이 검증은 실서비스를 호출하지 않는다.
- 아키텍처와 기존 접속/설정 안내를 유지한다. 복구 확인은 같은 완료 fixture를 이전 빌드에서 열어 결과와 기록을 읽는지 검사한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
