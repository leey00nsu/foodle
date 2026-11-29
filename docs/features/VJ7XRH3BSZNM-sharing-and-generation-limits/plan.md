# Implementation Plan: 결과 공유와 이미지 생성량 제한

## 개요

- **기능 ID**: VJ7XRH3BSZNM
- **대상 레포**: foodle
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/VJ7XRH3BSZNM-sharing-and-generation-limits/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: ae802e761f75700126bd038b094c64a7aa45f8b34628c6139ea2f530f4984fe2
- **Plan 검수 Plan Hash**: ec4726e19eafc594bab8f3f2cd9bb297c550be3098f07487f40e81be0271bfe7

통합 시점의 구현 계획이다. 상단 검수 필드의 해시와 근거는 당시 검수 대상을 가리킨다.

종료 결과를 공유하고 공개 조리의 신규 생성량을 통제한다.

## 기술 스택

Next.js, Clipboard API, PostgreSQL 트랜잭션, Leesfield.

## 아키텍처

- 기존 Leement 결과 창에서 복사와 저장을 제공한다. 복사 문자열은 공개 날짜, 정답 여부, 시도·별점 및 각 시도의 슬롯 순서 이모지만 사용한다. 복사 실패를 안내하고 모바일에서 텍스트를 선택하거나 재시도할 수 있다.
- 브라우저 canvas에서 두 장을 동일한 가시 크기로 배치하고 비율을 보존한다. 제목은 목표 요리와 내 요리, 날짜·결과만 사용한다. 저장 파일은 PNG로 내려받는다. 필요한 원본은 같은 출처의 서버 라우트에서 해당 브라우저의 종료 이력 중 마지막 시도만 조회한다. 입력은 문제 ID와 목표/내 요리 역할이며 URL을 받지 않는다. Foodle의 로컬 fixture 또는 허용한 Leesfield HTTPS 호스트로 제한한다. 외부 요청에는 키나 쿠키를 보내지 않고 재지정, 초과 크기, 타임아웃과 예상 외 이미지 타입을 처리한다. 개인 응답은 `private, no-store`다. 오래된 시도에 이미지가 없다면 텍스트 복사는 유지하고 저장이 불가한 이유를 알린다.
- 새 이미지 생성 세대를 예약할 때 PostgreSQL 분·KST 일 버킷의 IP별 한도와 KST 일 전체 상한을 한 트랜잭션에서 차감한다. 같은 조합 공유·정답·캐시 적중·동일 제출 재시도에서는 차감하지 않는다. 생성 실패 뒤 새 작업은 새로 차감한다. 동시 요청은 고정 순서의 버킷 업서트와 조건부 카운터 변경으로 제한한다. 차감 중 실패하면 한도, 세션 및 생성 행의 쓰기를 모두 롤백한다.
- 신뢰 프록시가 덮어쓰는 단일 IP 헤더는 `FOODLE_TRUSTED_IP_HEADER`로 지정한다. 이 설정이 없거나 값이 단일 유효 IP가 아니면 공용 버킷을 사용한다. 서버용 HMAC 시크릿을 설정하고 DB에 원본 IP를 저장하지 않는다. 전체 일 상한 기본은 100이고 `FOODLE_DAILY_GENERATION_LIMIT`에서 조정한다. 분 한도는 UTC 시각의 고정 분이고 일 한도는 KST 자정 기준이다.
- 한도 오류는 429와 `Retry-After`를 제공한다. 프론트엔드는 남은 시도와 선택을 보존하고 상태 확인 루프 대신 일정 시간 뒤 재시도하도록 안내한다. 로컬에서는 비공개 운영 환경과 실제 공개 환경 설정을 문서화한다.

## 파일 구조

통합 커밋에서 확인한 주요 경로다. 후속 리팩터링으로 현재 경로가 달라졌을 수 있다.

