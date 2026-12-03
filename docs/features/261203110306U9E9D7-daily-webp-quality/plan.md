# Implementation Plan: daily-webp-quality

## 개요

- **기능 ID**: 261203110306U9E9D7
- **대상 레포**: foodle
- **작성일**: 2026-12-03
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261203110306U9E9D7-daily-webp-quality/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested — 구형 전송 스냅샷, 롤백 진입점, 400 실패 및 수동 재시도 조건을 Round 1 뒤 보완.
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 957b1a0e17e2ccff9e78b1d8cda477c6adabde154ce94416c5feabe817bbe368
- **Plan 검수 Plan Hash**: 53fd957429321e2eb96eb6e2e6234b5f03369cd38d767043aef11e8c7debaadb

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 실행과 저장 | Node.js, TypeScript, PostgreSQL, Drizzle | 기존 예약·조합·게시 경로와 JSON 출력 프로필 재사용 |
| 이미지 공급자 | Leesfield 외부 배치 API, Modal Z-Image Turbo | 220장 실제 요청에서 `dynamicParams.advanced__quality: 80`을 확인 |
| 검증 | Vitest, 격리 PostgreSQL, 실제 배치 실측 보존 | 요청 계약과 호환성을 공급자 호출 없이 반복 확인 |

## 아키텍처

1. 일일 조합 출력 프로필은 기존 256×256과 신규 512×512 품질 80을 명시적으로 지원한다. 신규 예약의 기본값은 후자다. 해상도만 저장된 이전 PNG 프로필에 새 품질을 덧붙이지 않는다.
2. 출제 이미지 초기화와 봉인용 요청 조립은 예약에 저장한 지원 프로필을 읽는다. 조합마다 고정 순서로 프롬프트와 공통 설정을 넣는다. 이미 보내거나 저장한 본문, 모델 ID, 멱등 키와 재시도 기록을 보존한다. 입력 순서가 같아도 기존 배치 본문을 새 프로필로 덮어쓰지 않는다.
3. 단건 스키마를 조합 준비에 재사용해 폭, 높이, 시드, 프롬프트, steps, CFG와 기존 필수 입력을 검증한다. `advanced__quality`는 외부 배치 입력의 정수 0~100 전용 필드다. 일일 출력 프로필의 값 80을 배치에만 전달한다. 배치 API가 이 필드를 거절하면 기존 출제 실패 기록 흐름을 따른다. 현재 batch status에는 품질 정보가 없으므로 각 파일을 매일 다시 받아 인코딩하거나 220건의 메타 API를 추가하지 않는다.
4. 저장·재시도·봉인·공개는 원래 파이프라인을 유지한다. 저장된 캐시 220개와 정답 URL을 검증한 뒤 날짜가 맞을 때 조회한다. DB 마이그레이션 없이 기존 JSON 열을 사용한다.
5. 롤백 시 새 프로필의 미완료 예약이나 미게시 초안이 있는지 확인한다. 구버전 워커와 인증된 웹 출제 호출을 함께 차단하고 지원 버전 워커로 남은 출제를 마친다. 공개 웹의 플레이·아카이브는 저장된 캐시를 조회한다. 이전 출제 결과와 저장 프로필을 보존한다.

## 파일 구조

