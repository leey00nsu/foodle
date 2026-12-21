# Implementation Plan: puzzle-publication-continuity

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261221050916AEWYWL
- **대상 레포**: foodle
- **작성일**: 2026-12-21
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: artifacts/plan-review.json
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested · 경합과 복구 검증 보강
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 1017f733db38620a4439b74280b2e7c5bf351e4b36b3d19f8bdc79a0d6cbc35c
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 2e06369164ee2782846baaa07823edec4481be83f7280bb7f30f3833d23daf0c
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

TypeScript, PostgreSQL과 Drizzle, 독립 Node 워커, OpenAI 구조화 출력, Leesfield 배치, 관리자 Next.js, Vitest.

## 아키텍처

### 후보 검수와 복구

기존 4장 및 승인된 verdict 읽기를 보존한다. 신규 5장의 검수 요청에는 선택 재료별 근거와 교체·요리 유지 여부, 점수, 고명 주의를 받는다. 서버가 치명적 근거를 판별해 등급을 계산한다. 구조 오류는 기존 기술 재시도로 돌린다. JSONB visualReview에 세대별 증빙과 판정, 재평가 완료 표시를 둔다. 보정 전 원본 설계·사진 행·제출 정보도 저장한다. 둘 다 재작업이면 한 번 비교해 유효한 후보만 40/30/20/10 합산, 가시성, 원본 순으로 고른다. 승자 복원은 리스와 세대 확인 후 동일 트랜잭션에서 수행하고 기존 promoteApprovedVisualReview와 220장 봉인을 유지한다. 과거 실패는 오늘 이후의 미보류 미게시 작업에 한해 원본 증빙이 일치하는 후보만 재평가하고 중복 재진입을 막는다.

### 예비 생성과 배정

정규 경로와 분리한 영속 예비 저장소에서 백그라운드로 한 세트씩 생성한다. 3슬롯과 생성 리스, 재시도 시각을 DB에서 관리한다. 기존 생성기를 재사용하되 별도 작업 테이블에 저장하고 미배정 예비는 일일 목록·예약·플레이에 노출하지 않는다. DB 네트워크 트랜잭션 밖에서 공급자를 호출하고 접수 키·본문과 상태를 유지한다. 준비된 스냅샷에는 설계·작업·220행과 캐시 근거를 보존한다. 원래 제출일에 묶인 멱등 키는 원 제출일로 검사하고, 배정 날짜는 별도로 검증한다. 마이그레이션 후 웹과 워커를 갱신한다.

정규 진행과 분리된 점검에서 실패 또는 22시 이후 미준비 날짜에 대해 날짜→메뉴→예비 잠금과 세대 재검사를 사용한다. 정규 문제와 예비의 중복·손상·보류를 배정 때 재검사한다. 공개 전 원본이 준비되면 예약을 해제한다. 자정 이후 첫 일일 문제 조회 및 워커 양쪽에서 같은 원자적 확정 경로를 호출한다. 예비가 없으면 기존 미준비 응답과 재시도를 유지한다. 확정 시 원인·편성을 보존하고 날짜별 설계와 정답·캐시를 검증한 뒤 게시하며 뒤늦은 원래 리스와 중복 소비를 차단한다. 당일 복구·다음날 준비를 보충보다 우선한다. 관리자 전용 조회에 품질 요약·대체 이력·예비 집계를 추가한다.

## 파일 구조

- src/server/authoring의 blueprint-visual-quality, openai-recipe, visual-review-state, authoring-service, daily-combination-images, daily-puzzle-worker, puzzle-review와 신규 예비 서비스
- scripts/daily-puzzle-worker.ts, src/server/db/schema.ts 및 drizzle 마이그레이션, src/server/play 일일 조회
- 관리자 조회·상세 UI, tests 단위 및 통합, 운영 문서

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 검수의 권한과 예비 대체의 공개 시점, 저장 증빙을 [D001](decisions.md)에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 검수, 워커, 마이그레이션과 공개 조건이 달라지며 실행 진입점은 유지한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE
- **Reason**: 기존 관리자 컴포넌트와 권한, 공개 API 계약을 유지한다.

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 경고 통과, 두 세대 비교, 실패 복구, 예비 생성·배정·보충, 관리자 이력.
- **전제조건**: 격리 PostgreSQL, 모의 공급자 및 주입 가능한 KST 시각.
- **성공 후 보장**: 하루 한 문제의 검증된 220장과 12개 아이콘, 정답 3개가 일치한다.
- **중요한 실패 후 보장**: 품질 실패만으로 워커가 멈추지 않는다. 보류, 손상, 중복은 게시하지 않으며 예비 고갈 시 복구를 이어간다.
- **의도적으로 지원하지 않는 사례**: 과거 소급 게시, 공개본 교체, 저장소 장애 중 서비스 보장.

### 테스트 결정

| 계약 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1/2 | ADD 및 UPDATE | 단위·통합 | 고명 오판, 보정 악화, 오류 우회 | 깐풍기 판정·잘못된 키·두 세대 주입 후 215개 요청과 원본 5개 ID 대조 |
| FR-3 | ADD | PostgreSQL·워커 | 늦은 리스, 자정 공백과 이중 소비 | 고정 시계·두 동시 조회·실패 재시작 후 DB 날짜별 행, 독립 220키와 예비 수 대조 |
| FR-4 | ADD | 관리자 통합 | 사유·재고 유출 및 보류 무시 | 인증 전후 응답과 화면, 과거 기록 대조 |

### 의도적으로 제외하는 테스트

운영 과금 호출 및 실제 날짜 덮어쓰기는 제외한다.

### 검증 실행

- **구현 중**: Vitest 대상 파일과 TypeScript 검사.
- **태스크 완료 전**: 관련 단위·격리 DB 통합 테스트와 변경 감사.
- **Feature 완료 전**: pnpm test, pnpm test:integration, pnpm build, 문서 감사.
- **수동/UI 검증**: 관리자 화면의 상태와 미인증 응답을 비교한다.
- **전체 테스트 필요 여부**: Yes · 게시 경로와 저장 호환성이 바뀐다.

## 관련 문서

[명세](spec.md), [결정](decisions.md)

### 최종 검토 반영

- puzzle-authoring 통합에서 기존 즉시 실패 기대를 수정하고, 사전 계산한 점수·동점·결함 제외, 세대 복구 롤백, 증빙 누락과 재평가 횟수를 검사한다. 접수 저장 실패 후 키·본문과 공급자 생성 수를 비교한다.
- 워커와 두 세션이 자정에 동시에 접근한 최초 응답의 ID·목표 URL과 후속 플레이, 생성 호출 0건을 검사한다. 원본 우선·예약 해제·보류와 소비 트랜잭션 실패 후 잔고를 대조한다.
- 한영 이름과 월 경계 중복, 생성 중·예약 수량, 고갈 후 재시도 시각과 복구를 격리 DB에서 검증한다.
