# Tasks: play-ui-polish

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
- **브랜치**: `feat/AXS5LFGD9DSE-play-ui-polish`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: artifacts/tailwind-feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested. 달력 상세 관측 빌드와 재현 절차를 기록한다.
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 45f7c5e09a788c4474920368fea52582b0ccc676
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 3e48f0338425bde6442e0eb06a632c62063f89c7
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

- [DONE][PRD-FR-007] T-AXS5LFGD9DSE-play-ui-polish-01 온보딩 문구와 순위 공유 너비 수정
  - Date: 2026-12-01
  - Acceptance:
    - AC-1~AC-3 통과. 첫 방문과 도움말의 문구·강조 일치, 390px·1280px에서 공유 본문과 푸터 너비 일치, 접기·닫기·초점 복귀와 복사 성공·거부 흐름을 확인했다.
  - Checklist:
    - [x] 첫 방문과 도움말 문구를 갱신한다.
    - [x] 두 너비에서 공유 버튼 행과 펼친 본문 및 기존 공유 동작을 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-AXS5LFGD9DSE-play-ui-polish-02 요리 사진과 셰프 기록의 로딩 표시 적용
  - Date: 2026-12-01
  - Acceptance:
    - AC-4~AC-8 통과. 지정 사진 표면, 지연·캐시·URL 교체·실패·동작 줄이기, 홈과 기록의 각 상태를 Chromium 격리 검증에서 확인했다.
  - Checklist:
    - [x] 사진 프레임에 Leement 스켈레톤을 적용한다.
    - [x] 홈과 셰프 기록의 데이터 대기 UI를 조정한다.
    - [x] 두 브라우저 너비에서 지연 이미지와 로딩 상태를 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-AXS5LFGD9DSE-play-ui-polish-03 시작 화면·온보딩·조리와 결과 UI 조정
  - Date: 2026-12-01
  - Acceptance:
    - AC-1 및 AC-9~AC-12 통과. 320·390·1280px의 텍스트·CTA 치수와 문구, 일반·동작 줄이기 환경의 shimmer, 결과의 흰색 아이콘과 콘페티 제거를 확인했다.
  - Checklist:
    - [x] UI 문구와 시작 화면 크기를 조정한다.
    - [x] 동작 줄이기, 결과 아이콘과 모바일·데스크톱 배치를 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-AXS5LFGD9DSE-play-ui-polish-04 공통 스피너와 저장 닉네임 인사 적용
  - Date: 2026-12-01
  - Acceptance:
    - AC-7, AC-8, AC-13 중 홈·달력 초기화·완료 통계·버튼 스피너와 닉네임 인사를 확인했다. 390px에서 홈 중앙 오차 0.01px 미만, 동작 줄이기 정지, 등록 전후 110.92×48px 동일했다.
  - Checklist:
    - [x] Leement 스피너와 숨김 상태 이름을 적용한다.
    - [x] 브라우저 닉네임과 접근성, 완료·오류로 전환되는 상태를 확인한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-AXS5LFGD9DSE-play-ui-polish-05 달력 상세의 공개 순위와 사진 자리 고정
  - Date: 2026-12-01
  - Acceptance:
    - AC-14~AC-16 및 날짜 상세 스피너 통과. 390px·1280px 지연 시 제목·프레임 이동 0px, 가림 순위 및 빈 순위에서 사진 요청 0건, 실제 계약·완료·과거·날짜 경계 통합 테스트 통과.
  - Checklist:
    - [x] 서버가 오늘의 정답 필드를 제외한 순위 응답을 반환한다.
    - [x] 스켈레톤·가림·사진이 같은 프레임을 사용하고 좁은 창에서 스크롤과 초점이 안정적이다.
    - [x] 실제 API 통합 검증과 지연 브라우저 검증을 실행한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-AXS5LFGD9DSE-play-ui-polish-06 시작 안내 문구의 밝은 그림자 확대
  - Date: 2026-12-01
  - Acceptance:
    - 안내 문구의 Tailwind 그림자 두 겹을 13.6px·18.4px로 확대했다. 390px와 1280px에서 계산값과 글씨·셰프 이미지 크기를 확인했다.
  - Checklist:
    - [x] 시작 안내 글자의 그림자 속성만 수정한다.
    - [x] 빌드와 미리보기에서 그림자 값을 확인한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-AXS5LFGD9DSE-play-ui-polish-07 Tailwind 테마와 공용 UI 정리
  - Date: 2026-12-01
  - Acceptance:
    - 공용 버튼, 다이얼로그, 사진 프레임, 시각 상태와 레이아웃을 Tailwind로 옮겼다. 미전환 화면의 기존 화면별 재정의를 유지했다.
  - Checklist:
    - [x] Foodle 소유 스타일과 기존 CSS 참조를 목록화하고 브라우저 기준선을 확보한다.
    - [x] 테마 토큰과 공용 컴포넌트의 반응형·접근성 상태를 검증한다.
  - Docs:
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-AXS5LFGD9DSE-play-ui-polish-08 시작·플레이·결과 화면을 Tailwind로 이관
  - Date: 2026-12-01
  - Acceptance:
    - 시작, 온보딩, 플레이, 조리·재시도, 시도 상세, 완료와 공유의 정적 스타일을 Tailwind로 이동했다. 기존 타이틀·사진·버튼 재정의와 순위 푸터 사용 방식을 유지했다.
  - Checklist:
    - [x] 화면 스타일과 네이티브·모션 상태를 Tailwind 변형 및 유틸리티로 옮긴다.
    - [x] 모바일·데스크톱 및 상태별 화면을 기준선과 비교한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][NON-PRD] T-AXS5LFGD9DSE-play-ui-polish-09 기록·도감·달력·순위 스타일 이관 및 잔여 검사
  - Date: 2026-12-01
  - Acceptance:
    - 기록, 도감, 달력, 순위, 통계와 내비게이션을 Tailwind로 옮겼다. 전역 CSS에는 테마·기본값·공용 별점 유틸리티를 유지하며 기존 전역 화면 규칙은 0개다.
  - Checklist:
    - [x] 표·달력·막대·도감·순위 및 조회 상태를 옮기고 경량 전역 엔트리를 검증한다.
    - [x] 전체 화면 비교, 자동 검사, 반응형·키보드·동작 줄이기를 검증한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-011] T-AXS5LFGD9DSE-play-ui-polish-10 셰프 기록 새로고침 시 달력과 분포 배치 보정
  - Date: 2026-12-01
  - Acceptance:
    - 셰프 기록 초기화에서 서버 날짜의 실제 월간 표와 인사 공간을 먼저 배치했다. Chromium 320·390·1280px의 빈 기록 및 저장 기록에서 달력과 분포 카드, 도감 버튼이 0px 이동했다. 날짜와 과거 월 탐색, 통계 값, 모달 초점을 확인했다.
    - 빈 기록과 저장 기록에서 날짜, 인사, 분포, 달력 상세를 확인한다.
  - Checklist:
    - [x] 초기 달력과 인사 영역에 실제 레이아웃의 자리를 확보한다.
    - [x] 320·390·1280px에서 hydration 지연 전후 위치·치수와 날짜 접근성을 검증한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-AXS5LFGD9DSE-play-ui-polish-11 홈·게임·결과를 App Router 경로로 분리
  - Date: 2026-12-01
  - Acceptance:
    - 홈·게임·결과의 App Router 주소를 분리했다. 오늘 상태와 익명 진행을 공유해 초안과 대기 제출을 복원한다. 완료·실패·주소 가드·뒤로/앞으로·이전 시도 모달을 검증했다.
    - 서버의 익명 세션, 로컬 선택 초안 및 생성 중 제출을 복원한다. 미완료 상태에서 결과 URL을 열면 /play로 이동하고 공개 전 정보는 노출하지 않는다.
    - 완료 결과에서 이전 시도 열람을 위해 /play로 돌아가고 다시 /play/result를 열 수 있다. 조리 및 회차 비교 모달, 기존 복사·랭킹을 확인한다.
  - Checklist:
    - [x] App Router 엔트리와 세션 복원 흐름을 분리하고 경로에 따른 이동과 제목·초점을 연결한다.
    - [x] 동일 브라우저에서 최초 진입·새로고침·주소 직접 입력·뒤로/앞으로·미완료/완료·보류·오류를 검증한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-010] T-AXS5LFGD9DSE-play-ui-polish-12 오늘의 전체 순위 공유 버튼을 모달 전체 폭으로 배치
  - Date: 2026-12-01
  - Acceptance:
    - 오늘의 요리 전체 순위에서 대기 버튼을 제거했다. 공유 버튼과 본문이 전체 푸터 폭을 쓰며 복사·닫기와 초점 복귀를 확인했다.
    - 공유의 펼침·접기·복사와 헤더 닫기 및 Escape로 닫은 뒤 초점 복귀를 확인한다.
  - Checklist:
    - [x] 순위 모달에서 공유 버튼 및 본문을 한 열에 배치하고 기존 닫기 경로를 제공한다.
    - [x] 320·390·1280px에서 버튼과 본문 너비, 오버플로, 복사 및 초점 복귀를 검증한다.
  - Docs:
    - docs:prd/runtime-contract.md
    - docs:designs/design-system.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-AXS5LFGD9DSE-play-ui-polish-13 홈에서 게임용 로딩 헤더 표시 제거
  - Date: 2026-12-01
  - Acceptance:
    - 홈의 첫 HTML과 대기·미게시·오류 상태는 로고 헤더를 표시하고 게임 페이지 제목을 렌더링하지 않는다. 홈 성공·재시도 및 게임과 결과의 제목을 확인했다.
  - Checklist:
    - [x] 홈에서 로고와 스피너를 표시하고 성공 시 기존 시작 화면을 연다.
    - [x] 초기 HTML·느린 로딩·미게시·실패에서 홈의 헤더와 상태를 확인하고 게임 및 결과의 로딩 제목을 확인한다.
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
  - 2026-12-01 사용자 A로 구현 결과를 승인했다. 로컬 main 병합 승인은 별도 단계에서 받는다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| Chromium 격리 온보딩·공유 검증 | 2026-12-01 | 390px·1280px 통과. 모의 Clipboard API의 성공 문구와 거부 시 수동 복사, 초점 복귀를 확인했다. |
