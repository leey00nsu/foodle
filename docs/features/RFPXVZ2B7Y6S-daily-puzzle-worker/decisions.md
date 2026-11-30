# Decisions Log

## Spec 결정 확인

### SC-01: 출제 및 공개 시각과 검수

- **Status**: RESOLVED
- **Question**: 다음 날 문제를 언제 생성·점검하고 게시에 검수가 필요한가?
- **Options**: 운영자가 미리 검수하는 기존 방식과 워커가 데이터 검증 후 진행하는 자동 방식이 있다.
- **Recommendation**: 워커가 자정 전에 게시 등록하고 플레이 조회는 KST 날짜 규칙을 사용한다.
- **Answer**: 사용자는 별도 워커, KST 10시 다음 날 문제 준비, 22시 준비 확인, 자정 공개, 사람 검수 없는 자동화를 지정했다.
- **Decision**: 지정한 시각과 검수 조건을 적용하고 워커가 자동 등록을 마치면 기존 조회 경계에서 공개한다.
- **Spec Refs**: AC-01, AC-02, AC-03, AC-04

## 비교 자료

- [출제 흐름 전후 비교](artifacts/change-report.html)

## D001: KST 공개 시각과 생성 프로세스 분리 (2026-11-30)

- **Context**: 외부 스케줄러와 사람 검수에 의존하던 일일 출제를 웹 서버와 독립적으로 운영해야 한다.
- **Constraints**: 현재 날짜에는 게시된 문제 한 건만 두고, 생성 작업과 기존 수동 게시 기록을 보존한다.
- **Options**: 전용 외부 Cron 호출; Node 상시 워커와 PostgreSQL 작업 상태
- **Decision**: 워커가 10시와 22시 KST를 판단하고 기존 날짜별 서비스에서 생성과 자동 게시 등록을 수행한다. 공개 요청은 기존 KST 날짜 조회를 사용한다.
- **Rationale**: 스케줄러와 자정 쓰기 호출이 없어도 다음 날 문제를 조회할 수 있고 이미 접수한 생성은 재시작 후 복구할 수 있다.
- **Trace**:
  - **At DOING start**: SC-01에서 출제 10시, 준비 확인 22시, 자정 공개와 수동 검수 없는 실행을 결정했다.
  - **Before DONE**: `ecba05a`에서 자동 등록 시각을 저장하고 자동·수동 게시가 같은 검증 및 트랜잭션을 사용하게 했다.
  - **Post-merge check**: 게시 상태 조회는 KST 날짜로 제한한다. 통합 및 실행 기록은 [태스크](tasks.md)에서 추적한다.
- **Evidence**:
  - **Test/Log**: 격리 PostgreSQL에서 자정 전후 공개, 동시 등록, 트랜잭션 롤백과 수동 검수 기록 보존을 확인했다. [검증 기록](tasks.md)
  - **Test/Log**: KST 일정·재시작·종료 단위 검증 13개, 통합 검사 83개를 통과했다. 워커 이미지 빌드와 격리 Docker 및 pnpm SIGTERM 종료를 검증했다. [검증 기록](tasks.md)
- **Consequences**: 운영에서 외부 예약을 중지한 뒤 마이그레이션을 적용해야 한다. 워커의 야간 점검은 운영 로그에서 볼 수 있다.

## 워커 실행 검증

- 02 작업에서 워커의 날짜별 상태 조회, KST 스케줄, 단독 pnpm 진입점과 옵트인 Compose 서비스를 연결했다. 22시 이후 첫 점검이 반환한 상태를 대상 날짜별로 한 번 기록하고, 조회 예외가 발생했을 경우 다음 주기에 다시 확인한다. 자정 이후에는 오늘 날짜에 이미 시작한 작업을 재개한다.
- Compose의 `unless-stopped` 정책은 워커에만 적용했다. 워커의 PostgreSQL 연결·풀 대기 5초, 기본 서버 문 실행 4초, 기본 클라이언트 쿼리 응답 5초, 신호 수신 뒤 전체 정리 35초를 설정했다. Compose 정리 유예는 40초다.
- `pnpm test tests/unit/daily-puzzle-worker.test.ts` 13개, `pnpm test` 128개, `pnpm test:integration tests/integration/puzzle-authoring.test.ts` 35개, 격리 PostgreSQL과 모의 공급자를 사용한 전체 `pnpm test:integration` 83개가 통과했다. `pnpm build`는 워크트리 파일과 물리적 의존성 디렉터리를 복제한 임시 작업 공간에서 통과했다. `pnpm exec tsc --noEmit --incremental false`, `pnpm puzzle:daily --help`도 통과했다.
- `docker compose config --services`는 DB만, `docker compose --profile authoring config --services`는 DB와 워커를 표시했다. arm64 워커 이미지 빌드와 로컬 설정 파일 제외를 확인했다. 격리 Compose에서 워커는 중지 요청 뒤 0.209초 만에 코드 0으로 종료했다. PostgreSQL 시작 응답을 보류한 루프백에서 `pnpm puzzle:worker`는 SIGTERM 뒤 5.024초 만에 코드 0으로 종료했다. 첫 쿼리 응답 보류에서도 약 5초 뒤 정상 종료했다. Docker 데몬 재시작과 35초 강제 종료 경로는 실행 검증하지 않았다.

## Feature 리뷰 반영

독립 리뷰의 지적에 따라 DB 기한이 지난 대기 작업을 22시 점검 로그에서 즉시 만료로 표시하도록 수정했다. 기존 진행 단계가 만료를 저장하며 공급자를 다시 호출하지 않는다. 런타임 계약에 수동 운영 전 워커 종료와 재시작, 구형 초안 처리와 초기 품질 점검을 추가했다.

리뷰 대상은 `7fdc1ae`이며 이후 변경은 회귀 테스트로 검증한다. 운영 공급자 장애 장기화나 워커가 하루 내내 정지한 시나리오는 실제 배포에서 실행하지 않았다.

## 구현 동기화

<!-- lee-spec-kit:workflow-sync sha256:5115fc729f32e100bbd500f76c1b1ede66f3bba70ab9c8bfb779632787836526 -->
