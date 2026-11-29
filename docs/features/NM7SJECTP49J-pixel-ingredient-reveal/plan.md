# Implementation Plan: 픽셀 재료와 이름 공개

## 개요

- **기능 ID**: NM7SJECTP49J
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/NM7SJECTP49J-pixel-ingredient-reveal/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: e1f72dbcdd366298da71a3086530ab1c2a1f2ef4afb4d16ef7191ef103baba34
- **Plan 검수 Plan Hash**: 726d0724e65ce4afe52a7e5772469e51e83f62efdfb3133f0471170374d5338b

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

픽셀 아이콘으로 재료를 추리하고 채점 뒤 이름을 공개한다.

## 기술 스택

Leesfield CPU 픽셀 모델, PostgreSQL·Drizzle, 영문 재료 카탈로그, Leement·Reicon.

## 아키텍처

- 실제 메뉴 기반 출제에서 표시 이름과 그림용 영어 명사구, 음식 태그를 분리한다. 정답의 음식 태그 및 배경·그릇·조명은 기존 출제 규칙을 쓴다.
- 새 출제에 픽셀 모델 키를 저장한다. 원본 목표 이미지와 12개 에셋은 출제 작업에서 접수·재개하고 성공 URL만 저장한다. 저장한 요청 본문·멱등 키와 공급자 ID를 재사용한다. 기존 진행 작업과 텍스트 문제는 기존 계약을 사용한다.
- 픽셀 모드의 공개 재료 목록은 불투명 ID, 이미지 URL만 쓴다. 채점에는 픽셀 모드에 한해 해당 제출 이름 스냅샷을 반환하고 서버 이력에 저장한다. 감사·검수 및 종료 레시피는 합의된 공개 시점을 따른다. 오류, pending, 무쿠키 및 다른 쿠키에 새 이름이 없는지 확인한다.
- 재료 선택은 기존 Leement 토글과 체크·X를 재사용하고, 카드 아래에 글자 수만큼 네모 블록을 붙인다. 번호는 접근성 이름으로 제공한다. 맞고 틀린 이름만 공개하고 브라우저 새로고침에서도 복원한다.

- 공용 정오답 배지를 이전 시도의 원형 체크·X로 정의한다. 픽셀 그림 컴포넌트를 비교와 완료·달력 레시피에 재사용한다. 과거 응답과 기존 텍스트 문제를 처리한다. 미리보기에서 랭킹 카드 상태 두 가지를 검증하고 기존 트로피를 재사용한다.

- 날짜별 후보를 서버의 정규 재료 ID에 연결한다. 모델별 PostgreSQL 캐시로 아이콘 생성 본문, 멱등 키, 공급자 ID, 완료 URL을 재사용하고, 활성 작업의 동시 선점을 조정한다. 일일 문제의 후보 ID와 사용 URL은 문제별로 고정한다.

- 최종 레시피의 정오답은 해당 정답 ID의 실제 시도 이력에서 결정한다. 성공과 일부 정답을 맞힌 실패를 확인한다.

