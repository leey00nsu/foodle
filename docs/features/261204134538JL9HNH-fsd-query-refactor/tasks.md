# Tasks: fsd-query-refactor

> 추적 정보, 태스크 목록, 완료 조건, 테스트 실행 기록을 유지합니다. 실제 태스크는 모두 태스크 목록에 두고 태스크마다 ID, 구체적인 Acceptance, Checklist를 작성합니다. 인수 조건이나 검증 경계가 서로 다른 작업은 따로 검증할 수 있도록 나눕니다.

## 태스크 규칙

- **상태**: 기본은 `[TODO]` → `[DOING]` → `[DONE]`; `workflow.agentReview.task.enabled=true`이면 `[DOING]` → `[REVIEW]` → `[DONE]`
- **구현 위임**: `workflow.agentExecution.task.enabled=true`이면 설정된 worker가 반환된 `workerContract`를 따르고 `workflow-stage` 재호출이나 재위임 없이 직접 실행하며, 프로젝트 코드와 태스크 범위 검사만 담당합니다. 메인 에이전트가 이 문서, 태스크 상태, 커밋, 승인, 원격 작업을 유지합니다.
- **태스크 공유 / 확인**:
  - `[TODO] → [DOING]`: 시작 전 태스크 제목을 공유하고 `tasks.md`에서 상태를 함께 갱신합니다
  - `[DOING] → [REVIEW]/[DONE]`: 완료 전 결과/검증을 공유하고 같은 수정에서 `Acceptance`와 `Checklist`를 함께 갱신합니다
  - `[REVIEW] → [DONE]`: 완료 전에 반환된 리뷰 Round와 fresh 태스크 리뷰 Evidence, Decision, Reviewed Head, Reviewed Tree를 기록합니다
  - 태스크 상태 변경 전에 승인이 필요한 경우는 문서화된 review checkpoint 또는 원격/파괴적 작업 직전뿐입니다.
  - 워크플로우가 요구하지 않는 standalone `OK` 승인 단계는 만들지 않습니다.
  - 해당 태스크의 `Checklist`에 unchecked 항목이 남아 있으면 `[DONE]`으로 전환하지 않습니다.
  - `workflow.agentReview.maxRounds`는 fresh 리뷰의 최대 실행 횟수입니다. 마지막 허용 Round가 `changes_requested`이면 지적을 한 번 반영하고 남은 finding과 그 결과의 target 변경을 잔여 위험으로 보존한 뒤, 추가 리뷰나 사용자 승인 없이 리뷰 게이트를 자동 완료합니다. `maxRounds=1`이면 Round 2는 없습니다. `blocked`는 자동 완료하지 않습니다.
- **PRD 매핑(권장)**: 각 태스크 라인에 `[PRD-FR-001]` 또는 `[PRD-SCOPE-V1-DESKTOP-EDITOR]` 같은 기존 PRD 요구사항 ID 태그를 추가하거나, PRD와 무관한 태스크는 `[NON-PRD]`로 표시하세요.
  - 단, `tasks.md`에서 PRD ID를 임의로 만들지 마세요. `docs/prd` 또는 상위 요구사항 문서에 먼저 정의된 ID만 참조해야 합니다.
  - 레거시 문서에 아직 PRD ID가 없다면, 먼저 원문 요구사항 문서에 ID를 backfill한 뒤 `spec.md`의 `PRD Refs`와 태스크 태그를 함께 맞추세요.
  - `[NON-PRD]`는 내부 구현 작업 전용입니다. 사용자 동작, acceptance criteria, 범위가 바뀌는 태스크라면 PRD를 먼저 backfill하고 `[PRD-...]`로 태깅하세요.
- **디자인 시스템 동기화(조건부)**: `docs/designs/design-system.md`를 변경하는 태스크는 영향 받는 디자인 문서, token/theme, 공통 UI, Storybook/workbench와 검증을 같은 task의 `Checklist`에서 추적하세요. 영향이 없는 영역은 변경하지 말고 영향 여부만 확인합니다.

---

## 로컬 추적 정보
- **문서 상태**: Approved
- **레포**: foodle
- **브랜치**: `feat/261204134538JL9HNH-fsd-query-refactor`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261204134538JL9HNH-fsd-query-refactor/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested · 비공개 조회 범위와 조리 피드백·재확인 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 28ac908c171c9cd35aca86d048b95bc6afc7089c
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 343175308abcb36a302aff01b3f94dc994f39162
  - Feature 리뷰가 확인한 project code tree SHA

---

## 태스크 엔트리 포맷

```markdown
- [TODO][PRD-FR-001] T-{feature-ref}-01 {태스크 제목}
  - Date: YYYY-MM-DD
  - Acceptance:
    - (검증 조건)
  - Checklist:
    - [ ] (서브 태스크)
  - Docs:
    - (docs 디렉터리 기준 `docs:<path>` 또는 프로젝트 루트 기준 `project:<path>` 대상을 사용하거나 이 섹션을 생략)
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -
```

