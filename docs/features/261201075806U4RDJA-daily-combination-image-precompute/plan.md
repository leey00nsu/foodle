# Implementation Plan: daily-combination-image-precompute

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261201075806U4RDJA
- **대상 레포**: foodle
- **작성일**: 2026-12-01
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261201075806U4RDJA-daily-combination-image-precompute/artifacts/plan-review.json
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 006f569cfadda5478ad798ff59d5020076b8f98e0266adc0605ab35775455877
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 90c5a330b35b004634a3ff5de9e5d566b073527651c16ad159595b47cdc1e93a
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 워커·저장 | 기존 TypeScript 출제 워커, PostgreSQL, Drizzle | 날짜·조합 복구와 게시 트랜잭션 재사용 |
| 이미지 | Leesfield 외부 API, Z-Image Turbo 256×256 | 시드와 푸들 프로젝트에 귀속된 공개 URL |
| 플레이 | 기존 /api/cook과 image_cache | 공개 계약과 시도 트랜잭션 재사용 |

## 아키텍처

1. 설계도를 저장하면 220개 키를 열거하고 한 번 검증한 Z-Image Turbo 모델 ID, 256×256 입력, 시드 및 환경의 Foodle 프로젝트 ID를 확정한다. 배치 요청 최상위의 `projectIds`에 ID 한 개를 사용한다. 최초 환경 구성 시 API 프로젝트 목록에서 기존 Foodle을 찾거나 한 번 생성해 ID를 기록한다. 자산 귀속에 `assets:update` 권한이 필요하다.
2. 날짜 행의 기존 lease 아래에서 직렬화된 220개 항목의 배치 요청과 멱등 키를 저장한다. Leesfield의 공개 배치 API로 한 번에 접수하고, 반환된 배치 ID로 항목별 상태를 조회한다. 응답을 잃은 제출은 저장된 본문과 키로 재전송한다. 공급자가 재시도 가능으로 확정한 실패 항목만 기존 배치의 재시도 경로로 보낸다. Retry-After 지연을 보존하고 재시작 시 기존 상태에서 이어간다.
3. 220개의 정확한 키, 유효한 URL 및 요청 ID를 확인하면 기존 초안과 같은 트랜잭션으로 준비된 행들을 `image_cache`에 저장한다. 정답 조합의 본문과 요청 ID를 저장하고 그 이미지가 목표가 된다. 게시 전에 작업 집합, 정답, 저장된 이미지 및 기존 설계도·아이콘·촬영 설정을 다시 대조한다.
4. 새 퍼즐은 명시적 배치 모드로 보존한다. 플레이는 공유 조합 키로 준비된 행만 읽고 누락 오류에서 시도를 생성하지 않는다. 이전 모드의 완료·진행 및 캐시 미스는 기존 계약을 따른다. 레거시 픽셀 생성 전용 환경 기본값을 제거하고 이미 저장된 구형 작업의 모델 및 아이콘 읽기와 재개에 필요한 기능만 유지한다.

## 파일 구조

- `src/server/authoring/`: 출제 진입점, 배치 진행과 초안·게시 검증.
- `src/server/generation/`: 공용 키·프롬프트, Z-Image 전송 규격과 프로젝트 귀속.
- `src/server/db/schema.ts`, `drizzle/`: 배치 진행 상태 및 puzzle 모드 마이그레이션.
- `src/server/play/`: 배치 이미지 조회와 기존 제출 흐름.
- `.env.example`, `compose.yaml`: 모델·프로젝트 변수 및 레거시 픽셀 변수 정리.
- `tests/`: 모의 공급자와 격리 PostgreSQL에서 계약 회귀 검증.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: 생성 상태를 기존 출제 lease가 관리하고 정확한 220개 세트를 원자적으로 캐시에 옮긴다. D001에 유효성·재시도·실측 근거를 기록한다.

---

## Curated Documentation Impact

README 보호와 보조 산출물 위치는 `agents` 문서의 해당 규칙을 우선합니다. README 불일치는 수정 요청이 없으면 `decisions.md`의 경로·근거·보류 사유를 참조하는 `NONE`으로 기록할 수 있으며, 이 예외에 별도 후속 항목이나 수정 승인을 요구하지 않습니다. 보존할 Feature 보조 산출물은 활성 Feature의 `artifacts/`에 저장하고 상대경로로 연결합니다.

발견한 문서 불일치는 `decisions.md`에만 남기고 종료하지 않습니다. 현재 사실의 명백한 오류가 승인 범위 안에 있으면 `UPDATE`/`ADD`와 task `Docs`로 연결합니다. 제품 의도 확인이나 범위 확장이 필요하면 충돌한 문서 경로·근거, 확인할 질문, 보류 이유와 실제 후속 task/Feature/issue 참조를 기록합니다. 없는 번호나 승인을 만들지 않습니다. 추적 항목 생성에 승인이 필요하면 사용자 확인 전 해결된 것으로 기록하지 않습니다. `NONE`의 근거에는 알려진 불일치가 없거나, 남은 불일치가 해당 후속 항목으로 추적되고 있음을 설명합니다. 코드나 OpenWiki에 맞추기 위해 미구현 PRD 요구를 삭제하지 않습니다.

