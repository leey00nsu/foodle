# Implementation Plan: 일일 문제 자동 출제와 게시

## 개요

- **기능 ID**: YEFMNEM6AZEK
- **대상 레포**: foodle
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/YEFMNEM6AZEK-daily-puzzle-authoring/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: bd76f9ce207b5f4d79826b112d68bd241bad847ad9d767adb15febf5ceadb043
- **Plan 검수 Plan Hash**: 929641371dd3e5a883b2b36d7479daaab6b085c32219bca3145482f320f3b2eb

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

다음 날 문제를 미리 자동으로 만들고 검수 후 게시한다.

## 기술 스택

Next.js 내부 API, OpenAI Responses API, Leesfield, PostgreSQL·Drizzle.

## 아키텍처

- 서버의 OpenAI Responses 클라이언트는 `OPENAI_API_KEY`와 `OPENAI_MODEL`을 사용한다. 기본 모델 ID는 `gpt-6-luna`다. `text.format`에 strict JSON Schema를 보내며, 완료된 텍스트 하나를 구조 및 도메인 규칙으로 다시 확인한다. 영어 태그에는 `normalizeFoodTag`를 적용한다. 슬롯마다 정답 하나와 중복되지 않는 이름·태그를 요구하고, ID는 서버가 결정한다. PRD의 음식 요소 조건과 사진에 보이는 후보, 중복 메뉴 회피는 출제 지시문에 명시한다.
- 날짜별 PostgreSQL 출제 작업은 고유 `puzzle_date`와 상태·lease·시도 세대를 저장한다. API 요청 하나가 최대 한 단계씩 처리한다. 만료되는 lease를 DB에서 확보하고 외부 호출을 트랜잭션 밖에서 한다. 결과 저장은 같고 유효한 lease와 세대에만 허용한다. 확정된 레시피, 시드, 모델, 모델 내부 ID가 있는 Leesfield 제출 본문은 API 호출 전에 저장한다. 결과를 받은 뒤 requestId를 저장하고 다음 호출로 상태를 추적한다. 이미 후보를 저장한 날은 텍스트 API를 재호출하지 않는다. OpenAI 응답 유실 시 호출 자체의 중복을 보장할 수 없으며 저장은 한 번이다. 이미지 재접수에는 고정 멱등 키를 쓴다.
- 공개 가능 HTTPS URL이 준비되면 해당 날짜에 `daily_puzzles` 초안을 생성한다. 날짜가 이미 점유됐다면 기존 행을 재사용한다. 검수 게시 명령은 외부 호스트와 준비 상태, 관리 날짜를 확인하고 출제한 draft의 상태만 바꾼다. 출시 첫 주는 독립 검수자가 공개 힌트만으로 3회 안에 맞혔음을 승인 명령에 기록한다. 도메인 설계로 날짜 게시가 자정을 앞당길 수 없다.
- `POST /api/internal/daily-puzzle`을 외부 스케줄러가 반복 호출한다. 시간대는 KST, 기본 대상은 다음 날이다. `Authorization: Bearer` 비밀을 일정 시간 비교로 확인하고 키 누락 시 닫힌 상태를 유지한다. 한 요청은 직접 긴 이미지 폴링을 하지 않는다. 로컬 관리 CLI는 출제 단계 실행, 힌트만 보는 검수 모드와 답안 조회, 검수 결과와 함께 게시를 지원한다. 운영 예약 명령 예시와 환경 설정을 문서화한다. 원격 배포나 시스템 스케줄 등록은 이번 코드 변경에서 실행하지 않는다.
- 잘못된 출력은 날짜 작업을 실패로 표시하고 이유 범주만 반환한다. 확정된 초안은 보존하고 일시 실패는 제한된 시간 내 재시도할 수 있다. 공급자의 확정 실패는 다음 자동 재접수로 무한 반복하지 않는다. 명시적 운영자 재시도가 필요하며 실패 세대와 구분한다. 초안 실패와 임시 오류 모두 기존 게시 문제를 손대지 않는다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 환경과 실행 — `.env.example`, `package.json`, `scripts/daily-puzzle.ts`
- 서버와 저장소 — `drizzle/0004_daily_puzzle_authoring.sql`, `drizzle/0005_rejected_authoring_drafts.sql`, `drizzle/meta/0004_snapshot.json`
- Next.js 진입점 — `src/app/api/internal/daily-puzzle/route.ts`
- 애플리케이션과 UI — `src/db/schema.ts`, `src/lib/contracts.ts`, `src/lib/food-tag-prompt.ts`
- 검증 — `tests/fixtures/authored-puzzle.ts`, `tests/integration/game-api.test.ts`, `tests/integration/puzzle-authoring.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 중복 생성과 부분 완료를 복구하면서 공개 시점을 통제한다.
- **ADR Refs**:
  - [D001 날짜 단위 작업과 명시적 게시](decisions.md#d001-날짜-단위-작업과-명시적-게시-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 자동 출제와 음식 태그 계약을 구현한다. 기존 단일 Next.js 서버와 PostgreSQL 구조에 배치 단계만 추가하고 별도 시스템 개요 문서는 없다. API 경계, 영속 상태와 운영·실패 복구는 런타임 계약에 기록한다.
- **Targets**: docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 검증 기준 |
| --- | --- | --- | --- |
| AC-01·05·06 | ADD | HTTP·DB 통합 | 무인증 거절·비밀 누락, 날짜를 전달한 중복 요청, 미게시 문제 비노출, 승인 및 KST 15:00 UTC 경계의 공개 응답 |
| AC-02·03 | ADD | 단위·로컬 모의 공급자 | strict envelope와 정확한 음식 태그 목록, 비어 있거나 중복된 태그·출력, 거절과 incomplete 및 잘못된 URL의 실패 |
| AC-04 | ADD | PostgreSQL 통합 | 동시 실행의 동일 행과 공급자 count, 재요청의 원래 접수 ID·동일 본문, 실패 후 게시 데이터 보호 |
| 실제 7일 검수 | NONE | 수동 | 한 날짜는 실제 OpenAI·Leesfield로 초안 생성 후 출력 확인. 실제 플레이 검수 여부와 게시 상태를 별도 기록 |

날짜 테스트는 고정 시각에서 기본 내일, 전날 신규 거절, 기존 게시의 불변성과 공급자 호출 0회를 확인한다. 검수 CLI의 힌트 출력에 답과 영문 태그가 포함되지 않았는지 검사하고, 검수 근거 누락 또는 3회 초과에서 게시를 막는다. 성공 승인의 공개 조회는 전날 14:59:59.999 UTC와 15:00:00 UTC를 비교한다. 단위 출제 스위트에는 5×5 위반, 잘못된 정답 인덱스와 사진 스타일 태그를 포함한다. 모의 공급자에서는 슬롯 순서대로 고정한 요청 문자열과 저장한 모델·시드·출력·URL·요청 ID를 대조한다. PostgreSQL 출제 스위트는 접수 직후 상태 저장 실패를 유도하고 lease 만료 뒤 같은 본문·멱등 키의 전송 횟수와 실제 작업 건수를 구분한다. 늦은 첫 작업의 상태 쓰기는 무효여야 한다.

- 최종 `pnpm test`, `pnpm test:integration`, `pnpm build`. DB는 격리한 Compose 테스트 DB를 사용한다. 자동 테스트에는 실제 키를 전달하지 않는다.
- 실제 요청은 부모 에이전트가 한 날짜부터 수행하고 개발 DB의 기존 날짜와 게임 데이터를 보존한다.

## 관련 문서

- [Spec](spec.md)
- [결정 기록](decisions.md)

독립 검수 의견의 경계·실패 사례와 문서 책임을 반영했다. 검수 후의 문서 변경에는 설정된 1회 검수 한도를 적용한다.
- [검증 결과](tasks.md)