- 고정 영문 키의 재료 카탈로그에서 표시명과 그림 프롬프트를 가져온다. 등록된 키에 대해 서버가 선택을 검증하고, 기존 작업과 캐시가 남아 있으면 저장된 URL이나 작업을 이어 쓴다. 새 오늘 문제는 복제 DB에서 생성·검수한 뒤 미리보기로 연결한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 환경과 실행 — `.env.example`
- 서버와 저장소 — `drizzle/0012_pixel_ingredient_authoring.sql`, `drizzle/0013_ingredient_icon_cache.sql`, `drizzle/0014_ingredient_catalog.sql`
- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/attempt-history.tsx`, `src/_pages/play/ui/daily-leaderboard.tsx`
- 검증 — `tests/fixtures/authored-puzzle.ts`, `tests/integration/fake-leesfield.ts`, `tests/integration/game-api.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 추리 난이도를 높이면서 이름을 공개한 세션의 진행과 새로고침을 지원한다.
- **ADR Refs**:
  - [D001 채점 이후 해당 세션에만 재료명 공개](decisions.md#d001-채점-이후-해당-세션에만-재료명-공개-2026-11-29)
  - [D002 재료와 모델 단위로 픽셀 아이콘 재사용](decisions.md#d002-재료와-모델-단위로-픽셀-아이콘-재사용-2026-11-29)
  - [D003 영문 키와 한글 대표명](decisions.md#d003-영문-키와-한글-대표명-2026-11-29)
  - [D004 종료 레시피를 실제 이력으로 표시](decisions.md#d004-종료-레시피를-실제-이력으로-표시-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 출제, 공개 응답과 플레이에서 그림·이름 공개 규칙이 바뀐다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 픽셀 재료의 선택 및 공개 상태를 기록한다. |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01~03 | ADD | PostgreSQL 통합과 Leesfield fixture | 픽셀 요청의 12종과 이름·음식 태그 분리, 작업 재시도, 게시 불변, 무권한 응답 이름 비공개, 완료된 제출 3개만 공개를 검증한다. 기존 문제 계약도 회귀 검증한다. |
| AC-03~04 | NONE | 모바일·데스크톱 Chromium 및 앱 | 12개 픽셀 타일, 3개 선택, 전송 중·채점 시점, 고정/소거, 새로고침, 기록, 키보드 및 읽기 이름과 좁은 화면을 확인한다. 113개 이상의 전체 단위, 통합, 빌드를 실행한다. |
| AC-03~05 | ADD | PostgreSQL API 및 Chromium | 공개 재료에는 글자 수만 있고 12개 카드에 번호가 보이지 않는지 확인한다. 그림과 배지는 선택·회차·완료·달력에서 확인한다. 랭킹 등록 전후에도 트로피를 표시하고 과거 텍스트 레시피를 지원한다. |
| AC-06 | ADD | PostgreSQL·Leesfield 통합 | 서로 다른 날짜·메뉴와 표현의 동일 재료는 공급자 접수 1건과 동일 URL을 쓰고, 다른 재료와 기존 날짜의 기록은 분리되는지 확인한다. 복구, 동시 실행과 모델 격리를 검증한다. |
| AC-07 | NONE | Chromium | 일부만 맞힌 3회 실패의 정답 레시피가 체크와 X를 표시하고, 성공은 전부 체크인지 확인한다. 종료된 픽셀 문제에서만 후보 9개의 이름을 응답에 추가하는지 권한과 복원도 확인한다. |
| AC-08 | ADD | 출제 단위·PostgreSQL 통합 및 실제 미리보기 | 등록 키로 이름·프롬프트를 확정하고 기존 캐시에서 같은 URL을 찾는지 검증한다. 실제 목표 사진과 후보 12개를 생성해 3024에서 확인한다. |
| AC-01~04 | NONE | 로컬 시연 | 순두부찌개의 실제 공급자 아이콘으로 방향을 검토하고 운영 데이터는 건드리지 않는다. |

- 처음·대기·실패·다른 익명 세션에서는 재료 이름을 숨긴다. 현재 세션의 저장된 성공 채점만 제출 후보명을 공개하고 게임 종료 때 정답만 더 공개한다. URL과 접근성 이름에는 미공개 재료명이 나오지 않는지 확인한다.
- 12개 작업은 각각 실제 접수 전에 저장한 본문과 멱등 키를 사용한다. 외부 접수 직후 응답 유실과 중간 재시작, 12장 미만 게시 거절을 검증한다. 네 열과 픽셀 보존, 깨진 이미지와 동작 줄이기를 검증한다.
- 이전 앱 롤백 시 픽셀 문제가 공개되기 전에 되돌리거나 공개 시점에 맞춰 교체한다. 저장된 레시피와 태그 ID는 보존한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
