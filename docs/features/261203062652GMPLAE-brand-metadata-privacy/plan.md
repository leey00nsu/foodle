# Implementation Plan: 푸들 공유 미리보기, 음식 사진, 개인정보처리방침

## 개요

- **기능 ID**: 261203062652GMPLAE
- **대상 레포**: foodle
- **작성일**: 2026-12-03
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261203062652GMPLAE-brand-metadata-privacy/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: aa3d481c21c924690f470061d31fda5667422f81a2cee00a4afb1c1506945e43
- **Plan 검수 Plan Hash**: f811872ae20c65f0b071304ac93455cb96b73c94dc31cb8a8dafd9f9a9a11b28

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| UI | Next.js App Router, Tailwind, 공통 Leement Dialog | 기존 레이아웃과 모달, 로딩 컴포넌트를 재사용 |
| 브랜드 | 승인된 ImageGen 푸들 셰프 얼굴과 정적 공유 PNG | 로그인 없이 접근하는 공유 카드와 안정적인 크기 |
| 조리 | PostgreSQL, Drizzle, 기존 서버 채점 | 저장된 이미지 조회와 점수 처리, 출시 마이그레이션 |

## 아키텍처

1. favicon과 앱 아이콘에 승인된 푸들 셰프 얼굴 PNG 원본을 사용한다. 1200×630 OG는 승인한 정적 카드 구도로 만들고 홈 제목·설명·대표 주소·공유 이미지 범위를 Next.js 메타데이터에 선언한다. 하위 페이지의 개별 제목은 유지한다. 정적 카드와 canonical은 요청자 쿠키·문제 상태와 독립적이다.
2. 공통 DishImage에서 기본 1:1과 contain을 선언하고 호출부 비율·높이 충돌을 제거한다. 썸네일은 배치 폭을 유지하고, 달력 모달은 정사각형의 가로 폭으로 최대 크기를 조절한다. 이미지 원본, 로딩, 오류·가림 상태를 같은 프레임에 채운다.
3. 공통 정보 모달에 사용자 원문 제목과 1~6번 구조를 유지한 본문을 둔다. 기존 플레이 및 저장 계약, 사용자 제공 연락처와 종료 조건을 사용한다. 운영 의존성은 문서와 읽기 전용 설정 확인을 이용해 범위를 정한다. 접속·로그·법정 보존·위탁은 확인 범위에서 작성한다. 문의 요청은 운영자가 대상 기록과 요청자를 확인해 처리하며, 게임 세션 토큰·비밀번호를 이메일로 받지 않는다. 구체적 이메일 처리 및 기록 삭제 절차를 런타임 문서에 기록한다.
4. 조리 POST는 기존 제출 중복, KST 날짜, 채점과 다음 상태를 유지한다. 신규 방식은 사전 검증된 이미지 조합을 조회한다. 이전 문제는 이미 저장한 정답 또는 오답 이미지와 완료 응답을 읽는다. 이미지가 없거나 오래된 대기 요청이 아직 이미지를 갖지 못하면 외부 호출 없이 복구 가능한 오류로 종료한다. 준비된 이전 대기 응답은 완료하거나 이미 완료된 결과를 돌려줄 수 있다. 처리 가능 상태를 잃은 예전 대기 ID가 새로운 유효 제출을 막지 않도록 한다.
5. 동일 요청에서 발생하는 리밋 예약과 UI 응답 분기, 호출하지 않는 실시간 공급자 어댑터 경로를 없앤다. 출제 워커와 내부 출제의 공급자 경로는 계속 사용한다. 마이그레이션으로 generation_limit_buckets를 제거하며 기존 문제·조리·이미지·랭킹 행과 다른 이력은 보존한다. 마이그레이션 적용 이후 복귀가 필요하면 이전 버전의 코드에 필요한 빈 제한 테이블을 스키마로 복원하고, 파기한 카운터는 복구 대상에서 제외한다. 운영 확인·적용은 별도 절차다.

## 파일 구조

- `src/app/`, `public/` — metadata, favicon, 공유 PNG
- `src/shared/ui/dish-image.tsx`, `src/_pages/` — 음식 사진 프레임
- `src/widgets/foodle-navigation/` — 개인정보처리방침
- `src/server/play/`, `src/server/db/schema.ts`, `drizzle/` — 저장 이미지 재사용과 구형 생성 제한 정리
- `compose.prod.yaml`, `.env.example`, `src/features/play-puzzle/` — 관련 환경과 클라이언트 분기
- `tests/`, `docs/prd/`, `docs/designs/` — 검증과 제품·디자인·운영 문서

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 공개 플레이의 생성 경계와 운영 마이그레이션, 기록 보존 기준을 기술 결정에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 플레이 중 실시간 생성과 IP 제한 보관이 끝나고 음식·공유·정보 표시 규칙이 바뀐다. 서비스 진입과 기존 시작 방법을 재사용한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | 탭 아이콘과 음식 프레임, 모달 표시 규칙을 동기화 |

## Verification Contract

### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: FR-1~FR-5. 공개 메타 태그·카드, 1:1과 사진 원본 보존, 긴 방침, 기존 상호작용과 조회 전용 조리.
- **전제조건**: 일회용 PostgreSQL, 실제 Next.js 서버, 모의 이미지 생성 공급자와 기존·사전 생성 DB 픽스처.
- **성공 후 보장**: 일일 문제 목표와 조합을 준비된 이미지로 채점한다. 기록·랭킹 조회는 유지된다. 인덱서가 쿠키 없이 공개 메타 태그와 이미지에 접근한다.
- **중요한 실패 후 보장**: 준비 이미지가 없으면 도전 횟수가 유지된다. 외부 요청과 제한 DB 쓰기가 없으며 다음 조리 제출을 시도할 수 있다. 운영의 제한 테이블 제거가 그 외 행을 바꾸지 않는다.
- **의도적으로 지원하지 않는 사례**: 레거시 이미지 런타임 생성 재개, 자동 이메일 발송, 클라우드·방침에 미확인된 보관 기간을 추가하는 일.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1·FR-2 공개 검색과 링크 카드 | UPDATE | HTTP 통합 | 공유 카드·태그를 루트에서 찾지 못하거나 정답이 노출됨 | 실제 루트 HTML 헤더, 이미지 응답과 크기, 고정 카드 문구 및 제목 |
| FR-3·FR-4 화면 | NONE | 수동 UI | 가로·세로 크롭, 레이아웃 이동, 모바일 모달 푸터와 스크롤 | 320px와 데스크톱 실제 프레임 크기·contain 및 키보드 응답, 운영자와 연락처 확인 |
| FR-5 조회와 이전 호환 | UPDATE | 단위·HTTP·DB 통합 | 준비 상태에서도 공급자를 호출함, 실패가 시도를 쓰거나 기존 기록을 바꿈 | DB 픽스처, 공급자 호출 0건, 채점과 동일 회차 확인, 이전 완료와 순위 응답 |
| FR-5 운영 스키마 전환 | UPDATE | PostgreSQL 통합 | 제한과 무관한 데이터 파기, 늦은 재조회가 생성 재개 | 이전 마이그레이션의 알려진 제한·플레이·랭킹 행을 만들고 새 마이그레이션 후 행·테이블 대조 |

### 인수·운영 검증 절차

- HTTP 통합은 기존 game-api 테스트의 실제 Next 서버를 쓴다. 루트 canonical, OG locale·alt, 이미지 헤더·크기와 하위 경로의 페이지 제목을 단언한다. 정답·닉네임이 카드 데이터에 포함되지 않는지 검사한다.
- 시각 검증은 Orca 브라우저에서 밝은·어두운 배경에 아이콘 16px와 32px를 관찰한다. 음식이 가로·세로인 자료로 홈, 본문 비교, 회차 모달·썸네일, 결과, 도감과 달력에서 프레임을 측정한다. 로딩·가림·실패 상태의 크기는 각 화면 정상 이미지와 대조한다.
- 개인정보 모달의 원문 반영과 모바일 스크롤, Escape 종료, 포커스 복귀를 브라우저에서 확인한다. 운영 정보는 저장 코드와 Compose, Coolify 앱의 읽기 전용 상태, Cloudflare 공개 응답에서 확인한다. 설정이나 계약이 필요한 보존 정보는 운영자가 실제 운영 정보와 대조한다. 별도 테스트 DB의 요청 대상·다른 세션을 써서 삭제 범위를 대조하며, 메일 접수·회신·파기는 외부 발송 없이 운영 절차로 점검한다.
- 조리 HTTP 검증에 준비된 정답·오답, 완료 재생, 준비된 구형 대기, 이미지가 없는 구형 대기와 새 캐시 미적중을 둔다. 준비된 조리와 이전 응답에서 채점·시도·재생을 확인한다. 없는 이미지는 실패를 반환하고 다음 유효 조리가 가능하다. 모의 공급자 요청은 0건이다.
- 제한 테이블 제거 전후에 테스트 DB의 문제·이미지·완료 응답·세션·랭킹 행을 비교한다. 마이그레이션 이전 스키마의 빈 한도 테이블을 복원해 롤백 조회를 점검한다. 운영 적용 전 읽기 전용 점검으로 오늘 배치의 저장 상태 및 기존 실시간 작업 유무를 확인한다.

### 의도적으로 제외하는 테스트

- 유료 공급자 요청, 실제 운영 DB 쓰기, 검색 엔진의 재색인이나 메신저의 캐시를 깨는 외부 액션.
- 삭제된 실시간 생성 계약만 검사하던 테스트는 현재 동작을 검증하도록 조정하고 일일 이미지 워커·기존 이미지 읽기 테스트를 유지한다.

### 검증 실행

- **구현 중**: `pnpm test`, `pnpm test:integration tests/integration/game-api.test.ts`
- **태스크 완료 전**: 해당 HTTP 검증과 마이그레이션 테스트, 필요 시 `pnpm exec tsc --noEmit`.
- **Feature 완료 전**: 모든 `pnpm test`, `pnpm build`, `pnpm test:integration`.
- **수동/UI 검증**: 임시 서버에서 탭·OG·도감·플레이·달력과 정보 모달을 확인한다. 화면 크기와 이미지 비율을 기록한다.
- **전체 테스트 필요 여부**: Yes — 조리 경로와 스키마를 바꾸므로 전체 통합 검사와 빌드를 수행한다.

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
