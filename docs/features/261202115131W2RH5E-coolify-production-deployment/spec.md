# Feature Spec: Foodle 운영 배포

## 개요

- **기능 ID**: 261202115131W2RH5E
- **기능명**: coolify-production-deployment
- **대상 레포**: foodle
- **작성일**: 2026-12-02
- **상태**: Approved

## 목적

Foodle을 GitHub의 `main`을 원본으로 기존 Coolify 서버에 배포한다. 플레이어는 `https://foodle.code-orangutan.site`에서 정상적으로 게임을 시작할 수 있고, 출제 워커는 운영 DB에서 정해진 시간에 다음 날짜의 문제를 준비한다.

## Spec 결정 확인

- **Clarification Status**: Complete
- **Clarification Summary**: 사용자가 기존 Coolify 서버와 공개 저장소 `leey00nsu/foodle`, 별도 운영용 Compose, `foodle.code-orangutan.site` 사용을 확인했다. 로컬과 분리한 PostgreSQL과 기존 출제 규칙을 사용하는 제안에 동의했다. 현재 GitHub 저장소는 비어 있고 Coolify에 Foodle 리소스가 없다. 호스트는 Cloudflare에서 응답하면서 503 상태로 확인돼 배포 시 Coolify의 웹 대상과 DNS 원본을 확인한다. 추가 제품 선택이 필요한 부분은 없다.

## 변경 전후 비교

- **비교 보고서**: [배포 전후 비교](artifacts/change-report.html)

| 비교 항목 | As-Is | To-Be | 확인 |
| --- | --- | --- | --- |
| 소스 | 로컬 `main`에 코드가 있고 GitHub 저장소는 비어 있다. | 승인한 운영 파일을 `main`에 통합하고, GitHub `main`을 Coolify의 소스로 사용한다. | AC-01 |
| 컨테이너 | 로컬 Compose는 DB와 출제 워커를 실행한다. | 별도 운영 Compose가 웹과 워커를 같은 영속 PostgreSQL에 연결한다. | AC-02·03 |
| 공개 주소 | Cloudflare 경유 HTTPS가 503을 반환한다. | 해당 호스트의 HTTPS 요청을 Foodle 웹 컨테이너의 3000번으로 라우팅한다. | AC-04 |
| 일일 출제 | 배치 출제와 자정 공개를 격리 환경에서 검증했다. | 운영 환경에서 출제 워커를 한 개 실행하고 첫 문제의 공개와 실제 제출을 확인한다. | AC-05 |

## 사용자 스토리

### US-1: 공개 사이트에서 Foodle을 플레이한다

플레이어는 Foodle 주소로 접속해 오늘 문제를 열고, 재료 세 개를 고른 뒤 채점과 사전 생성된 사진을 받을 수 있어야 한다.

- **AC-04** Cloudflare 레코드와 Coolify의 웹 서비스 라우팅을 검증한다. 브라우저 주소에 포트를 추가하지 않고 `https://foodle.code-orangutan.site` 접속과 오늘 문제 API가 정상 동작한다. DB와 출제 워커에 공개 도메인을 붙이지 않는다.
- **AC-05** 운영 DB에 공개 가능한 당일 문제가 없으면 출제 작업을 초기화한다. 출제 페이지나 워커 로그에서 등록을 확인하고, 오늘 문제 조회와 조리 제출에서 준비된 조합 사진을 검증한다. 운영 워커는 KST 일정에 따라 다음 날을 준비한다.

### US-2: 같은 소스에서 운영을 배포하고 재배포한다

운영자는 GitHub `main`의 운영 정의를 배포하고 같은 PostgreSQL에서 운영 상태를 이어 갈 수 있어야 한다.

- **AC-01** `origin`을 `https://github.com/leey00nsu/foodle.git`으로 설정한다. 운영 설정을 통합한 로컬·원격 `main`의 커밋을 확인하고 Coolify는 동일 저장소와 브랜치를 배포한다.
- **AC-02** `compose.prod.yaml`이 Next.js 프로덕션 웹, 전용 PostgreSQL 17 및 기존 출제 워커를 구동한다. DB가 준비되고 Drizzle 마이그레이션이 적용되면 웹과 워커가 같은 DB를 사용한다. 기존 로컬 Compose는 개발 환경에 사용한다.
- **AC-03** 운영 DB의 데이터 디렉터리는 영구 볼륨에 저장한다. 운영 DB 비밀번호와 공급자 키는 Coolify에서 런타임으로 제공하며 Git 추적 파일과 이미지 빌드에 포함하지 않는다. 웹만 프록시에 공개하고 운영 로그에 비밀값을 기록하지 않는다.

## 기능 요구사항

### FR-1: 운영용 Docker Compose

Next.js 웹은 3000번에 리슨한다. 운영 수명 주기는 DB 준비, 마이그레이션, 웹과 워커 준비 순으로 진행한다. 기본 배포에서 독립 KST 출제 워커 한 개를 구동한다. 운영용 마이그레이션과 헬스 체크는 빈 DB에서 출제를 시작하기 전에 검증할 수 있어야 한다.

### FR-2: GitHub 원본 및 배포 연결

새 GitHub 저장소에 승인한 `main`을 푸시하고 기존 Coolify 서버의 Foodle 프로젝트에 Git 기반 Compose 앱으로 등록한다. `compose.prod.yaml` 경로와 공개 웹의 내부 3000번을 명시한다. Cloudflare 레코드가 의도한 원본을 가리키며 사이트 인증서와 게임 API가 동작하는지 확인한다.

### FR-3: 출제 워커와 첫 운영 데이터

OpenAI 키, Leesfield 키·Foodle 프로젝트 ID, 일일 모델 키를 워커에서 사용한다. 첫 문제는 기존 실제 출제 경로로 준비한다. 오늘과 다음 날짜의 DB 상태 및 워커 일정을 확인해 중복 출제를 피한다. 생성 완료 후 실제 제출로 채점과 사진 회수를 확인한다.

## 비기능 요구사항

- **운영 안정성**: 재배포에서 운영 DB 볼륨과 게시 이력을 보존한다. 마이그레이션 실패는 웹과 워커가 준비된 것으로 표시되지 않는다.
- **검증**: 운영 Compose 검증, 자동 테스트, 프로덕션 빌드와 배포 로그를 확인한다. 공개 주소에서 TLS·오늘 문제·조리 제출을 확인하고 DB와 워커는 Coolify 내부에서 확인한다.
- **접근성 및 비밀값**: 운영 DB와 워커는 내부 네트워크로 연결하고 API 키·DB 비밀번호를 서버 런타임에서 주입한다.

## 관련 문서

- PRD: [Foodle MVP](../../prd/foodle-prd.md)
- PRD Refs: `PRD-FR-001`, `PRD-FR-008`, `PRD-NFR-002`
- 운영 계약: [런타임 문서](../../prd/runtime-contract.md)
