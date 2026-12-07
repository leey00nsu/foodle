# Implementation Plan: result-feedback

## 개요

- **기능 ID**: 261207063711QJ29ZG
- **대상 레포**: foodle
- **작성일**: 2026-12-07
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/261207063711QJ29ZG-result-feedback/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested · 실패 및 재시도, 경곗값, 목록·화면 검증 보강
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: c13a5be95595a7beb2ac5d05e93008b22f6a06f51178d4b2ff4616f3f29fe3cc
- **Plan 검수 Plan Hash**: de5ba3e69dbc02ed99b9bf59a85fa2a31c3bc78d974225bed3fc05b9f540a97f

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 접수 | Next.js Route Handler, Zod, PostgreSQL과 Drizzle | 공개 API 검증과 기존 익명 플레이 세션을 재사용한다. |
| 이용자 화면 | React, next-intl, FoodleButton, Leement Dialog, Reicon Filled | 결과 레이아웃과 한·영 문구, 공용 버튼과 대화상자 동작을 유지한다. |
| 운영자 조회 | 기존 보호된 App Router 서버 페이지, Drizzle, Foodle 어드민 UI | 인증 후 필요한 페이지를 서버에서 읽어 별도의 공개 조회 API를 피한다. |

## 아키텍처

1. 결과 UI에서 퍼즐 ID, 브라우저가 그 제출을 위해 만든 UUID, 짧은 의견을 같은 출처의 `POST /api/feedback`으로 보낸다. 요청은 JSON만 처리한다. 300자 제한과 카운터는 브라우저 textarea의 길이 규칙인 UTF-16 코드 단위를 사용한다. 공백만 있는 글을 거절하며, 저장할 때 본문의 앞뒤 공백을 정리한다. 실패한 내용을 유지하고 같은 내용을 다시 전송할 때 동일 UUID를 쓰며, 전송 내용이 바뀌면 새 UUID를 만든다. 요청 중 중복 클릭을 차단한다.
2. 서버는 퍼즐 ID와 기존 세션 쿠키로 완료 여부를 확인한다. 해당 퍼즐의 게시 상태와 완료 세션을 DB에서 읽으며, 날짜가 바뀌었더라도 아직 열려 있는 정상 결과에서는 의견을 보낼 수 있다. 게임 완료·랭킹·공유 데이터에는 쓰지 않는다.
3. PG의 전용 의견 테이블은 불투명한 저장 식별자, 퍼즐 FK, 본문, 서버 접수 시각을 보관한다. 저장 식별자는 서버가 세션 행 ID와 전송 UUID로 만든 결정적인 해시다. 유니크 제약과 충돌 무시로 네트워크 재시도와 동시 요청을 한 건으로 접수한다. 원본 세션 ID와 클라이언트 UUID를 의견 데이터에 별도로 저장하지 않는다. 응답에는 저장 성공 여부만 담는다.
4. 어드민 보호 경로 `/admin/feedback`은 하위 페이지 진입 때에도 기존 세션 함수를 먼저 호출한다. 서버에서 퍼즐 메타데이터를 조인해 접수 시각과 안정적인 두 번째 정렬 키로 정렬하며, 기본 20건과 이전·다음 페이지를 제공한다. 범위를 벗어난 주소는 정상 페이지로 안내한다. 날짜·접수 시각은 KST에 맞춰 표시하고, 줄바꿈은 유지한 일반 텍스트로 렌더링한다.
5. 배포는 기존 웹 마이그레이션 순서를 이용한다. 테이블 추가만으로 기존 자료를 이관할 필요가 없다. 앱을 이전 버전으로 되돌려도 접수된 데이터를 보존한다.

## 파일 구조

