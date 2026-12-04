# Tasks: api-request-hardening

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
- **브랜치**: `feat/261204065906E4CQRM-api-request-hardening`
- **대기 중 변경 요청**: -
  - 구현 중 새로 수용한 사용자 요청을 잠시 표시하는 sync marker입니다
  - 요청을 `tasks.md`와 관련 문서에 반영한 뒤 값을 비우세요
- **Feature 리뷰**: Done
  - Feature 리뷰 handoff를 시작하면 `Running`, 리뷰 결과 기록까지 끝나면 `Done`으로 변경
- **Feature 리뷰 Evidence**: docs/features/261204065906E4CQRM-api-request-hardening/artifacts/feature-review.json
- **Feature 리뷰 Decision**: 결정: changes_requested — 카운터 SQL 시간 제한, 롤백 중 삭제, 방침 및 경유 운영 기준을 보완한다.
  - 형식: `결정: approve|changes_requested|blocked ...` (또는 `decision: ...`)
- **Feature 리뷰 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Feature 리뷰 Head**: 28091d1e1e7801c97119784d94a30a85458403f2
  - Feature 리뷰가 확인한 project code commit SHA
- **Feature 리뷰 Tree**: a669cfaca9621e51b66e502acd1215e5907124d3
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

- [DONE][NON-PRD] T-261204065906E4CQRM-api-request-hardening-01 Zod 보안 수정 버전 갱신
  - Date: 2026-12-04
  - Acceptance:
    - Zod를 4.6.6 이상 고정 버전으로 갱신하고 GHSA-mrhx-c7xc-m3w5 권고가 감사 결과에서 제거된다.
  - Checklist:
    - [x] 게임과 어드민, OpenAI 구조화 스키마 테스트와 타입 검사를 실행한다.
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-008] T-261204065906E4CQRM-api-request-hardening-02 신뢰된 IP와 공유 카운터 적용 및 어드민 로그인 제한
  - Date: 2026-12-04
  - Acceptance:
    - 신뢰된 네트워크 경로의 같은 IP에 15분 동안 10회가 적용되며 다른 IP는 자기 한도를 사용한다.
    - 위조하거나 잘못된 경유 정보, 저장소·키 오류에 로그인 세션을 만들지 않는다.
    - 경합과 만료를 PostgreSQL에서 제어하고 원본 IP 대신 HMAC과 만료를 기록한다.
  - Checklist:
    - [x] 관리자 정상 로그인·제한·실패, 복수 DB 연결, 만료 정리 및 경유 인증을 검증한다.
  - Docs:
    - docs:prd/foodle-prd.md
    - docs:prd/architecture-overview.md
    - docs:prd/runtime-contract.md
  - Review Evidence: -
  - Review Decision: -
  - Review Round: -
  - Reviewed Head: -
  - Reviewed Tree: -

- [DONE][PRD-FR-010] T-261204065906E4CQRM-api-request-hardening-03 랭킹 등록 IP별 요청 제한과 안내
  - Date: 2026-12-04
  - Acceptance:
    - 랭킹 POST는 같은 IP에서 60초당 10요청 후 429와 Retry-After를 반환한다.
    - 공유 IP의 서로 다른 성공 세션은 각각 등록되며 동일 세션의 첫 등록과 기존 순위를 보존한다.
  - Checklist:
    - [x] 다른 IP와 정상 조회, 입력·경유 오류, 중복·한도 경쟁을 통합 테스트한다.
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
- [x] 최종 결과를 공유했고, 필요한 사용자 확인을 문서화된 workflow checkpoint 기준으로 기록함 <!-- lee-spec-kit:completion:final-outcome -->

- 구현 결과 승인 (2026-12-04 KST) — 사용자가 A로 승인했다. 로컬 main 병합은 별도로 승인받는다.

### 테스트 실행 기록

> 명령어당 1개 행만 유지합니다. 같은 명령어를 다시 실행하면 새 행 추가 대신 기존 행의 시간/결과를 갱신하세요.
> `마지막 실행`은 `YYYY-MM-DD` 형식(로컬 날짜)으로 기록하세요.

| 명령어                   | 마지막 실행(로컬, YYYY-MM-DD) | 결과               |
| ------------------------ | ----------------------------- | ------------------ |
| `{실행한 테스트 명령어}` | `-`                           | `{PASS/FAIL 요약}` |

완료 기록에는 테스트뿐 아니라 build·typecheck·lint 등 Plan에서 정한 검증과 수동 검증 증거를 포함합니다. 자동 검사의 기준은 실제 `workflow.featureChecks`이며, 검사 생략은 통과로 기록하지 않고 명시적인 사유를 남깁니다.
| `pnpm audit --prod` | 2026-12-04 | 기존 Zod 권고 해소, 취약점 0건 |
| `pnpm test` | 2026-12-04 | 어드민 제한과 워커 정리 포함 258개 통과 |
| `pnpm test:integration` | 2026-12-04 | 카운터 테이블 잠금 시 양쪽 POST의 503과 기록 불변 포함 145개 통과 |
| `pnpm exec next typegen` 및 `pnpm exec tsc --noEmit --incremental false` | 2026-12-04 | 생성 타입과 타입 검사 통과 |
| `pnpm build` | 2026-12-04 | 전체 변경 반영 후 프로덕션 빌드 통과 |

- 이전 운영 리비전 `0febab2`에서 세션·랭킹이 있는 격리 DB를 준비하고 추가 마이그레이션을 적용했다. 이전·신규 앱 양쪽에서 로그인과 기존 관리자 세션, 공개 문제와 랭킹 읽기를 확인했다.
- Compose 검증에서 경유 인증 키와 IP 카운터 키가 웹의 런타임에만 들어가는 것을 확인했다. 경유 인증의 양성·거절 응답은 로컬 프록시 및 테스트 시크릿으로 확인했다.
- 격리한 로컬 프록시와 브라우저에서 랭킹 한도 초과 후 재시도 안내와 닉네임 유지, 한도 만료 후 등록 성공을 확인했다.
- 리뷰 반영 코드 리비전 `ad41ebcd6646dbc5d7cc1f1cc8b0188397b578b2`에서 통합 테스트와 빌드를 다시 실행했다. 기존 데이터가 있는 격리 환경에서 새 웹을 종료한 뒤 새 카운터만 비우고 이전 로그인·세션과 공개 문제·랭킹을 다시 확인했다.

<!-- lee-spec-kit:workflow-sync sha256:8bab1b11284e799a3c5582ae3777a3e74cb55d668ee128edf2a97ba29cfdeb01 -->
