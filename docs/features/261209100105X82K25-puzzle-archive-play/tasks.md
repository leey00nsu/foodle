# Tasks: puzzle-archive-play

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
- **브랜치**: `feat/261209100105X82K25-puzzle-archive-play`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested · 개인 일일 기록 보존, 숨김·멀티탭 복구, 문서 보정
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 63e17fbf0dbbfc521d634bf8ef7a5d1e01a2de4d
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: a96f81ab82c6b1ec09f20bd707ef372ee5ddb2fd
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

- [DONE][PRD-FR-010] T-261209100105X82K25-puzzle-archive-play-01 512×512 공개 기록과 아카이브 서버 구현
  - Date: 2026-12-09
  - Acceptance:
    - 현재 512×512 기록 대상의 지난 게시 회차를 조회·채점하고 시도·쿼리·집계가 날짜·세션·모드 경계를 지킨다.
    - 게시 규격과 이미지 준비, 잘못된 날짜·쿠키, 자정과 재시도, 일일 랭킹 불변을 격리 DB에서 확인한다.
  - Checklist:
    - [x] 스키마, 공개 기록, 아카이브 API와 일일 집계 구현
    - [x] 서버 통합 회귀와 상위 계약 동기화
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-261209100105X82K25-puzzle-archive-play-02 달력 아카이브 플레이와 개인 기록 UI 구현
  - Date: 2026-12-09
  - Acceptance:
    - 달력의 아카이브 CTA, 날짜별 보드·결과 주소, 한·영 언어 전환과 재개를 제공한다.
    - 개인 달력·도감에 512×512 적격 기록을 표시하고 일일 연속 기록에는 아카이브 완료가 섞이지 않는다.
  - Checklist:
    - [x] 날짜별 게임 화면·결과와 접근성 및 한·영 번역 연결
    - [x] 브라우저 검증, 개인 기록 단위 검증, 디자인 시스템 문서 동기화
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-261209100105X82K25-puzzle-archive-play-03 달력 상세에서 지난 요리 목표 사진 표시
  - Date: 2026-12-09
  - Acceptance:
    - 미완료 지난 회차의 목표 사진을 달력 상세에서 공개한다.
    - 오늘 미완료 회차의 물음표와 기존 정답 공개 조건을 유지한다.
  - Checklist:
    - [x] 추가 속성으로 인한 이미지 가림판 분기 수정
    - [x] 운영 복제 데이터에 한영 달력 실제 사진 및 당일 가림판 확인
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-261209100105X82K25-puzzle-archive-play-04 아카이브 결과 안내 문구 및 도감 카드 배지 제거
  - Date: 2026-12-09
  - Acceptance:
    - 한국어와 영어의 아카이브 완료 결과에서 개인 기록 저장 안내를 표시하지 않는다.
    - 요리 도감 내 기록과 지난 출제 요리 카드에서 아카이브 배지를 표시하지 않는다.
  - Checklist:
    - [x] 한영 결과와 공통 도감 카드의 표시 및 번역 정리
    - [x] 격리 브라우저에서 결과와 도감의 실제 저장 기록 확인
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-261209100105X82K25-puzzle-archive-play-05 셰프 기록 달력의 아카이브 아이콘 제거
  - Date: 2026-12-09
  - Acceptance:
    - 아카이브 완료 날짜 칸의 책 아이콘을 표시하지 않는다. 기존 성공 별점과 실패 X를 표시하고 날짜 상세를 열 수 있다.
  - Checklist:
    - [x] 달력 날짜 UI에서 아카이브 아이콘 분기 제거
    - [x] 성공 및 실패 표시 브라우저 검증
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-261209100105X82K25-puzzle-archive-play-06 달력 상세의 배지 제거 및 완료 회차 결과 보기 연결
  - Date: 2026-12-09
  - Acceptance:
    - 달력 상세에서 아카이브 배지를 표시하지 않고, 같은 세션이 완료한 일일 및 아카이브 회차에 결과 보기를 표시한다.
    - 오늘 완료 회차는 일일 결과로, 지난 완료 회차는 선택한 날짜의 결과로 연다. 한국어와 영어에 적용한다.
  - Checklist:
    - [x] 달력 상세 분기와 현재·지난 날짜의 결과 링크 구현
    - [x] 일반·아카이브 완료 및 미완료 상세의 브라우저 검증
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-010] T-261209100105X82K25-puzzle-archive-play-07 달력 상세에 다른 셰프들의 성적 카드 추가
  - Date: 2026-12-09
  - Acceptance:
    - 해당 날짜에 닉네임 등록이 없어도 달력 상세에서 참여한 셰프, 성공률, 1·2·3회 성공 및 실패 분포를 결과 화면과 같은 UI로 표시한다.
    - 해당 출제일의 일일·아카이브 완료를 통계에 포함하고 아카이브는 랭킹에서 제외한다. 완료가 없거나 로딩할 때 해당 상태를 표시한다.
  - Checklist:
    - [x] 달력 상세 응답과 일일 성적 컴포넌트 공용화
    - [x] 순위 등록 0건, 일일 및 아카이브 완료 집계, 등록 자격 유지, 날짜 간 격리와 한영 표시 검증
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/runtime-contract.md
    - docs:prd/architecture-overview.md
    - docs:prd/foodle-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-261209100105X82K25-puzzle-archive-play-08 달력 상세에서 오늘의 목표 사진 공개
  - Date: 2026-12-09
  - Acceptance:
    - KST 오늘의 게시 회차는 플레이 완료 전에도 게임판과 같은 목표 사진을 달력 상세에 표시한다. 요리명과 정답 재료는 완료 후 공개한다.
    - 오늘 회차에는 지난 요리 도전 버튼이 나타나지 않는다. 오늘 완료 결과와 지난 회차의 도전 흐름은 기존 날짜 조건을 적용한다.
  - Checklist:
    - [x] 달력 상세 API에서 목표 사진과 완료 후 정보의 노출 조건을 분리한다.
    - [x] 오늘과 지난 날짜의 미완료·완료 상세 및 버튼을 확인한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-261209100105X82K25-puzzle-archive-play-09 달력 상세에서 오늘의 요리 도전하기
  - Date: 2026-12-09
  - Acceptance:
    - 오늘 게시 회차를 완료하지 않은 익명 세션에는 목표 사진 아래 도전하기 버튼을 표시한다. 버튼은 선택 언어의 일일 게임판을 연다.
    - 오늘 완료 상세는 결과 보기만 제공하고, 지난 회차는 기존 도전·이어하기·결과 보기 분기를 사용한다.
  - Checklist:
    - [x] 오늘 미완료 상태의 버튼과 한국어·영어 일일 게임판 연결을 확인한다.
    - [x] 오늘 완료와 지난 날짜의 상세 버튼을 검증한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/foodle-prd.md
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

