# Tasks: daily-combination-image-prompts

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

- **변경 비교**: [As-Is / To-Be](artifacts/change-report.html)
- **문서 상태**: Approved
- **레포**: foodle
- **브랜치**: `feat/QJP7ZNS86QK6-daily-combination-image-prompts`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: artifacts/blueprint-feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 3d9ef681c93b7f0080b3fac5670f3f3d093b7a0d
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 981c61c1fc6e57753755cc6a4f2cbb53f0521ebc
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

01–06은 기존 설계의 구현 이력이다. 개정 명세는 07–09에서 구현·검증한다. 05의 고정 카탈로그와 아이콘은 재사용한다.

> 아래에 태스크를 추가하세요. **최소 1개가 필요**합니다.
> 태스크는 하나의 순차 리스트로 유지하고, 위에서 아래 순서 자체를 실행 우선순위로 취급하세요.
> 새 태스크 append에는 `npx lee-spec-kit task add <feature-ref> --title "..." --ref NON-PRD --acceptance "..." --check "..." --doc "docs:prd/system-architecture.md"` 사용을 우선하세요.
> 새 태스크는 마지막 기존 태스크 아래에 완전한 태스크 블록으로 추가하세요. `PRD-FR-001`이나 `PRD-SCOPE-V1-DESKTOP-EDITOR`처럼 이미 정의된 PRD key를 사용하거나, 내부 작업이면 `[NON-PRD]`를 사용합니다.
> placeholder 상태의 `Acceptance` / `Checklist`를 그대로 두지 마세요. 구체 항목이 아니면 구현을 시작하지 않습니다.
> 수동 편집이 필요하면 현재 태스크 근처가 아니라 `태스크 목록`의 마지막 기존 태스크 block 아래에만 append 하세요.

---

