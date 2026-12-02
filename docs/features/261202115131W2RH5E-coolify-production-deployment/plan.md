# Implementation Plan: coolify-production-deployment

> 필수 제목을 유지합니다. 기술 스택, 아키텍처, 파일 구조에 영향받는 구성 요소와 데이터 흐름, 변경 경로를 기록합니다. 작은 변경은 재사용하는 기존 방식과 바뀌는 경로만 간단히 적어도 됩니다.

> 스펙이 승인된 후 작성합니다.
> canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 아키텍처/파일/테스트 내용은 이 파일로 흡수하고 최종 SSOT는 여기로 유지합니다.

---

## 개요

- **기능 ID**: 261202115131W2RH5E
- **대상 레포**: foodle
- **작성일**: 2026-12-02
- **상태**: Approved
  - 값: Draft | Review | Approved
- **Plan 검수**: Done
  - 값: Pending | Running | Done
- **Plan 검수 Evidence**: docs/features/261202115131W2RH5E-coolify-production-deployment/artifacts/plan-review.json
  - 예: `docs/features/F001-foo/decisions.md` 또는 docs 루트 아래의 실제 리뷰 산출물
- **Plan 검수 Decision**: 결정: changes_requested
  - 형식: `결정: approve|changes_requested|blocked ...` 또는 `decision: ...`
- **Plan 검수 Round**: 1
  - `workflow-stage --json`이 반환한 양의 정수이며 첫 리뷰는 `1`
- **Plan 검수 Spec Hash**: f7e82007249e47c20fd8d523cc7252ee7f48ff4e7d561cfe8243ca4126e5c783
  - `workflow-stage --json`이 반환한 정확한 `specHash`
- **Plan 검수 Plan Hash**: 368ec29c03a1b21882327c39a150e298f8a4ffa7ef47f93c4cb86e8f1509d977
  - `workflow-stage --json`이 반환한 정확한 `planHash`

---

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 실행 | Node와 고정 pnpm, Next.js production build | 현재 웹·워커와 마이그레이션 명령을 재사용한다. |
| 데이터 | PostgreSQL 17, Drizzle, 운영 전용 named volume | 기동 순서를 고정하고 새 배포가 데이터를 보존하게 한다. |
| 라우팅 | Coolify의 Git 기반 Compose, Cloudflare DNS | 공개 웹 서비스 한 곳으로 HTTPS를 연결한다. |

## 아키텍처

1. 저장소 루트의 운영 Compose를 사용한다. 내부 `db` 서비스가 준비되면 one-shot `migrate`가 운영 DB에 Drizzle 변경을 적용한다. Compose는 종료 코드 0을 확인한 뒤 `web`과 `authoring-worker`를 시작한다. 마이그레이션의 restart는 no로 설정한다.
2. 웹과 마이그레이션은 같은 웹 Dockerfile에서 별도 대상을 빌드한다. 웹은 빌드된 Next.js와 런타임 의존성으로 0.0.0.0:3000에 리슨하고, 마이그레이션은 커밋된 SQL·저널과 기존 DB 명령을 사용한다. 워커는 기존 Dockerfile과 명령을 재사용한다. Docker 빌드 컨텍스트에서 env 파일, Git 메타데이터와 로컬 빌드 결과를 제외한다.
3. GitHub origin의 main을 Coolify에 등록한다. 같은 Coolify 프로젝트 안에서 `compose.prod.yaml`을 선택하고 `web=https://foodle.code-orangutan.site:3000`만 라우팅한다. PostgreSQL 포트를 호스트에 게시하지 않고 영구 볼륨을 둔다. API 키와 DB 비밀번호를 Coolify 런타임에서 공급한다. 웹에는 DB와 앱에 필요한 변수만, 워커에는 DB와 출제에 필요한 변수를 제공한다.
4. 비어 있는 운영 DB에서는 당일 출제 작업을 한 번 초기화한 뒤 워커에 맡긴다. 정상 부팅은 문제 미준비 상태에서도 확인할 수 있다. 게시 후 실제 공개 URL에서 푸들 문제 조회와 채점을 확인한다. Git 푸시와 실서버 검증은 승인된 기능이 로컬 main에 통합된 뒤 진행한다.

