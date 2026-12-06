# Implementation Plan: public-i18n-kr-en

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261205174413ZRW8RS
- **대상 레포**: foodle
- **작성일**: 2026-12-06
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261205174413ZRW8RS-public-i18n-kr-en/artifacts/plan-review.json
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested · 이관·예약 경합·로캘 전환 검증 보완
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: 09283d1094f01147b879c5a21204d0cf882f93317d6c75d6121bebf0915dd6ee
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 219651a6a1fffdeb2f8173a633eb58decf21fe094acfd74dac6224ddc9fa45ef
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| ---- | ---- | ---- |
| 공개 다국어 | Next.js App Router, next-intl, 한국어·영어 메시지 | SSR의 문서 언어와 링크를 현재 주소에 연결 |
| 사용자 상태 | Zustand, TanStack Query, 기존 익명 쿠키·로컬 기록 | 경로의 언어와 조리 작업·시도 식별자를 독립적으로 유지 |
| 메뉴 데이터 | PostgreSQL, Drizzle, OpenAI 구조화 메뉴 응답 | 출제 데이터와 두 대표명의 생명주기를 연결하고 이미지 요청 원문을 보존 |
| 언어 메뉴 | Leement 기반 공통 버튼·메뉴, Reicon Globe Filled | 기존 탐색 메뉴와 같은 키보드·초점 동작 |

---

## 아키텍처

1. LLM의 메뉴 응답은 한글·영문 대표명과 요리권을 반환한다. 직접 입력한 한국어 이름은 원문을 보존하고 영문 대표명을 받는다. 최근 편성과 예약의 두 이름을 기존 월간 범위에서 비교하고 저장 직전 경합을 재검사한다. 식별자와 이후 설계도/시드/이미지 생성 계약은 유지한다.
2. 검증된 영문명을 편성 개정 및 공개 퍼즐의 영속 레코드에 두고, 개정 source·예약·반려·복원 source 또한 두 이름으로 유지한다. Drizzle 변경과 별도로 검토 가능한 변환 절차를 제공한다. 사전 조회에서 영문명 후보, 미확정 이름과 정규화 충돌을 정리해 출제 상태·이력별 대응표를 만든다. 정본 카탈로그의 명시적 대응과 검토한 대응표를 사용한다. 미확정 또는 서로 다른 매핑이 있는 경우 쓰기 없이 오류로 처리한다. 검증 직전 DB 백업을 확보하고 워커/웹의 쓰기를 멈춘 상태에서 트랜잭션으로 재확인·백필·대상 JSON 별칭 제거·검증을 한다. 일반 시작/읽기 경로에 옛 구조의 폴백을 두지 않는다. SQL/관리 명령의 롤백은 이전 코드와 백업을 함께 복원하는 순서로 문서화한다. 출제 메뉴 식별자, 레시피/설계도, 봉인 해시와 작업 원본, 이미지 URL, 랭킹은 비교 대상이다.
3. 공개 경로는 next-intl의 as-needed 방식과 localeDetection 비활성화를 사용한다. 공개용 지역화 레이아웃이 문서 lang, 메시지, 메타데이터를 소유한다. 관리자와 API 기존 경로는 기존 동작과 캐시 정책을 적용한다. 로고와 나머지 내부 링크는 현재 언어를 유지한다. 언어 메뉴는 현재 경로와 쿼리를 그대로 넘긴다. 홈에서는 언어 버튼을 왼쪽 상단 물음표 다음에 두고 양쪽 언어에서 같은 순서를 검증한다.
4. 표시 언어는 익명 세션·KST 날짜·퍼즐·조리 요청의 식별자에 포함하지 않는다. 진행 중 조리 상태, 선택·제출과 기록은 주소 전환 시 공유 상태와 기존 복원 계약으로 잇는다. 로캘별 응답으로 이름을 바꾸는 조회만 해당 로캘에 맞춰 분리하고 기록을 이중 집계하지 않는다. 첫 응답은 아이콘과 같은 가림 길이를 제공하고 기존 공개 조건에 이른 결과에만 카탈로그 영문 재료명과 퍼즐 영문명을 사용한다. 기게시 기록은 안정된 ID 또는 공개된 자료에서 대상 언어의 표시 이름을 복원한다.