- [DONE][PRD-FR-008] T-QJP7ZNS86QK6-daily-combination-image-prompts-01 조합 열거, 영문 묘사 검증과 영속 스키마
  - Date: 2026-11-30
  - Acceptance:
    - 12개 고유 ID의 순서 무관 조합 220개, 동일 유형 선택 및 떡 없는 조합을 독립 테스트로 검증한다.
    - OpenAI 묶음의 누락·중복·알 수 없는 키·고르지 않은 재료를 거절하고, 허용 토큰에 서버의 식재료·공통/촬영 문구를 대입해 저장 가능한 영어 프롬프트를 만든다.
  - Checklist:
    - [x] 서버 전용 조합 유틸리티, 기존 OpenAI Responses 전송·파싱 재사용, authoring/puzzle nullable JSONB 및 버전 마이그레이션을 구현한다.
    - [x] 단위 테스트와 적용 가능한 PostgreSQL 마이그레이션 검증을 실행한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-QJP7ZNS86QK6-daily-combination-image-prompts-02 워커·플레이에 조합 프롬프트 연결 및 실제 미리보기 검증
  - Date: 2026-11-30
  - Acceptance:
    - 기존 세대는 그대로 이어지고 새 세대는 묶음을 재개해 220개가 확정된 뒤에만 목표와 게시를 진행한다.
    - 정답 및 오답 조합에 저장 프롬프트, 설정 고정, 캐시와 실패 처리, 공개 비노출을 적용하고 모의 공급자 통합 테스트를 통과한다.
    - 기존 데이터와 격리된 떡볶이 미리보기에서 실모델로 기존 정답·새 정답·우동면 조합을 같은 시드로 비교하고 사용자에게 전달한다.
  - Checklist:
    - [x] 출제 진행, 게시 검증, 신규·구형 플레이 경로 및 KST 자동 게시 경계를 연결하고 통합 검증한다.
    - [x] PRD, 아키텍처, 런타임 계약을 동기화한다.
    - [x] 실제 미리보기와 비교 이미지를 준비하고 기본 로컬 DB와 격리를 확인한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-QJP7ZNS86QK6-daily-combination-image-prompts-03 조합 프롬프트의 재료 형태와 조리 맥락 보강
  - Date: 2026-11-30
  - Acceptance:
    - 선택한 재료와 공통 요소의 정체성을 지키며 한 그릇의 조리 방식, 형태·익힘, 소스 코팅과 놓이는 위치를 읽을 수 있도록 실제 프롬프트를 보강한다.
    - 고르지 않은 후보와 새로운 음식, 촬영 요소를 넣은 출력은 거절하고 기존 저장 프롬프트를 계속 읽을 수 있다. 메뉴별 분기 없이 데이터가 다른 두 요리에 같은 생성·검증 규칙을 적용한다.
    - 기존 기준과 동일한 Leesfield 모델·시드로 220개를 준비한 떡볶이 미리보기, 새 정답과 우동면 시도의 비교를 검증한다.
  - Checklist:
    - [x] 영문 묘사 생성·검증과 실존 떡볶이의 근거 태그를 보강하고 단위 및 통합 테스트를 실행한다.
    - [x] 격리 DB와 실제 OpenAI·Leesfield로 사용자 미리보기를 갱신하고 실제 프롬프트·사진을 제공한다.
  - Docs:
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-QJP7ZNS86QK6-daily-combination-image-prompts-04 조리 과정이 만든 형태와 재료 관계를 조합 프롬프트에 반영
  - Date: 2026-11-30
  - Acceptance:
    - 모든 메뉴에 형태·조리 과정·조리 후 상태·재료 간 관계를 연결하는 같은 규칙을 적용한다.
    - 떡볶이 정답은 함께 끓여 농축된 양념, 짧은 원통의 단면, 휘거나 접힌 어묵과 부분적으로 잠긴 달걀을 묘사한다. 떡 없는 조합은 떡과 떡 전분을 묘사하지 않는다.
    - 기존 저장 프롬프트와 고정 장면을 유지하고, 실제 모델에서 기존 프롬프트·사용자 제공 문장·새 조합 절차로 생성한 목표와 우동면 시도를 비교한다.
  - Checklist:
    - [x] 공통 LLM 요청과 검증, 출처가 확인된 형상·조리 단서, 떡 없는 조합과 다른 조리 유형의 회귀 테스트를 보완한다.
    - [x] 격리 미리보기 출제와 실제 이미지 비교를 확인한다.
  - Docs:
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-QJP7ZNS86QK6-daily-combination-image-prompts-05 첨부 120종 재료 카탈로그와 고정 아이콘 적용
  - Date: 2026-11-30
  - Acceptance:
    - 신규 출제의 정답과 오답 후보 12개는 첨부의 120개 재료로만 구성되며 키별로 확정한 투명 아이콘을 사용한다.
    - 출제 API가 재료 이름을 숨기는 동안 공개 이미지 경로에서도 이름을 추측할 수 있는 키를 노출하지 않는다. 지난 문제와 진행 중인 출제의 아이콘을 계속 읽는다.
    - 목록에 없는 정답은 같은 재료·상태가 입증되는 항목만 매핑한다. 출제 가능한 실존 메뉴 풀과 한 달 중복 제외의 양립을 검증한다.
  - Checklist:
    - [x] 공용 카탈로그 120개, 고정 이미지 120개와 무작위 출제 후보·게시 흐름을 연동한다.
    - [x] 기존 문제 호환, 아이콘 경로·디코딩, 허용 목록 밖 ID 거절과 월간 출제 검증을 실행한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-QJP7ZNS86QK6-daily-combination-image-prompts-06 실제 출제에서 조합별 유효 문장 보존과 누락 재시도
  - Date: 2026-11-30
  - Acceptance:
    - 한 조합의 문장이 유효하지 않아도 다른 유효 문장을 보존하고, 누락된 조합만 다음 요청에 포함한다. 키가 중복되거나 요청 밖인 응답은 저장하지 않는다.
    - 새 출제는 검증된 프롬프트 220개와 정답 사진까지 준비해야 공개되며 기존 작업과 게시 문제의 동작은 유지한다. 격리 DB에서 새 루트의 실제 OpenAI 및 Leesfield 출제를 확인한다.
  - Checklist:
    - [x] 실모델 응답에서 재현된 재시도 병목을 해결하고 주어진 날짜의 KST 22시 점검 이전에 처리할 수 있도록 기한과 요청을 조정한다.
    - [x] 부분 성공·재개, 부적합 키, 미완성 게시 차단을 통합 검사하고 격리 DB 실모델 출제 결과를 기록한다.
  - Docs:
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-QJP7ZNS86QK6-daily-combination-image-prompts-07 하루치 문제 설계도 생성과 슬롯 없는 120종 후보 검증
  - Date: 2026-11-30
  - Acceptance:
    - 메뉴·베이스·촬영 장면·정답 3개·후보 12개를 한 날짜별 LLM 설계도로 생성한다. 실존 메뉴, 직전 한 달 제외 및 120종 카탈로그를 확인한다.
    - 카탈로그 키, 중복, 정답의 부분집합, 베이스와 후보 충돌을 검증하고 고정 아이콘 12개를 연결한다.
  - Checklist:
    - [x] 설계도 스키마·공급자 클라이언트·예약 데이터와 아이콘 검증을 구현하고 잘못된 설계도 및 예약 중복을 검증한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-QJP7ZNS86QK6-daily-combination-image-prompts-08 공통 조합기로 목표 출제와 요청 시 Leesfield 생성 연결
  - Date: 2026-11-30
  - Acceptance:
    - 검증한 설계도로 정답 이미지만 사전 생성하고 오답 미적중은 실제 제출에서 생성한다. 과거 버전, 캐시, 시도 기록, 실패 처리를 유지한다.
    - 클릭 순서를 바꿔도 조합과 요청이 같다. 조합별 OpenAI 호출과 일괄 이미지 생성은 수행하지 않는다.
  - Checklist:
    - [x] 버전 저장 및 공통 조립기를 출제·플레이에 연결하고 마이그레이션, KST 공개 경계와 공급자 호출 횟수를 검증한다.
  - Docs:
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-QJP7ZNS86QK6-daily-combination-image-prompts-09 다섯 음식 분류의 실출제 미리보기와 사용자 확인 요청
  - Date: 2026-11-30
  - Acceptance:
    - 격리 DB와 3001에서 한식·중식·양식·일식·디저트 한 문제씩 열고 직접 플레이할 수 있다. 메뉴별 프롬프트 보강과 사진 선별 없이 첫 목표 사진과 실제 영문을 제공한다.
  - Checklist:
    - [x] 분류별 미리보기와 제출 경로를 기술적으로 확인하고, 다섯 문제가 준비되면 사용자에게 사진과 플레이 경험 확인을 요청한다.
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

