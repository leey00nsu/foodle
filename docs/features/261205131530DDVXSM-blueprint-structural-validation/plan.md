# Implementation Plan: blueprint-structural-validation

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261205131530DDVXSM
- **대상 레포**: foodle
- **작성일**: 2026-12-05
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261205131530DDVXSM-blueprint-structural-validation/artifacts/plan-review.json
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested · 배포 경계, 관리자 재생성, 기존 교정과 검증 실행 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: c1f74cfff5a4d36e1d2e94fb2afef40bf8defb954f66cca1bc318b5eb991d1e9
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 6410babba4bb9d8c75e39e42e9af9ebcc5aba46d91652287649afda86197e561
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| OpenAI 응답 | 기존 Responses strict JSON Schema와 Zod | 카탈로그 enum과 배열 수량을 응답과 서버에서 같은 스키마로 확인 |
| 저장·이미지 | 기존 PostgreSQL JSONB, 조합 생성기, Leesfield 어댑터 | 새 응답만 변환하고 진행 중 배치와 출시된 문제의 주소 보존 |

---

## 아키텍처

- OpenAI 최초·교정 요청은 공통 음식·촬영 묘사와 정답·오답 배열을 받는다. 신규 응답 전용 검증 함수가 빈 묘사, 등록 키, 전체 중복과 기존 근거 재료 소속을 확인한다. 편성 메뉴가 하나면 서버가 날짜·ID·이름을 넣는다. 복수 후보를 넘기는 기존 개발용 미리보기와 예약 경로에 한해서는 공급자가 허용 목록에서 ID를 고르고 날짜와 이름은 서버가 넣는다.
- 경계에서 응답을 현재 `daily-blueprint-v1`의 `correctKeys`와 `ingredients`로 변환한다. 기존 `baseIngredientKeys` 필드의 저장 호환값으로 신규 설계도는 빈 배열을 사용한다. 재료 순서는 변환 시 한 번 정하고 기존 공개 후보 섞기를 재사용한다. 저장된 v1 응답은 기존 옵션 순서와 원문 그대로 읽는다.
- 저장·복구·관리자 편집의 검증은 타입, 소속, 개수, 식별자와 무결성에 집중한다. 기존 데이터에 명시적으로 기록한 베이스 키와 후보의 겹침은 구조 검사로 확인한다. 자연어 의미를 판정하는 정규식과 별칭 사전 호출은 제거한다. 기존 배치의 본문, 키, URL, 채점·아이콘과 발행 봉인은 그대로 검증한다.
- 과거 진단은 작업 이력에 보존한다. 새 계약과 호환되는 코드·필드만 교정 요청에 넣는다. 과거 `ingredients[i]`처럼 정답·오답 중 어느 쪽인지 알 수 없는 필드 경로는 보내지 않는다. 폐기된 문장 진단은 새 응답에서 다시 충족할 조건으로 전달하지 않는다. 두 경우 모두 기존 메뉴와 교정 회수를 유지한다. 최종 실패한 날짜는 기존 권한과 운영 경로로 재개한다.
- 운영 배포 시 출제 워커의 새 작업을 잠시 멈추고 관리자와 내부 API의 출제 변경을 보류한다. 웹·워커가 동일 커밋이고 DB가 기존 배치 상태를 읽는 것을 확인한 뒤 작업을 재개한다. 새 설계도 저장 이후 구버전 워커와 관리자에서 해당 날짜를 처리하면 옛 단어 규칙으로 실패할 수 있다. 롤백 시 해당 날짜의 출제 쓰기는 호환 코드를 다시 적용할 때까지 보류한다.

---

## 파일 구조

- `src/server/authoring/daily-puzzle-blueprint.ts`, `openai-recipe.ts` — 응답 전용 스키마·검증, 저장 구조 변환과 모델 지시.
- `src/server/authoring/authoring-service.ts`, `puzzle-review.ts` — 교정 이력 호환과 워커·관리자 검증. 미사용 `blueprint-ingredient-mentions.ts` 제거.
- `tests/unit/puzzle-authoring.test.ts`, `tests/integration/puzzle-authoring.test.ts` 및 기존 OpenAI 모의 응답 진입점 — 응답 계약과 출제·저장 호환 검증.

---

## Technical Decisions

