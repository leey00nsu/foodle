# Implementation Plan: fsd-query-refactor

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261204134538JL9HNH
- **대상 레포**: foodle
- **작성일**: 2026-12-04
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261204134538JL9HNH-fsd-query-refactor/artifacts/plan-review.json
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested · 세션, 달력, 타임아웃, KST와 롤백 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 970d19c940e3444688006e1eacef07e28668ff6c2e51da2ea42a5ea9a8a1e230
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 5a7c13f8dd264d3c365e6ef61f3fba452731a728d9b3bfb796ed6f974c0c801b
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 원격 데이터 | TanStack React Query v5 | 브라우저 읽기·쓰기 요청 상태와 범위가 좁은 캐시 |
| 플레이 UI | Zustand v5 | 여러 화면에서 필요한 상태와 액션을 직접 선택 |
| 서버 | 기존 Next.js App Router, PostgreSQL·Drizzle | 서버 렌더·라우트·영속 계약 보존 |

## 아키텍처

- **FSD** — 기존 `index` 집계를 제거하고 사용처에서 역할을 가진 파일을 가져온다. 현재 서버 코드 양쪽에 쓰이는 순수 공개 계약은 도메인 모델에 둔다. 같은 계층의 관리자 공용 표시·승인 UI를 낮은 공용 레이어로 이동한다. 서버 전용 구현의 클라이언트 import를 제거한다. 관리자 DTO는 그 타입이 실제 응답과 일치하는 지점에서 확인한다.
- **정책** — 3회와 별점은 같은 게임 규칙을 따르고, 레거시 입력 형식 및 데이터는 기존 해석을 유지한다. 출제 조합 수·배치 재시도·시간 기준·월간 정책은 도메인 소유자를 두고 상수가 같은 단위·같은 정책일 때만 공유한다. 적용된 SQL과 스타일 수치는 이 작업의 대상에서 제외한다.
- **Query 기반** — 루트 클라이언트 provider는 브라우저 트리에서만 안정적으로 공유한다. 서버 렌더 요청마다 별도 인스턴스를 쓴다. 설명 가능한 endpoint별 키와 타입, 요청 취소·시간 제한·서버 오류 코드가 있는 공용 JSON 처리를 만든다. 기존 자동 요청 및 수동 재시도 시점을 Query 옵션으로 표현한다. 순위 등록 성공은 대응하는 날짜·문제 키를 갱신한다. 기록 날짜 상세는 모달이 열린 날짜만 읽는다. 관리자 POST는 기존 확인과 피드백을 갖고 Query로 실행하며, 서버 컴포넌트 재렌더는 기존 `router.refresh()`로 실행한다.
- **플레이 상태** — `useFoodleRoutes` 사용처를 Query, 플레이 selector와 온보딩 훅으로 연결한다. store factory를 React 앱 수명에 맞춰 인스턴스화한다. 브라우저 상태는 재료 선택, 현재 제출 식별자·복구 정보, 피드백 표시를 저장한다. 서버 확정 데이터는 Query 캐시에 두고, 순수 play-state 전이가 필요로 하는 스냅샷은 호출 시 조합한다. 브라우저 초안은 기존 키에 저장하고 저장 거절 시 기존 메모리 대체 경로를 유지한다.
- **제출과 이동** — 수명 제한이 있는 플레이 조정 훅이 KST 변경, same-day 응답 대조, 상태 복원, 중복 제출 방지, 완료 기록 쓰기와 현재 경로에 따른 이동을 담당한다. 경로 이동 후에도 이미 시작한 POST는 필요한 응답과 기록 정산을 처리한다. 서버 도착 여부가 불명한 경우 기존 제출 ID로 먼저 GET을 조회하고, 계약이 허용하는 조건에서만 같은 명령을 복원한다. retry, focus, reconnect, paused mutation 재실행으로 POST가 추가되지 않게 설정한다. 라우트 이동은 현재 경로와 완료 ID를 대조한다.
- **세션** — HttpOnly 쿠키는 그대로 둔다. 오늘 응답의 선택적 `X-Foodle-Play-Scope`는 인증·DB 식별값과 분리한 불투명 비교 문자열이다. 오늘 재확인에서 값이 바뀌면 같은 날짜라도 이전 캐시·지연 응답과 복원 후보를 분리한다. 신규 클라이언트의 조리 요청에 이 비교값을 보낼 수 있고, 서버는 쿠키와 일치하지 않으면 기존 SESSION_REQUIRED와 reloadToday로 응답한다. 헤더가 없는 구형 앱·서버 간에는 기존 JSON을 처리한다. 기존 초안의 저장 형식은 유지하고 복구 소유 정보는 필요하면 별도 키에 저장한다. 소유가 입증되지 않는 기존 제출은 GET으로 확인하며 404만으로 조리를 자동 재접수하지 않는다.

- **개별 요청 정책** — 오늘·조리는 기존 20초, 랭킹·날짜 상세는 8초 예산을 유지한다. 상세를 닫거나 날짜를 바꾸면 GET을 취소하고 재개방은 최신 응답을 읽는다. 조리 완료·랭킹 등록 뒤 관련 날짜의 상세만 갱신 대상으로 삼되 이전 모달이 닫혔다면 다음 열기에 읽는다. `retry: false`와 쓰기 요청의 `networkMode: "always"` 등으로 네트워크 오류를 기존 수동 복구 경계에 전달한다.
- **자정 및 롤백** — 루트 조정 훅을 유지해 홈·플레이·기록 왕복 동안 요청 수명을 보존하고, KST 자정 타이머와 focus/pageshow/visibility 재확인을 둔다. 자정 직전 시작한 제출은 이전 퍼즐·제출 ID로 완료를 재확인해 해당 날짜 기록을 한 번 저장한다. 현재 경로와 새 문제에는 해당 응답을 반영하지 않는다. HTTP 202 pending을 돌려주는 구형 서버로 롤백해도 기존 복구 규칙으로 같은 제출을 조회한다.