---

### 리뷰에서 확정한 경계

- 중복 판정은 NFKC, 소문자와 구두점·공백 제거를 같은 함수로 적용한다. 출제 예약은 두 날짜 중 후일에서 달력상 한 달을 뺀 경계를 포함하고, 편성은 기존 계약처럼 달력상 한 달과 30일 창의 합집합을 적용한다. 기존 편성도 두 기준의 합집합을 적용한다. 최종 검사와 저장은 날짜, 작업 행, 공용 예약 advisory lock의 기존 순서를 따른다. 인접 날짜의 영문 철자 변형 경합에서 하나만 저장되는지 확인한다.
- 배치 데이터 이관은 이름 컬럼과 지정된 source/복원 JSON 경로만 수정한다. 기존 한글명 및 고정 메뉴 식별자, 설계도·레시피·시드·봉인 해시, 배치 본문·멱등 키·공급자 ID·이미지와 시도·랭킹은 전후 동일해야 한다. 이전 데이터에서 준비 중인 배치와 보류 중인 퍼즐을 각각 이관해 재개 및 복원·게시까지 실행한다.
- 운영 전환은 자동 배포와 쓰기 재개를 분리한다. 백필에 앞서 웹·워커를 내려 쓰기를 멈추고 DB 백업과 매핑을 확정한다. 프로덕션 compose의 기존 one-shot migrate 서비스에서 스키마와 백필 상태를 검사하고 미완료라면 종료 실패로 웹·워커를 계속 차단한다. 기존 스택 및 DB에서 재연한 사전 확인과 오류·재시도 순서를 런타임 문서에 담는다. 쓰기 재개 전에는 백업 복구가 가능하다. 쓰기 재개 후에는 현 DB를 보존하고 앞으로 수정하는 방식으로 복구한다. 과거 DB 전체 복구는 이후 게임 기록을 병합하는 별도 복구 작업으로 취급한다.
- React 루트에 조리 런타임을 한 번 유지한다. locale 라우트 경계가 바뀌어도 스토어·쿼리 클라이언트가 처리 중인 요청을 소유하고 결과 이동은 최신 locale을 참조한다. 전체 새로고침 때는 영속된 기존 제출 ID로 조회하고 서버가 이미 사용한 기존 시도 하나를 복원한다. 보류된 POST 응답 중 양방향 언어 변경, 응답 확정 전후 새로고침, 실제 POST 및 시도 수를 확인한다.
- 기존 결과 JSON 및 브라우저 기록은 안정 ID에 따라 렌더 시 표시명을 결정한다. 완료 후 공개된 요리명·선택한 재료명과 카탈로그 없는 구형 재료명만 그대로 복원한다. 잠금 상태의 응답에는 두 언어 모두 이름과 카탈로그 역조회에 쓰는 키를 노출하지 않는다. 기록 추가 호출 없이 선택 언어에서 이름과 집계가 맞는지 검증한다.
- URL 검증은 다섯 경로 쌍 각각에서 한국어 기본·영어 접두사, SSR lang, canonical·alternate, 쿼리를 가진 전환과 뒤로·앞으로, 언어별 완료 리다이렉트를 확인한다. 한국어 URL을 영문 브라우저 설정으로 열고 관리자 리다이렉트·캐시 헤더도 대조한다.

## 파일 구조

