# Implementation Plan: 일일 출제 설계도 실패 기록과 복구

## 개요

- **기능 ID**: 261202125015VR37ZB
- **대상 레포**: foodle
- **작성일**: 2026-12-02
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261202125015VR37ZB-daily-blueprint-recovery/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 6cf5e8ee7e7fc077827b9791b138a5840ffb882c140a0161a03a22559c223860
- **Plan 검수 Plan Hash**: 107cdb44a561c611c73ccdbf06a340a4ab706ccfcf6f3aed7c047c4b231bcc42

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 공급자 | 기존 OpenAI Responses API 및 Zod | 응답 디코딩, 스키마, 내용 검증을 분리하고 같은 출력 계약으로 교정 요청 |
| 상태 | PostgreSQL과 Drizzle | 날짜 행의 기존 lease와 트랜잭션으로 상태 전이를 보호 |
| 운영 로그 | 워커 및 출제 진입점의 구조화된 서버 로그 | 날짜별 마지막 진단과 시도 로그를 대조 |
| 검증 | Vitest, PostgreSQL 일회용 DB, 기존 로컬 공급자 대역 | 실제 출제 진입점과 공급자 호출 순서를 독립적으로 관찰 |

## 아키텍처

1. 기존 파서와 설계도 검증기는 동일한 유효성 조건을 단계·규칙 코드·필드 경로로 표현한다. 기존 boolean 성격의 검사 함수는 결과를 재사용한다. 오류 값은 정해진 코드와 안전한 경로로 제한하며, 레거시 호출의 성공과 오류 계약을 유지한다.
2. 신규 사전 생성 경로는 날짜 작업의 lease를 얻으면서 현재 적격 메뉴 하나를 고정한다. 기존 메뉴 조회 함수가 최근 한 달과 날짜 간 경합을 확인한다. 현재 날짜에서 두 번 거절된 메뉴를 뺀 뒤, 저장된 시드로 첫 후보를 선택해 출제 목록의 앞쪽에 선택이 몰리지 않게 한다. 이미 선택된 메뉴가 적격이면 그 메뉴로 계속한다. 다른 날짜가 먼저 확정하면 적격 후보를 다시 고른다. 카테고리 검수의 필터를 적용한다.
3. 공급자 요청에는 지정한 메뉴의 레시피 근거와 기존 카탈로그를 보낸다. 교정 요청에는 같은 메뉴와 이전 검증의 코드·필드를 구조화해 전달하고 같은 규칙으로 재검증한다. 빈 응답 등 이전 초안을 활용할 수 없는 경우에도 확인된 오류 유형을 전달한다. 원문 저장 없이 메뉴 ID, 교정 단계, 제외 목록, 논리적 시도 번호와 마지막 실패를 날짜 행에 기록한다.
4. 유효하지 않은 최초 응답은 교정으로, 유효하지 않은 교정 응답은 해당 날짜의 다른 메뉴로 전환한다. 성공한 lease만 결과와 함께 상태를 저장하고 실패 로그를 남긴다. 타임아웃, 429, 5xx 등 기존 일시 오류에서는 같은 단계로 재개한다. 기한의 종료 사유와 마지막 설계도 실패는 분리해 보존한다. 운영자가 기한 실패를 명시적으로 다시 열면 소진한 메뉴를 재평가할 수 있으며, 이미 확정한 설계도, 요청 본문과 멱등 키는 기존 동작으로 보호한다.
5. nullable 상태 컬럼을 추가하고 기존 행은 최초 상태로 읽는다. 세이브된 설계도, 게시된 문제, 레거시 대상 및 Leesfield 단계는 기존 흐름을 사용한다. 운영 되돌리기는 코드 버전 전환으로 가능하며, 새 컬럼에는 이전 버전이 읽어야 할 데이터가 없다.

교정 1회는 DB에 반영되는 논리적 단계 기준이다. 중단 또는 일시적 전송 실패로 응답이 확정되지 않으면 새 lease가 같은 단계의 요청을 다시 보낼 수 있다. 늦게 도착한 응답은 상태 변경과 실패 로그를 만들 수 없다. 인계 테스트는 공급자가 교정 요청을 두 번 수신한 경우에도 현재 lease의 응답 하나만 상태에 반영되는지 확인한다.

## 파일 구조