> 위 예시의 `PRD-FR-001`은 가능한 `PRD-*` key 중 하나일 뿐입니다. 아직 PRD 원문에 정의되지 않았다면 태스크에 먼저 넣지 마세요.
> 처음엔 탐색/내부 작업이었더라도 제품 요구사항 변경으로 이어졌다면, `NON-PRD`로 두지 말고 PRD를 먼저 갱신한 뒤 `[PRD-...]`로 재태깅하세요.

---

## 태스크 목록

> 아래에 태스크를 추가하세요. **최소 1개가 필요**합니다.
> 태스크는 하나의 순차 리스트로 유지하고, 위에서 아래 순서 자체를 실행 우선순위로 취급하세요.
> 새 태스크 append에는 `npx lee-spec-kit task add <feature-ref> --title "..." --ref NON-PRD --acceptance "..." --check "..." --doc "docs:prd/system-architecture.md"` 사용을 우선하세요.
> 새 태스크는 마지막 기존 태스크 아래에 완전한 태스크 블록으로 추가하세요. `PRD-FR-001`이나 `PRD-SCOPE-V1-DESKTOP-EDITOR`처럼 이미 정의된 PRD key를 사용하거나, 내부 작업이면 `[NON-PRD]`를 사용합니다.
> placeholder 상태의 `Acceptance` / `Checklist`를 그대로 두지 마세요. 구체 항목이 아니면 구현을 시작하지 않습니다.
> 수동 편집이 필요하면 현재 태스크 근처가 아니라 `태스크 목록`의 마지막 기존 태스크 block 아래에만 append 하세요.

---

- [DONE][NON-PRD] T-261204134538JL9HNH-fsd-query-refactor-01 배럴 없는 FSD 경계와 재사용 로직·업무 상수 정리
  - Date: 2026-12-04
  - Acceptance:
    - 구현 있는 index 두 개는 명명하고 순수 배럴은 제거한다. 모든 소비자가 정의 파일을 직접 읽는다.
    - 관리자 공용 UI·공개 타입의 계층, 공유 게임·출제·시간 정책을 기존 값으로 정리한다.
  - Checklist:
    - [x] 배럴·잘못된 계층 import를 검사하고 단위 테스트와 타입·빌드를 실행한다. 198개 소스 파일 검사에서 배럴과 위반 0건. 단위 258개, 관련 통합 115개, 타입·빌드 통과.
  - Docs:
    - docs:agents/constitution.md
    - docs:prd/architecture-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261204134538JL9HNH-fsd-query-refactor-02 TanStack Query 기반과 랭킹·달력·관리자 원격 요청 전환
  - Date: 2026-12-04
  - Acceptance:
    - 공용 전송, 루트 QueryClient와 비플레이 원격 요청에 명시적인 재시도·갱신 정책이 있다.
    - 날짜 상세, 랭킹 등록, 어드민 편성과 검수의 기존 정상·오류·갱신 흐름을 유지한다.
  - Checklist:
    - [x] 불필요한 브라우저 자동 재전송, 지연 응답과 429를 확인한다. 단위 120개·관련 PostgreSQL 통합 111개와 타입 검사 통과. 격리 브라우저에서 날짜 취소·8초 기한, 429, 재연결 자동 POST 0회, 연속 클릭 1회와 관리자 갱신을 확인했다.
  - Docs:
    - docs:prd/architecture-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261204134538JL9HNH-fsd-query-refactor-03 오늘 문제와 조리의 Query 전환 및 플레이 Zustand 전환
  - Date: 2026-12-04
  - Acceptance:
    - 플레이 화면은 좁은 selector를 사용하며 서버 데이터와 UI 상태가 각 소유 모듈에 있다.
    - 조리 중 이동, 응답 유실, 자정, 새로고침 복원, 레거시 문제와 저장 형식이 유지된다.
  - Checklist:
    - [x] 스토어와 복구 테스트, 전체 자동 검사와 플레이 브라우저 시나리오를 실행한다. 초안, 세션 교체, 202 상태 재확인과 KST 전환을 확인했다.
  - Docs:
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-261204134538JL9HNH-fsd-query-refactor-04 남은 업무 리터럴과 미사용 값 전수 정리
  - Date: 2026-12-05
  - Acceptance:
    - 앱·서버·워커와 운영 설정의 이름 없는 업무 규칙과 제약을 조사하고 책임 모듈의 상수로 정리한다.
    - 미사용 값과 그 사용 경계를 정적 분석 및 참조 확인으로 확인해 제거한다. 제품 동작과 레거시 호환성은 동일하다.
  - Checklist:
    - [x] 동적·프레임워크 진입과 과거 저장 데이터 호환성을 확인했다. 미사용 정적 검사 0건, 단위 269개와 격리 PostgreSQL 통합 147개, 타입 검사와 프로덕션 빌드가 통과했다.
  - Docs:
    - docs:prd/architecture-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