## 파일 구조

- `compose.prod.yaml`: 운영 서비스, 영속 저장소, 런타임 환경과 기동 순서.
- `Dockerfile`, `.dockerignore`: 웹 및 마이그레이션 빌드 경계.
- `docs/prd/architecture-overview.md`, `docs/prd/runtime-contract.md`: 운영 구조와 배포 절차.

## Technical Decisions

- **ADR Status**: Required
- **ADR Rationale**: Git과 운영 스택의 관계, 빈 DB 마이그레이션, 공개 네트워크 및 런타임 비밀값 설정이 배포를 결정한다. D001을 따른다.

---

## Curated Documentation Impact

README 보호와 보조 산출물 위치는 `agents` 문서의 해당 규칙을 우선합니다. README 불일치는 수정 요청이 없으면 `decisions.md`의 경로·근거·보류 사유를 참조하는 `NONE`으로 기록할 수 있으며, 이 예외에 별도 후속 항목이나 수정 승인을 요구하지 않습니다. 보존할 Feature 보조 산출물은 활성 Feature의 `artifacts/`에 저장하고 상대경로로 연결합니다.

발견한 문서 불일치는 `decisions.md`에만 남기고 종료하지 않습니다. 현재 사실의 명백한 오류가 승인 범위 안에 있으면 `UPDATE`/`ADD`와 task `Docs`로 연결합니다. 제품 의도 확인이나 범위 확장이 필요하면 충돌한 문서 경로·근거, 확인할 질문, 보류 이유와 실제 후속 task/Feature/issue 참조를 기록합니다. 없는 번호나 승인을 만들지 않습니다. 추적 항목 생성에 승인이 필요하면 사용자 확인 전 해결된 것으로 기록하지 않습니다. `NONE`의 근거에는 알려진 불일치가 없거나, 남은 불일치가 해당 후속 항목으로 추적되고 있음을 설명합니다. 코드나 OpenWiki에 맞추기 위해 미구현 PRD 요구를 삭제하지 않습니다.

> 모든 결정이 `NONE`이어도 영향 판정을 완료합니다. `NONE`은 사람이 관리하는 상위 문서를 검토했지만 변경할 필요가 없다는 뜻입니다. 생성형 OpenWiki 동기화는 별도로 판정합니다.

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: UPDATE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: UPDATE
- **Reason**: 안정적인 운영 구조와 배포 절차를 기존 아키텍처와 런타임 계약에 갱신한다. 제품 공개 규칙과 개발자 온보딩은 기존 의도대로 적용한다.
- **Targets**: docs:prd/architecture-overview.md, docs:prd/runtime-contract.md

---

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

| Kind | Decision | Target | Reason |
| ---- | -------- | ------ | ------ |

배포 및 서버 설정은 위 런타임 계약의 운영 섹션을 사용한다. 별도 디자인, 데이터 API, 채점 정책 변경은 없다.

---

## Verification Contract

### 변경 분류

- **유형**: NEW_BEHAVIOR
- **위험도**: HIGH

### 관찰 가능한 계약

