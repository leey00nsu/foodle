# Implementation Plan: 푸들 주방 플레이 화면과 시각 단서 출제

## 개요

- **기능 ID**: K8J28JR4XPVQ
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/K8J28JR4XPVQ-wordle-style-play-and-authoring/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 5877109744669ff01616cd4c4a12490154f53d449436bcd81acf9694822038d5
- **Plan 검수 Plan Hash**: 72078340d661823b6034c28dea55875e2c7c599c0d0375d67f43c28b9b160bed

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

워들형 추리를 사용자가 정한 주방 화면과 사진 단서 출제에 연결한다.

## 기술 스택

Leement, Motion React, ImageGen 정적 자산, OpenAI 구조화 출력.

## 아키텍처

- FSD 플레이 페이지가 로고·사진·태그와 상태별 Leement 컴포넌트를 조립한다. 홈은 최초 참여 시 시작 화면, 제출 초안·기존 서버 진행이 있는 경우 플레이 화면을 표시한다. 완료 화면은 새 종료 응답에 열리고 다시 열 수 있다. 이전 이력은 시도 버튼, 슬롯별 정오답과 두 장의 사진 비교를 제공한다. 종료 화면의 상단에 별점, 중단에 두 사진과 정답, 하단에 공유를 둔다.
- 식탁 배경, 로고, 셰프 시작·도움·조리·실패용 이미지는 ImageGen으로 만든다. 목표와 완료 비교에는 당일 실제 사진과 마지막 서버 결과를 사용한다.
- 시도 수와 요청 상태는 서버와 기존 hook을 따른다. 조리 중 UI는 요청에 연결하고 오류 시 자동으로 열림이 끝난다. 진행률과 소요시간은 추정 수치 없이 상태로 표시한다. 태그는 API 슬롯 이름과 ID를 쓰고 항상 펼친다.
- Motion React의 단계별 등장과 누를 때의 변형을 사용한다. Leement의 포커스·키보드·접근성에 맞추고 동작 줄이기를 지원한다. 모바일에서 긴 한글 태그가 줄바꿈된다.
- OpenAI 지시문에 메뉴별 슬롯 역할, 동일 역할의 그럴듯한 후보, 색·형태·겉면의 긍정 예와 맛·향·품질·조명·배경·그릇의 제외 예를 추가한다. 보이는 단서 하나만 바뀌는 단일 슬롯 교체를 검사한다. 블라인드 독립 검수자는 정답 없이 목표와 후보를 보고 최대 세 번 풀이한다. 실제 전송 지시문과 구조화 JSON 및 영문 조립 계약을 테스트한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 정적 자산 — `public/fixture-target.svg`, `public/foodle-art/chef-cheer.webp`, `public/foodle-art/chef-cooking.webp`
- 애플리케이션과 UI — `src/_app/styles/globals.css`, `src/_pages/play/ui/attempt-history.tsx`, `src/_pages/play/ui/dish-image.tsx`
- 서버와 저장소 — `src/server/authoring/openai-recipe.ts`, `src/server/generation/food-tag-prompt.ts`
- 검증 — `tests/unit/puzzle-authoring.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 조작 접근성을 지키며 사진 비교와 후보 선택을 연결한다.
- **ADR Refs**:
  - [D001 펼친 태그와 상태별 Leement 화면](decisions.md#d001-펼친-태그와-상태별-leement-화면-2026-11-28)
  - [D002 사진에서 보이는 단서로 후보 생성](decisions.md#d002-사진에서-보이는-단서로-후보-생성-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 스타일과 화면 상태, 출제 규칙을 사용자 흐름과 운영 계약에 반영한다. 라우트와 DB 스키마는 유지한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 첨부 기반 팔레트, 레이아웃, 모션 기준을 정의한다. |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01·02 | NONE | Chromium | 390px·1440px에서 시작→5가지 태그→조리 중→성공·실패를 직접 확인한다. 정답 잠금과 새로고침, 세 번째 오답 종료, 성공·실패 양쪽의 별점·정답·비교·공유, 네트워크 복구, 모션 감소와 키보드 조작을 검사한다. |
| AC-03·04 | UPDATE | 단위·HTTP 통합 | 전송하는 출제 지시문의 슬롯 교체·사진만 보는 3회 검수와 햄버거·면·빙수·국물 예를 확인한다. 구조화 출력의 5슬롯×5후보 및 슬롯마다 정답 인덱스 1개, 음식 태그와 두 생성 경로의 공통 조립을 확인한다. |
| AC-01~04 | NONE | 기존 전체 검사 | pnpm test, pnpm test:integration, pnpm build. 공급자는 통합용 목과 실제 설치된 Compose DB를 사용한다. |

검수 때 같은 역할 후보 사이의 시각적 차이를 사진에서 가리킬 수 있는지 확인한다. 애매할 때 같은 시드로 해당 슬롯만 교체한다. 실제 공급자 문제의 게시에는 기존 블라인드 검수가 필요하다. 브라우저에서 상태 테스트용 응답의 범위를 기록한다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
