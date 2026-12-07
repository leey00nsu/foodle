# Tasks: ingredient-catalog-refresh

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
- **브랜치**: `feat/261207160849VEM9FC-ingredient-catalog-refresh`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested · 롤백과 공개명 문서를 일치시키고 검증 근거를 연결
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: ccd70a3c02c581a376a45bd4f60b02dd25b1a628
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 8dc30fd72fee56c0928f04082df45009ecb24b2c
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

- [DONE][PRD-FR-004] T-261207160849VEM9FC-01 카탈로그 v2 데이터와 대표 아이콘
  - Acceptance:
    - v1을 그대로 보존하며 검수표대로 120종의 v2 한·영 이름과 키를 제공한다.
    - 새 재료 3개와 수정 2개의 대표 그림은 48px에서 구별되며 격리 검수 예시에 연결한다.
  - Checklist:
    - [x] v2 데이터와 5종 에셋, 버전 레지스트리 작성.
    - [x] 중복·아이콘과 양 버전의 데이터 정의 확인.
  - Docs:
    - docs:prd/foodle-prd.md

- [DONE][PRD-FR-008] T-261207160849VEM9FC-02 출제 예약과 게시 카탈로그 버전
  - Acceptance:
    - v2 신규 설계와 v1 초기 예약의 교정·재시도·복구가 각각의 목록을 쓴다.
    - 할당된 준비 이미지와 KST 게시가 재시작 후에도 이어진다.
  - Checklist:
    - [x] 저장 버전, OpenAI 요청과 검증, 편성·검수·배치 복구에 버전 연결.
    - [x] 격리 PostgreSQL에서 예약, 누락 보충, 자정, 재시작과 지원하지 않는 버전 확인.
  - Docs:
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md

- [DONE][PRD-FR-005] T-261207160849VEM9FC-03 회차별 플레이·관리자 표시와 혼합 버전 검증
  - Acceptance:
    - 기존·신규 플레이 조합 및 결과와 달력에서 해당 회차의 이름·아이콘·캐시를 유지한다.
    - 관리자 재료 조회와 메뉴 추천에서 같은 활성 카탈로그를 조회한다.
  - Checklist:
    - [x] 플레이·공개명·관리자 버전 연동과 개인정보·정답 노출 경계 검증.
    - [x] 네 가지 격리 화면 샘플과 전체 회귀 및 활성 버전 전환 확인.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md

- [DONE][PRD-FR-004] T-261207160849VEM9FC-ingredient-catalog-refresh-01 범용 재료 통합과 픽셀 아이콘 및 관리 기준 추가
  - Date: 2026-12-08
  - Acceptance:
    - v1을 보존하면서 미출시 v2에서 12종을 5종으로 통합하고 승인된 7종을 추가하여 각 버전 120종을 유지한다.
    - ImageGen 단일 그리드로 제작한 9개 아이콘과 재사용 3개가 실제 플레이 크기에서 식별되고 한국어·영어 표시와 일치한다.
  - Checklist:
    - [x] 활성 및 퇴역 키, 새 아이콘과 역사적 자산, 초기·교정 모델 계약과 220조합을 확인했다.
    - [x] 카탈로그 대표명 및 스프라이트 그리드 제작 기준을 서비스 공용 문서에 기록했다. 기존 테마·컴포넌트 규칙은 적용 범위를 확인했다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:designs/design-system.md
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

2026-12-08 KST 사용자 `A`로 커밋 `c957267`의 구현 결과를 승인했다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| 카탈로그·출제 집중 단위 검사 | 2026-12-08 | PASS · 107개 |
| 출제·편성 격리 PostgreSQL 검사 | 2026-12-08 | PASS · 104개, 220장 배치 재개와 KST 게시 포함 |
| 4개 메뉴의 격리 이미지 검수 | 2026-12-08 | PASS · 목표 4장과 선택한 오답 4장, 512×512 WebP. [비교](artifacts/catalog-dish-sample-sheet.webp) |
| Docker 배포 설정·워커 빌드 | 2026-12-08 | PASS · Compose 웹·워커 공통 버전 두 가지, 워커 이미지 정규 빌드, 컨테이너에서 양 버전 120개씩 읽기 |
| 격리 v2 HTTP·390px 브라우저 | 2026-12-08 | PASS · 한·영 재료 공개, 두 저장 사진으로 채점, 선택 순서 반전, 제출 복원, 다른 세션의 잠긴 날짜 상세 |
| 활성 버전 v2→v1 격리 전환 | 2026-12-08 | PASS · 관리자 활성 목록은 v1으로, 기존 v2 회차 읽기·재채점은 v2로 유지 |
| 범용 재료 개정 집중 검사 | 2026-12-08 | PASS · 단위 107개, 격리 PostgreSQL 141개 |
| 범용 재료 48px 및 볶음밥 실사진 검수 | 2026-12-08 | PASS · [48px 12종](artifacts/catalog-staple-icons-preview.webp), [실제 목표와 오답 두 장](artifacts/catalog-staple-rice-comparison.webp), 기존 v2 시도·공개 재확인 |
| `pnpm test` | 2026-12-08 | PASS · 272개 |
| `pnpm test:integration` | 2026-12-08 | PASS · 격리 PostgreSQL 178개 |
| `pnpm build` | 2026-12-08 | PASS · Next.js 프로덕션 빌드 및 TypeScript |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:5710b310db38cd7fe0cd9a6f345cf30bad5e1497460b14172c0bff06acf104fa -->
