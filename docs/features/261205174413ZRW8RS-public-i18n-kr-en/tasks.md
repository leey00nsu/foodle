# Tasks: public-i18n-kr-en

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
- **브랜치**: `feat/261205174413ZRW8RS-public-i18n-kr-en`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261205174413ZRW8RS-public-i18n-kr-en/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested · 과거 영문명 봉인, 결과 탐색과 언어 접근성 보완
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 2e861b30c791350858e5a8fa9e82b9951402cf8d
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: 8b9bb11e4f9cf57593b187b293556c315de36e2c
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

- [DONE][PRD-FR-011] T-261205174413ZRW8RS-public-i18n-kr-en-01 요리 한·영 대표명 저장과 과거 데이터 이관
  - Date: 2026-12-06
  - Acceptance:
    - 신규 추천·편성·직접 입력·저장·복원은 두 대표명을 쓰고 최근 한글 또는 영문 중복을 막는다.
    - 누락·충돌은 쓰기 없이 보고하며 과거 편성·출제·반려·복원 이력이 배치·이미지·기록을 보존한 채 변환된다.
  - Checklist:
    - [x] Drizzle, 변환 명령, 관련 LLM·편성·워커·검수·어드민과 기존 fixture를 변경한다.
    - [x] 구형 PostgreSQL 이관 실패·재시도, 배치 재개, 검수 복원·게시, 영문 중복 경합 및 월말 경계를 검증하고 운영 적용·복구 계약을 갱신한다.
  - Docs:
    - docs:prd/runtime-contract.md
  - 검증 결과 — 단위 267개, 통합 158개, 최종 이관 시나리오 2개 재검증, TypeScript, 프로덕션 빌드, Compose 확인. 구형 DB의 220개 이미지와 저장 시도를 보존했고 동일 배치의 재개와 보류 원본의 복원·게시를 검증했다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-001] T-261205174413ZRW8RS-public-i18n-kr-en-02 공개 한·영 URL과 로고 옆 언어 메뉴
  - Date: 2026-12-06
  - Acceptance:
    - 모든 공개 주소의 SSR lang·메타데이터·내부 탐색이 언어와 일치하고 관리자와 API가 기존 주소를 사용한다.
    - 메인 로고 옆과 공개 헤더 옆 Filled 지구본 메뉴가 로딩·오류·모바일·키보드에서도 동작한다.
  - Checklist:
    - [x] next-intl 설정·공개 레이아웃·로고·탐색·메뉴·메타데이터를 연결한다.
    - [x] 다섯 주소 쌍의 SSR lang·메타데이터·뒤로/앞으로·쿼리 보존·locale별 플레이 리다이렉트와 관리자 proxy를 검증하고 디자인·라우팅 문서를 갱신한다.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/architecture-overview.md
  - 검증 결과 — 다섯 한·영 주소 쌍의 SSR lang과 메타데이터, 관리자·API 경계, Chromium 320px/1100px 탐색·쿼리·뒤로/앞으로. Orca에서 Escape 초점 복귀·320px 너비·선택 유지와 대기 중 제출 1회 및 영어 결과 이동을 확인했다. 단위 267개, 범위 통합 63개와 빌드가 통과했다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-006] T-261205174413ZRW8RS-public-i18n-kr-en-03 공개 화면 번역과 익명 플레이 연속성
  - Date: 2026-12-06
  - Acceptance:
    - 홈·게임·결과·기록·도감의 표시와 공유·개인정보·접근성 문구가 선택한 언어로 표현된다.
    - 권한 내 공개 이름을 표시하고 같은 세션으로 선택·조리 대기·결과와 랭킹을 이어 간다.
  - Checklist:
    - [x] 메시지와 허용된 데이터만 번역하고 KST 날짜, 익명 진행, 숨겨진 힌트 규칙을 유지한다.
    - [x] POST 응답 지연 중 양방향 이동, 새로고침 뒤 동일 ID 복원, 이전 완료 자료·구형 재료의 번역 및 잠긴 이름 미노출을 검증하고 PRD에 반영한다.
  - Docs:
    - docs:prd/foodle-prd.md
  - 검증 결과 — 저장된 시도·구형 재료, 잠금 상태 응답, 어드민 레시피, 개인정보·공유를 검증했다. 최종 빌드에서 브라우저 조리 대기 중 한·영 양방향 전환과 완료 후 첫 새로고침을 실행했고 기존 제출 ID 및 1회 기록을 확인했다. 320px 결과 화면과 영문 도감, 공개 5개 주소 쌍을 확인했다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-001] T-261205174413ZRW8RS-public-i18n-kr-en-04 한영 메인 화면 겹침과 시작 버튼 줄바꿈 보정
  - Date: 2026-12-06
  - Acceptance:
    - 320px·390px·데스크톱에서 한국어와 영어 모두 홈 소개가 셰프·요리 사진·시작 버튼과 겹치지 않고 CTA가 한 줄이다.
    - 로고를 중앙에 두고 44px 지구본을 오른쪽에 배치한다. 기존 한국어 문구, 아트워크와 게임 진입·언어 메뉴를 유지한다.
  - Checklist:
    - [x] 영문 소개와 버튼을 간결하게 바꾸고 홈 콘텐츠를 Tailwind로 배치한다.
    - [x] 3088의 한영 홈에서 320px·390px·데스크톱 레이아웃과 탐색 버튼을 확인하고 빌드와 타입 검사를 통과한다.
  - 검증 결과 — Aside로 320·390·520·720·1100px의 두 언어를 확인했다. 소개·아트워크·버튼이 겹치지 않고 시작 버튼이 한 줄이며 로고 중심 오차가 0px이었다. 1100×768에서 시작 버튼이 첫 화면에 있으며 셰프와 사진의 너비는 보정 전과 같다. 언어 전환 후 시작 버튼으로 접근했다. 단위 267개, 통합 164개, 프로덕션 빌드 및 타입 검사 통과.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-001] T-261205174413ZRW8RS-public-i18n-kr-en-05 홈 언어 버튼을 게임 방법 옆으로 이동
  - Date: 2026-12-06
  - Acceptance:
    - 한·영 홈 시작 화면에서 지구본은 왼쪽 상단 물음표 바로 오른쪽의 같은 행에 있으며 로고는 중앙에 있다.
    - 지구본은 하나이며 두 언어 전환, 공통 헤더 및 기존 시작·도움말 동작을 보존한다.
  - Checklist:
    - [x] 홈 도구 그룹, 디자인 시스템과 PRD 문구를 사용자 지정 위치에 맞춘다.
    - [x] 3088의 양쪽 홈에서 모바일·데스크톱의 표시 순서와 언어 전환을 확인한다.
  - 검증 결과 — 3088의 한국어·영어 각각 320·390·1100px에서 지구본 하나가 물음표와 같은 행에 있고 6.4px 오른쪽에 배치된 것을 확인했다. 로고 가운데, 양방향 언어 전환과 도움말 열기, 가로 넘침 없음. 단위 267개, 통합 164개, TypeScript 및 프로덕션 빌드 통과.
  - Docs:
    - docs:designs/design-system.md
    - docs:prd/foodle-prd.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-001] T-261205174413ZRW8RS-public-i18n-kr-en-06 홈 원래 구도 복원과 한영 게임 시작 유지
  - Date: 2026-12-06
  - Acceptance:
    - 기존의 주방 배경 높이, 로고와 소개 위치, 양옆 셰프·요리 사진 크기와 배치 및 하단 시작 버튼 구도를 복원한다.
    - 홈에서 지구본이 물음표 바로 오른쪽에 있고 한·영 문구와 한 줄 시작 버튼을 지원한다.
  - Checklist:
    - [x] 홈의 구조와 위치만 복원하고 필요한 문구 줄바꿈·간격을 적용한다.
    - [x] 3088에서 두 언어의 데스크톱 및 좁은 화면 구도, 시작 버튼과 언어 전환을 확인한다.
  - 검증 결과 — 3088의 한·영 320·390·520·540·580·620·720·750·1100px에서 문구와 시작 버튼 간격, 시작 버튼 한 줄과 가로 넘침 없음 확인. 데스크톱 주방 576px, 셰프 293px, 기울어진 목표 사진 249px 및 하단 버튼 위치를 기존 구도와 대조했다. 양방향 언어 전환, 도움말 열기와 한·영 각각의 게임 진입 확인. 프로덕션 빌드·TypeScript·단위 267개·통합 164개 통과.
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

- 구현 결과 승인 (2026-12-06 KST) — 사용자가 `A`를 선택했다. 로컬 `main` 병합은 별도 승인 단계에서 결정한다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `pnpm test` | 2026-12-06 | PASS · 267개 |
| `pnpm test:integration` | 2026-12-06 | PASS · 격리 PostgreSQL 164개 |
| `pnpm build` | 2026-12-06 | PASS · Next.js production build |
| `pnpm exec tsc --noEmit --incremental false` | 2026-12-06 | PASS |
| `npx lee-spec-kit docs-audit --json --enforce` | 2026-12-06 | PASS |
| Orca 브라우저와 HTTP | 2026-12-06 | PASS · 다섯 한·영 URL, 키보드 초점·320px, 같은 제출 복원, 결과 탐색 경합, 영문 결과·도감·공유·개인정보, 보정한 홈의 한·영 5개 너비와 게임 진입, 최신 홈 도구 배치, 기존 홈 구도, 언어 전환과 한·영 게임 진입 |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.

<!-- lee-spec-kit:workflow-sync sha256:c89249dad5266d6357bdbb9026463d63502d5aa051887d0c89ec310634c3e882 -->
