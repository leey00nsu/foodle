# Implementation Plan: 리팩토링 · kebab-case와 FSD 패턴 적용

## 개요

- **기능 ID**: MVN7G65NUPF8
- **대상 레포**: foodle
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/MVN7G65NUPF8-refactor-kebab-case-and-fsd/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: f9de1f59606331e3fa9e70302e68bad6ac8038068dd3eae5abe62044203211a0
- **Plan 검수 Plan Hash**: 365fff4fdeeea4531f8cd2d6ee84ff3620835ccf9386d58f97f43e42c9873dd0

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

경계를 찾기 쉽도록 FSD 구조와 kebab-case를 적용한다.

## 기술 스택

Next.js App Router, TypeScript 별칭, Feature-Sliced Design.

## 아키텍처

| 경로 | 책임 |
| --- | --- |
| `src/app` | Next.js가 읽는 진입점. 기존 페이지·API URL과 라우트 설정을 보존한다. 제출 동적 매개변수 이름을 `submission-id`로 옮긴다. |
| `src/_app/styles` | 앱 전체 테마와 스타일. 기존 CSS 순서를 유지하고 Tailwind 소스 경로를 조정해 계속 `src`를 스캔한다. |
| `src/_pages/play` | 플레이 화면 조립, Leement 대화상자와 음식 비교 화면. |
| `src/features/play-puzzle` | 선택, 시도 복원, 저장, 요청 상태. |
| `src/features/share-result` | 이모지 결과, 클립보드, 브라우저 PNG 생성과 버튼. |
| `src/entities/puzzle` | 공개 퍼즐·채점 데이터 계약과 공유 이미지 역할. |
| `src/shared` | Leement 공용 UI와 애니메이션, 클래스 유틸리티, KST 날짜 계산. |
| `src/server` | PostgreSQL, 세션, Leesfield·OpenAI 어댑터, 플레이·출제·공유 라우트의 서버 업무. 음식 프롬프트와 출제·채점 규칙은 서버 전용 업무 또는 공용 퍼즐 코드 아래에 둔다. |

- 브라우저의 페이지는 두 기능과 엔터티, 공용 UI를 사용한다. 브라우저 기능은 엔터티와 공용 코드만 외부에서 가져온다. 공용 UI 내부 참조와 슬라이스 내부 참조는 상대 경로를 사용한다. 슬라이스 외부에는 필요한 값·타입을 public API에서 이름으로 export한다.
- 브라우저에서 서버로 이어지는 import가 생기지 않도록 서버 경로를 별도로 둔다. 브라우저가 사용하는 엔터티 public API는 공개 타입과 브라우저에 필요한 순수 값으로 좁힌다. API 핸들러로 이어지는 서버 public API는 Next.js 라우트와 로컬 명령에서 사용한다. 실제 배치에 필요한 슬라이스만 만든다.
- `components.json`의 Leement 별칭과 CSS 경로, `drizzle.config.ts`의 스키마 경로, 관리 스크립트와 테스트 import를 옮긴 파일에 맞춘다. 공개 API URL, HTTP 본문·상태·헤더, Postgres 스키마와 적용된 마이그레이션 파일, `pnpm puzzle:daily`와 환경변수 계약을 유지한다.
- `src`, `tests`, `scripts`, `public`의 관리 경로를 검사한다. `_app`·`_pages`는 App Router 충돌을 피하는 레이어 별칭이고 `[submission-id]`의 대괄호는 동적 라우트 문법이다. `*.test.ts`의 타입·역할 확장자를 허용한다. `node_modules`, 숨은 도구 경로, 적용된 마이그레이션과 도구 예약 파일은 경로 명명 검사에서 제외한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 환경과 실행 — `scripts/daily-puzzle.ts`, `scripts/migrate.ts`, `scripts/seed-data.ts`
- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/index.ts`, `src/_pages/play/ui/attempt-history.tsx`
- Next.js 진입점 — `src/app/api/cook/[submission-id]/route.ts`, `src/app/api/cook/route.ts`, `src/app/api/internal/daily-puzzle/route.ts`
- 서버와 저장소 — `src/server/authoring/authoring-http.ts`, `src/server/authoring/authoring-service.ts`, `src/server/authoring/index.ts`
- 검증 — `tests/integration/game-api.test.ts`, `tests/integration/puzzle-authoring.test.ts`, `tests/unit/game-contract.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 프레임워크 규약을 지키며 슬라이스의 의존 방향을 알 수 있다.
- **ADR Refs**:
  - [D001 Next 라우트와 FSD·서버 경계 분리](decisions.md#d001-next-라우트와-fsd서버-경계-분리-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: 런타임 계약 문서에 소스 진입점과 의존성 규칙을 추가한다. 기존 실행 명령, 디자인 UI 계약과 제품 요구가 동일하다.
- **Targets**: docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

## Verification Contract

- **유형**: REFACTOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01 | NONE | 작업 트리 검사 | 프로젝트 경로, 동적 라우트 및 예외를 계획 규칙과 대조한다. |
| AC-02·03 | NONE | 코드 및 빌드 정적 검사 | 슬라이스 간 private 경로와 같은 레이어 간 의존, 클라이언트↔서버 진입점 혼합을 검사한다. 브라우저 정적 번들에서 서버 환경변수 이름과 Postgres 드라이버가 없는지 점검한다. |
| AC-04 | UPDATE | 단위·HTTP 통합 | 이동한 경로로 기존 59개 단위와 42개 통합 테스트를 실행한다. 다중 연결 경합과 세션 접근 제어, API 복원·공유·출제 테스트로 현재 동작을 확인한다. |
| AC-02·04 | NONE | 프로덕션 빌드 및 로컬 확인 | App Router 목록의 공개 URL 형태를 이전 빌드와 대조한다. 이동한 Leement UI에서 쓰는 유틸리티가 빌드 CSS에 있는지 확인한다. 브라우저의 완료 게임에서 복사 문구와 비교 PNG를 확인한다. |
| AC-04 | NONE | CLI 및 Drizzle 로컬 확인 | 일회용 PostgreSQL에 검수용 문제를 넣어 `pnpm puzzle:daily hints <fixture-date>`를 호출한다. 커밋된 스냅샷을 임시 작업 경로에 복사한 후 `drizzle-kit generate`가 변경 없음으로 끝나고, 이전 `drizzle-kit export`의 SQL과 일치하는지 확인한다. |

변경 범위의 단위·통합 테스트를 먼저 실행하고 `pnpm test`, `pnpm test:integration`, `pnpm build`로 마무리한다. 동작 검증은 일회용 PostgreSQL과 모의 공급자를 사용한다. UI 확인에 모의 데이터를 쓰는 경우 실제 브라우저에서 확인한 경계와 모의 부분을 기록한다.

1회차 검수에 따라 Tailwind 탐색 경로, 브라우저 공유와 서버 규칙 경계, 마이그레이션·CLI 검증을 구체화했다.

## 관련 문서

- [Spec](spec.md)
- [코드 구조 비교](artifacts/change-report.html)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
