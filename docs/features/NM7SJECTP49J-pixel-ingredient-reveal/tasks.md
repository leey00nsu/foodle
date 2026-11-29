# Tasks: pixel-ingredient-reveal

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
- **브랜치**: `feat/NM7SJECTP49J-pixel-ingredient-reveal`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/NM7SJECTP49J-pixel-ingredient-reveal/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 02ef6606749f1eff7f8497460c71f2ffdd4718cd
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 1620a08dc8c09a3d4dda3aba2c99691593e1bba6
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

- [DONE][PRD-FR-006][PRD-FR-008] T-NM7SJECTP49J-pixel-ingredient-reveal-01 일일 픽셀 출제와 재료 이름 공개
  - Date: 2026-11-29
  - Acceptance:
    - 일일 출제 통합 테스트와 실제 순두부찌개에서 아이콘 12개 준비, 재료 세 개 제출, 채점된 이름 공개와 새로고침 복원을 확인했다.
  - Checklist:
    - [x] 픽셀 출제와 재개 가능한 공급자 작업을 구현하고 검증한다.
    - [x] 이름 공개 API와 픽셀 재료 UI, 기존 문제 호환을 구현하고 검증한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-NM7SJECTP49J-pixel-ingredient-reveal-02 픽셀 재료 마스킹과 정오답 표시 및 랭킹 카드 정리
  - Date: 2026-11-29
  - Acceptance:
    - 정오답 표시는 이전 시도 아이콘과 동일하며 재료 이름 미공개 시 글자수만큼 네모로 표시한다.
    - 결과 레시피와 달력 상세에 픽셀 재료 아이콘이 붙고 랭킹 카드에 트로피를 표시한다.
  - Checklist:
    - [x] 채점 UI와 레시피·달력의 재료 표시를 수정했다. 글자 수 공개 응답을 PostgreSQL에서 검증하고, Chromium에서 12개 마스크와 세 화면의 동일한 체크·X, 레시피·달력 아이콘 위치를 확인했다.
    - [x] 랭킹 등록 전후의 기존 트로피와 저장 닉네임의 직접 편집, 제거 요청 두 항목을 실제 미리보기에서 검증했다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-NM7SJECTP49J-pixel-ingredient-reveal-03 일일 문제 간 픽셀 재료 아이콘 재사용
  - Date: 2026-11-29
  - Acceptance:
    - 정규 재료 ID가 같으면 메뉴·날짜·프롬프트 표현이 달라도 완료 아이콘이나 진행 중 요청을 공유한다.
    - 다른 재료는 분리하고 문제에 사용한 URL은 게시·재시작 이후에도 유지한다.
    - 종료 레시피는 실제 플레이에서 맞힌 정답 재료에는 체크, 끝까지 못 맞힌 정답 재료에는 X를 표시하고 나머지 후보는 아래에 이름과 X로 공개한다.
  - Checklist:
    - [x] PostgreSQL 공용 캐시의 요청 멱등성, 날짜 간 재개와 게시 URL 고정을 확인했다.
    - [x] 서로 다른 날짜·프롬프트, 진행 중 요청의 인계, 모델 분리, 이전 출제 이력에서 URL 가져오기를 통합 검증했다.
    - [x] 실제 2회차 성공 및 복원, 브라우저 실패 시나리오의 맞힘·미정답 배지와 나머지 9개 후보를 검증했다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-NM7SJECTP49J-pixel-ingredient-reveal-04 고정 영문 재료 키와 새 일일 문제 출제
  - Date: 2026-11-29
  - Acceptance:
    - 신규 출제는 등록된 영문 키를 선택하고 그 키의 한글 표시명·픽셀 설정·공유 캐시를 사용한다.
    - 기존 캐시와 게시 스냅샷을 이어 쓰고 오늘 문제를 새로 출제해 별도 미리보기에서 교체한다.
  - Checklist:
    - [x] 영문 재료 카탈로그와 신규 응답 검증을 구현했다. 기존 작업 재개, 기존 캐시와 봉인된 URL 재사용, 실제 달걀 아이콘의 `egg` 키 연결을 검증했다.
    - [x] 복제 DB에서 11월 29일 문제를 실제 Luna와 Leesfield로 출제했다. 블라인드 화면에서 3회차에 해결한 뒤 게시했다. 3024에서 12개 이미지, 채점, 오답 공개와 새로고침을 확인했다.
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
- [x] 2026-11-29 사용자가 새 문제와 실제 픽셀 프롬프트를 확인한 뒤 `ㅇㅋ`로 로컬 main 반영을 승인함 <!-- lee-spec-kit:completion:final-outcome -->

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test` | 2026-11-29 | 115건 통과 |
| `pnpm test:integration` | 2026-11-29 | PostgreSQL 통합 80건 통과. 공용 아이콘 생성·접수 복구·기존 스냅샷과 종료 후 후보 공개를 확인 |
| `pnpm build` | 2026-11-29 | TypeScript 및 프로덕션 빌드 통과 |
| 실제 순두부찌개 Chromium | 2026-11-29 | 390px 및 데스크톱에서 12개 표시, 키보드와 깨진 이미지 대체, 동작 줄이기와 2배 확대 시 픽셀 유지, 실제 Leesfield 오답 생성, 이름 3개 공개, 새로고침 복원 및 2회차 성공을 확인. 후속 320·390·1440px에서 글자수 네모, 체크·X, 레시피·달력 아이콘과 랭킹 등록 전후를 확인. 후속으로 정답 3개 체크 및 후보 9개 공개를 실제 2회차 성공과 새로고침에서 확인. 부분·전부 실패의 체크·X는 Chromium 응답 픽스처로 재현. [화면 비교](artifacts/change-report.html) |
| 새 일일 문제 출제와 3024 | 2026-11-29 | 12개 영문 키를 가진 새 목표·픽셀 이미지 생성, 공개 화면 검수 3회, 새 세션 플레이와 복원 검증. [화면 비교](artifacts/change-report.html) |
| 공용 아이콘 로컬 DB 확인 | 2026-11-29 | 기존 Leesfield 결과 12개를 미리보기 캐시에 넣고 새 선택 ID·프롬프트·시드·동의어로 다시 조회해 기존 URL과 일치하고 공급자 호출이 없는지 확인 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
