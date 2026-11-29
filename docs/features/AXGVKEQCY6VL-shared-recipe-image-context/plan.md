# Implementation Plan: 문제별 공통 이미지 프롬프트

## 개요

- **기능 ID**: AXGVKEQCY6VL
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/AXGVKEQCY6VL-shared-recipe-image-context/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 3e51b9c76ee4e4b428fe6522b8ce164e93ffd24157c5a91c27bc7ef7afdedfa2
- **Plan 검수 Plan Hash**: a8395aac4523ae63a919c1324261b371f6632a044703e8aae1dc37f074c8faa4

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

한 문제의 두 조리 사진에 공통 장면 프롬프트를 적용한다.

## 기술 스택

Leesfield, 버전별 이미지 프로필, PostgreSQL 레시피.

## 아키텍처

- 레시피 카탈로그에서 37개 메뉴마다 허용 목록의 그릇을 지정한다. 조명은 고른 색과 밝기가 드러나는 고정 문구로 공통 사용한다. 자유 텍스트 재료·무드나 메뉴명 조립은 사용하지 않는다.
- 신규 메뉴 예약 시 서버 스냅샷에 기본 요소를 고정하고 최종 문제에는 nullable 필드로 저장한다. 기존 source 전용 예약과 이미 저장한 정답 레시피에는 기본 요소를 붙이지 않는다. 직렬화한 기존 요청 본문과 멱등 키는 그대로 재사용한다. 이후 같은 카탈로그를 수정해도 저장한 이미지 설정에는 영향이 없다.
- 신규 문제는 목표 이미지 요청이 실제 해석한 Leesfield 모델 ID를 저장한다. 플레이 이미지는 이미 선택된 모델 ID의 스키마를 사용한다. 기존 문제에는 기존 모델 조회 경로를 적용한다.
- 선택 태그 검증을 유지하고 별도 허용 목록에 있는 기본 문구만 공통 조합기에 붙인다. 기존 조합 키를 보존하며 기본 요소가 있는 문제는 버전과 기본 문구를 조합 키에 반영한다. 운영자 조회에만 정보를 추가할 수 있다.
- 운영 게시나 기존 문제 수정 없이 두 비교 이미지를 발행한다. 승인된 유료 공급자 키는 기존 환경 설정으로 사용한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 서버와 저장소 — `drizzle/0008_shared_recipe_image_context.sql`, `drizzle/meta/0008_snapshot.json`, `drizzle/meta/_journal.json`
- 검증 — `tests/integration/fake-leesfield.ts`, `tests/integration/game-api.test.ts`, `tests/integration/puzzle-authoring.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 두 사진에 같은 설정을 주고 다른 프롬프트 규칙의 캐시를 섞지 않는다.
- **ADR Refs**:
  - [D001 고정 장면 지시를 채점 대상과 구분](decisions.md#d001-고정-장면-지시를-채점-대상과-구분-2026-11-29)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 생성 프롬프트, 캐시 호환성과 출제 운영 규칙에 영향이 있다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01~03 | UPDATE | 단위 | 고정 요소는 허용 목록을 따르고 카탈로그 전체가 기본 조합을 갖는다. 선택 태그에 그릇·조명 값을 넣으면 이전처럼 거절한다. 한 슬롯 변경, 기존 태그 목록, 무효 기본 문구를 검사한다. |
| AC-02·03 | UPDATE | PostgreSQL 통합 | 출제와 플레이 본문에서 동일 시드와 고정 모델 ID를 검사한다. 모의 모델 카탈로그가 달라져도 목표와 시도가 같은 ID를 사용해야 한다. 공개 응답과 블라인드 `hints`에 내부 문구가 없음을 확인한다. source만 예약된 이전 작업, 레시피만 저장된 이전 작업, 본문을 이미 저장한 이전 작업을 이어서 실행하고 캐시를 보존한다. 재시도 본문은 직렬화까지 비교한다. |
| AC-04 | NONE | 실제 생성·육안 | 운영 조합 함수로 프롬프트 두 개를 만들고 접수 본문에서 슬롯 하나만 달라졌는지 검사한다. 동일 Leesfield 모델·시드·출력으로 2장을 생성하고 이미지 주소, 관찰과 한계를 남긴다. |
| AC-01~03 | NONE | 앱 | `pnpm test`, `pnpm test:integration`, `pnpm build`를 실행한다. |

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
