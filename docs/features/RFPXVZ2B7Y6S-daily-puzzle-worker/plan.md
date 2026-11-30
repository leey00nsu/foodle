# Implementation Plan: 일일 문제 자동 출제 워커

## 개요

- **기능 ID**: RFPXVZ2B7Y6S
- **대상 레포**: foodle
- **작성일**: 2026-11-30
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/RFPXVZ2B7Y6S-daily-puzzle-worker/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: d6efeeacb2b1b6970a0d71cef42799cca249edc1e03aecbd2b536aab852dc0eb
- **Plan 검수 Plan Hash**: 6148a0f5f08f39ef235b3f1b22412c4dfebbad975c6615b4a5e4d3135f847e19

## 기술 스택

Node.js, TypeScript, Docker Compose, 기존 PostgreSQL·Drizzle·OpenAI·Leesfield. 시간 확인에는 Node 타이머와 기존 KST 헬퍼를 쓰고 큐나 외부 스케줄러를 추가하지 않는다.

## 아키텍처

- 독립 프로세스가 시작 시와 주기적으로 KST 날짜와 시각을 확인한다. 10:00 이후에는 다음 KST 날짜를, 자정을 넘긴 경우에는 현재 날짜에 이미 시작되거나 준비된 작업을 명시적 날짜로 처리한다. 지난 날짜를 거슬러 새로 출제하지 않는다. 이미 게시됐거나 수동 소유 초안이 있는 날에는 추가 생성하지 않는다.
- 22:00 이후 점검은 다음 날짜의 공개 준비 여부를 구조화 로그에 한 번 기록한다. 상태 확인이 실패하면 다음 주기에 다시 시도한다. 프로세스 안에서 날짜별 점검 시각을 중복 제거하고 재시작 후 진단이 다시 나올 수 있음을 운영 계약에 적는다. 공급자의 확정 실패와 작업 기한 종료는 운영자가 기존 retry 경로로 재개할 수 있게 명확히 기록한다.
- 워커는 기존의 advancePuzzleAuthoring 및 조회·게시 로직을 사용한다. 날짜별 DB 잠금, 기존 멱등 키와 공급자 ID로 충돌과 재시작을 처리한다. 새 자동 게시 함수만 공유 검증·트랜잭션으로 진입하며 자동 등록 시각을 남긴다. 수동 API·CLI의 요청과 검수 메타데이터 형식은 보존한다.
- 트랜잭션은 목표 이미지 계약과 봉인된 재료 아이콘을 확인한 뒤 daily_puzzles와 daily_puzzle_authoring을 함께 갱신한다. 신규 nullable 시각 열과 제약 변경으로 기존 수동 검수 데이터와 새 자동 등록을 구분한다. 웹의 KST 자정 조회는 기존 코드로 처리한다.

## 파일 구조

- src/server/authoring/ — 스케줄과 게시의 서버 서비스
- src/server/db/schema.ts, drizzle/ — 자동 게시 기록과 호환 마이그레이션
- scripts/daily-puzzle-worker.ts, package.json — 독립 프로세스 진입점, 로그와 정상 종료
- compose.yaml 및 워커 빌드 정의 — 로컬 PostgreSQL과 별도 서비스
- tests/unit, tests/integration — KST 시각·실패·경합·공개 경계 검증

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 스케줄 실행 위치, 자동 게시의 상태 전이와 감사 시점을 기록한다.
- [ADR](decisions.md)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: KST 일정·자동 게시 제품 정책, 워커 실행 경계, 재시도와 로컬 운영 명령이 바뀐다. 로컬 운영 지침의 기존 위치는 런타임 계약이다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

자동 게시 데이터와 운영·진단 계약은 런타임 문서의 기존 위치에 반영한다. 전용 API·배포·관측 문서는 따로 두지 않는다.

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

검증용 시간과 독립 PostgreSQL, 모의 공급자로 예약 창과 종료 시각을 검사한다. 초안에서 자동 등록이 완료되면 두 테이블이 함께 게시 상태이며 수동 검수 필드는 비어 있다. 외부 결과가 준비되지 않거나 트랜잭션이 실패하면 공개 행이 생기지 않는다. 날짜·요리의 중복 게시, 구형 수동 기록 변경, 응답의 정답 유출이 없어야 한다.

### 테스트 결정

| 계약 | 결정 | 검증과 근거 |
| --- | --- | --- |
| AC-01, AC-02, AC-04 | ADD | 고정 UTC 시각 2032-06-10T00:59:59Z, 01:00:00Z, 12:59:59Z, 13:00:00Z, 14:59:59Z, 15:00:00Z에서 KST 준비·점검 경계를 검사한다. 계약의 기대 날짜는 전날 예약의 대상인 2032-06-11이다. 10시 미만 신규 호출 0회, 10시 이후 같은 날짜 1회 요청, 22시 실패 사유와 날짜 로그, 같은 프로세스의 중복 로그 방지, 놓친 시간 창의 재개, 타이머 중첩 방지와 SIGTERM 대기를 확인한다. |
| AC-03, AC-04 | UPDATE | 격리 PostgreSQL과 모의 공급자에서 동시 호출과 기존 작업 재개가 동일 요청 ID를 유지하는지, 잘못된 자산과 미관리 초안이 게시되지 않는지 확인한다. 트리거로 두 번째 테이블 변경을 실패시키고 독립 연결에서 두 행이 모두 draft로 유지되는지 확인한다. 구형 수동 게시 행을 마이그레이션하고 검수 데이터·시각을 비교한다. 웹용 서비스로 15:00Z 직전 비공개, 당일 준비 중, 당일 늦은 등록 직후 공개를 확인하고 기존 수동 CLI 무증빙 거절을 재확인한다. |
| AC-05 | NONE | 기본 Compose 서비스 목록에서 워커를 제외하는지와 authoring 프로필의 설정·이미지 빌드를 확인한다. 격리 설정에서 pnpm 워커 프로세스가 실행되고 SIGTERM 뒤 제한 시간 안에 닫히는지 확인한다. 운영 서비스 제공자 호출과 실제 운영 배포는 제외한다. |

### 검증 실행

첫 작업은 pnpm test:integration tests/integration/puzzle-authoring.test.ts의 자동·수동 경로와 PostgreSQL 롤백이 통과해야 한다. 두 번째는 pnpm test tests/unit/daily-puzzle-worker.test.ts, Compose 프로필, 격리 스모크에서 실행과 종료를 확인한다. 운영 계약에는 외부 예약 중지 → 마이그레이션 → 단일 워커 시작 순서를 기록한다. 전체 pnpm test, pnpm build, pnpm test:integration을 실행한다.

## 관련 문서

- [Spec](spec.md)
- [결정](decisions.md)
- [태스크](tasks.md)

## Plan 검수 반영

1라운드에서 요구한 고정 UTC 입력과 기대 날짜, DB 롤백과 기존 행 보존, 실제 프로세스 종료의 기준을 Verification Contract에 반영했다. 원래 리뷰 대상 해시와 보고서는 위에 보존한다. 갱신된 계약 검증 결과는 태스크에 남긴다.