아키텍처, 인터페이스, 데이터, 의존성, 보안, 성능, 운영 동작에서 중요한 기술 선택이 있으면 ADR Status를 Required로 설정합니다. System architecture를 UPDATE 또는 ADD로 평가한 경우 ADR이 필요합니다. 중요한 기술 선택이 없을 때는 None으로 설정합니다. 선택 내용 또는 기술 선택이 없었던 이유를 ADR Rationale에 기록합니다. Plan 검수 전에는 이를 [결정 기록](decisions.md)의 D001에 작성합니다. 구현 중 새로운 기술 선택을 하면 이 평가도 갱신합니다.

- **ADR Status**: Required
- **ADR Rationale**: 공급자 응답 계약과 영속 설계도를 분리한다. 기존 배치를 재생성하지 않는 근거와 버전 동시 적용 조건은 [D001](decisions.md#d001-blueprint-structural-validation-결정-2026-12-05)에 기록한다.

---

## Curated Documentation Impact

README 보호와 보조 산출물 위치는 `agents` 문서의 해당 규칙을 우선합니다. README 불일치는 수정 요청이 없으면 `decisions.md`의 경로·근거·보류 사유를 참조하는 `NONE`으로 기록할 수 있으며, 이 예외에 별도 후속 항목이나 수정 승인을 요구하지 않습니다. 보존할 Feature 보조 산출물은 활성 Feature의 `artifacts/`에 저장하고 상대경로로 연결합니다.

발견한 문서 불일치는 `decisions.md`에만 남기고 종료하지 않습니다. 현재 사실의 명백한 오류가 승인 범위 안에 있으면 `UPDATE`/`ADD`와 task `Docs`로 연결합니다. 제품 의도 확인이나 범위 확장이 필요하면 충돌한 문서 경로·근거, 확인할 질문, 보류 이유와 실제 후속 task/Feature/issue 참조를 기록합니다. 없는 번호나 승인을 만들지 않습니다. 추적 항목 생성에 승인이 필요하면 사용자 확인 전 해결된 것으로 기록하지 않습니다. `NONE`의 근거에는 알려진 불일치가 없거나, 남은 불일치가 해당 후속 항목으로 추적되고 있음을 설명합니다. 코드나 OpenWiki에 맞추기 위해 미구현 PRD 요구를 삭제하지 않습니다.

> 모든 결정이 `NONE`이어도 영향 판정을 완료합니다. `NONE`은 사람이 관리하는 상위 문서를 검토했지만 변경할 필요가 없다는 뜻입니다. 생성형 OpenWiki 동기화는 별도로 판정합니다.

- **Schema**: 2
- **Assessment**: Complete
  - 값: Pending | Complete
- **Product requirements**: UPDATE
  - 값: NONE | UPDATE | ADD
- **System architecture**: UPDATE
  - 값: NONE | UPDATE | ADD
- **Onboarding entrypoint**: NONE
  - 값: NONE | UPDATE | ADD
- **Operational/runtime contract**: UPDATE
  - 값: NONE | UPDATE | ADD
- **Reason**: LLM 응답 그룹과 출제의 차단 기준, 저장 계약과 복구 경계를 실행 코드에 맞춘다. 설치와 기존 화면 진입 절차는 그대로 적용한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md
  - UPDATE 또는 ADD가 하나라도 있으면 쉼표로 구분한 `docs:<path>`와 `project:<path>` 대상을 기록합니다.
  - `docs:<path>`는 설정된 docs 디렉터리 기준이고 `project:<path>`는 프로젝트 저장소 루트 기준입니다. 루트 이름을 반복하지 마세요(예: `docs:docs/agents/constitution.md`가 아니라 `docs:agents/constitution.md`).
  - 모든 대상은 task `Docs` 목록에 연결하고 Feature 리뷰 전에 활성 Feature scope로 커밋합니다.

---

## Additional Curated Impacts

> constitution/custom, 디자인 시스템, API·데이터, 보안, 배포, 관측성처럼 조건부로 존재하는 상위 문서를 판정합니다. 해당 영향이 없으면 `Decision: NONE`을 명시하고 표는 비워 둡니다.

- **Assessment**: Complete
- **Decision**: NONE
  - 값: NONE | DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| -    | -        | -      | -      |

허용 Kind: `engineering-agent-policy`, `design-system-ux`, `api-data-contract`, `security-privacy`, `release-deployment`, `observability`, `other-curated`

`DECLARED` 행의 Decision은 `UPDATE` 또는 `ADD`이고, Target은 `docs:<path>` 또는 `project:<path>`여야 합니다. 모든 Target은 task `Docs` 목록에 연결합니다.
`docs:<path>`는 설정된 docs 디렉터리에서, `project:<path>`는 프로젝트 저장소 루트에서 해석합니다.

---

## Verification Contract

Feature 완료 전 검사는 실제 `workflow.featureChecks`(컴포넌트 override 포함)를 기준으로 작성합니다. 추가 자동 검사는 실행 설정에도 등록하세요. build 포함 여부와 중복 생략 근거, 수동 검증 증거를 명시하세요.


### 변경 분류

- **유형**: BUG_FIX
- **위험도**: MEDIUM

### 관찰 가능한 계약

- **지원해야 하는 동작**: 첫 요청과 같은 메뉴의 교정, 기존 미리보기 메뉴 선택, 저장된 날짜 배치와 검수 작업 재개.
- **전제조건**: 공식 카탈로그 120종, 기존 편성과 KST 공개 규칙, 공급자 모의 응답과 격리 PostgreSQL.
- **성공 후 보장**: 정답 3개와 후보 12개가 고정되며, 동일한 220개 조합과 정답 이미지가 게시 전에 연결된다.
- **중요한 실패 후 보장**: 계약 위반은 설계도·외부 배치를 만들기 전에 처리한다. 실패한 날짜가 무단으로 재개되거나 과거 배치가 재접수되지 않는다.
- **의도적으로 지원하지 않는 사례**: 영문 문장만으로 요리의 사실성이나 최종 사진에서 재료가 보이는지를 판정하는 검사, 운영 환경에서 발생한 실패의 일괄 재처리.

### 테스트 결정

| 계약 / 요구사항 | 결정                  | 테스트 수준                     | 보호할 현실적인 회귀 | 독립적인 Oracle            |
| --------------- | --------------------- | ------------------------------- | -------------------- | -------------------------- |
| AC-01·02 | UPDATE | 단위·통합 | 잘못된 구조가 통과하거나 편성이 모델 응답으로 바뀜 | 요청 스키마, DB 저장값, 고정 후보 집합 |
| AC-03 | UPDATE | 단위·통합 | 정상 음식 문구가 거부되거나 구조 오류를 교정하지 않음 | 재현 문구와 실제 오류 필드, 모의 요청 기록 |
| AC-04·05 | UPDATE | 통합 | 기존 옵션 순서, 조합 해시·본문, 발행·검수 경계 변경 또는 관리자의 정상 문구 수정 차단 | 기존 저장 픽스처 원문, 구형 오탐을 포함한 관리자 재생성 본문, 구조 오류 이후 보존된 세대와 게시 조회 |
| AC-06 | UPDATE | 통합 | 구형 진단 재전송, 기존 교정 회수 손실 또는 실패 날짜 자동 재개 | DB에 미리 저장한 문장 진단과 구형 배열 경로, 같은 메뉴의 요청 기록과 교정 회수 |

### 의도적으로 제외하는 테스트

- 기존 스위트의 조리, 보류, 복구와 자정 검증을 재사용한다. 렌더링된 이미지의 주관적 품질과 실제 공급자 비용은 자동 검사에서 제외한다.

### 검증 실행

성능 개선이 목적이거나 주장되는 변경은 `decisions.md`의 **성능 개선 근거 기록**에 맞춰 기준선 revision, 지표·단위·개선 방향·목표·부작용 한계, 재현 명령·환경·데이터·부하·캐시·워밍업·반복/표본·통계·원본 근거 저장 방식을 여기서 정합니다. 구현 전후 같은 절차를 사용하고 ADR의 `Performance Evidence`로 결과를 연결합니다. 측정이 불가능한 조건과 대체 근거의 한계를 명시하며 승인되지 않은 영구 테스트·벤치마크를 추가하지 않습니다.

- **구현 중**: 관련 Vitest 단위·통합 테스트를 실행한다.
- **태스크 완료 전**: `pnpm test`, 필요 범위의 격리 PostgreSQL 통합 테스트, 타입 검사와 변경 diff 검사를 수행한다.
- **Feature 완료 전**: `pnpm test`와 `pnpm build`를 기존 공통 자동 검사로 실행한다. 이번 Feature의 호환성 증거로 별도 PostgreSQL 17에서 `FOODLE_INTEGRATION_ADMIN_URL`을 지정해 `pnpm test:integration`을 실행하고 결과를 Tasks에 남긴다. 다른 Feature의 공통 검사에 DB 의존성을 추가하지 않는다.
- **수동/UI 검증**: 기록된 가츠동 오류를 재현하는 문구를 새 계약의 모의 설계도로 전달해 구조 검증 이후 요청을 확인한다.
- **전체 테스트 필요 여부**: Yes — 업스트림 스키마와 저장·운영 경로가 함께 영향을 받는다.

---

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