- `src/server/generation/image-profile.ts`의 새 기본 프로필과 이전 프로필 정의
- `src/server/generation/leesfield.ts`의 배치 전용 품질 파라미터 처리
- `src/server/authoring/daily-combination-images.ts`의 예약 프로필 사용과 봉인 검증
- `tests/unit/leesfield.test.ts`와 `tests/integration/puzzle-authoring.test.ts`의 전송·재개·호환성 검사
- `docs/prd/`의 제품 요구사항·아키텍처·운영 계약

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 전송 포맷과 예약 스냅샷에서 과거 배치 호환 정책을 결정한다. [D001](decisions.md)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 신규 배치의 해상도와 인코딩, 배치 필드와 저장 프로필 기반 재개의 계약을 반영한다. 환경변수, 게임 화면, 사용자 첫 실행 절차는 기존 경로를 사용한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 신규 512×512 품질 80 배치 220개, 기존 256×256 예약과 접수 작업의 이어서 처리, 새·구형 결과 조회.
- **전제조건**: Leesfield의 Z-Image Turbo 배치가 `advanced__quality`를 지원한다. 단건 스키마가 배치 품질 필드를 생략하는 현재 동작을 반영한다. 12월 5일 실제 배치는 이미 검증·등록했다.
- **성공 후 보장**: 요청 본문·일일 프로필과 조합별 요청이 일치하고 정답을 포함한 220장 캐시가 게시된다.
- **중요한 실패 후 보장**: 잘못된 프로필이나 배치 거절은 기존 출제 실패로 드러난다. 배치 HTTP 400은 `leesfield_request`로 기록하며 해당 날짜를 공개하지 않는다. 해상도 또는 품질을 낮춰 재생성하지 않으며 명시적으로 재시도할 때 저장 본문과 멱등 키를 그대로 사용한다. 이미 성공한 저장 이미지와 날짜를 바꾸지 않는다.
- **의도적으로 지원하지 않는 사례**: 품질 옵션이 없는 모델로 자동 대체, 과거 사진 재인코딩, 범용 이미지 품질 UI.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1·FR-3 전송 파라미터 | UPDATE | 단위와 PostgreSQL 통합 | 배치 입력이 단건 스키마에서 거절되거나 품질이 누락됨 | 단건 스키마에 품질을 뺀 fixture, 실제 요청 문자열의 상수 512·80 및 220개 키, 400 실패 코드·게시 차단·폴백 호출 0건, 명시적 재시도의 본문과 키 동일 |
| FR-2 예전 예약과 접수 결과 | ADD | 기존 통합 스위트에 케이스 추가 | 새 코드가 기존 256 본문이나 키를 바꾸고 게시하지 못함 | 256/steps 8/CFG 1을 상수와 독립적으로 고정한다. 초기화 전 예약, 네이티브 배치 접수 전 저장 본문과 키, 접수 후 배치 ID, 배치 본문이 null인 개별 제출의 저장 요청과 ID를 검증한다. 기존 세 요청 경로는 해당되는 본문이 바이트 단위로 같고 저장 결과 220장과 정답 URL이 공개되는지 확인한다. |
| FR-1 제출 | UPDATE | 기존 실제 Next/PostgreSQL 통합 | 조리 또는 상태 조회에서 공급자 호출, 정답 사진 불일치 | 등록한 이미지 URL 및 공급자 호출 수 검증 |
| 512×512 무손실 여부·파일 크기 | NONE | 기존 운영 실측 | 다른 포맷으로 오해 | 모달 저장 메타데이터와 자산 SHA-256 220개 대조, 12월 5일 실측 재사용 |

### 의도적으로 제외하는 테스트

- 같은 실측 문제를 220장 다시 생성하거나 운영 DB에 추가로 쓰는 검증은 제외한다. 12월 5일 완료 배치를 보존한다.
- 새로운 프론트엔드 인터랙션이나 이미지 레이아웃이 없으므로 화면 스냅샷은 추가하지 않는다.

### 검증 실행

- **구현 중**: `pnpm test tests/unit/leesfield.test.ts`, 격리 PostgreSQL의 변경 관련 `pnpm test:integration tests/integration/puzzle-authoring.test.ts`
- **태스크 완료 전**: 단위·집중 통합, `pnpm exec tsc --noEmit`, `git diff --check`.
- **Feature 완료 전**: 설정된 `pnpm test`와 `pnpm build`, 격리 PostgreSQL 전체 `pnpm test:integration`, 문서 및 workflow 검사.
- **수동/UI 검증**: 운영 예약은 읽기 전용 확인만 한다. 실측의 품질 80 출력과 자산 파일 수, 구형과 신규 KST 경계 재현을 근거로 기록한다. 롤백 문서에서 인증된 웹 출제까지 차단하는 순서를 검토하고 공개 API의 저장 자료 조회를 확인한다.
- **전체 테스트 필요 여부**: Yes — 출제와 플레이·아카이브 간 계약이 연결되어 있다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