- **지원해야 하는 동작**: 운영 Compose를 신규 DB에 기동한다. HTTPS 앞의 웹과 KST 출제 워커가 같은 영속 DB를 사용한다. GitHub main과 Coolify 빌드 커밋이 일치한다.
- **전제조건**: Docker/Compose, 연결된 GitHub 저장소와 Coolify 서버, 유효한 Cloudflare 호스트·운영 비밀값.
- **성공 후 보장**: 문제 유무와 관계 없이 웹이 정상 기동하며, 운영 DB와 워커에는 공개 라우트나 호스트 포트가 없다. 첫 문제가 게시되면 공개 도메인에서 기존 제출 계약을 사용할 수 있다.
- **중요한 실패 후 보장**: 마이그레이션 실패 시 정상 웹과 워커로 표시되지 않는다. 본 배포의 재시도에서 이름 붙인 DB 볼륨과 확정 문제를 보존한다.
- **의도적으로 지원하지 않는 사례**: 로컬 DB 데이터의 운영 이전, 기존 Coolify 앱의 교체, 별도의 공개 DB 연결.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| AC-02·03 | ADD | 수동 통합 | DB 미준비, 마이그레이션 실패 후 기동, 잘못된 런타임 변수 및 노출 | Compose 정규화 결과, 실제 컨테이너 종료·헬스 상태, SQL 저널, 바인딩 목록 |
| AC-01·04 | ADD | 수동 E2E | 다른 Git 소스와 포트, 잘못된 DNS·TLS | 원격 main SHA, Coolify 상태·빌드 로그, 공개 HTTPS 응답 |
| AC-05 | ADD | 수동 E2E | 자동 출제 미동작, 빈 당일 문제, 조리 이미지 누락 | 공개 오늘 문제·조리 API, 영속 워커 로그와 게시 결과 |
| 기존 플레이/출제 | NONE | 단위 | 컨테이너 실행 명령의 앱 컴파일 오류 | 기존 pnpm 테스트와 프로덕션 빌드 |

### 배포 경계 확인

- 임시 Compose에서 DB 헬스 준비와 마이그레이션 순서를 확인한다. 종료 코드 0이 아닌 마이그레이션을 강제로 주입한 경우 웹·워커가 시작되지 않아야 하고, 종료 코드 0을 복구하면 둘이 시작돼야 한다. 실배포에서 Coolify의 성공 상태와 각 컨테이너 상태를 대조한다.
- 임시 DB에 표식을 저장하고 스택을 내렸다가 볼륨을 유지한 상태로 새로 띄운다. DB 표식, 마이그레이션 저널, named volume 식별자가 살아 있어야 한다. 운영에서는 같은 Coolify 앱과 저장소 볼륨을 재사용한다.
- 운영 키 없이 웹·마이그레이션·워커 이미지를 빌드한다. 정규화된 Compose와 Coolify의 빌드·런타임 설정을 값 없이 확인해 비밀의 주입 대상과 웹만 공개한 라우팅을 검증한다.
- 공개 URL의 TLS, DNS 경로와 Coolify의 web 매핑을 대조한다. 출제 워커 인스턴스 하나와 다음 KST 날짜에 예약 하나를 로그 또는 DB에서 확인한다. 첫 문제의 실제 공개 제출에서 선택 조합의 채점과 저장 URL을 대조한다.

### 의도적으로 제외하는 테스트

- 기존 단위 테스트를 다시 사용한다. 운영 호스트 실제 브라우저와 HTTP 검증, disposable Compose 기동, 기존 테스트 결과로 이 배포 범위를 보호한다.

### 검증 실행

- **구현 중**: 임시 변수와 프로젝트 이름으로 Compose를 정규화해 서비스·환경·네트워크와 기동 순서를 확인한다. 가능한 로컬 Docker 엔진에서 먼저 빈 DB를 기동해 마이그레이션과 웹 헬스를 검증한다. 테스트 워커에는 실 공급자 키를 전달하지 않는다.
- **태스크 완료 전**: `pnpm test`와 `pnpm build` 및 변경 경로 검사를 실행한다. 실제 로컬 컨테이너 기동을 사용할 수 없으면 장애 이유와 독립적으로 검증한 범위를 기록한다.
- **Feature 완료 전**: 설정된 `pnpm test`와 `pnpm build`로 통합 후보를 검증한다.
- **수동/UI 검증**: 로컬 통합 승인 후 GitHub에 푸시한다. Coolify의 설정과 배포 상태, 공개 HTTPS와 오늘 문제, 실제 세 재료 조리 제출, 워커의 준비 로그를 관찰한다.
- **전체 테스트 필요 여부**: Yes — 이전 앱 동작을 보호하는 단위 검증과 프로덕션 빌드를 실행한다. 운영 작업은 통합 릴리스 후 별도로 검증한다.

---

## 관련 문서

- Spec: [spec.md](./spec.md)
- Decisions: [decisions.md](./decisions.md)