- `src/app/api/feedback/route.ts`, `src/server/feedback/`, `src/server/db/schema.ts`, `drizzle/`에서 저장 및 조회 계약을 구현한다.
- `src/features/result-feedback/`, `src/_pages/play/ui/final-result.tsx`, `src/shared/i18n/messages/{ko,en}.json`, 개인정보처리방침을 위한 내비게이션 다이얼로그에 결과 UI를 연결한다.
- `src/app/admin/(protected)/feedback/page.tsx`, `src/features/admin-shell/`, `src/shared/lib/admin-routes.ts`에 운영자 조회 진입을 추가한다.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 세션 검증이 필요한 공개 쓰기와 보호된 운영 조회의 경계를 설정하고 DB에서 재전송을 한 건으로 접수한다. [D001](decisions.md#d001-의견-저장과-운영-조회-경계-2026-12-07)에 기록한다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 결과 화면 동작, 보호된 운영자 조회, 수집 항목과 처리 목적, 배포 시 추가되는 DB 구조를 명시한다. 기존 README 시작 절차에는 알려진 불일치가 없다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

의견 화면은 기존 디자인 규칙을 따른다. 공개·어드민 데이터 계약과 개인정보 안내는 위의 제품·아키텍처·런타임 문서 및 실행 화면에 함께 반영한다.

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 성공·실패 결과에서 최대 300자 한·영 의견을 접수하고 인증된 운영자가 최신순으로 읽는다.
- **전제조건**: 정상적으로 완료한 게시 퍼즐과 그 익명 세션 및 정상 DB 연결이 있다.
- **성공 후 보장**: DB에 의견 본문, 퍼즐 참조, 접수 시간이 남으며 같은 전송을 한 건으로 처리한다. 게임 상태에 영향이 없다.
- **중요한 실패 후 보장**: 형식이 틀리거나 완료하지 않은 퍼즐로 보낸 글은 저장하지 않는다. 서버나 응답 실패가 났을 때는 창에서 글을 보존해 재시도할 수 있다. 운영자 인증이 없으면 원문에 접근할 수 없다.
- **의도적으로 지원하지 않는 사례**: 관리자 답변·삭제 UI, 외부 회신, 설문 분류.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| US-1 및 FR-2 · 입력·완료 조건 | ADD | 통합 | 공백, 301자, 잘못된 퍼즐, 미완료 세션을 접수 | HTTP 상태와 실제 DB 조회, 한·영 300/301자 및 다른 게시 퍼즐의 미완료 세션을 DB와 비교 |
| US-1 및 FR-2 · 중복·네트워크 재시도 | ADD | 통합 | 동일 전송이 중복 저장되거나 다른 이용자의 전송과 충돌 | 동시 요청과 쓰기 성공 후 응답 유실을 각각 재시도하고 DB에서 정확히 한 행 확인. 쓰기 실패는 미저장과 내용 유지 확인 |
| US-2 및 FR-3 · 정렬·편집 없는 접수 목록 | ADD | 통합 | 동일 시각에 밀린 행이 사라지거나 다른 퍼즐 메타데이터를 표시 | 동일 시각 21건의 고정된 예상 순서와 요리 정보를 두 페이지에 걸쳐 독립 확인 |
| US-1 및 US-2 · 동선과 권한 | NONE | 수동 E2E | 순위에 버튼이 추가되거나 비로그인 응답에 원문이 노출 | 브라우저에서 결과로 진입해 제출 후 로그인된 어드민에서 같은 원문을 확인하고 인증 없는 요청과 비교 |

### 의도적으로 제외하는 테스트

- 공통 Dialog 자체의 내부 로직 테스트 및 전용 재시도 라이브러리 테스트. 결과 화면에서 열기, 닫기, 초점 복귀, 실패 후 글 유지와 전송 결과를 관찰한다.
- 결과 이미지 생성, 워커 외부 호출, 랭킹 재등록을 위한 새로운 픽스처는 추가하지 않는다. UI 검증은 격리 DB와 완료 결과를 사용한다.

### 검증 실행

- **구현 중**: 격리된 PostgreSQL에서 전체 마이그레이션과 `pnpm test:integration tests/integration/result-feedback.test.ts`를 실행한다.
- **태스크 완료 전**: 그 태스크의 통합 또는 브라우저 검사와 `git diff --check`를 실행한다.
- **Feature 완료 전**: 설정된 `pnpm test`, `pnpm build`를 모두 실행하고, 브라우저에서 결과·접수 목록·비인증 접근을 확인한다. 대상 통합 검사는 로컬 PostgreSQL을 쓰므로 환경을 지정해 별도로 실행한다. 기존 버전의 결과 읽기를 마이그레이션 후 격리 DB에서 확인하고 의견 보존 및 게임·랭킹 상태 불변을 확인한다.
- **수동/UI 검증**: KO/EN, 성공/실패 결과, 공유 후 버튼 위치, 글자 수·취소·재시도, 작은 화면, Escape 후 포커스, 자유 입력 하나, 한·영 개인정보 안내, 어드민 빈 상태·KST·일반 텍스트 줄바꿈·새로고침 및 비인증 접근을 격리 서버로 확인한다. 의견 테이블 열도 확인한다.
- **전체 테스트 필요 여부**: Yes — 설정의 전체 단위 테스트와 Next.js 빌드가 필요하다. PostgreSQL 회귀는 이 기능의 통합 검사를 실행한다.

## 관련 문서

- Spec: [spec.md](spec.md)
- Decisions: [decisions.md](decisions.md)
