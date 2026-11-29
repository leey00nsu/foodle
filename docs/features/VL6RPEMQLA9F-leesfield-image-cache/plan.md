# Implementation Plan: Leesfield 이미지 생성과 URL 캐시

## 개요

- **기능 ID**: VL6RPEMQLA9F
- **대상 레포**: foodle
- **작성일**: 2026-11-28
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/VL6RPEMQLA9F-leesfield-image-cache/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: cd6f3d851de3f0f80cef3bc331c4cd37662fa8831aec8a5488fd9bd1c7b8f0d7
- **Plan 검수 Plan Hash**: 740144943b2656408ce6b18cd525cda8f3cf2ab072f223e4934506947dc21846

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

이미지가 준비되면 기존 채점과 함께 보여 준다.

## 기술 스택

Next.js Route Handlers, PostgreSQL·Drizzle, Leesfield 비동기 API.

## 아키텍처

- 문제에 고정한 모델 키, 시드, 공통 영문 프롬프트, 출력 프로필과 슬롯·후보 영문 구문을 저장한다. 서버는 공개 슬롯 순서대로 영문 구문을 조립한다. 기존 검수용 문제만 리드를 보존하며 필요한 생성 설정을 마이그레이션한다. 새 검수 시드는 같은 프로필을 넣는다.
- Leesfield 어댑터는 `LEESFIELD_MODEL`을 새 생성 프로필의 기본값으로 사용하고, 실제 요청에서는 해당 문제의 저장 모델 키를 우선한다. `GET /api/external/models?type=image&q=...`에서 단일 결과의 내부 ID를 얻는다. 스키마 조회로 `prompt`, 정수 `seed`, `randomize_seed=false`, `enhance=Off`, 크기, 스텝과 버전 필드를 검증한다. 운영 기본은 `LEESFIELD_BASE_URL=https://leesfield.leey00nsu.com`, 결과 호스트는 `LEESFIELD_ASSET_HOST=assets.leey00nsu.com`이다.
- 정규화된 슬롯·후보 ID 쌍을 SHA-256으로 해시한다. PostgreSQL에서 `image_cache`의 `(puzzle_id, combo_key)`를 유일하게 관리한다. 같은 조합의 공급자 작업을 공유하고 성공 URL, 외부 요청 ID와 캐시 사용 횟수를 보존한다. 모든 선택이 맞으면 이미 게시한 목표 URL을 사용한다. 해시가 같더라도 다른 문제의 자산을 재사용하지 않는다.
- `POST /api/cook`은 기존 제출 ID를 먼저 조회한 뒤 현재 문제와 선택을 검증한다. 적중이면 기존 CookResult 계약에 `imageUrl`을 추가해 200으로 반환하고 시도를 기록한다. 미적중이면 세션과 제출 ID, 선택, 생성 행을 연결하고 202 pending을 반환한다. 한 세션에서 진행 중인 제출은 동시에 하나만 잡는다. `GET /api/cook/{submissionId}?puzzleId=...`는 같은 세션에서 진행을 재개하며, 오늘 문제의 progress에는 그 세션의 pending 제출을 포함한다. 이전 버전의 완료 결과에는 `imageUrl`이 없을 수 있다.
- HTTP 상태 확인이 처리 기한과 짧은 DB lease를 사용해 공급자 생성 시작 또는 현재 작업 상태 확인을 한 번 진행한다. 공급자 호출은 트랜잭션 밖에서 실행한다. [Leesfield OpenAPI](https://leesfield.leey00nsu.com/api/openapi)의 `Idempotency-Key` 계약에 따라 생성 세대별 멱등 키, API 키와 정규화된 입력이 같으면 기존 작업으로 수렴한다. 시작 응답 유실 시에는 같은 입력과 같은 멱등 키를 재전송한다. 시험 공급자에서 첫 접수 응답을 버리고, lease 교체 뒤 원래 외부 ID로 복원하는지와 늦은 소유자의 쓰기가 무시되는지 확인한다. `Retry-After`가 있는 공급자 오류와 일시 장애는 다음 처리 시점으로 넘긴다.
- 이미 완료한 멱등 요청의 결과는 자정과 종료 상태 뒤에도 유지한다. 자정 전에 접수한 pending 제출은 원래 문제에서 마무리할 수 있다. 이전 문제의 신규 제출은 기존 동작대로 충돌한다. 생성 완료와 시도 기록을 분리하되 시도 번호·세션 갱신·완료 제출 저장은 게임 세션 행 잠금 아래 한 번만 커밋한다.
- 이미지 타입의 완료 응답 `result.images`에 있는 URL 중 HTTPS, 설정된 정확한 호스트, 사용자 정보와 포트 없는 기본 HTTPS, 쿼리·프래그먼트 없음의 조건을 충족하는 결과만 캐시한다. 경로는 비어 있지 않아야 한다. 같은 URL 검증 함수를 이후 출제의 목표에도 사용할 수 있게 한다. 공급자 실패·취소·기한 초과·조건을 충족하는 URL 없는 완료는 대기 중 제출을 실패 처리해 다음 새 제출이 이전 실패 세대와 구별되게 한다. 실패 후에는 시도 카운터가 유지된다. 유효성 오류의 메시지는 외부 응답이나 API 키를 포함하지 않는다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 환경과 실행 — `.env.example`, `scripts/seed-data.ts`
- 서버와 저장소 — `drizzle/0002_leesfield_image_cache.sql`, `drizzle/meta/0002_snapshot.json`, `drizzle/meta/_journal.json`
- Next.js 진입점 — `src/app/api/cook/[submissionId]/route.ts`, `src/app/api/puzzles/today/route.ts`
- 애플리케이션과 UI — `src/db/schema.ts`, `src/lib/contracts.ts`, `src/lib/cook-input.ts`
- 검증 — `tests/fixtures/viggle-schema.ts`, `tests/integration/fake-leesfield.ts`, `tests/integration/game-api.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 중복 저장과 비용을 줄이며 응답 유실이 나도 같은 제출을 이어갈 수 있다.
- **ADR Refs**:
  - [D001 Leesfield URL을 저장 원본으로 사용](decisions.md#d001-leesfield-url을-저장-원본으로-사용-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: PRD의 이미지 저장 책임을 Leesfield로 조정하고 런타임 문서에 환경변수와 비동기 API를 기록한다. 여전히 단일 Next.js 앱과 PostgreSQL이고 새 내부 흐름을 설명하는 별도 시스템 개요는 없다. 기존 안내 README는 로컬 실행 명령의 정본으로 사용하지 않는다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

공급자·게임 API 계약은 위 런타임 문서에 포함한다.

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 200 캐시 적중과 202 생성 접수, 세션별 재조회·경합·실패, 비용을 발생시키는 공급자 재호출 방지.
- **전제조건**: 격리 PostgreSQL. HTTP 통합에는 요청 본문·개수와 응답 상태를 통제하는 로컬 테스트 공급자를 사용한다.
- **성공 후 보장**: 차감과 기록은 성공한 제출마다 한 번이고, 게임 화면에 제공한 URL만 PostgreSQL에 남는다.
- **중요한 실패 후 보장**: 만료·외부 실패·잘못된 URL이면 시도 횟수와 공개 정답 상태가 바뀌지 않는다.
- **의도적으로 지원하지 않는 사례**: 다른 계정 작업 복구, GPU 제공자의 출력 자체 보존 보장, 이미지 업로드, 공유용 파일 제공.

### 테스트 결정

| 계약 | 결정 | 수준 | 실제 회귀 | 검증 기준 |
| --- | --- | --- | --- | --- |
| AC-01·03·04 | UPDATE | HTTP·PostgreSQL 통합 | pending 손실, 끝난 시도 중복 차감, 두 세션 중복 생성, 날짜와 롤백 회귀 | 두 익명 쿠키에 대해 같은 세션의 재조회, 다른 세션의 pending·완료 조회 거절, 실제 HTTP 상태·DB 행·외부 작업 개수를 확인한다. 첫 채점 쓰기 후 강제 DB 실패를 일으켜 부분 저장이 없음을 보고 재요청과 상태 조회 경합에서 시도 하나와 기존 결과·별점을 확인한다. 정답 조합에서 목표 URL과 외부 호출 0건을 확인한다. |
| AC-02·05 | ADD | 어댑터 단위·HTTP 통합 | 잘못된 모델 ID·시드·프롬프트 순서, data URL·서명 URL 저장, 유실한 접수 재전송에서 중복 생성 | 실제 스키마의 알려진 필드와 Mock 요청 본문, 허용·거절 URL 예시를 비교한다. 성공 DB 행은 공급자 URL과 ID가 정확히 같고 거절 뒤에는 성공 캐시가 없어야 한다. 접수 유실 후 같은 키는 외부 작업 하나를 반환한다. |
| 캐시 속도 | NONE | 일회성 HTTP 측정 | 이미 준비된 URL에도 외부 API 사용 또는 느린 경로 사용 | 로컬 DB, 테스트 공급자, 캐시 예열 후 별도 쿠키 30세션의 POST 지연과 p95 |

### 검증 실행

- **구현 중**: `pnpm test`, `pnpm test:integration`.
- **태스크 완료 전**: 정상, 캐시 적중, 동시 미적중, 타임아웃 후 재시도, 실패 후 미차감과 기존 3회 계약을 검사한다.
- **Feature 완료 전**: `pnpm test`, `pnpm test:integration`, `pnpm build`. 결과 기록에 실측 가능 여부와 공급자 호출 건수를 남긴다.
- **수동 검증**: 모델 ID 확인 후 생성 POST 직전부터 상태 API의 첫 완료 관측까지 걸린 시간을 공급자 지표로 쓴다. 사전 실측은 폴링 2초 간격에서 약 17초다. 구현 완료 후 로컬 앱에서 신규 조합 1회와 동일 조합 적중을 확인하고, 추가 실측이 불가능하면 이유를 기록한다.
- **성능 기준선**: 이전 구현에는 이미지 캐시 경로가 없어 캐시 적중 비교 기준선을 측정할 수 없다. 구현 이후 p95는 캐시 적중 POST만 대상으로 집계하며 목표 판정과 공급자 실측은 별도 기록한다.

## 관련 문서

- [Spec](spec.md)
- [결정 기록](decisions.md)
- [검증 결과](tasks.md)

## 리뷰 반영

Round 1 의견을 반영해 공급자 멱등 계약과 재접수 사례, 세션 간 접근과 채점 롤백 확인, 이미지 URL 검증 규칙, 공급자 시간의 관찰 경계를 명시했다. fresh review 한도 1회에 따라 변경분을 다시 검수하지 않는다.