```text
src/app/                         공개 로캘 경로·레이아웃과 기존 관리자/API
src/proxy.ts                     공개 로캘 라우팅과 기존 관리자 응답 정책
src/shared/                      next-intl 로캘 경계·탐색과 현지화 메시지
src/_app/play/                   익명 진행·조리 복원과 공개 라우트 연결
src/_pages/ 및 src/widgets/       홈, 플레이, 결과, 기록, 도감과 언어 메뉴
src/features/ 및 src/entities/   번역 문구, 공유, 공개 데이터와 기존 세션
src/server/authoring/            두 대표명 응답·편성·예약·검수 및 기존 설계도
src/server/play/                 승인된 표시 데이터와 동일한 익명 세션
src/server/db/, drizzle/         대표명 스키마와 이력 보존 마이그레이션
scripts/                        대표명 사전 검사, 변환, 운영 적용 명령
tests/                          데이터, 출제, 플레이 및 라우팅 회귀
```

---

## Technical Decisions

아키텍처, 인터페이스, 데이터, 의존성, 보안, 성능, 운영 동작에서 중요한 기술 선택이 있으면 ADR Status를 Required로 설정합니다. System architecture를 UPDATE 또는 ADD로 평가한 경우 ADR이 필요합니다. 중요한 기술 선택이 없을 때는 None으로 설정합니다. 선택 내용 또는 기술 선택이 없었던 이유를 ADR Rationale에 기록합니다. Plan 검수 전에는 이를 [결정 기록](decisions.md)의 D001에 작성합니다. 구현 중 새로운 기술 선택을 하면 이 평가도 갱신합니다.

- **ADR Status**: Required
- **ADR Rationale**: D001에서 공개 URL과 언어 상태, 저장된 요리 데이터의 전환 및 복구를 결정한다.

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
- **Reason**: 주소·공개 범위·대표명 저장 및 운영 적용에 영향을 준다. 개발 진입점은 기존 README 명령으로 유지한다.
- **Targets**: docs:prd/foodle-prd.md, docs:prd/architecture-overview.md, docs:prd/runtime-contract.md
  - UPDATE 또는 ADD가 하나라도 있으면 쉼표로 구분한 `docs:<path>`와 `project:<path>` 대상을 기록합니다.
  - `docs:<path>`는 설정된 docs 디렉터리 기준이고 `project:<path>`는 프로젝트 저장소 루트 기준입니다. 루트 이름을 반복하지 마세요(예: `docs:docs/agents/constitution.md`가 아니라 `docs:agents/constitution.md`).
  - 모든 대상은 task `Docs` 목록에 연결하고 Feature 리뷰 전에 활성 Feature scope로 커밋합니다.

---

## Additional Curated Impacts

> constitution/custom, 디자인 시스템, API·데이터, 보안, 배포, 관측성처럼 조건부로 존재하는 상위 문서를 판정합니다. 해당 영향이 없으면 `Decision: NONE`을 명시하고 표는 비워 둡니다.

- **Assessment**: Complete
- **Decision**: DECLARED
  - 값: NONE | DECLARED

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |
| design-system-ux | UPDATE | docs:designs/design-system.md | 로고 옆 언어 메뉴, 제목 위치, 접근성과 모바일 배치 |

허용 Kind: `engineering-agent-policy`, `design-system-ux`, `api-data-contract`, `security-privacy`, `release-deployment`, `observability`, `other-curated`

`DECLARED` 행의 Decision은 `UPDATE` 또는 `ADD`이고, Target은 `docs:<path>` 또는 `project:<path>`여야 합니다. 모든 Target은 task `Docs` 목록에 연결합니다.
`docs:<path>`는 설정된 docs 디렉터리에서, `project:<path>`는 프로젝트 저장소 루트에서 해석합니다.

---

## Verification Contract

Feature 완료 전 검사는 실제 `workflow.featureChecks`(컴포넌트 override 포함)를 기준으로 작성합니다. 추가 자동 검사는 실행 설정에도 등록하세요. build 포함 여부와 중복 생략 근거, 수동 검증 증거를 명시하세요.


### 변경 분류