- 구현 결과 승인 (2026-11-30 KST): 사용자가 구현 결과 승인 단계에서 `A`를 선택했다. 로컬 `main` 병합 승인은 별도로 받는다.

### 테스트 실행 기록

아래 기록은 이전 조합별 설계와 고정 카탈로그의 검증 결과다. 개정 설계도와 사전 생성 없는 경로의 검증은 승인 후 추가한다.

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test` | 2026-11-30 | 199 단위 테스트 통과 |
| `pnpm exec tsc --noEmit` | 2026-11-30 | 통과 |
| `pnpm build` | 2026-11-30 | 프로덕션 빌드·TypeScript 통과 |
| `pnpm test:integration` | 2026-11-30 | 격리 PostgreSQL과 모의 공급자로 99개 통과 |
| 검토 보완 후 저장 맵 재검증 | 2026-11-30 | 초기판·보강판 220개씩 유지, 추가 음식과 재료 나열 응답의 생성·조회 경로 거절 |
| 격리 로컬 미리보기 실사용 검증 | 2026-11-30 | 실제 OpenAI 떡볶이 220개와 짜장면 정답 묶음 10개, Leesfield의 새 떡볶이 목표·우동면 시도, 동일 모델·시드·출력 설정, 원본 DB 보존. Chrome에서 실제 비교 이미지 확인 |
| `pnpm test:integration tests/integration/puzzle-authoring.test.ts tests/integration/game-api.test.ts` | 2026-11-30 | T1 검증 74개 통과 |
| `pnpm db:migrate` | 2026-11-30 | 격리 PostgreSQL 17에서 성공. 기존 0016 행 보존, 0017·0018 적용 및 JSONB 220개 저장을 확인함 |

| 신규 카탈로그 실물·HTTP 검증 | 2026-11-30 | 첨부 목록 120개와 WebP 원본 일치, 격리 DB 실제 OpenAI 비빔밥 12개 후보와 Leesfield 목표 생성, 고정 아이콘 120개 HTTP 200 및 비공개 이름 12개 확인. 미리보기 조합은 검증용 문장을 사용함. |

| 실모델 조합 재시도와 다섯 요리 | 2026-11-30 | 기존 동일 묶음 재실행은 30/220에서 기한 만료. 수정 후 실제 10개 중 7개를 유지하고 누락 3개만 재요청해 첫 묶음 완료. 이후 재시작에도 검증된 문장을 보존. 실제 목표 사진 5장과 정답 제출, 비빔밥 오답 실제 생성 검증. 전체 220개 사전 생성·게시의 새 경로는 모의 공급자 통합 테스트에서 검증했으며 실제 공급자 220개 검증은 별도 격리 DB에서 진행 중. |

| 설계도 예약 실호출 | 2026-11-30 | 격리 DB에서 OpenAI 요청 본문에 공식 120개 키와 한·영 이름을 확인했다. 다섯 분류의 12개 후보 설계도를 저장했다. 설계도 요청은 총 18회였고, 일식은 11번째에 검증을 통과했다. 통합 검사에서는 동시 예약·별칭 충돌과 구버전 마이그레이션을 확인했다. |

| 설계도 목표·조합 실행 | 2026-11-30 | 다섯 실제 설계도를 그대로 재개해 목표 사진만 각 1장 생성했다. 공급자 요청 본문의 모델·시드·프롬프트와 게시 데이터를 대조했다. 3001에서 다섯 정답이 기존 목표를 재사용했고 한식의 캐시 미적중 오답이 실제 사진을 반환했다. |

| 다섯 분류 사용자 확인 | 2026-11-30 | 다섯 목표 이미지를 3001 브라우저에서 열었고, 모바일 폭에서 이미지 5장을 읽었다. 사용자가 다섯 문제를 확인하고 정답 이미지가 잘 나왔다는 의견을 남겼다. |

| 독립 검토 보완 | 2026-11-30 | 애호박을 가리키는 courgette가 공통 베이스나 다른 후보 설명에 섞인 두 사례의 거절과, 구형 슬롯 초안을 반려한 뒤 같은 방식으로 새 목표가 생성되는 회귀 사례를 확인했다. FR-005와 FR-008을 실행 경로에 맞췄다. |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:4ef6f59f8e75c15f475fbdb70ced24a2ba2ed938cae783f2d7c27764d74e037f -->
