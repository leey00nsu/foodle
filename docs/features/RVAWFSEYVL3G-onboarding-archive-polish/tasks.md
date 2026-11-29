# Tasks: onboarding-archive-polish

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
- **브랜치**: `feat/RVAWFSEYVL3G-onboarding-archive-polish`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/RVAWFSEYVL3G-onboarding-archive-polish/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: ba9ab04cb4e135d164f3ffa6e3f7f362eaa74351
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 6d5009eca8a428abb3e692235a1ed4e6c10094a1
  - Feature 리뷰가 확인한 project code tree SHA

---

## 태스크 엔트리 포맷

```markdown
- [TODO][PRD-FR-001] T-{feature-ref}-01 {태스크 제목}
  - Date: YYYY-MM-DD
  - Acceptance:
    - (검증 조건)
  - Checklist:
    - [x] (서브 태스크)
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

- [DONE][PRD-FR-006][PRD-FR-007] T-RVAWFSEYVL3G-onboarding-archive-polish-01 온보딩 일러스트와 지난 요리 기록 개선
  - Date: 2026-11-29
  - Acceptance:
    - 네 일러스트와 공통 버튼 상태 및 게임 문구를 확인하고 지난 목표 요리와 날짜별 순위를 검증한다.
  - Checklist:
    - [x] 온보딩·게임·랭킹·공유 UI와 제목을 정리한다.
    - [x] 공개 문제 기반 도감과 날짜별 순위를 검증한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-RVAWFSEYVL3G-onboarding-archive-polish-02 시작 화면 안내 일러스트 적용
  - Date: 2026-11-29
  - Acceptance:
    - 매일 새로운 요리, 재료 선택, 세 번의 도전을 각각 새 투명 일러스트로 표시한다.
    - 모바일과 데스크톱에서 세 칸과 안내 문구를 읽을 수 있다.
  - Checklist:
    - [x] 에셋 3장을 추가하고 기존 하단 아이콘을 교체한다.
    - [x] 모바일과 데스크톱에서 렌더링과 접근성을 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-RVAWFSEYVL3G-onboarding-archive-polish-03 푸들 버튼 스타일 통일과 순위표·재료 태그 개선
  - Date: 2026-11-29
  - Acceptance:
    - 제안한 공통 버튼 스타일을 모든 노출 화면에 적용하고 랭킹 연기 버튼을 없앤다.
    - 두 순위표에 둥근 외곽선과 금은동 메달을 적용한다.
    - 완료 조건을 충족한 날짜별 모달의 사진 아래에 정답 재료 태그를 표시한다.
  - Checklist:
    - [x] 공통 버튼과 화면별 변형, 포커스·호버·처리 중 상태를 검증한다.
    - [x] 순위표와 날짜별 태그의 크기, 출제일 권한, 이전 퍼즐 데이터를 검증한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-RVAWFSEYVL3G-onboarding-archive-polish-04 제출 시각 순위와 공통 헤더 정리
  - Date: 2026-11-29
  - Acceptance:
    - 같은 시도 횟수는 서버의 정답 제출 시각으로 순위를 정하고 이전 이력으로 동작한다.
    - 순위 버튼 위치와 모달 액션 정렬, 공통 헤더의 날짜·정보·제목을 수정한다.
  - Checklist:
    - [x] PostgreSQL 마이그레이션·순위·과거 호환을 검증한다.
    - [x] 공통 헤더, 개인정보 안내와 양쪽 순위 모달을 모바일·데스크톱에서 검증한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-RVAWFSEYVL3G-onboarding-archive-polish-05 랭킹 등록 카드 통일과 트로피 일러스트
  - Date: 2026-11-29
  - Acceptance:
    - 등록한 결과에 동일한 카드 디자인과 랭킹에 등록됐어요 제목, 왼쪽 트로피 그림을 표시한다.
  - Checklist:
    - [x] 등록 전후와 모바일 레이아웃, 순위 보기 초점 이동을 확인한다.
  - Docs:
    - docs:designs/design-system.md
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

- **사용자 승인**: `2026-11-29` 채팅의 “ㅇㅋ”로 전체 변경의 main 통합 및 3000 로컬 서버 반영을 승인했다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `{실행한 테스트 명령어}` | `-`                           | `{PASS/FAIL 요약}` |

| 검증 기록 | 2026-11-29 | 단위 113개, 실제 PostgreSQL 통합 64개, 프로덕션 빌드가 통과했다. Chromium 320·390·1440px에서 온보딩 4장과 순서, 버튼 호버·포커스, 랭킹 등록과 연기, 텍스트 복사 UI, 공개 도감 5건 및 개인 별점, 날짜별 조회 오류 복구와 빈 순위를 확인했다. 기존 이미지 조회 경로는 기존 통합 테스트를 통과했다. |

| Chromium 시작 화면 검증 | 2026-11-29 | 320·390·1440px에서 세 WebP의 디코딩, 빈 대체 텍스트, 문구 보존, 44·64px 크기, 가운데 정렬과 화면 넘침 여부를 확인했다. 단위 113개와 새 프로덕션 빌드도 통과했다. |

| Chromium 버튼·순위표 검증 | 2026-11-29 | 320·390·1440px에서 공통 크림 스타일과 실제 높이, 선택·호버·키보드 포커스, 직접 순위 조회, 금·은·동 및 재료 태그를 확인했다. 단위 113개, PostgreSQL 통합 64개 및 프로덕션 빌드가 통과했다. |

| Chromium 헤더·랭킹 검증 | 2026-11-29 | 320·390·520·601·640·1440px에서 제목 정중앙, 개인정보 열기와 포커스 복귀, 오른쪽 위 순위 버튼, 모달 액션의 크기·정렬을 확인했다. 단위 113개, PostgreSQL 통합 66개와 프로덕션 빌드가 통과했다. 마이그레이션은 3024 검토용 DB에 적용했다. |

| Chromium 랭킹 등록 완료 카드 검증 | 2026-11-29 | 320·390·1440px에서 동일한 배경·제목 스타일, 트로피 디코딩 및 왼쪽 배치, 내 순위·등록 이름, 등록과 닫기 후 초점과 새로고침을 확인했다. 단위 113개와 프로덕션 빌드가 통과했다. |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