- `src/server/authoring/daily-puzzle-blueprint.ts`, `openai-recipe.ts` — 검증 진단과 교정 요청
- `src/server/authoring/authoring-service.ts`, `menu-reservation.ts` — 날짜 상태, 메뉴 선택과 저장
- `src/server/db/schema.ts`, `drizzle/` — 날짜 작업의 복구 상태와 마이그레이션
- `tests/unit/puzzle-authoring.test.ts`, `tests/unit/combination-prompts.test.ts`, `tests/integration/puzzle-authoring.test.ts` — 기존 테스트에 해당 회귀 검증
- `docs/prd/` — 요구사항, 데이터 흐름 및 런타임 설명

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: DB lease로 감싸는 메뉴별 복구 상태와 진단 데이터의 경계를 [D001](decisions.md)에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 자동 출제의 메뉴 선택, 진단 정보 및 상태 전이가 바뀐다. 시작 명령, 앱 진입 및 환경설정은 기존 안내를 사용한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |

출제 관측과 운영 절차를 기존 런타임 계약에 반영한다. 별도 관측성 문서와 외부 데이터 계약의 변경은 없다.

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: FR-1~FR-3의 검증 실패 진단, 메뉴별 단일 교정, 다른 메뉴로 자동 전환, 워커 재시작.
- **전제조건**: 사전 생성 방식의 출제 작업, 적용된 마이그레이션, 레시피 후보와 카탈로그, 모의 공급자와 통합용 PostgreSQL.
- **성공 후 보장**: 유효한 설계도 하나를 저장한 뒤 기존 220개 조합 배치를 진행한다.
- **중요한 실패 후 보장**: 날짜·필드 수준 진단, 교정 횟수 유지, 오래된 lease 무효화, 기한 또는 후보 소진 시 종료. 전송 일시 오류는 교정 기회 차감 없이 재시도한다.
- **의도적으로 지원하지 않는 사례**: 이전 실패 응답의 소급 복원, 실공급자 생성 품질 개선, 공개 API나 플레이 변경.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1, 스키마 및 내용 검증과 교정 입력 | UPDATE | 단위 | 세 원인이 하나로 기록되거나 이름 대신 원문이 노출됨 | 의도적으로 조작한 OpenAI 응답의 단계·코드·필드와 요청 본문 |
| FR-2, FR-3, 메뉴 교정·전환·재시작 | UPDATE | 통합 | 같은 메뉴 무한 반복, 기한·재시작 때 교정 손실, 잘못된 설계도로 배치 접수 | 실제 날짜 행, 동시 호출과 HTTP 공급자 대역이 관찰한 A → A 교정 → B 순서 및 이미지 작업 수 |
| FR-3, 기존 저장 작업·메뉴 중복·게시 | UPDATE | 통합 | 레거시 결과 변경, 중복 이미지·게시, 날짜 간 메뉴 충돌 | 현재 출제 통합 테스트의 DB·공급자 기록에 신규 복구 이후 결과를 대조 |

### 의도적으로 제외하는 테스트

- 유료 OpenAI와 Leesfield 호출, UI 테스트, 공급자 이미지의 시각 품질 평가.

### 실패와 롤백 시나리오

- 교정 성공은 A에서 설계도가 저장되며 B에는 요청하지 않는다. 교정 실패 후에는 B의 최초 요청과 필요 시 B의 교정을 관찰한다. 교정 중 일시 오류는 같은 메뉴와 시도를 재요청한다. 후보 소진과 기한 만료는 각각 menu_unavailable, deadline으로 종료되며 마지막 진단을 보존한다. 유효한 설계도 저장 전 이미지 접수는 0건이다.
- 운영 진입점에서 수집한 JSON 로그를 DB 진단과 비교한다. 문제 날짜, 메뉴 ID, 논리적 시도 번호, 규칙 코드, 필드 경로를 검사하고, 모의 인증 정보·원문·프롬프트·정답 표식이 로그에 포함되는지 확인한다.
- 마이그레이션을 적용한 일회용 DB에서 이전 출제 코드의 교정 대기 작업 조회와 저장된 설계도·배치 요청 재개 경계를 확인한다. 이전 버전은 교정 상태를 무시하고 그 버전의 메뉴 요청 흐름을 사용한다. 이미 저장된 요청 본문과 멱등 키의 재사용 및 중복 접수·게시 방지는 기존 호환 테스트로 대조한다.

### 검증 실행

- **구현 중**: `pnpm test tests/unit/puzzle-authoring.test.ts tests/unit/combination-prompts.test.ts`
- **태스크 완료 전**: 메뉴 상태 변경 후 `pnpm test:integration tests/integration/puzzle-authoring.test.ts`
- **Feature 완료 전**: 등록된 `pnpm test`, `pnpm build`, `pnpm test:integration` 전체 실행.
- **수동/UI 검증**: DB와 모의 공급자를 사용해 실패 로그 및 호출 순서를 관찰한다. 백엔드 범위다.
- **전체 테스트 필요 여부**: Yes — 날짜 상태와 마이그레이션을 바꾸므로 기존 배치·게시·플레이 호환 회귀를 검사한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
