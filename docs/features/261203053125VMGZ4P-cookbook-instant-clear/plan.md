# Implementation Plan: 완료한 요리를 도감과 달력에 표시

## 개요

- **기능 ID**: 261203053125VMGZ4P
- **대상 레포**: foodle
- **작성일**: 2026-12-03
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261203053125VMGZ4P-cookbook-instant-clear/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 3d600ca31c11e82985437ec69d2efd321b504587bf7b5dad65644e73fc418bf9
- **Plan 검수 Plan Hash**: 281769ef8f124bcbc39d855e76e3ac7379b4d3e42ed8b6fd3b8b01e997198cab

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 데이터 | Next.js 서버 페이지와 기존 Drizzle 아카이브 | 지난 목록과 오늘 게시 문제의 식별자를 확인 |
| 화면 | React, Tailwind, Leement, Reicon | 기존 도감 카드·달력·별점 표현을 재사용 |
| 개인 기록 | 기존 브라우저 완료 기록 | 이미 저장된 성공 여부, 별점, 제목, 목표 이미지 사용 |

## 아키텍처

1. 도감 서버 스냅샷은 기존 KST 이전 게시 카드와 오늘 실제 게시 문제 ID를 읽는다. 오늘 데이터는 식별자만 직렬화한다. 오늘의 제목, 이미지 및 별점은 현재 ID와 스냅샷 날짜가 모두 일치하는 검증된 브라우저 완료 기록에서 얻는다. 분류는 로컬 기록에 저장된 경우 사용한다.
2. 도감 클라이언트는 오늘 완료 카드를 앞에 합친 뒤 필터와 카드 결과를 계산한다. 지난 공개 요리 개수는 서버의 과거 목록에서 계산한다. 카드에 연결한 기록의 별 0개와 기록 없음은 서로 다른 상태다. 서버 스냅샷 갱신 전 자정 경계에서 기존 카드를 유지하고, 서버 조회 실패 때는 기존 다시 불러오기 UI를 제공한다. 새 스냅샷을 받아 과거 목록으로 들어오면 같은 문제 ID는 한 번만 그린다. 자정 이후 이전 데이터의 오늘 표시는 브라우저 날짜를 기준으로 해제한다. 갱신 응답이 아직 지난 날짜라면 브라우저와 서버 날짜가 맞을 때까지 대기 간격을 두고 다시 읽는다. 같은 날짜의 완료 기록이 있지만 이미 열린 스냅샷에는 현재 ID가 없는 상황은 기록별로 한 번 다시 조회하며, ID가 검증될 때만 카드를 추가한다.
3. 기록의 날짜별 결과 집계에 저장된 별점 정보를 추가한다. 같은 날짜에 현재 저장 형식의 성공이 복수라면 성공 표시와 일관되게 기록된 최고 별점을 사용한다. 구형 완료 날짜는 별점 미확인 성공 상태로 두며 체크를 사용한다. 실패는 기존 X로 보여 준다.
4. 달력 별점은 현재 Reicon 스타일과 날짜 버튼을 사용한다. 날짜 버튼은 결과 줄 공간을 항상 확보한다. 가로 방향으로 별 세 개의 너비를 제한하며 좁은 화면에서 그 줄을 한 칸 안에 유지한다. 화면의 날짜별 별 수는 접근 가능한 날짜 버튼 이름에도 반영한다.
5. 입력 저장 형식과 DB 테이블 구조는 그대로 사용한다. 이전 버전으로 돌아갈 때도 같은 완료 기록과 아카이브 데이터가 호환된다.

## 파일 구조