> 모든 결정이 `NONE`이어도 영향 판정을 완료합니다. `NONE`은 사람이 관리하는 상위 문서를 검토했지만 변경할 필요가 없다는 뜻입니다. 생성형 OpenWiki 동기화는 별도로 판정합니다.

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: UPDATE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 일일 이미지 출제, 게시 기준, 신규 문제 조리 계약과 모델·프로젝트 환경 설정을 동기화한다. 플레이 온보딩의 기존 선택·제출 규칙을 그대로 사용한다. Foodle 프로젝트의 최초 설정 절차는 운영자가 보는 런타임 계약에 추가한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

---

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

---

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 공개 12개 중 3개가 같은 사진으로 매핑되고 조합 220장이 정답을 포함한 한 번의 배치에 접수된다.
- **전제조건**: 검증된 설계도, Foodle 프로젝트를 설정할 권한, 공급자 스키마, PostgreSQL 마이그레이션.
- **성공 후 보장**: 전체 조합이 준비된 초안만 게시할 수 있고 KST 공개 게이트를 유지한다. 새 제출은 이미지 공급자 호출 없이 커밋된다.
- **중요한 실패 후 보장**: 공급자 오류·재시작에서 완료된 조합을 재사용한다. 누락 이미지 조리는 시도를 차감하지 않으며 게시 검증에서도 누락을 거절한다.
- **의도적으로 지원하지 않는 사례**: 이미 공개된 레거시 문제의 조합 일괄 재생성과 과거 자산의 프로젝트 이관.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-01, AC-02 | ADD | 단위·통합 | 221번째 정답 생성, 클릭 순서 키 불일치, 잘못된 프로젝트와 크기 | 12C3 독립 열거와 모의 공급자 요청 로그, 실제 공급자 모델 스키마 |
| AC-03, AC-04 | ADD | 통합 | 219개 게시, 누락에서 신규 생성, 시도 차감과 완료 작업 중복 | 삽입된 DB 상태, HTTP 결과, 공급자 호출 로그 |
| AC-05 | UPDATE | 단위·통합 | 구형 작업 및 게시 문제의 데이터 손상 | 기존 픽스처와 응답 |
| AC-06 | ADD | 비테스트 | 운영 소요 시간 누락, 프로젝트 오귀속 | 실제 출제 시각, 결과 파일 헤더와 Leesfield 프로젝트 자산 목록 |

### 실패와 재개 검증 사례

- 모의 공급자는 응답 유실 전에 접수한 본문 및 멱등 키를 기록한다. 지연 응답·lease 또는 프로세스 경계 후 같은 키·같은 본문으로 재접수해 하나의 공급자 배치만 확인한다. Retry-After 이전에는 작업을 미루고 확정 실패는 제한된 횟수로 같은 배치에서만 재시도한다.
- 219개, 키가 바뀐 220개, 잘못된 URL 또는 요청 ID 누락을 각각 게시에서 거절한다. 초안 생성 중 DB 쓰기 실패는 이미지 행과 초안을 함께 되돌린다. 10시 준비·22시 확인·자정 공개의 기존 워커 및 공개 시각 계약을 확인한다.
- 정오답 제출에 클릭 순서를 바꾸고 응답의 재료·정답·다른 조합 URL 비노출을 확인한다. 세 번째 기회에서 이미지 누락 또는 잘못된 주소는 시도와 이력을 유지하고 공급자 호출을 만들지 않는다.
- 공급자 상태 조회에서 각 조합의 URL과 요청 ID를 저장된 행과 대조한다. 220개 항목을 담은 배치의 모델·크기·시드·프로젝트 ID를 확인한다. 프로젝트 설정이 없거나 조회에 없는 경우에는 이미지 생성 전에 실패한다. 실제 출제에서 접수·준비 단계의 시간과 Foodle 자산 목록의 귀속을 대조한다.
- 기존 마이그레이션 픽스처의 게시 문제·플레이·미확정 작업 설정을 회귀 검증한다. 상세 PRD·아키텍처·런타임 계약 대상은 태스크의 Docs 목록과 대조했다.

### 의도적으로 제외하는 테스트

- 공급자 이미지 품질의 장기 통계와 과금 계약은 하루 실측 범위를 넘어선다.

### 검증 실행

- **구현 중**: 계약별 단위 확인, 모의 Leesfield 및 일회용 DB에서 배치 재개·게시·정오답·누락·구형 제출 확인.
- **태스크 완료 전**: `pnpm test`, `pnpm test:integration`, `pnpm build` 실행.
- **Feature 완료 전**: workflow에 설정된 `pnpm test`, `pnpm build` 및 실제 출제 근거 검토.
- **수동/UI 검증**: 기존 PostgreSQL 컨테이너에 충돌 없는 별도 DB를 만들고 마이그레이션한다. 실 API로 미래 날짜 한 건을 빈 DB에서 구동한다. 실행 시작, 설계도 저장, 이미지 접수 시작, 220개 준비, 자동 게시 등록 시점의 경과 시간을 기록한다. 세어야 하는 값은 유효한 URL, distinct 키, 요청 ID, 재시도, 프로젝트 귀속 수다. 제공자 이미지 헤더로 출력 크기를 확인한다. 기존 기준선 `cc774d5`는 정답 한 장과 조리 시점 캐시 미스 경로이며 220장 사전 출제 기준선은 정의되지 않는다. 성능 비교는 조리 외부 호출 수(구형 미스 1건 접수 및 폴링에서 신형 0건)로 검증한다. 출제 시간은 준비 단계의 1회 실측으로 기록한다.
- **전체 테스트 필요 여부**: Yes — 공통 이미지 생성과 DB 게시 및 세션 조리 경로를 변경한다.

---

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
