# Tasks: result-feedback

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
- **브랜치**: `feat/261207063711QJ29ZG-result-feedback`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261207063711QJ29ZG-result-feedback/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested · 후속 마이그레이션 검사, 초안의 탭 복귀, 운영 문서 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: d76cde4dc1eb3d7706823bbebd3123c8e99fa762
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 3c38566d16a7635f57ea188166be94e6fc26185c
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

- [DONE][PRD-FR-007] T-261207063711QJ29ZG-01 의견 접수 저장소와 공개 제출 경로
  - Acceptance:
    - 완료·실패 결과의 유효한 의견을 저장하고 유효하지 않은 요청에는 접근·형식 오류만 반환한다. 같은 세션과 요청 ID의 동시 재전송은 한 건을 남긴다.
    - 운영자 목록 서비스는 요리 정보와 본문, 접수 시각을 안정적으로 페이지 조회한다.
  - Checklist:
    - [x] 전용 테이블과 Drizzle 마이그레이션을 추가하고, 세션 검사와 재전송 방지 저장 경로를 구현한다.
    - [x] 의견 제출·운영 조회 통합 검사와 코드 확인을 완료한다.
  - Docs:
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md

- [DONE][PRD-FR-007] T-261207063711QJ29ZG-02 결과 의견 모달과 운영자 접수 화면
  - Acceptance:
    - 결과 공유 아래에서 KO/EN 의견을 작성하고 접수 확인을 보며, 실패 시 같은 글로 재시도할 수 있다.
    - 운영자만 접수 메뉴에서 원문과 요리를 조회하고, 공개 결과나 전체 순위에서 저장된 원문이 드러나지 않는다.
  - Checklist:
    - [x] 두 언어의 결과 모달과 개인정보 안내, 어드민 접수 메뉴와 목록을 연결한다.
    - [x] 격리된 서버에서 공개 모달과 운영 조회 경로를 브라우저로 검증한다.
  - Docs:
    - docs:prd/foodle-prd.md

- [DONE][PRD-FR-007] T-261207063711QJ29ZG-03 결과 공유와 하단 버튼 가로 배치
  - Date: 2026-12-07
  - Acceptance:
    - 플레이 결과의 공유 버튼은 윗줄 전체를 쓰고, 게임판으로 돌아가기와 의견 전달하기를 아래에 왼쪽·오른쪽 순서로 같은 너비로 표시한다.
    - 한국어·영어 모바일에서 버튼을 누를 수 있고 공유 패널과 의견 모달이 정상적으로 열린다.
  - Checklist:
    - [x] 공유 영역과 하단 두 버튼의 배치를 변경한다.
    - [x] 한국어·영어의 화면 폭과 동작을 브라우저에서 확인한다.
  - Docs:
    - docs:prd/foodle-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

---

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

- 구현 결과 승인 (2026-12-07 KST) — 사용자가 `A`를 선택했다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test:integration tests/integration/result-feedback.test.ts` | 2026-12-07 | PASS · 격리 PostgreSQL 5개 |
| `pnpm exec tsc --noEmit` | 2026-12-07 | PASS · 의견 접수와 운영 조회의 타입 확인 |
| `pnpm test` | 2026-12-07 | PASS · 267개 |
| `pnpm build` | 2026-12-07 | PASS · 실서비스 빌드, 새 공개 제출과 어드민 경로 포함 |
| `pnpm test:integration` | 2026-12-07 | PASS · 격리 PostgreSQL 169개. 후속 마이그레이션을 반영해 재실행 |
| 격리 브라우저 E2E | 2026-12-07 | PASS · 클리어·3회 실패, 360px 모달, KO/EN, 탭 복귀 후 모달과 초안 복원, 재전송 및 운영 조회, 320·390·1024px 하단 버튼 배치와 조작 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:4b83c259c17778599a026eb58069a04be0b4f56b9bce93a5daaf7d60b33eb206 -->