| Chromium 격리 로딩 검증 | 2026-12-01 | [프레임·지연·캐시·오류·기록 상태](artifacts/ui-verification.json). 기준선과 변경 후의 사진 로딩 전후 이동 0px. |
| Chromium 격리 헤더 회귀 검증 | 2026-12-01 | 조회 중 비대화형 헤더, 조회 후 개인정보 창 열기·닫기 및 초점 복귀 통과 |
| `pnpm test` | 2026-12-01 | 전체 199개 통과 |
| `pnpm build` | 2026-12-01 | 최종 변경 후 통과 |
| `pnpm test:integration` | 2026-12-01 | Compose PostgreSQL의 테스트 DB에서 100개 통과 |
| Chromium 시작·온보딩·조리·결과 검증 | 2026-12-01 | 320~1280px의 11개 너비에서 기존 로고·사진·셰프·헤더 좌표와 크기 일치. 1280px 소개 19.2→28.8px, CTA 높이 55.19→82.80px. |
| Chromium 스피너·기록 인사 검증 | 2026-12-01 | 홈 중심, 정적 동작 줄이기, 달력 초기 마크업, 저장 닉네임 유무, 성적과 등록 대기→완료 통과. |
| Chromium 날짜 상세 검증 | 2026-12-01 | [좌표·슬롯·공개 순위 원본 기록](artifacts/revision-ui-verification.json). 두 너비에서 API·사진 로드 전후 위치 변화 0px, 가림 사진 요청 0건, 순위 스크롤과 초점 복귀 통과. |
| 브라우저 시작 문구 그림자 | 2026-12-01 | 390·1280px에서 세 레이어 및 반경 13.6px·18.4px 확인. 프로덕션 빌드 통과. |
| 공용 UI Tailwind 이관 전후 Chromium 비교 | 2026-12-01 | 390px·1280px의 28개 조합에서 비교 가능한 좌표 차이 1px 초과 0건. 16개 포커스·호버·키보드 점검 결과 동일. 로컬 호스트 주소와 fixture 자산/포인터 타이밍 차이를 관찰했다. 작업 빌드와 공용 단위 검사 32개 통과. |
| 시작·게임·결과 Tailwind 이관 체크포인트 | 2026-12-01 | 28개 상태와 16개 예전 3·5슬롯/텍스트 게임 조합에서 1px 초과 위치·치수 차이 0건. 태그 행간 차이를 보정했다. 320·390·1280px 시작 문구/버튼 및 온보딩 검증, 모션 설정별 요리 문구와 결과 아이콘, 199개 단위 테스트, TypeScript 및 프로덕션 빌드 통과. |
| Foodle 전체 Tailwind 이관 검증 | 2026-12-01 | [브라우저 및 CSS 관측값](artifacts/tailwind-verification.json). Chromium 64개, Firefox·WebKit 각 16개 상태의 위치·치수(허용 1px), 수집한 계산 스타일 모두 일치. 반응형 경계 135개 상태에서 1px 초과 차이 0건. 키보드·공유·사진 대기·단위 199개·PG 100개·빌드 통과. |
| 셰프 기록 새로고침 배치 | 2026-12-01 | 9개 공통 표본과 9개 추가 표본에서 달력·분포 카드·도감 버튼 위치와 크기 변화 0px. 분포 막대 최대 편차 0.06px. 날짜 모달, Escape와 초점 복귀 및 월 이동 통과. 단위 199개·프로덕션 빌드 통과. [측정 결과](artifacts/performance/records-after.jsonl) |
| App Router 페이지와 익명 진행 브라우저 검증 | 2026-12-01 | 첫 안내, 시작 CTA, 주소 직접 입력, 새로고침, 선택 초안, 로고·기록·도감, 결과·게임·결과·뒤로/앞으로를 확인했다. 자정 API 보류 중 전날 답 노출 0, 조리 대기 새로고침과 홈 이동에서 동일 UUID와 POST 1회 확인. TypeScript, 199개, 프로덕션 빌드 통과. |
| 전체 순위 모달 공유 푸터 | 2026-12-01 | 320·390·1280px에서 버튼·펼친 본문·푸터 너비 전부 일치. 대기 버튼 0개, 가로 넘침 0, 공유 복사와 수동 복사 및 Escape·헤더 닫기 후 초점 복귀 확인. [관측 기록](artifacts/route-browser-verification.json) |
| 홈 로딩 헤더 | 2026-12-01 | HTTP 초기 HTML과 Chromium 320·1280px 응답 보류에서 홈의 게임 제목 0건. 중앙 스피너, 로고, 미게시 안내와 오류 재시도, 게임과 결과의 각 로딩 제목 확인. 단위 199개와 프로덕션 빌드 통과. |

<!-- lee-spec-kit:workflow-sync sha256:21d8e2cf62370cf6c389f61a18ba8e52b66036f563340a1def839061c299c696 -->