- **구현 승인** · 2026-12-09 KST, 오늘 도전 버튼이 포함된 로컬 검증 결과 공유 후 사용자가 `A`를 선택했다.

### 테스트 실행 기록

서버 태스크에서 격리 DB의 동일 아카이브 제출 2건을 병렬 재시도했다. 결과는 1회차로 동일했고 외부 호출은 없었다. 두 날짜의 일일 집계, 쿠키별 상태 조회와 달력 정답 공개 경계를 별도로 대조했다.

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `FOODLE_INTEGRATION_ADMIN_URL=<격리 PostgreSQL> pnpm test:integration` | 2026-12-09 | 최종 PASS · 181개. 구현 전 기준선 178개. 혼재 규격, 누락 이미지, 자정 경합, 해당 출제일의 일일·아카이브 완료 합산 및 순위 자격, 당일 목표 사진과 정답 공개 경계 확인. |
| `pnpm test` | 2026-12-09 | PASS · 275개. 제어 시계의 자정 경계, 숨김 복귀와 날짜별 결과, 다른 창의 오래된 선택 갱신 및 쿠키가 바뀐 브라우저에서 기존 일일 기록 보존을 확인. |
| `pnpm build` | 2026-12-09 | 최종 PASS · TypeScript와 아카이브 페이지·API 라우트 포함. 3000번 미리보기의 프로덕션 모드로 재시작. |
| 격리 브라우저 검사 | 2026-12-09 | PASS · 390px에서 한국어 달력 → 아카이브 → 선택을 보존한 영어 전환 → 성공 → 결과 새로고침 → 달력 및 도감. 한국어 실패 3회는 1회 뒤 달력의 이어하기를 거쳐 완료. 이미지 미준비, 구형 로컬 기록 제외, 두 도감 탭, 아카이브 표지, 랭킹 CTA 부재, 연속 기록 0일을 확인. 최종 빌드에서 날짜별 한·영 canonical과 언어 대체 링크, 의견 모달, 일일 랭킹 등록 UI와 일일 성공의 연속 기록 진입도 확인. 실제 브라우저의 자정 경과는 제어 시계 런타임 검사와 PostgreSQL 자정 경합 검사로 검증. |
| 운영 복제 DB 브라우저 · 달력 사진 | 2026-12-09 | PASS · 수정 전 12월 5일 상세는 물음표였다. 수정 후 한·영 상세에서 목표 사진의 실제 로드를 확인했다. 오늘 미완료 사진 가림판, 지난 미완료의 요리명·정답 가림, 도전 버튼을 확인했다. |
| 로컬 운영 복제 화면 · 결과 안내 및 도감 배지 | 2026-12-09 | PASS · 변경 전 문구와 배지를 재현했다. 변경 후 한국어와 영어의 결과와 두 도감 탭에서 표시가 사라지고 같은 회차의 별점이 남는 것을 확인했다. |
| 로컬 운영 복제 화면 · 달력 날짜 아이콘 | 2026-12-09 | PASS · 아카이브 성공과 실패 완료 이력이 있는 격리 브라우저에서 각각 별 3개와 실패 X를 확인하고 두 날짜 버튼 모두 책 아이콘이 없는 것을 확인했다. |
| 로컬 운영 복제 화면 · 달력 결과 보기 | 2026-12-09 | PASS · 한국어 아카이브 완료, 영어 지난 일일 완료, 한국어 오늘 일일 완료에서 올바른 날짜의 결과로 이동했다. 미완료 날짜에는 도전하기가 표시되고 완료 상세의 아카이브 배지는 사라졌다. |
| 격리 브라우저 · 날짜별 성적 | 2026-12-09 | PASS · 순위 등록 0건이어도 한국어와 영어 390px 달력 상세에서 일일 성공 1건, 아카이브 성공 1건·실패 1건의 참여 3명, 성공률 66.7%, 분포를 확인했다. 다른 날짜는 완료 0건이었다. |
| 로컬 브라우저 및 API · 오늘 목표 사진 | 2026-12-09 | PASS · 운영 문제를 복제한 3000번 한국어 달력과 격리 영어 달력에서 미완료 오늘 목표 사진이 로드됐다. 게임판과 상세의 이미지 URL이 같고 요리명·정답·지난 날짜의 도전 버튼은 미노출이다. 지난 날짜 성적·빈 순위와 함께 390px에서 검증했다. |
| 로컬 브라우저 · 오늘 도전하기 | 2026-12-09 | PASS · 한국어와 영어 일일 게임판으로 이동했다. 오늘과 지난 완료의 결과 URL을 확인했다. 3000번에서는 오늘 도전 링크와 지난 회차의 날짜별 도전 링크를 확인했다. 단위 275개와 격리 PostgreSQL 통합 181개 및 최종 빌드 통과. |
| `git diff --check` | 2026-12-09 | PASS |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

독립 리뷰 당시의 SHA와 tree는 리뷰 산출물에 보존했다. 이후 수정된 코드 범위는 자동 검사와 위 로컬 검증으로 확인했다.

<!-- lee-spec-kit:workflow-sync sha256:045443dafdf898daa9d0c2372582e820706e6507d7c14d044d2a3d1f47aad24c -->
