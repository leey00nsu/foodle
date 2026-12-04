# Implementation Plan: api-request-hardening

## 개요

- **기능 ID**: 261204065906E4CQRM
- **대상 레포**: foodle
- **작성일**: 2026-12-04
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261204065906E4CQRM-api-request-hardening/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested — 경유 신뢰, 동시성, 롤백과 오류 검증을 보완했다.
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 9e69d03fb772852bbe7370bd6ef8d2e0447ab08a2b340d663b028d66d6d25450
- **Plan 검수 Plan Hash**: 99a454e96cc4c4464137a1dd5d28f1cfc8a680a613e9de5bfd00bb4866a87dc8

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 입력 검증 | Zod의 보안 수정 버전 고정 | 현재 App Router와 OpenAI 스키마 계약을 검증하며 의존성 권고를 제거한다. |
| IP 신뢰 | Cloudflare Request Header Transform Rule과 Foodle 원본의 경유 인증 | IP 헤더만 보낸 직접 요청과 승인된 Cloudflare 경유 요청을 구별한다. |
| 카운터 | PostgreSQL·Drizzle, 서버의 HMAC-SHA256 | 웹 인스턴스마다 같은 한도를 적용하고 원본 IP 저장을 피한다. |

## 아키텍처

- **패치** — `package.json`과 `pnpm-lock.yaml`의 직접 의존성을 검토된 버전으로 함께 갱신한다. 게임·어드민 검증, 구조화 OpenAI 요청·응답을 기존 테스트에서 대조한다.
- **Cloudflare 경유 인증** — Cloudflare가 Foodle의 정확한 호스트와 두 POST 경로에 새 경유 인증 헤더를 설정하고 클라이언트가 보낸 동명의 값을 덮어쓴다. 원본의 Next.js 서버는 웹 전용 `FOODLE_TRUSTED_EDGE_SECRET`과 헤더를 상수 시간 비교한다. 비교 후에만 유효한 `CF-Connecting-IP` 단일 값을 사용한다. Cloudflare에서 HTTP는 HTTPS로 리다이렉트한다. 비밀 헤더가 전달되는 원본 연결은 인증서를 검증하는 TLS를 사용한다. 보호 경로에서 사용자 입력으로 IP를 변경하는 Worker 서브리퀘스트 경로가 생기지 않게 하고, Cloudflare Pseudo IPv4 헤더 덮어쓰기는 끈다. 양쪽 비밀은 배포 설정에 저장하며 앱 응답·로그에 넣지 않는다. `X-Forwarded-For`와 `X-Real-IP`는 클라이언트 식별로 읽지 않는다. Pseudo IPv4 덮어쓰기를 점검하고 IPv4-mapped IPv6를 IPv4와 같은 키로 정규화한다. IPv6의 동등한 표현을 같은 주소로 처리한다. [Cloudflare 요청 헤더 설정](https://developers.cloudflare.com/rules/transform/request-header-modification/)
- **로컬** — 경유 인증 설정을 두지 않은 개발 모드는 고정 루프백을 사용하고 클라이언트 전달 헤더를 무시한다. 테스트는 긴 테스트 키와 의도적인 경유 헤더를 주입해 신뢰 및 IP 분리를 재현한다. 운영에서 키 설정이 없으면 보호된 제출은 `503`으로 닫히고, 설정된 환경에서 경유 인증 또는 IP가 유효하지 않으면 `403`이다.
- **공유 카운터** — `FOODLE_RATE_LIMIT_SECRET`으로 정규화한 주소와 엔드포인트 용도를 HMAC한다. 용도와 식별 키를 복합 기본 키로 쓰고 PostgreSQL의 행 잠금을 획득한 뒤 확인한 시각을 기준으로 고정 구간의 횟수·만료와 Retry-After를 원자적으로 결정한다. 거절 응답은 기존 만료를 연장하지 않는다. 순수 제한 로직에 사용자 IP나 요청 헤더 전체를 로그로 남기지 않는다. 만료 시 재사용하며, 기존 워커에서 시간 단위 정리 작업으로 만료 행을 삭제한다. 현재 공용 로그인 행과 테이블은 이전 버전과의 전환을 위해 보존하고 신규 경로에서 사용을 중단한다.
- **라우트** — 어드민 POST는 기존 Origin 검사를 먼저 하고 로그인 본문을 확인하기 전에 카운터를 사용한다. 랭킹의 POST만 검증·DB 접수 전에 카운터를 사용한다. 랭킹의 429 오류를 결과 화면에서 재시도 안내로 보여 주고, 로그인 폼의 기존 제한 안내와 서버 `Retry-After`를 재사용한다.
- **배포 전환** — 추가 마이그레이션과 런타임 전용 키 두 개를 준비한다. Foodle 도메인에만 적용되는 Cloudflare 헤더 규칙을 원본의 새 제한 경로를 켜기 전에 확인한다. 원본 직접 요청, 헤더 누락·위조, 정상 경유의 동작은 격리된 프록시 픽스처에서 회귀 검증한다. 배포 승인이 있으면 운영에서 정상 Cloudflare 경로와 직접 또는 별도 ingress의 거절을 두 POST 모두 확인한다. 전환이 끝나면 이전 웹 인스턴스를 정상 종료한다.

## 파일 구조

- `package.json`, `pnpm-lock.yaml` — 보안 수정 버전.
- `src/server/`의 공통 요청 제한, `src/server/admin/`, `src/server/leaderboard/` — 경유 인증·IP·카운터와 각 요청 진입점.
- `src/server/db/schema.ts`, `drizzle/`, `scripts/daily-puzzle-worker.ts` — 카운터 테이블, 인덱스, 정리 호출.
- `.env.example`, `compose.prod.yaml`, 기존 랭킹 등록 화면 — 웹 런타임 키와 한도 오류 표시.
- `tests/unit/`, `tests/integration/` — 헤더 검증, 동시 카운터, 시간 경계, 관리자·랭킹 연결.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 클라이언트 IP의 신뢰 경계와 PostgreSQL 원자적 제한, 식별자 저장 및 만료 정리는 중요 보안·운영 결정이다. 근거는 [D001](decisions.md#d001-ip별-공유-제한과-원본-신뢰-경계-2026-12-04)에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 어드민 로그인과 랭킹 접수의 외부 응답, DB의 카운터 수명, 프로덕션 경유 인증 설정을 문서화한다. 공개 게임 진입 경로는 현재 요구사항을 사용한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| security-privacy | UPDATE | docs:prd/runtime-contract.md | 원본 IP 미저장, HMAC 키, 정리 주기와 프로덕션 Cloudflare 경유 인증을 문서화한다. |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: Zod 패치 적용, 두 POST의 경유 인증 및 IP별 한도, 공유 DB의 원자성, 헤더·IP·비밀 미노출, 관리자 세션과 랭킹 중복 방지 호환.
- **전제조건**: 격리 PostgreSQL, 통제한 테스트 키·IP·시간, 기존 공개 순위·관리자 테스트 픽스처, Cloudflare 원본 경유를 재현한 로컬 구간.
- **성공 후 보장**: 로그인 한도 초과 시 해당 IP에 재시도 시간 안내, 랭킹 한도 초과 시 기록 수 불변, 다른 IP와 조회는 정상. 카운터에는 원본 IP 대신 용도별 HMAC을 기록하고, 만료 후 정리한다.
- **중요한 실패 후 보장**: 위조·누락된 경유 토큰 또는 헤더는 로그인 세션·랭킹을 생성하지 않는다. 키/저장소 문제도 제한을 우회해 저장 작업을 열지 않는다.
- **의도적으로 지원하지 않는 사례**: 공개 본문 크기 상한 추가, 클라이언트 전달 헤더의 임의 신뢰, IP별 일일 접수 제한, 운영 대상 부하 테스트.

### 테스트 결정

| 계약 | 결정 | 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1 의존성 | UPDATE | 전체 테스트·감사·빌드 | 알려진 권고 잔존, 입력·구조화 응답 호환 이상 | lockfile과 `pnpm audit --prod`, 기존 예상 응답 |
| FR-2·4 인증과 로그인 | UPDATE·ADD | 단위·HTTP 통합 | 한 IP의 실패가 다른 IP를 잠금, 위조 또는 누락 헤더 허용, 쿼터 초과·동시성 | 허용 준비 상태의 테스트 키, IP A·B와 10개 허용·11번째 거절 응답 |
| FR-3·4 랭킹 | UPDATE·ADD | PostgreSQL 통합 | 같은 IP의 정상 사용자 등록 실패, 중복 등록 재발, 한도 초과 기록 생성 | DB 랭킹 건수·첫 닉네임, HTTP 상태, 헤더, 정상 조회 경로 |
| 카운터와 정리 | ADD | PostgreSQL 통합·워커 단위 | 복수 연결 경합, 만료 타이밍, 정리가 유효 행을 삭제, 원본 식별 노출 | 두 풀의 합산 허용 개수, 만료 전후 DB 행·시각, 같은 용도와 다른 용도의 키 |
| UI | UPDATE | 로컬 확인 | 로그인 제한 문구 퇴행, 랭킹 429 시 완료 상태로 표시 | 제한 응답을 받은 화면의 피드백 및 기존 상태 |

### 실패·전환 검증

- 동일 키로 두 DB 연결을 경합시켜 기존 구간의 만료와 새 구간의 승인을 확인한다. 11번째 거절 후 만료가 그대로이고 Retry-After가 만료 기준인지 대조한다.
- 이전 데이터를 보존한 격리 DB에 추가 마이그레이션을 적용한다. 이전 로그인 카운터와 기존 어드민 세션, 플레이·랭킹 데이터를 이전 코드가 사용하는 쿼리 또는 이전 앱으로 재확인해 롤백의 스키마 호환성을 점검한다.
- 두 POST에서 잘못된 경유 인증·IP의 403, 비밀 설정·DB 장애의 503과 업무 행의 불변을 확인한다. 같은 IP의 성공 세션 두 개를 첫 접수하고, 부적격과 재요청이 할당량에 포함되는지 확인한다.
- 출제 진행 여부와 관계없이 일정에 맞춰 정리를 시도한다. 이전 메모리 시각을 잃은 재시작에서는 첫 주기에 정리한다. 잠금 갱신과 만료 정리가 겹칠 때 갱신된 구간의 행이 보존되는지 확인한다.

### 의도적으로 제외하는 테스트

- 운영 접수 플러드와 공개 API 본문 상한 검증. 운영에서는 상태 확인 및 신뢰 경로 변경의 단일 요청만 사용한다.
- Cloudflare 실제 규칙·원본 설정을 대역 통합 테스트 결과로 대체 보고하지 않는다. 배포 승인 뒤 운영 구성을 별도 확인한다.

### 검증 실행

- **구현 중**: 관련 의존성 버전의 릴리즈 확인, 단위 테스트와 타입 검사.
- **태스크 완료 전**: 해당 경로 PostgreSQL·HTTP 테스트, 거절 응답 및 각 제한 경계 확인.
- **Feature 완료 전**: `pnpm audit --prod`, `pnpm test`, `pnpm build`, 격리 PostgreSQL의 `pnpm test:integration`.
- **수동/UI 검증**: 로컬에서 정상 관리자 로그인, 한도 안내, 정상 게임 및 같은 IP의 두 성공 세션의 별도 랭킹 접수 확인. 브라우저 폭주를 운영에서 재현할 필요 없이 HTTP 통합 테스트로 한도 경계를 검증한다.
- **전체 테스트 필요 여부**: Yes — 공통 입력 검증과 인증·등록 경로에 영향이 있다.

## 관련 문서

- [명세](spec.md)
- [결정 기록](decisions.md)
