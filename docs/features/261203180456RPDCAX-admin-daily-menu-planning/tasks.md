# Tasks: admin-daily-menu-planning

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
- **브랜치**: `feat/261203180456RPDCAX-admin-daily-menu-planning`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261203180456RPDCAX-admin-daily-menu-planning/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 동시 보류 조회, 당일 수동 복구 및 최종 검증 기록을 보완했다.
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: a90ec08cd911100a30c3795a15d21d37647b4bc5
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: be338a0395eae5cecd690fd1d54dbe0b4ef740e5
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

- [DONE][PRD-FR-008] T-261203180456RPDCAX-admin-daily-menu-planning-01 관리자 인증과 확장 가능한 운영 레이아웃
  - Date: 2026-12-04
  - Acceptance:
    - 로그인·세션 폐기와 단독 API 인증을 확인하고 데스크톱·모바일에서 URL 기반 공통 탐색을 사용한다.
  - Checklist:
    - [x] 인증·요청 제한·Origin·캐시 검증
    - [x] Leement 기반 로그인·공통 탐색과 접근성 검증
  - Docs:
    - docs:prd/runtime-contract.md
  - Verification: 인증 통합 테스트 6개, 기존 단위 228개, 타입 검사·빌드, 격리 PostgreSQL 마이그레이션. 1440px·390px 브라우저에서 로그인, 뒤로 가기, 키보드 메뉴와 초점 복귀 확인.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-261203180456RPDCAX-admin-daily-menu-planning-02 월간 편성 및 메뉴 지정 출제
  - Date: 2026-12-04
  - Acceptance:
    - 향후 30일과 월 이동, 기존 일정 보존, AI 대안과 검증된 직접 입력, 전날 워커의 고정 메뉴 출제를 확인한다.
  - Checklist:
    - [x] 편성·이력·중복 검증과 기존 예약 반영
    - [x] 월 달력·메뉴 추천·직접 입력·워커 연결 및 테스트
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/architecture-overview.md
  - Verification: 단위 228개, 격리 PostgreSQL 통합 117개, 타입 검사·빌드. 브라우저에서 월 이동, 날짜 직접 열기·갱신, URL 없는 별칭 선택, 모바일 화면 및 키보드 확인. OpenAI·Leesfield 대역에서 220개 조합, 512×512 WebP 품질 80 확인.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-261203180456RPDCAX-admin-daily-menu-planning-03 출제 상세·공개 보류·조합 이미지 복구
  - Date: 2026-12-04
  - Acceptance:
    - 검수 중 미노출, 자정 이후 확정, 누락·단건·전체 재생성과 원본 준비본 복구가 안전하게 동작한다.
  - Checklist:
    - [x] 공개·보류·개정 트랜잭션과 작업 이력
    - [x] 전체·단건·누락 재생성, 220개 조합과 복구 검증
    - [x] 상세 UI와 자산 점검 검증
  - Docs:
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
    - docs:prd/foodle-prd.md
  - Verification: 타입 검사, 단위 147개, 격리 PostgreSQL·공급자 대역 통합 120개. 자정 보류와 공개 진입점, 정답 참조와 조합 캐시, 전체·단건·보충 재생성 및 복구 확인. 실제 브라우저에서 220개 조합 검수, 390px, 보류 및 원본 복구, 취소 초기 초점과 Esc 복귀 확인.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-261203180456RPDCAX-admin-daily-menu-planning-04 120종 공식 식재료 조회
  - Date: 2026-12-04
  - Acceptance:
    - 관리자가 120개 공식 키·한영 이름·아이콘을 확인하며 데스크톱과 모바일에서 검색할 수 있다.
  - Checklist:
    - [x] 읽기 전용 재료 목록과 키·한영 검색 확인
  - Docs:
    - docs:prd/foodle-prd.md
  - Verification: 120개 키·한영 이름과 WebP 매니페스트, 1440px·390px 검색·빈 상태·활성 메뉴·키보드 초점 확인. 기존 카탈로그 단위 2개, 관리자 통합 7개 및 타입 검사 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-261203180456RPDCAX-admin-daily-menu-planning-05 관리자 전 화면에 Foodle 디자인 규칙 적용
  - Date: 2026-12-04
  - Acceptance:
    - 로그인·월간 편성·출제 상세·재료 조회가 기존 Foodle 로고, 크림·초콜릿·황금 토큰, Paperlogy, 버튼·사진·모달 규칙을 공유하고 데스크톱·모바일 탐색에서 일관된다.
  - Checklist:
    - [x] Foodle 공용 프레임·제목·버튼·사진·아이콘 재사용
    - [x] 로그인, 달력, 조합 상세와 재료 조회 데스크톱·모바일 브라우저 확인
  - Verification: 1440px·390px 브라우저에서 중앙 제목, 로그인, 달력·상세 이동, 정사각형 사진, 정답 재료 스프라이트 3종, 220개 진행, 재료 검색, 모바일 활성 메뉴와 Esc 초점 복귀 확인. 관리자 접근 통합 7개 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-261203180456RPDCAX-admin-daily-menu-planning-06 푸들 어드민 상단 가로 메뉴 적용
  - Date: 2026-12-04
  - Acceptance:
    - 로그인 후 공통 헤더 아래에 월간 편성과 재료 조회가 가로로 보이고, 날짜 상세와 새로고침에서 해당 메뉴의 활성 표시가 유지된다.
  - Checklist:
    - [x] 모바일과 데스크톱에 같은 상단 탐색을 제공하고 키보드와 현재 페이지 표시를 확인
  - Docs:
    - docs:prd/runtime-contract.md
  - Verification: 1440px·390px·320px 브라우저에서 상단 배치, 수평 배열, 넘침, 상세 활성 메뉴와 재료 조회 키보드 이동·새로고침 확인. 타입 검사와 관리자 통합 7개 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-261203180456RPDCAX-admin-daily-menu-planning-07 공식 식재료 표에 TanStack Table 적용
  - Date: 2026-12-04
  - Acceptance:
    - 표의 열과 행, 공식 키·한영 이름 검색을 TanStack Table 기반으로 제공하고 120종 읽기 전용과 기존 시각·키보드 동작을 보존한다.
  - Checklist:
    - [x] TanStack Table로 열·행과 검색 상태를 구성하고 표 렌더·필터·빈 상태 확인
  - Verification: 120개 행·스프라이트, 한글·영문·공식 키, 대소문자와 전각 검색, 빈 결과 및 초기화, 390px 너비에서 넘침 없음. 타입 검사와 기존 카탈로그 테스트 2개 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-261203180456RPDCAX-admin-daily-menu-planning-08 어드민 화면 위치·출제 상세·식재료 정보 보완
  - Date: 2026-12-04
  - Acceptance:
    - 게임과 동일하게 공용 프레임의 상단·가운데 배치를 사용하고 로그인 내부 카드의 테두리만 없앤다. 재료 표 첫 열에 실제 재료 번호를 표시한다. 날짜 상세에서 메뉴와 상태, 목표 1:1 프레임·공용 정답/오답 레시피, 생성 현황, 전체 조합 페이지를 바로 확인한다. 직접 편성의 분류에 멕시코·베트남·기타를 제공하고 저장 검증과 일치시킨다.
  - Checklist:
    - [x] 상단 정렬·로그인 카드·식재료 번호 확인
    - [x] 공용 플레이 결과 레시피와 상세·220개 전체 조합 접근 확인
    - [x] 분류가 UI·서버에 함께 반영되고 기존 편성과 플레이가 동작
  - Docs:
    - docs:prd/runtime-contract.md
  - Verification: 브라우저에서 게임·로그인·상세 같은 상단 좌표, 로그인 내부 테두리 0px, 320px·390px 넘침 없음, 정답 3종·오답 9종, 220장 10페이지와 상태 필터, 번호 1~120, 새 분류 3개를 확인했다. 단위 229개, 통합 128개, 빌드·타입 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-005] T-261203180456RPDCAX-admin-daily-menu-planning-09 LLM 실존 요리 편성·분류 균형·요리명 직접 입력
  - Date: 2026-12-04
  - Acceptance:
    - 자동 편성 및 AI 교체가 고정 목록 밖의 실존 요리명을 제안하고 최근 한 달 및 이미 편성한 메뉴 중복을 제외한다.
    - 멕시코·베트남·기타를 포함한 8개 분류의 최근 편성 빈도를 고려해 30일을 고르게 채운다.
    - 직접 입력은 요리명만 받고 레시피·태그·이미지는 기존 전날 출제 시점에 생성한다.
  - Checklist:
    - [x] 공급자 응답·중복·부분 실패·동시 편성·기존 예약 보존과 전날 생성 경계를 검증한다.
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

