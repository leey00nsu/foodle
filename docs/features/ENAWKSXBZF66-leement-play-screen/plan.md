# Implementation Plan: Leement 플레이 화면

## 개요

- **기능 ID**: ENAWKSXBZF66
- **대상 레포**: foodle
- **작성일**: 2026-11-28
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/ENAWKSXBZF66-leement-play-screen/artifacts/plan-review-food-tags.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 14f32da69cdc59615bcf9cf3681a404f901379070408ca0f3da0e86b0c5c6580
- **Plan 검수 Plan Hash**: 9845fd026372005c33c4019159cca94653a1289e942702293c3a3cb6d20dcd94

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

서버 문제와 생성 API를 한글 Leement 화면에 연결한다.

## 기술 스택

Next.js·React, Leement, Motion, TypeScript.

## 아키텍처

- 파트너 라이브러리는 로컬 Leement 프로젝트를 기준으로 한다. Tailwind CSS v4 다음에 `@leement/theme`을 불러오고 실제 Leement registry의 Button, Card, ToggleGroup, Dialog, Skeleton 또는 Spinner를 사용한다. 저장소의 `components.json`에 Leement registry와 기존 소스 별칭을 기록한다.
- 루트 화면은 푸들 브랜드 아래 오늘의 목표와 이전 시도를 왼쪽, 후보 슬롯과 CTA를 오른쪽에 놓는다. 좁은 화면에서는 이미지, 후보, 내 결과·이력 순으로 흐른다. 선택형 UI에는 접근성 이름과 조작 단서를 유지한다.
- 낮은 채도의 세이지, 밝은 종이색, 짙은 잉크색을 Leement 의미 토큰에 입힌다. 이미지가 가장 큰 시각 요소이고, 맞음과 틀림은 각각 아이콘·텍스트·색을 함께 쓴다. 푸들 셰프 에셋은 프로젝트의 `public/foodle-chef.webp`에 투명도를 유지하며 넣고 로딩 상태의 동작은 `prefers-reduced-motion`으로 제한한다.
- 플레이 화면은 기존의 `GET /api/puzzles/today`, `POST /api/cook`, `GET /api/cook/{submissionId}`를 사용한다. 서버가 반환한 남은 횟수, 시도 이력, pending과 종료 상태가 우선한다. 완료된 슬롯은 이후 선택을 고정한다. 별점과 레시피는 서버 종료 응답에서만 렌더링한다.
- 로딩 중 제출을 잠그고, 서버 pending 응답은 일정 간격으로 조회한다. unmount와 문제 변경이 이전 조회를 취소한다. POST 전에 문제별 저장소에 제출 UUID와 선택을 보관한다. 새로고침 시 서버 pending이나 완료 이력을 먼저 대조하고, 네트워크 응답을 잃은 요청은 같은 ID로 조회하거나 같은 내용으로 다시 제출한다. 서버 확정 실패를 받은 뒤에는 새 ID로 요리할 수 있다. 날짜 변경 오류가 오면 오늘 문제를 다시 가져온다.
- 브라우저 저장소의 키는 문제 ID와 KST 날짜를 포함한다. JSON 및 저장소 접근 실패를 게임 동작에서 흡수한다. 알려지지 않은 슬롯이나 후보는 제거하고 성공 날짜는 같은 날짜에 한 번만 인정한다. 유저가 결과 창을 닫으면 명시적인 버튼으로 다시 확인할 수 있다.
- 사용자 추가 요청으로 요리 이미지 생성기를 보완한다. 공유 함수가 문제의 슬롯 순서와 음식 태그 매핑을 받아 공백을 정리하고 태그 요소를 쉼표와 공백으로 연결한다. 태그 누락이나 항목 구분 문자가 있으면 직접 생성하지 않는다. 음식 프롬프트에 저장된 사진 스타일이나 파일럿 문구를 읽어 붙이지 않는다. 정답 이미지 생성 작업도 이 함수에서 입력을 조립할 수 있게 한다.
- 음식 태그 프롬프트 버전을 캐시 해시 입력에 포함한다. 데이터 마이그레이션으로 이전 형식의 미완료 제출을 실패 상태로 보내고, 이미 완료된 시도와 목표 이미지 그리고 과거 URL 행을 보존한다. 같은 선택을 새 제출하면 음식 태그 규칙의 새 캐시로 연결한다. 새 시드의 내부 정답 프롬프트는 정답 선택의 음식 태그 목록을 저장한다.
- 롤아웃 때 기존 앱 프로세스를 멈춘 뒤 마이그레이션하고 새 앱을 시작한다. 마이그레이션은 미완료 세대의 상태와 lease를 무효화하므로 이전 처리자의 늦은 완료는 적용되지 않는다. 이전 제출 UUID는 `IMAGE_GENERATION_FAILED`를 반환하고 시도를 감소시키지 않는다. 사용자에게 새 UUID로 다시 요리할 수 있게 한다. 이전 앱으로 되돌리는 경우에도 이미 실패로 기록한 미완료 제출을 되살리지 않는다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 서버와 저장소 — `drizzle/0003_food_tag_prompt_cutover.sql`, `drizzle/meta/0003_snapshot.json`, `drizzle/meta/_journal.json`
- 환경과 실행 — `package.json`, `scripts/seed-data.ts`
- 정적 자산 — `public/foodle-chef.webp`
- Next.js 진입점 — `src/app/globals.css`, `src/app/page.tsx`
- 애플리케이션과 UI — `src/components/play/foodle-board.tsx`, `src/components/play/use-foodle-game.ts`, `src/components/ui/button.tsx`
- 검증 — `tests/integration/fake-leesfield.ts`, `tests/integration/game-api.test.ts`, `tests/unit/play-state.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 초안 복구가 기존 채점이나 횟수를 변경하지 않는다.
- **ADR Refs**:
  - [D001 서버 진행과 화면 초안 분리](decisions.md#d001-서버-진행과-화면-초안-분리-2026-11-28)
  - [D002 음식 태그 전용 프롬프트와 캐시 버전](decisions.md#d002-음식-태그-전용-프롬프트와-캐시-버전-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 사용자 지정 음식 태그 규칙을 PRD와 런타임 계약에 반영한다. 단일 Next.js 앱 구조는 유지된다. 기존 README는 도구 안내이고 로컬 플레이 진입은 런타임 문서에 기록한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | ADD | docs:designs/design-system.md | 공용 색, 상호작용, 반응형·모션 규칙을 설명한다. |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 빠른 목표 확인, 한글 태그 선택과 고정, 비동기 요리, 비교·이력·결과, 초안과 연속 기록 복원.
- **전제조건**: 로컬 앱과 PostgreSQL, 검수 문제 1개. 빠른 상태·오류·정답 회귀는 가짜 공급자나 브라우저 네트워크 응답으로 재현한다.
- **성공 후 보장**: 5개 선택에서만 제출 가능하고, 결과 공개와 시도 숫자는 서버 계약을 따른다.
- **중요한 실패 후 보장**: 저장소 오류와 일시 네트워크 실패가 게임을 없애거나 중복 차감으로 이어지지 않는다. 이전 문제의 대기 결과가 오늘 상태를 덮지 않는다.
- **의도적으로 지원하지 않는 사례**: 로그인, 여러 기기 간 연속 기록, 공유·저장, 문제 출제.

### 테스트 결정

| 계약 | 결정 | 테스트 수준 | 보호할 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-02·03·05 | ADD | 단위 | 잘못된 선택 복원, 날짜 중복, 재시도 ID와 스테일 결과 | 실제 후보 ID 예시, 연속 KST 날짜 입력, 응답 상태 전이 예시 |
| AC-01~06 | NONE | 브라우저 수동 | 모바일 배치, 상호작용·접근성, 이미지 및 제어 표시 | 390px와 데스크톱에서 5개 선택과 고정을 확인한다. 목표 alt는 정답을 포함하지 않고 모션 줄이기에서 마스코트 애니메이션이 멈춘다. 종료 전에는 레시피가 없으며 성공과 3회 실패 뒤에만 열린다. 불러오기 실패와 재시도, 당일 문제 준비 중, 자정 이후 새 문제 전환을 모의 응답으로 바꿔 검증한다. 접수 뒤 POST 응답 유실과 새로고침에서는 기존 ID의 한 번만 차감된다. 어제의 늦은 pending 응답으로 오늘 문제를 덮지 않는다. |
| 기존 서버 계약 | NONE | 통합 | UI 변경으로 기존 API 차감·캘린더·동시 처리 회귀 | 기존 HTTP와 PostgreSQL 통합 테스트를 변경 없이 최종 소스에서 재실행 |
| AC-07·08 | UPDATE | HTTP·PostgreSQL 통합 | 사진 무드가 공급자 본문에 다시 들어가거나 이전 캐시 URL을 재사용 | 조합을 섞인 순서로 보내도 실제 가짜 Leesfield 본문은 `thin wheat noodles, grilled chicken, julienned carrots, dark soy sauce, shredded cheese`와 정확히 일치한다. 이전 해시의 완료 URL을 삽입한 뒤 새 생성 요청과 별도 캐시 행을 확인한다. |
| AC-07·08 전환 | ADD | PostgreSQL·HTTP 통합 | 기존 완료 이력의 손실, 만료 이전 처리자의 늦은 완료, 누락·구분자 태그 유출 | 이전 형식 시드의 스타일 문구를 넣어도 정확한 음식 태그 본문을 확인한다. 태그 누락이나 쉼표는 공급자 호출 0건과 미차감 실패를 반환한다. 새 시드의 내부 정답 프롬프트를 고정 기대값과 비교한다. 마이그레이션 뒤 이전 제출의 늦은 완료가 무시되고 같은 UUID의 실패와 새 UUID 성공을 확인한다. 완료 이력의 이전 URL과 정답 요청의 목표 URL 및 신규 호출 0건을 확인한다. |

### 검증 실행

- **구현 중**: `pnpm test`와 지정 컴포넌트의 Leement 적용을 확인한다.
- **태스크 완료 전**: `pnpm test:integration`, `pnpm build`. 로컬 브라우저에서 데스크톱과 모바일, 키보드 조작, 결과·생성 상태·새로고침을 점검한다.
- **Feature 완료 전**: 최종 소스에서 `pnpm test`, `pnpm test:integration`, `pnpm build`를 실행한다. 필요한 화면 확인 기록을 Feature artifacts에 보관한다.
- **전체 테스트 필요 여부**: Yes. 서버는 이미 구현돼 있으며 실제 브라우저와 서버 계약이 같이 동작해야 한다.

## 관련 문서

- [Spec](spec.md)
- [결정 기록](decisions.md)
- [검증 결과](tasks.md)

## 리뷰 반영

[플레이 화면 최초 범위의 검수](artifacts/plan-review.json)에서 서버 접수 뒤 새로고침의 제출 ID 복구, 브라우저의 성공·실패·날짜 변경 관찰, 최종 통합 검사를 구체화했다. 이후 사용자가 요청한 음식 태그 범위를 더해 현재 Plan을 다시 검토한다.

[음식 태그 범위의 검수](artifacts/plan-review-food-tags.json)에 따라 이전 처리자의 차단과 재시도, 완료 이력과 목표 이미지 보존, 잘못된 태그의 공개 동작을 명시했다. 이번 변경분에는 검수 한도 1회를 적용한다.
