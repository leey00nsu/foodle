# Implementation Plan: 카테고리 없이 재료 세 개 고르기

## 개요

- **기능 ID**: JQRFFNYMBPZF
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/JQRFFNYMBPZF-mixed-ingredient-pool/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 1639bf82fa66afbafd4eaf96f2dd169e7ed2928ae9a3c7fc5cae5e152dbcdb42
- **Plan 검수 Plan Hash**: 97091c0d4c5498dd64bab5aabdbeae6d2e18e6835b5f0160bc5aad1be2f0b104

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

재료 12개를 한곳에 놓고 정오답이 다음 선택에 적용되게 한다.

## 기술 스택

TypeScript 후보 풀, Next.js UI, PostgreSQL 시도와 캐시.

## 아키텍처

- 자동 출제에서는 역할별로 후보를 만들고 DB 문제 JSON에서만 원래 슬롯과 재료의 대응을 보존한다. 신규 출제 스냅샷에 모드를 표시한다. 공개 응답은 ID·날짜·목표 이미지와 섞은 재료의 고유 ID·이름, 익명 진행만 제공한다. 블라인드 힌트는 날짜·목표 이미지·같은 재료 목록만 제공한다. 임의 ID와 섞은 순서를 저장하고 역할·정답 위치를 유추할 수 있는 원래 목록이나 메타데이터를 보내지 않는다.
- 플레이 클라이언트는 한 선택 그룹에서 고유 재료 선택·해제를 지원한다. 최대 세 개, 누적 정답 잠금과 누적 오답 비활성화를 적용한다. 복원·재전송 및 히스토리와 공유표는 각 시도의 선택만 사용한다. 기존 결과 모달과 Leement 버튼을 활용해 요리 비교를 다음 선택 화면에 이어 붙인다.
- 정답·오답 기록은 세션 행 잠금 안에서 확인한다. 같은 제출 ID와 같은 선택에는 이미 접수·확정된 결과를 반환하고 다른 선택은 409로 반환한다. 생성 오류는 시도를 차감하지 않는다. 마지막 기회를 두 요청이 동시에 제출해도 하나만 진행된다. 프롬프트는 원래 카테고리·후보의 순서대로 실제 선택 세 개를 합성하고 같은 역할의 여러 후보도 모두 포함한다. 목표와 같은 고정 태그·배경·그릇·조명·시드·모델과 출력 설정을 적용한다. 선택 집합에는 독립 캐시 버전을 사용하고 정답 조합에는 저장된 목표 이미지를 쓴다.
- 3000 DB를 보존한 채 별도 로컬 복제본에 투입한다. 기존 3슬롯 순두부찌개의 정답 태그·고정 설정으로 이미지가 만들어졌는지 처음 생성한 비교 기록과 저장값을 대조한 뒤 재사용한다. 새 문제 ID와 섞기 순서를 저장한다. 준비 스크립트 재실행은 같은 새 행을 확인하고 중복을 만들지 않는다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/attempt-history.tsx`, `src/_pages/play/ui/dish-image.tsx`
- 서버와 저장소 — `src/server/authoring/authoring-service.ts`, `src/server/authoring/openai-recipe.ts`, `src/server/authoring/recipe-contract.ts`
- 검증 — `tests/integration/puzzle-authoring.test.ts`, `tests/unit/play-state.test.ts`, `tests/unit/puzzle-authoring.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 브라우저에서 화면을 우회해도 규칙이 유지되고 클릭 순서가 비용에 영향을 주지 않는다.
- **ADR Refs**:
  - [D001 채점과 캐시에 선택 집합을 정규화](decisions.md#d001-채점과-캐시에-선택-집합을-정규화-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 공개 문제 형태·채점 규칙·생성 캐시와 검수 방식을 바꾼다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 평면 재료 선택과 비교 사진, 정답·오답 표현을 기록한다. |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01~04 | UPDATE | 단위 | 카테고리 비노출, 후보 12개·결과 3개, 순서 독립 프롬프트와 캐시, 공개 선택 유효성, 잠금과 오답 복원·공유를 검증한다. |
| AC-01~04 | UPDATE | PostgreSQL 통합 | 같은 역할 여러 개 허용 및 세 태그를 모두 공급자에게 보낸다. API·힌트의 후보 목록이 안정적이며 내부 데이터가 숨겨지는지 확인한다. 동시 마지막 기회, ID 충돌·실패·재전송, 기존 예약·이력·캐시를 확인한다. |
| AC-04·05 | NONE | 브라우저 | 데스크톱·모바일에서 선택 수, 잠금·오답·직전 요리·복원·정확한 공유표를 검증한다. 3000에서 실제 예시와 공개 데이터도 확인한다. |
| AC-01~05 | NONE | 앱 | `pnpm test`, `pnpm test:integration`, `pnpm build` |

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
