# Tasks: puzzle-visual-quality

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
- **브랜치**: `feat/261210060820QBR8WH-puzzle-visual-quality`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested · 검수 사진·배치 요청과 롤백 경계 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 84e22c45e7906c9a29360c374fda2bd51380ec5c
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 86918c72dcecd5bc684ed23f20708a3a784f7a20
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

- [DONE][PRD-FR-005] T-261210060820QBR8WH-puzzle-visual-quality-01 공통 음식 베이스 설계와 이미지 검수 계약 구현
  - Date: 2026-12-10
  - Acceptance:
    - 모든 메뉴의 신규 품질 설계 요청은 공통 음식 구조를 먼저 정하고 가까운 오답 3개를 순서로 연결한다. 기존 저장 설계의 형식과 필드 검증을 유지한다.
    - 대표 조합 4개의 정답 교집합이 3·2·1·0이며, 이미지 4개와 판정 사유를 받는 검수 및 같은 메뉴 보정 요청을 지원한다.
  - Checklist:
    - [x] 설계 프롬프트, 대표 조합, 이미지 응답 계약 단위·요청 테스트
  - Docs:
    - docs:prd/foodle-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-261210060820QBR8WH-puzzle-visual-quality-02 대표 이미지와 나머지 조합의 두 단계 배치 준비
  - Date: 2026-12-10
  - Acceptance:
    - nullable 검수 상태를 저장하고 활성 배치의 정확한 키만 제출·조회·재시도한다. 4장과 216장의 합으로 220장을 봉인한다.
    - 기존 단건·단일 배치 입력과 조합 캐시를 호환한다.
  - Checklist:
    - [x] 마이그레이션, 조합 분할·수락·재개 및 기존 게시 검사
  - Docs:
    - docs:prd/architecture-overview.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-001] T-261210060820QBR8WH-puzzle-visual-quality-03 출제 워커의 이미지 검수와 자동 보정·운영 복구 연결
  - Date: 2026-12-10
  - Acceptance:
    - 신규 회차는 승인 전 216장을 제출하지 않는다. 품질 탈락 시 같은 메뉴를 한 번 보정하고 다시 탈락하면 게시하지 않는다.
    - 통신 복구와 품질 탈락을 구분해 운영자가 사유를 확인하고 기존 재시도 경로를 사용한다. 관리자 원본 복구와 기존 작업 호환을 보존한다.
  - Checklist:
    - [x] 격리 통합 테스트로 통과·보정·유실·탈락·재개·KST 게시 확인
  - Docs:
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-261210060820QBR8WH-puzzle-visual-quality-04 완성 요리 우선 설계와 목표 사진 기준 보강
  - Date: 2026-12-10
  - Acceptance:
    - Luna가 흔한 한 가지 완성 요리를 설계하고, 기본 재료·곁재료·음식에 맞는 그릇과 플레이팅을 그린 뒤 선택 재료 셋을 지정한다.
    - 정답 사진 한 장의 메뉴 완성도를 조합 비교 전에 평가하고, 자연스러운 담음새와 과장된 단서를 구분한다.
  - Checklist:
    - [x] 최초·보정·검수 요청 계약과 조립 예시를 확인하고 비빔밥 목표 사진을 실제로 비교한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-261210060820QBR8WH-puzzle-visual-quality-05 대표 요리명·서빙 형태로 이미지 프롬프트 시작
  - Date: 2026-12-10
  - Acceptance:
    - 모든 신규 설계와 보정에서 실제 메뉴의 영문명과 대표적인 서빙 형태를 음식 베이스의 첫 문장에 쓰고, 선택과 무관한 재료·배치로 메뉴 형태를 설명한다.
    - 선택 재료의 역할과 기존 설계·배치 및 채점 계약을 유지하고 기존 비빔밥과 동일한 모델·시드·출력 규격으로 새 목표 사진을 비교한다.
  - Checklist:
    - [x] 초기·구조 교정·사진 보정의 영문 요청 계약, 조립 프롬프트 순서, 실제 비빔밥 비교 확인.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-261210060820QBR8WH-puzzle-visual-quality-06 재료 위치 충돌을 방지하고 같은 역할 조합을 먼저 검수
  - Date: 2026-12-10
  - Acceptance:
    - 신규 설계의 각 후보를 시각적 역할과 위치로 배정하고, 아무 세 후보를 골라도 각 재료가 겹치지 않는 프롬프트를 조립한다.
    - 신규 세대는 대표 4장과 위치 충돌을 검사하는 추가 1장을 통과한 뒤 남은 215개를 생성한다. 기존 4장 및 단일 배치는 저장된 본문과 이미지로 복구한다.
  - Checklist:
    - [x] 구조화 응답, 220개 조립, 기존 4/216과 신규 5/215, 재시작·운영 교체·공개 시각을 검증한다.
    - [x] 월말 비교표의 KST 22일, 날짜별 대표 4장, 원본·미리보기 구분, 날짜별 판정을 확인한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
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

- **구현 승인** · 2026-12-10 KST, 위치 분산·대표 5장 검수의 구현과 검증 결과를 확인한 사용자가 `A`를 선택했다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test` | 2026-12-10 | PASS · 단위 297개. |
| `FOODLE_INTEGRATION_ADMIN_URL=<격리 PostgreSQL> pnpm test:integration` | 2026-12-10 | PASS · 전체 187개. 새 검수 5장·후속 215장과 기존 4장 복구를 포함한다. 최종 보정 지시 변경 후 관련 통합 2개도 통과. |
| `pnpm exec tsc --noEmit --incremental false` 및 `pnpm build` | 2026-12-10 | PASS · 타입 및 프로덕션 번들. |
| `pnpm db:migrate` | 2026-12-10 | PASS · 격리 PostgreSQL 17, visual_review nullable JSONB 확인. |
| Leesfield 및 GPT-6 Luna 실응답 | 2026-12-10 | PASS · 완성 요리 지시로 비빔밥 최초·보정 사진 각 4장과 실제 모델 판정, 쌀국수와 치즈케이크 설계도 확인. 서빙 형태를 첫 줄에 배치한 자동 설계 대표 4장과 정답 구성을 통제한 돌솥 사진 1장을 같은 시드로 생성. 220장 전체 흐름은 모의 공급자로 검증. |
| 신규 설계·사진 검수 요청 실응답 | 2026-12-10 | PASS · Luna 설계·보정·5장 판정 응답 확인. Space 실제 사진은 정답 사진 개별 통과와 조합 전체 보완 판정. [생성·검수 기록](artifacts/placement-live-smoke.json). |
| 월말 검수표 | 2026-12-10 | PASS · KST 22일, 대표 사진 88장과 별도 같은 역할 조합 22장, 원본 비빔밥 비교 및 재생성 5장. 날짜별 판정·요청 본문과 시드 검증. |
| 이전 버전 롤백 경계 | 2026-12-10 | PASS · 격리 Compose 워커 비활성, 공개 조회 200, 관리자 및 내부 출제 503. |
| 비교 HTML 브라우저 | 2026-12-10 | PASS · 데스크톱 좌우와 390px 세로 배치 확인. 서빙 형태 비교 구간과 전체 27개 이미지 링크 HTTP 200. |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:5f0230c156f4f135c62b27b2f84c8c101a71c13958d7b0709beff82a9c274a47 -->