## 파일 구조

- 앱의 Query 기반, 공통 JSON 전송은 각각 `src/_app`, `src/shared`의 역할 있는 모듈에 둔다.
- 플레이 상태·의도·로컬 저장 동작은 `src/features/play-puzzle`에 둔다. 루트 라우팅과 기록 쓰기의 조립은 앱 레이어에 둔다. 플레이 화면은 공개 기능과 타입을 직접 import한다.
- 랭킹, 날짜별 상세, 관리자 조회·변경 계약은 해당 기능·엔티티의 책임 아래 둔다. 공통 UI와 정책은 가장 낮은 합법적인 소비 범위에 둔다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: Query와 스토어, 공개 FSD 모듈 경계와 호환성에 영향을 준다. [D001](decisions.md#d001-서버-요청과-플레이-상태의-소유-경계-2026-12-04)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 공용 구조에 직접 import 및 원격 상태·플레이 상태의 경계를 반영한다. API 응답 본문·오류, 저장 형식, 사용자 동작과 실행 방법을 유지한다. 기존 세션 일치 확인용 선택적 헤더를 실행 계약에 설명한다.
- **Targets**: docs:prd/architecture-overview.md, docs:agents/constitution.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| engineering-agent-policy | UPDATE | docs:agents/constitution.md | 배럴 없는 모듈 접근과 상태 소유를 지속 규칙에 명시한다. |

## Verification Contract

### 변경 분류

- **유형**: REFACTOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 직접 import, 공통 규칙과 예전 레코드 호환, 오늘 문제와 랭킹·달력의 정상/로딩/오류, 조리와 관리자 작업, 브라우저 초안 복원과 KST 경계.
- **전제조건**: 고정 KST 시각과 퍼즐/제출 ID, 모의 네트워크, 격리 PostgreSQL, 운영과 다른 로컬 환경.
- **성공 후 보장**: 기존 서버 API와 브라우저 저장의 결과를 동일하게 읽고, 로딩·완료 피드백과 순위/관리자 결과가 정상 표시된다.
- **중요한 실패 후 보장**: 시간 초과·오프라인·실패 후 자동 POST 중복이 없으며, 공용 또는 이전 날짜 Query 결과가 새 플레이를 덮어쓰지 않는다. 응답 유실은 제출 ID로 재확인한다.
- **의도적으로 지원하지 않는 사례**: 기존 마이그레이션의 데이터 수정이나 API/쿠키 형식 변경, 성능 벤치마크, 서버 렌더 조회의 별도 브라우저 API화.

### 테스트 결정

| 계약 | 결정 | 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1·2 | UPDATE | 정적 검사·기존 단위·빌드 | 배럴 회귀, 아직 노출된 내부 타입, 정책의 숫자 변화 | 직접 모듈 해석, 기존 플레이·출제 픽스처 |
| FR-3·4 | UPDATE·ADD | 단위 및 격리 HTTP/브라우저 | 취소·실패 처리, GET 404·POST 429 구분, 날짜 역순, POST 중복, 관리자 refresh | 정해진 URL·HTTP 상태와 mock 요청 목록, 현재 화면·DB 결과 |
| FR-5 | ADD | 스토어 단위 및 브라우저 | 스토어 인스턴스 누출, 이전 퍼즐 응답, 선택 손실, 복원 후 중복 명령 | 독립 스토어 인스턴스, 고정 제출 ID, 기존 초안 형식, 렌더된 경로와 기록 |

### 의도적으로 제외하는 테스트

- 라이브 외부 생성기와 운영 트래픽, 프레임워크 고유 캐시 구현, 시각 비교 벤치마크.

### 검증 실행

- **구현 중**: 스코프 내 직접 import 검사·타입 검사·focused Vitest.
- **태스크 완료 전**: `pnpm exec next typegen`와 `pnpm exec tsc --noEmit --incremental false`, 관련 단위 테스트와 공개 응답 확인.
- **Feature 완료 전**: `pnpm test`, `pnpm build`, `docker compose up -d --wait db` 후 `FOODLE_INTEGRATION_ADMIN_URL=postgresql://foodle:foodle@127.0.0.1:55432/postgres pnpm test:integration` (각 테스트별 임시 DB), `git diff --check`.
- **수동/UI 검증**: 준비된 로컬 문제로 홈→플레이→결과, 조리 중 내비게이션 및 새로고침, 달력 날짜 전환, 랭킹 실패/재접수, 관리자 편성 또는 검수 결과를 확인한다. 지연/자정은 제어 가능한 네트워크와 날짜 픽스처로 검증한다.
- **재현**: 외부 호출 없이 준비한 문제 두 개로 제어 시간과 네트워크 지연, 다른 세션의 서버 응답을 주입한다. 랭킹 429·달력 가림→공개, 같은 조리 ID의 POST→202→GET, 오프라인 클릭 뒤 재연결, 응답이 늦은 이전 날짜의 완료 기록, 서버 빌드로 서로 다른 브라우저의 초기 응답을 확인한다. 관리자 편성·검수 각각에 클릭·확인과 요청 결과를 대조한다.
- **전체 테스트 필요 여부**: Yes — 여러 브라우저 진입점과 서버 import에 영향이 있다.

## 관련 문서

- [명세](spec.md)
- [결정 기록](decisions.md)
