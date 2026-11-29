# Implementation Plan: 실존 레시피 기반 자동 출제와 최근 한 달 메뉴 제외

## 개요

- **기능 ID**: VKUNU5V2G26Y
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/VKUNU5V2G26Y-grounded-daily-puzzle-authoring/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 8d043638512e7aa63ac387c4d2c1d6d3f0be5a5828122f680917cae3f8be63a8
- **Plan 검수 Plan Hash**: a9bd1af5216bb2c0969510a5e87c6c8c90d38a11668f01207264182e73f047b1

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

실존 레시피에서 출제하고 한 달 이내의 같은 메뉴를 제외한다.

## 기술 스택

레시피 카탈로그, PostgreSQL 예약 트랜잭션, OpenAI 구조화 출력.

## 아키텍처

- 출제에 쓸 공개 레시피 자료를 프로젝트 안에서 관리한다. 각 엔트리는 안정적인 메뉴 키, 한국어 이름과 별칭, 실제 레시피 URL, 사진에 표현 가능한 정답 단서 다섯 개를 포함한다. 정답 태그는 출처의 조리 결과를 확인할 수 있는 짧은 구로 적는다. 슬롯 다섯 개를 만들기 어려운 소스는 쓰지 않는다.
- PostgreSQL 출제 작업에 선택한 원본 레시피 스냅샷을 보존하는 nullable 컬럼을 추가한다. 기존 진행 중인 레시피와 초안은 읽을 수 있다. 레시피가 없는 작업은 OpenAI 호출 전에 메뉴 예약을 완료한다.
- 대상 날짜와 기존 날짜의 차이가 나중 날짜의 캘린더상 직전 한 달에 해당하는 작업을 조회한다. 두 날짜를 정렬하고 뒤 날짜의 직전 달 동일 날짜를 계산해 월말로 보정한다. 출제 예약과 게임 테이블을 확인하고 서버 키·정규화 별칭으로 비교한다. 실패 후 이어갈 수 있도록 이미 확보한 예약은 해당 한 달 창에서 사용 중으로 판단한다. 같은 날짜에서 이미 반려한 메뉴는 다시 선택하지 않는다.
- 서로 다른 날짜의 메뉴 예약은 같은 PostgreSQL 트랜잭션 advisory lock으로 직렬화한다. 행 처리와 스냅샷 저장을 완료한 뒤에 외부 호출을 실행한다. 사용 가능한 후보가 없으면 `menu_unavailable`을 반환한다. 같은 날짜의 반려는 정답, 원본 URL, 예약 스냅샷과 사유를 트랜잭션에 보존하고 활성 예약을 비운다. 재시도는 예약을 재사용한다.
- GPT에는 예약한 메뉴와 단서만 제출한다. 정답을 바꾸거나 슬롯을 재배치한 응답을 거절한다. 공개 옵션 구조, 채점과 태그 모델은 기존 형식을 유지한다. `answer`는 출처 링크를 운영자에게 보여 주고 `hints`에는 반영하지 않는다. 출제와 플레이어용 프롬프트는 동일한 조합 함수를 사용한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 서버와 저장소 — `drizzle/0007_grounded_recipe_source.sql`, `drizzle/meta/0007_snapshot.json`, `drizzle/meta/_journal.json`
- 검증 — `tests/fixtures/authored-puzzle.ts`, `tests/integration/game-api.test.ts`, `tests/integration/migration-fixture.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 모델이 임의의 정답 요리를 정하는 범위를 줄이고 동시 출제의 중복을 막는다.
- **ADR Refs**:
  - [D001 레시피를 먼저 예약하고 모델에 후보 요청](decisions.md#d001-레시피를-먼저-예약하고-모델에-후보-요청-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 자동 출제와 날짜별 메뉴 검사의 사용자 요구 및 운영 동작이 추가된다. 런타임에는 기존 PostgreSQL과 공급자를 사용한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01·04 | UPDATE | 단위·HTTP 통합 | OpenAI 입력에 고정 레시피가 있고 이름·역할·정답 구문을 바꾼 응답은 탈락한다. 출처가 검수자 힌트·웹 API에 보이지 않고 운영자 조회에만 나온다. 동일 태그의 프롬프트 결과·시드가 기존 계약을 따른다. |
| AC-02·03 | ADD | PostgreSQL 통합 | 윤년 2024-03-31에 02-29 포함, 02-28 제외를 예약 순서 양방향으로 확인한다. 2025-03-31의 02-28 포함, 별칭, 두 DB 연결에서 후보 한 개를 동시에 예약할 때 승자만 GPT 호출, 실패·재시도/반려, 소진 시 공급자 호출 없음도 검사한다. |
| AC-01 | NONE | 출처 확인 | 출처마다 정답 단서 다섯 개의 한국어 표기와 영문 태그를 실제 재료·조리·완성 근거와 대조한다. 별칭을 정규화한 고유 메뉴 키 32종 이상을 확보한다. 월간 예약으로 후보가 더 일찍 소진되면 오류 상태로 보존한다. 완성 이미지 품질은 기존 블라인드 검수에서 확인한다. |
| AC-04 | NONE | 마이그레이션·앱 | 구버전 스키마에 게시·초안·진행 중 작업을 저장한 뒤 마이그레이션을 적용해 공개 데이터와 기존 본문·요청 ID·멱등 키를 그대로 사용한다. 배포 시 이전 스케줄 호출을 멈추고 마이그레이션 뒤 새 버전만 예약을 실행한다. pnpm test, pnpm test:integration, pnpm build. |

외부 요청은 통합 테스트에서 루프백 공급자로 격리한다. DB와 명령을 실제 앱의 경로에서 실행한다.

자동 게시 가시성 검사, KST 자정과 멱등성의 기존 통합 경로를 재실행한다. 첫 일주일 사람 검수는 실행 증거와 구분한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
