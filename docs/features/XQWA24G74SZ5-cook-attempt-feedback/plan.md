# Implementation Plan: 조리 직후 결과 모달

## 개요

- **기능 ID**: XQWA24G74SZ5
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/XQWA24G74SZ5-cook-attempt-feedback/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 3a666aa0594e33fe3b581eb10d05e79a8f96e490ef0d5934e715d8cdc43179c9
- **Plan 검수 Plan Hash**: 9096e81ff020945eee502a9638dea12ff988be166d4445086c222e8a811380c2

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

조리 직후 맞힌 개수를 알려 준다.

## 기술 스택

React 플레이 상태, Leement Dialog, 조리 요청 훅.

## 아키텍처

- 현재 대기 중인 제출 ID와 맞는 새 채점에만 결과 ID를 기록한다. 모달을 닫는 동작은 ID를 소비한다. 오래된 응답이나 중복 응답이 결과 ID를 다시 만들 수 없다. 브라우저에 결과 모달 상태를 저장하지 않는다.
- 조리에서 결과로 넘어갈 때 결과 모달 안의 닫기 또는 재도전 버튼에 초점을 두고, 닫은 다음 조리 버튼으로 돌려준다.
- Leement Dialog와 기존 사진 비교, 히스토리의 슬롯 채점 표기를 재사용한다. 닫기·재도전 버튼과 키보드 닫기를 지원한다. 마지막 제출에는 기존 종료 모달에 정답 개수를 추가한다.
- 서버와 영속 데이터는 현재 공개 계약을 사용한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/attempt-history.tsx`, `src/_pages/play/ui/foodle-board.tsx`
- 검증 — `tests/unit/play-state.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 새로운 채점과 복구를 처리하면서 단순 이력 복원을 구분한다.
- **ADR Refs**:
  - [D001 확정 시도의 ID를 모달 표시 기준으로 사용](decisions.md#d001-확정-시도의-id를-모달-표시-기준으로-사용-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 조리 결과와 재도전의 사용자 경험 및 공개 화면 계약에 영향을 준다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: LOW

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01·03 | UPDATE | 단위 | 채점 POST·GET이 공통으로 거치는 처리에서 현재 제출의 완료 응답만 새 결과를 만들고 복원·대기·오류에는 결과가 없는지 확인한다. 닫은 뒤 중복 응답과 다음 제출 중 도착한 이전 응답도 확인한다. |
| AC-01~03 | NONE | 브라우저 | 모의 HTTP로 즉시 완료 POST, 대기 POST 뒤 완료 GET, 마지막 성공과 실패를 실행한다. 완료별 모달 하나, 정답 수, 사진, 열릴 때 모달 내부 초점, Escape 뒤 조리 버튼 초점, 기록 복원, 공급자 오류를 확인한다. |
| AC-01~03 | NONE | 앱 | `pnpm test`, `pnpm build`를 실행한다. |

브라우저 검증은 실제 API에 쓰지 않는 모의 HTTP 응답을 사용한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
