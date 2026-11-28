# Tasks: leement-play-screen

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
- **브랜치**: `feat/ENAWKSXBZF66-leement-play-screen`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/ENAWKSXBZF66-leement-play-screen/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 88164264710f95512f8cf76808ee612c9cd5026f
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: cd42a3572189be1a8e2cb4ec6f43404349f4f898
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

- [DONE][PRD-FR-001][PRD-FR-002][PRD-FR-003][PRD-FR-006] T-ENAWKSXBZF66-leement-play-screen-01 Leement 플레이 화면과 풀이 상태 연결
  - Date: 2026-11-28
  - Acceptance:
    - 목표 이미지, 슬롯별 선택과 3회 진행, 비동기 로딩, 시도 이력과 결과의 한 화면 흐름이 동작한다.
    - 모바일과 데스크톱, 사용자별 복원과 네트워크 오류를 검증한다.
  - Checklist:
    - [x] 실제 Leement 테마와 registry 컴포넌트 및 셰프 브랜드 에셋을 적용한다.
    - [x] 오늘 문제, 비동기 제출·조회, 상태 복원과 정답 결과를 연결한다.
    - [x] 단위·통합·빌드와 두 화면 크기의 브라우저 검증을 완료한다.
  - Docs:
    - docs:prd/runtime-contract.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-004][PRD-FR-005][PRD-FR-008] T-ENAWKSXBZF66-leement-play-screen-02 요리 이미지 프롬프트를 음식 태그로 제한
  - Date: 2026-11-28
  - Acceptance:
    - Leesfield에 보내는 prompt는 선택한 음식 태그를 슬롯 순서대로 쉼표로 이어 붙인 문자열과 정확히 일치한다.
    - 새 생성과 캐시는 음식 태그 작성 규칙을 사용하고, 예전 요청의 조명·배경 등 공통 프롬프트를 재사용하지 않는다.
  - Checklist:
    - [x] 유저 생성, 정답 레시피 구성, 시드와 공용 음식 태그 조립 규칙을 연결한다.
    - [x] 가짜 Leesfield의 실제 요청 본문을 검사하고 이전 캐시와 새 조합의 분리를 검증한다.
    - [x] PRD와 런타임 계약에 출제와 생성의 음식 태그 규칙을 기록한다.
  - Docs:
    - docs:prd/foodle-prd.md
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
- [x] 구현과 검증 진행을 공유했고 사용자가 로컬 워크플로우 자동 진행을 승인함 <!-- lee-spec-kit:completion:final-outcome -->

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test` | 2026-11-28 | PASS. 단위 37건. 폐기된 정답 후보가 슬롯을 잠그지 않는지 확인했다. |
| `pnpm test:integration` | 2026-11-28 | PASS. PostgreSQL·HTTP 25건. 정확한 음식 태그 본문, 잘못된 음식 태그 사전 차단, 레거시 생성 차단·이력 보존을 포함한다. |
| `NEXT_TELEMETRY_DISABLED=1 pnpm build` | 2026-11-28 | PASS. 프로덕션 빌드와 타입 확인. |
| 로컬 프로덕션 앱과 브라우저 검수 | 2026-11-28 | 1440px·390px 레이아웃과 이미지, 레시피 공개, 동일 제출 UUID의 시도 1회, 맞힌 슬롯 고정, 3회 실패, 준비 중, 재시도, 서버 날짜 변경을 확인했다. 키보드로 도움말·결과 대화상자, 태그 선택과 제출을 검증했다. 동작 줄이기는 CSS 확인, 이전 문제 응답 거절은 단위 검증으로 확인했으며 두 케이스의 브라우저 재현은 하지 않았다. |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:409a97f945d5991d43008c2e067637e1982daea0ce9825a1225927318e28c266 -->

로컬 통합 `33b0937`과 작업 공간 정리를 확인했다. 통합 커밋이 두 태스크 전환을 한 커밋에 포함하므로, 각 태스크의 별도 완료 커밋은 보존된 Feature 이력 `35f6306`에서 확인한다. 통합 뒤 Compose PostgreSQL의 마이그레이션도 적용했다.
