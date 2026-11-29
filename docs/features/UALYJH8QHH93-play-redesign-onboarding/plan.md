# Implementation Plan: Foodle 메인 플레이와 첫 방문 개편

## 개요

- **기능 ID**: UALYJH8QHH93
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/UALYJH8QHH93-play-redesign-onboarding/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 22b86b8249bd0911122d44df010e5ab4cc8976efdf7a24cb00c2533283d55ea9
- **Plan 검수 Plan Hash**: 7bfed6c0793bf29011762587844a784d1dfcd22efe7a6adb457ee091d648784f

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

한 메인 화면에서 관찰, 비교, 선택, 복구를 이어갈 수 있게 한다.

## 기술 스택

Next.js·React, Leement Dialog·Button, Reicon, localStorage.

## 아키텍처

- 루트 PlayExperience에 첨부 7의 셰프 배너와 사진 패널을 적용한다. 첫 시도 전 단일 프레임, 이후 같은 비율 좌우 비교를 제공한다. 공통 DishImage의 사진에 cover를 적용하며 Alt, 이미지 오류 대체와 PNG 공유 원본 비율을 보존한다. 섞인 선택 12개와 하트 상태 및 세로 회차 이력은 기존 모델에 연결한다.
- 첫 방문 제어를 루트에 두고 브라우저 확인 뒤 신규 방문에 자동으로 준비한다. 게임 시작은 지속 상태, 나중에와 모달 해제는 현재 방문 상태에 쓴다. 브라우저 저장이 예외를 던지면 인메모리 상태로 게임을 이어간다. 도움말은 같은 카드 콘텐츠를 열고 완료 상태를 존중한다.
- 실패 이유와 retry-after를 구조화하여 확인된 생성 실패, 조회가 필요한 불확실 상태, 사용 한도와 다른 요청 실패의 모달 문구 및 복구 동작을 제어한다. 확정 실패는 같은 선택의 새 제출, 불확실은 기존 UUID 조회를 사용한다. 본문 오류 정보와 선택 및 이력을 유지하고 닫기·조리·결과 모달의 포커스를 검증한다. 문제 로드 오류는 재조회, 미공개는 준비 상태를 사용한다.
- 작업물이 제공하는 새 실패 푸들 그림을 공용 Foodle 아트로 쓴다. 전달 전에는 현재 셰프 아트로 코드와 검증을 진행할 수 있다. Reicon Filled와 Leement, 기존 Motion/reduced-motion 계약을 적용한다. 서버 규칙이나 DB를 변경하지 않는다.
- 롤백은 기능 커밋을 되돌려 이전 CSS, 모달과 클라이언트 흐름을 복원하고 기존 플레이 fixture를 실행한다. 추가된 브라우저 키를 이전 버전은 사용하지 않는다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 정적 자산 — `public/foodle-art/chef-failure.webp`
- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/foodle-board.tsx`, `src/_pages/play/ui/play-dialogs.tsx`
- 검증 — `tests/unit/play-state.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 다음 조리로 바로 이어지고 실패 후에도 같은 태그를 사용할 수 있다.
- **ADR Refs**:
  - [D001 같은 게임 페이지에서 비교와 오류 복구](decisions.md#d001-같은-게임-페이지에서-비교와-오류-복구-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 신규 첫 방문 안내와 클라이언트 실패 복구 UX의 계약을 추가한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 메인 플레이와 오류 모달, 요리 사진 프레임과 세로 기록 적용 기준 |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01·04 | NONE | 브라우저 | 390px·1440px에서 첫 입장의 단일 목표, 동일 비율의 두 cover 사진, 12개 태그, 고정·오답, 3개 하트와 세로 회차 버튼·펼침을 확인한다. 이전 슬롯형도 열어 본다. |
| AC-02 | NONE | 브라우저 | 새 브라우저에서 자동 안내, 닫기 및 나중에, 완료 후 재방문과 수동 도움말, 키보드 복귀, 저장 실패 상황을 fixture로 확인한다. |
| AC-03·04 | NONE | 브라우저 | 502 확정 실패에서 기회와 선택 보존 및 새 UUID, 네트워크 단절에서 동일 UUID GET, 한도 이후 지연 안내, 문제 조회 실패와 준비 상태를 HTTP 모킹으로 확인한다. |
| AC-01~04 | NONE | 앱 | `pnpm test`, `pnpm build`, `git diff --check` 실행. 안정된 제어 흐름에 대한 외부 임시 브라우저 시나리오를 사용한다. 공개 서비스나 공급자를 호출하지 않는다. |

검수 반영 확인 조건

- 신규 방문과 나중에 후 재방문에서 카드 네 개의 제목·12개 중 3개·최대 3회 문구, 브라우저 저장 예외와 수동 재열기를 확인한다. 담당 단추 또는 팝업의 포커스 관리와 닫기 복귀를 확인한다. reduced-motion과 완료 전 음식명 비노출, 재료 채점 텍스트를 포함한다.
- 확정 실패 fixture는 서버에 기록 없이 502를 반환한다. 응답 유실 fixture는 첫 요청을 한 번 기록하고 응답을 끊은 뒤 기존 UUID 조회로 그 기록만 돌려준다. HTTP 메서드·UUID·요청 수·남은 하트·선택·회차 기록을 대조한다. 한도와 초기 fetch 실패는 원인에 맞는 복구 동작만 제공한다.
- 브라우저 시나리오로 UI 포커스, 네트워크 복구, 이미지 크롭, 기존 슬롯 선택과 주요 중간 상태를 검증하며 순수 로직의 기존 단위 테스트와 빌드를 함께 실행한다. 상태 머신·네트워크 계약을 직접 바꾸지 않는 영역에는 영구 테스트를 추가하지 않는다. 필요 시 기존 UI 빌드를 온보딩 키가 저장된 브라우저에서 열고 슬롯 fixture를 한 번 제출해 기록 복원을 확인한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