- 환경과 실행 — `.env.example`
- 서버와 저장소 — `drizzle/0006_generation_limits.sql`, `drizzle/meta/0006_snapshot.json`, `drizzle/meta/_journal.json`
- Next.js 진입점 — `src/app/api/share-image/route.ts`, `src/app/globals.css`
- 애플리케이션과 UI — `src/components/play/download-result.ts`, `src/components/play/foodle-board.tsx`, `src/components/play/result-share-actions.tsx`
- 검증 — `tests/integration/game-api.test.ts`, `tests/unit/result-share.test.ts`

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 캐시 이점을 유지하고 여러 인스턴스에서 같은 한도를 적용한다.
- **ADR Refs**:
  - [D001 신규 캐시 미스만 한도에 반영](decisions.md#d001-신규-캐시-미스만-한도에-반영-2026-11-28)

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 게임의 제품 요구는 유지된다. 기존 단일 앱과 PostgreSQL을 사용한다. 새 운영 설정은 기존의 로컬 실행 문서와 환경변수 예시에 추가하고 별도 온보딩 경로를 만들지 않는다.
- **Targets**: docs:prd/runtime-contract.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | Leement 결과 공유 동작에 키보드, 상태 메시지 규칙 및 문서 분류 frontmatter를 적용한다. |

## Verification Contract

- **유형**: NEW_BEHAVIOR
- **위험도**: MEDIUM

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01·02 | ADD | 단위·HTTP 통합 | 결과 날짜·별·슬롯 이모지와 정답 비노출, 종료 전·다른 쿠키·이전 이미지·잘못된 미디어·원격 초과 크기 거절 |
| AC-01·02 | NONE | 브라우저 수동 | 결과 창에서 텍스트 복사와 PNG 다운로드를 모바일·데스크톱에서 확인하고 PNG의 두 장과 레이블을 확인 |
| AC-03·04 | ADD | PostgreSQL·HTTP | 분당 6번째·일일 21번째·전체 한도, 동시 요청, KST 자정, 캐시·pending 공유·재시도 무차감, 유효하지 않은 IP의 공용 제한 |
| AC-05 | NONE | 운영 확인 | 실제 Leesfield 저장 URL 재사용, Compose DB 마이그레이션과 최종 빌드 확인 |

최종 `pnpm test`, `pnpm test:integration`, `pnpm build`. 통합과 브라우저에서는 격리 DB와 가짜 공급자 또는 안전한 로컬 fixture를 사용한다. 출시 스케줄 설치와 첫 주 사람 검수의 완료 여부는 별도 기록한다.

- 한 IP의 분 경합과 서로 다른 IP의 전체 일 경합을 별도 DB 연결에서 확인한다. 고정 시간의 429 및 `Retry-After`, 후속 쓰기 실패의 전체 롤백, 공급자와 부족한 나머지 버킷의 증가량 0을 확인한다.
- 신뢰 헤더 누락이나 거짓 헤더의 공용 할당, 유효한 여러 IP의 분리된 한도, 한도가 소진돼도 정답·캐시·진행 공유·재시도가 추가 차감 없이 작동함을 확인한다.
- 브라우저에서 클립보드 거절 메시지, 과거 이미지 없는 상태의 복사, 일시 저장 실패의 재시도를 확인한다. 크기와 화면 비율이 다른 원본과 최신 시도를 사용해 비교 PNG를 검사한다. 로컬 모의 네트워크가 한계인 항목과 운영 브라우저 미검증은 기록한다.
- 태스크 범위 검사에서 공유 포맷·URL·서버 429를 집중 검증하고, 통합 후에는 전체 테스트와 빌드를 실행한다. 예약 호출 등록과 실제 사람 검수를 모의 결과와 구분한다. 실공급자의 URL 확인은 기존 작업 증거와 테스트의 정확한 URL 비교를 사용한다. 배포와 실트래픽에서의 성능 검증은 운영 계약의 범위다.

독립 검수 의견에 따라 경합과 HTTP·브라우저 관찰 조건, 운영 증거와 문서 위치를 보강했다. 검수 한도는 설정에 따라 1회다.

## 관련 문서

- [Spec](spec.md)
- [ADR 및 근거](decisions.md)
- [검증 결과](tasks.md)