- `src/server/puzzle-archive/archive-service.ts`, `src/app/cookbook/page.tsx` — 게시 목록과 오늘 ID의 공개 경계
- `src/_pages/cookbook/` — 카드 구성, 0개 별과 완료 기록 없는 카드, 필터
- `src/features/chef-history/model/history.ts`, `src/_pages/records/chef-records.tsx` — 달력 날짜별 별점과 표시
- `tests/integration/puzzle-archive.test.ts` 및 기존 HTTP 통합 테스트와 기록 관련 단위 테스트 — 아카이브 경계와 결과 배치 검사
- `docs/prd/` — 표시와 조합 규칙

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 오늘 게시 여부는 서버의 ID와 날짜로 확인하고 제목·사진·별점은 로컬 완료 기록으로 연결하는 경계를 기술 결정에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 도감의 오늘 문제 노출 조건과 달력의 별점 표시를 기존 제품·아키텍처·운영 설명에 반영한다. 진입 경로, 온보딩 및 실행 설정은 기존 문서의 조건과 일치한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 오늘 완료 카드, 별 0개 카드 및 달력 표시 규칙을 기존 디자인 설명에 반영한다. |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 오늘 성공과 최종 실패의 즉시 표시, 과거 카드와 별점, 자정 전환 및 달력 실제 별점.
- **전제조건**: 공개 날짜를 통제할 일회용 DB와 유효한 브라우저 완료 기록을 사용한다.
- **성공 후 보장**: 현재 게시 ID와 완료 기록이 맞으면 오늘 카드가 한 장이고 날짜가 바뀌면 과거 카드에 같은 별점이 남는다. 달력은 1~3회 성공에 별 3~1개를 제공한다.
- **중요한 실패 후 보장**: 오늘 완료 기록이 없거나 ID·날짜가 다르면 오늘 정답이 직렬화되거나 화면에 표시되지 않는다. 완료된 실패는 획득 별 0개, 미완료는 개인 별점 없음이다.
- **의도적으로 지원하지 않는 사례**: 상세 별점이 저장되지 않은 구형 기록의 시도 횟수 추정, 브라우저 간 기록 동기화.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1, FR-2 게시 날짜 경계 | UPDATE | 통합 | 오늘 정답이 서버 데이터에 들어감, 미게시나 미래 문제 등장 | KST 자정 전후 시각을 넣은 서버 조회와 실제 /cookbook HTTP 응답에서 오늘 ID, 비공개 제목·이미지·태그의 부재, 전날 공개 카드 확인 |
| FR-1, FR-2 카드 결과·ID 또는 날짜 불일치·자정 중복 | ADD | 단위 | 실패의 0개가 누락되거나 기록 없음과 같게 처리, 같은 카드 두 번 표시 | 미리 구성한 완료 기록과 발표 스냅샷의 카드 ID·별점 배열 |
| FR-3 저장 별점과 구형 기록 | UPDATE | 단위 | 성공이 모두 별 하나로 고정, 날짜 중복 또는 구형 성공 처리 오류 | 명확한 1·2·3회 성공과 실패 fixture, 날짜별 예상 별점 |
| FR-1~FR-3 실제 화면 | NONE | UI 수동 | 작은 날짜 칸에서 잘림, 접근성 이름, 실제 이동 및 새로고침 | 날짜 경계와 데이터 조립은 자동 검사한다. 임시 앱에서 모의 생성 실패와 완료를 거쳐 카드 및 날짜 표시를 확인한다. |

### 의도적으로 제외하는 테스트

- 별 SVG path 스냅샷, 순위 제공자와 실제 이미지 생성 호출.

### 검증 실행

- **구현 중**: `pnpm test tests/unit/chef-history.test.ts`, `pnpm test:integration tests/integration/puzzle-archive.test.ts` 및 `pnpm test:integration tests/integration/game-api.test.ts`.
- **태스크 완료 전**: 관련 단위 계약과 UI를 확인한다.
- **Feature 완료 전**: `pnpm test`, `pnpm build`, 일회용 PostgreSQL에서 `pnpm test:integration`을 실행한다.
- **수동/UI 검증**: 임시 앱에서 모의 조리 오류 후에는 오늘 카드가 없고, 완료 후에는 제목·사진·날짜·별점이 있는 오늘 카드가 첫 번째로 나타나며 새로고침에도 유지되는지를 본다. 과거 카드 순서, 분류와 개수도 고정 자료와 비교한다. 달력은 320px 및 데스크톱에서 획득 별 3·2·1개, 구형 성공 체크, 실패 X, 미완료 무표시의 접근성 이름과 요소 크기 및 날짜 상세 모달을 확인한다. 자정 스냅샷 지연과 갱신은 고정 시각 자료로 확인하고, 이전 앱은 같은 일회용 DB와 기록으로 플레이 및 도감 열기를 확인한다.
- **전체 테스트 필요 여부**: Yes — 공개 아카이브 경계와 기존 개인 기록에 영향을 준다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
