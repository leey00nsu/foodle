# Implementation Plan: 오늘의 문제와 서버 채점

## 개요

- **기능 ID**: A39K5T6AVX3G
- **대상 레포**: foodle
- **작성일**: 2026-11-28
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/A39K5T6AVX3G-daily-puzzle-and-scoring/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: c5b4bbe8784bc3692c354ac9c9da17f7b50f9b6dc9f971b40162db333bc3f67e
- **Plan 검수 Plan Hash**: 5743fd2e6264e4b31c787976f38e4186d3b9330659cef1d89ba6c7ad3811d20b

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

첫 일일 문제의 조회부터 세 번의 채점까지 검증한다.

## 기술 스택

Next.js App Router, PostgreSQL, Drizzle, Docker Compose.

## 아키텍처

- 단일 TypeScript Next.js App Router 앱을 pnpm으로 구성한다. PostgreSQL과 Drizzle ORM을 사용하며 커밋한 마이그레이션을 적용한다. Compose의 PostgreSQL은 프로젝트 전용 볼륨과 `127.0.0.1:55432` 호스트 바인딩을 쓴다.
- `daily_puzzles`는 KST 날짜 유일성과 게시 상태, 목표 이미지, 내부 레시피·프롬프트·시드 값을 가진다. `game_sessions`는 문제별 익명 플레이 상태이며 브라우저 토큰의 해시와 문제 ID 조합이 유일하다. `cook_attempts`는 시도 번호와 제출 식별자를 세션별로 유일하게 보관하며, 정렬한 선택과 각 제출 시점의 결과를 저장한다.
- 서버가 생성한 무작위 익명 토큰을 HttpOnly, SameSite=Lax 쿠키에 보관한다. 운영에서는 Secure를 사용한다. 문제 조회 경로가 쿠키를 초기화하고 쿠키 없는 제출은 새로고침이 가능한 오류를 돌려준다. 사용자별 결과가 있는 응답은 공유 캐시를 차단한다.
- `GET /api/puzzles/today`에서 고정 KST 날짜 함수로 오늘 문제를 선택한다. 공개 모델에는 목표 이미지, 한글 슬롯·후보와 자기 진행 상태를 명시적으로 옮기며, 종료한 세션에만 전체 한글 레시피를 포함한다. 문제 부재는 `unavailable` 상태로 반환한다.
- `POST /api/cook`은 문제 ID, UUID 제출 ID, 슬롯·후보 ID 선택 배열을 받는다. 한 DB 트랜잭션에서 같은 문제·세션·제출 ID의 기존 기록을 오늘 날짜 확인보다 먼저 찾는다. 같은 선택의 재시도는 KST 자정 이후에도 첫 결과를 반환한다. 같은 제출 ID에 다른 선택을 보내거나, 자정 이후 이전 문제에 새 제출 ID를 보내면 충돌한다. 당일 유효 요청의 세션 행을 생성하거나 잠근 후 기존 제출과 종료 상태를 다시 확인한다. 채점, 결과 기록, 종료 변경을 함께 커밋하며 세션 잠금과 고유 제약이 마지막 시도 경합을 막는다.
- 로컬 검수 데이터는 고정한 입력 날짜 또는 오늘 KST로 실행하는 반복 가능한 명령을 통해 넣는다. 기존 날짜의 행을 유지한다. 단일 개발 fixture는 이후 문제 자동 생성을 검증할 때 운영 데이터와 구별한다.
- 비밀이 없는 `.env.example`에 로컬 DB 접속값과 요청받은 이미지·텍스트 모델 설정을 문서화한다. 첫 Feature는 DB 설정만 사용한다. 프로젝트의 승인 정책은 사용자의 자동진행 요청을 반영한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 환경과 실행 — `.env.example`, `compose.yaml`, `package.json`
- 서버와 저장소 — `drizzle/0000_cooing_master_mold.sql`, `drizzle/0001_neutral_fixture_image_url.sql`, `drizzle/meta/0000_snapshot.json`
- 정적 자산 — `public/fixture-target.svg`
- Next.js 진입점 — `src/app/api/cook/route.ts`, `src/app/api/puzzles/today/route.ts`, `src/app/globals.css`
- 애플리케이션과 UI — `src/db/client.ts`, `src/db/schema.ts`, `src/lib/contracts.ts`
- 검증 — `tests/integration/game-api.test.ts`, `tests/unit/game-contract.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 동일 제출의 재시도와 마지막 자리의 경합에도 인정 횟수를 유지할 수 있다.
- **ADR Refs**:
  - [D001 서버가 시도와 채점을 확정](decisions.md#d001-서버가-시도와-채점을-확정-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: ADD
- **Reason**: PRD에 기본 Leesfield 모델과 서버 환경변수 계약을 반영한다. 새 로컬 DB 실행·마이그레이션·API 시연 절차는 런타임 문서에 기록한다. 시스템 구조는 현재 단일 앱과 DB뿐이며 상세 구현 설계는 이 Plan에 둔다. 기존 온보딩 README는 문서 구조 안내이고, 새 런타임 문서가 로컬 실행 절차를 제공한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| engineering-agent-policy | UPDATE | docs:.lee-spec-kit.json | 사용자가 요청한 자동 진행 승인 정책과 실행 검사를 반영한다. |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: KST 조회와 문제 부재, 유효한 익명 플레이의 3회 제한, 정답 전후 메시지, 경합과 재시도.
- **전제조건**: 건강 상태가 확인된 로컬 PostgreSQL, 적용한 마이그레이션, 독립된 검수 날짜 또는 격리된 테스트 DB.
- **성공 후 보장**: 같은 세션에서 다시 조회해도 상태가 유지되고 각 유효 제출은 정확히 한 번 기록된다.
- **중요한 실패 후 보장**: 유효성 오류와 제출 ID 충돌은 시도를 차감하지 않는다. 마지막 제출 경합에서 하나의 신규 행만 저장된다. 잠정 상태가 실패하면 트랜잭션이 제출과 종료 변경을 함께 롤백한다.
- **의도적으로 지원하지 않는 사례**: 로그인, 외부 생성 호출, 이미지 변환, 운영 배포.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-01~05 | ADD | 단위·HTTP 통합 | 자정 날짜 오계산, 공개 정답 유출, 잘못된 선택, 별점 경계 | 15:00 UTC 경계와 3·2·1·0 결과. 두 쿠키의 동일 공개 문제, 슬롯당 후보 5개, 문제 부재, 진행 중 비공개 필드 누락, 종료 시 정답 공개, 오류 전후 DB 행 수와 잔여 횟수를 확인한다. |
| AC-06~07, FR-3 | ADD | HTTP·PostgreSQL 통합 | 같은 제출 이중 저장, 자정 이후 재시도 거부, 마지막 시도 동시 통과, 세션 간 유출, 부분 커밋 | KST 시각을 주입한 경로 함수에서 자정 재시도의 원래 HTTP 결과와 새 ID의 충돌을 비교한다. 격리 DB의 트리거로 종료 상태 쓰기를 실패시키고 별도 연결에서 기존 제출·진행 상태가 유지되는지 확인한다. 실제 프로세스 재시작 전후 같은 쿠키의 응답도 대조한다. |
| FR-4 | NONE | 수동 | 같은 날짜의 기존 검수 문제 덮어쓰기 | 검수 데이터 재실행 전후 문제 개수, 문제 ID, 정답 태그를 비교한다. |

### 검증 실행

- **구현 중**: `pnpm test` 및 Compose 상태와 `pnpm db:migrate`, `pnpm db:seed` 확인.
- **태스크 완료 전**: 검수 DB를 대상으로 `pnpm test:integration`을 실행하고 시드 재실행과 API 결과를 확인한다.
- **Feature 완료 전**: 최종 소스에서 `pnpm test:integration`을 실제 격리 DB로 다시 실행한다. 설정된 자동 확인인 `pnpm test`, `pnpm build`도 실행한다. 빌드가 타입 검사를 포함한다.
- **수동/UI 검증**: 실행 중인 앱의 오늘 문제와 제출 API를 HTTP로 확인한다. 초기 루트 화면은 로컬 앱 상태 확인에 사용한다.
- **전체 테스트 필요 여부**: Yes. 새 프로젝트의 단위·통합 테스트가 오늘의 문제와 채점 경계 전체를 검사한다.

## 관련 문서

- [Spec](spec.md)
- [결정 기록](decisions.md)
- [검증 결과](tasks.md)

## 리뷰 반영

Round 1의 지적에 따라 자정 이후 재전송 우선순서, 공개 HTTP 관찰 기준, DB 부분 쓰기 롤백, 프로세스 재시작, 시드 보존 검증, 문서 영향 근거를 구체화했다. 반영 후 Plan은 fresh review 한도 1회에 따라 별도 재검수를 받지 않는다. 각 통합 검증은 실제 구현 결과에서 확인한다.