- 구현 결과 승인 (2026-12-04 KST) — 사용자가 로컬 편성과 구현 결과를 확인하고 A를 선택했다. 로컬 main 병합은 별도로 승인받는다.

### 테스트 실행 기록

최종 검증 코드 리비전 `a3f1d4f512cb5ba79a4e9b00430ba917596a9b3d`. 자정 동시 보류와 당일 수동 출제의 역회귀 두 건을 추가했다. 1차 검수 대상보다 변경된 리비전은 전체 검사를 다시 실행했으며, 공급자는 대역으로 확인했다. 디자인 수정 리비전 `21df7aed251c3eedbc311623f7b0deda6b26371e`에서 단위 229개, 통합 128개, 프로덕션 빌드·타입 검사를 재확인했다. 상단 가로 탐색과 TanStack Table 반영 리비전 `aa1ce78478efd886a9d27a73b716935ce20ca3f2`에서도 단위 229개, 통합 128개, 프로덕션 빌드와 타입 검사를 통과했다. 상세 화면과 공용 레시피를 반영한 `62ea4153faac884db444825f7f635512d121e221`에서 같은 전체 테스트·빌드와 브라우저 검증을 통과했다.

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test` | 2026-12-04 | PASS 229개 |
| `pnpm test:integration` | 2026-12-04 | PASS 128개. 격리 PostgreSQL·공급자 대역 |
| `pnpm build` | 2026-12-04 | PASS 프로덕션 빌드 |
| `pnpm exec tsc --noEmit` | 2026-12-04 | PASS 타입 검사 |
| `pnpm test:integration tests/integration/admin-access.test.ts` | 2026-12-04 | PASS 6개 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

- **태스크 09** — `pnpm test` 229개, 격리 PostgreSQL `pnpm test:integration` 133개, `pnpm build` 통과. 편성 통합 테스트는 분류 균형, 중복 경계, 부분 성공, 경쟁 요청, 기존 예약 및 전날 생성 경계를 대조했다. 운영자 API는 이름만 받으며 추천 저장 토큰의 위조, 만료, 다른 날짜·개정·세션을 거절한다.
- **실제 OpenAI·로컬 화면** — 격리된 빈 DB에서 메뉴 30개를 8개 분류에 3~4개씩 편성했다. 두 번째 실측은 13.7초이며 이미지 및 출제 작업 행은 0개였다. 베트남 반쎄오의 이름 기반 설계도에서 정답 3개와 후보 12개를 검증했다. 로컬 3000의 1440px·390px에서 요리명만 남았고, 실제 추천 HTTP 200 및 12월 5일 양저우 볶음밥의 조합 220개를 확인했다.

<!-- lee-spec-kit:workflow-sync sha256:c7edf49d2c57e5968a980eb785b9ef6c2469c8af65921494386e5a9cc9a990ca -->