- **유형**: HIGH_RISK
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: AC-01~08. 양방향 공개 로캘 탐색, 스포일러 차단, 익명 플레이 연속성, 두 대표명 편성 및 이력 보존
- **전제조건**: 로컬 격리 PostgreSQL과 이전 스키마 이력, 두 로캘의 메시지, 게시·보류·예약·반려·구형 재료 샘플
- **성공 후 보장**: 정확한 SSR lang, 같은 KST 퍼즐과 시도, 모든 확정 요리의 대표명 한 쌍, 기존 조리 자산과 결과의 동일성
- **중요한 실패 후 보장**: 미확정 영문명·충돌 시 DB 변경 없음. 비공개 요리·재료 이름은 권한을 얻기 전 응답에 없음. 대기 작업의 결과는 한 번만 반영
- **의도적으로 지원하지 않는 사례**: 관리자 UI 번역, 전 세계 공용 출제 시각 변경, 자유로운 동의어 전부를 자동 식별하는 영구 메뉴 사전

### 테스트 결정

| 계약 / 요구사항 | 결정                  | 테스트 수준                     | 보호할 현실적인 회귀 | 독립적인 Oracle            |
| --------------- | --------------------- | ------------------------------- | -------------------- | -------------------------- |
| AC-01·02 | ADD | 통합·브라우저 | 기존 URL 변경, 페이지 이탈, 잘못된 SSR lang, 초점 소실 | 주소, HTML, 링크와 브라우저 이벤트 |
| AC-03·04·07 | UPDATE | 단위·통합·브라우저 | 영문 누락, 비공개 답안 노출, 중복 시도, KST 날짜 불일치 | 익명 세션 응답, 저장 시도 및 UI |
| AC-05·06 | UPDATE | 단위·통합 | LLM 형식, 직접 등록 이름, 최근 한·영 중복 경합 | 구체 한·영 이름과 실제 PostgreSQL 편성 |
| AC-08 | ADD | 통합 | 데이터 손실, 고정 이미지·복원 데이터 변경, 반복 실행 오작동 | 이관 전후 행·ID·시드·요청 본문·이미지 및 랭킹 비교 |

### 의도적으로 제외하는 테스트

- 프레임워크 번역 기능 자체의 단위 검증과 운영 공급자 과금 호출은 생략한다. 구조화 응답은 고정 모델 응답으로 확인한다.

### 검증 실행

성능 개선이 목적이거나 주장되는 변경은 `decisions.md`의 **성능 개선 근거 기록**에 맞춰 기준선 revision, 지표·단위·개선 방향·목표·부작용 한계, 재현 명령·환경·데이터·부하·캐시·워밍업·반복/표본·통계·원본 근거 저장 방식을 여기서 정합니다. 구현 전후 같은 절차를 사용하고 ADR의 `Performance Evidence`로 결과를 연결합니다. 측정이 불가능한 조건과 대체 근거의 한계를 명시하며 승인되지 않은 영구 테스트·벤치마크를 추가하지 않습니다.

- **구현 중**: pnpm test의 대상 파일과 pnpm exec tsc --noEmit --incremental false
- **태스크 완료 전**: 변경 경로의 단위·통합 회귀와 git diff --check. 데이터 작업은 실제 격리 PostgreSQL에서 dry-run과 적용 및 반복 적용 검증
- **Feature 완료 전**: pnpm test, pnpm build, pnpm test:integration과 docs-audit. 새 변환 명령을 빈 DB와 구형 데이터 모두에서 실행
- **수동/UI 검증**: 320px 및 데스크톱에서 공용 다섯 경로의 직접 이동과 새로고침, 언어 전환, 메뉴 키보드와 초점, 선택·요리 대기·완료 전환, 랭킹과 아카이브 권한. SSR lang·메타데이터와 레이아웃을 확인
- **전체 테스트 필요 여부**: Yes — 출제, 플레이, 운영 이력 DB와 전 화면에 공통 변경이 닿는다. Yes | No — (이유)

---

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