## Repository Knowledge (완료 비차단)

- **Policy**: `.lee-spec-kit.json`의 `experimental.openwiki`에서 파생
- **Lifecycle**: Feature 완료는 OpenWiki를 기다리지 않습니다. `knowledge ci`가 만든 예약/수동 CI가 통합된 project revision에서 저장소 단위 Knowledge를 갱신하며, 상태는 해당 workflow 실행과 PR에서 별도 확인합니다.
- **Output**: 생성 Wiki와 OpenWiki 실행 metadata는 Feature 커밋·리뷰에 넣지 않습니다.

---

## 완료 조건

> ⚠️ 아래 항목은 **최종 확인 체크리스트**입니다. 실제로 확인/실행한 뒤에만 체크하세요.

- [x] 모든 태스크가 `[DONE]`이며, 각 태스크의 `Acceptance` 검증 및 `Checklist` 체크 완료 <!-- lee-spec-kit:completion:all-tasks -->
- [x] 테스트 실행 및 통과 (아래에 명령어/결과 기록) <!-- lee-spec-kit:completion:tests -->
- [x] 최종 결과를 공유했고, 필요한 사용자 확인을 문서화된 workflow checkpoint 기준으로 기록함 <!-- lee-spec-kit:completion:final-outcome -->

- 구현 결과 승인 (2026-12-05 KST) — 사용자가 A를 선택했다. 로컬 `main` 병합은 별도 승인 단계에서 결정한다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test` | 2026-12-05 | 269개 통과 |
| `pnpm test:integration` | 2026-12-05 | 격리 PostgreSQL 147개 통과 |
| `pnpm exec next typegen`, `pnpm exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters` | 2026-12-05 | 타입 및 미사용 지역 선언 검사 통과 |
| `pnpm build` | 2026-12-05 | 프로덕션 빌드 성공 |
| `pnpm audit --prod` | 2026-12-05 | 알려진 취약점 0건 |
| `pnpm dlx knip --config <임시 설정> --include files,exports,types --no-progress` | 2026-12-05 | 앱 라우트·프록시, CLI, 테스트 진입점에서 미사용 파일·export·타입 0건 |
| `pnpm exec drizzle-kit export --config drizzle.config.ts` | 2026-12-05 | 기준선과 스키마 SQL 바이트 일치 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.


- 통합 검사는 Docker Compose의 PostgreSQL 17을 사용했고 각 테스트가 만든 임시 DB에서 격리했다. 코드 기준선은 단위 258개 및 통합 145개였다.
- 격리한 어제·오늘·내일 문제와 로컬 프록시에서 선택 초안 두 개를 새로고침으로 복원했다. 브라우저에 구형 202 응답을 전달해 같은 ID의 GET으로 결과에 이동함을 확인했다. 조리 중 기록 경로 이동과 제어 KST 자정에서 완료 결과가 제 날짜에 한 번 저장됐고, 새 문제 또는 현재 경로가 유지됐다. 세 시나리오에서 의도한 POST 세 건과 202 뒤 GET을 확인했다.
- 별도 태스크 브라우저 검증에서 랭킹 429와 재연결, 달력 날짜 전환과 8초 시간 제한, 관리자 편성·검수 갱신을 모의 응답으로 확인했다.
- 리뷰 반영 코드 `783f7b108e5e0948ade51b168af78253ce58daf2`에서 타입·빌드·전체 테스트를 다시 실행했다. 프로덕션 빌드의 격리 브라우저에서 정답을 열고 랭킹을 등록한 뒤 달력의 내 순위를 확인했다. 상세가 열린 채 세션을 교체해도 이전 응답이 정답 또는 내 순위를 다시 보여주지 않음을 확인했다. 쿠키가 분리된 두 주소로 각각 접근해 한쪽만 완료한 뒤 다른 쪽의 결과 URL은 새 플레이로 돌아감을 확인했다.
- 태스크 04 코드 `77b3286`의 격리 브라우저에서 초안 복원, 202 응답의 GET 복구, 조리 중 이동과 KST 자정 전환, 달력 공개 범위와 내 순위, 랭킹 429 이후 수동 재시도, 관리자 편성·검수 갱신을 다시 확인했다. 마이그레이션 컨테이너가 임시 DB에 SQL을 적용했고 해당 코드의 워커 컨테이너가 정상 기동·종료했다.

<!-- lee-spec-kit:workflow-sync sha256:0767b929df770738a830616ed5d6e2f303c101e4cb512f24137525421f575e56 -->
