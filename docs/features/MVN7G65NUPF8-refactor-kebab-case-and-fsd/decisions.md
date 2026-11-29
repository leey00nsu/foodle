# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

결과 공유와 생성량 제한이 통합된 소스를 기준으로 애플리케이션 경로, 의존 방향과 사용 중인 공개 API를 먼저 기록한다. 제품 기능이 실제로 공유하는 크기만큼만 레이어와 슬라이스를 사용한다.

- [코드 구조 비교](artifacts/change-report.html)

## 구조와 데이터 계약 확인

- TypeScript 구문을 파싱해 `src`, `tests`, `scripts`, `public`의 관리 파일 72개를 검사했다. 기존 업무 경로 제거, kebab-case, 프론트엔드 슬라이스 import 방향, 브라우저 코드의 서버 의존성, Leement 경로를 확인했다. 내부 모듈을 직접 시험하는 단위 테스트는 애플리케이션 의존성 검사에서 제외했다.
- `e157508`의 `drizzle-kit export` 결과와 리팩터링 후 SQL이 일치했다. 기존 Drizzle 스냅샷을 임시 디렉터리로 복사하고 `drizzle-kit generate --name proof`를 실행했을 때 새 마이그레이션이 생성되지 않았다.
- 일회용 Compose PostgreSQL에 2034-06-30 검수 초안을 만들어 `pnpm puzzle:daily hints 2034-06-30`을 실행했다. 이전 코드와 동일한 JSON으로 슬롯 5개와 각 후보 5개를 반환했다. 응답은 날짜·목표 URL·공개 후보만 담았고 출제 작업 행은 그대로였다.
- 프로덕션 빌드의 App Router 목록을 비교했다. 내부 동적 매개변수 이름을 정규화하면 공개 URL 형태가 모두 일치했다. Leement의 키보드 포커스와 비활성 버튼 CSS 유틸리티를 포함해 이전과 이후 CSS 45,884바이트가 같았다. 브라우저 정적 번들에는 검사 대상 서버 환경변수 이름과 PostgreSQL 드라이버 표식이 없었다.
- Chromium 390px 화면에서 Next.js 프로덕션 앱과 일회용 PostgreSQL로 이전·이후 버전을 각각 플레이했다. 첫 오답은 시드된 캐시에서 반환됐고 둘째 시도에서 정답을 맞혔다. 새로고침 후 종료 상태가 복원됐으며, 정답명 없는 이모지 두 줄과 두 실제 공유 원본 요청을 거쳐 생성된 1200×624 PNG를 확인했다. 테스트에서는 클립보드 값을 가로채고 브라우저 다운로드를 PNG 디코딩으로 확인했다. 외부 공급자에 새 생성을 요청하지 않았다.

- 최종 독립 검토에서 캐시 키 설명을 실제 구현에 맞춰 보완했다. 프롬프트 버전과 정렬한 선택 ID 쌍을 해시하며 문제 ID로 조회 범위를 구분하는 계약을 [런타임 문서](../../prd/runtime-contract.md#이미지-생성과-재사용)에 기록했다. 검토 후 변경은 런타임 설명, 캐시 코드 주석과 검증 기록에 한정했다.

## Spec 결정 확인

세션에서 사용자가 지정한 결정이다. Options와 Recommendation은 결정 당시의 맥락을 설명하기 위해 소급 정리했다.

### SC-01: 리팩터링 범위

- **Status**: RESOLVED
- **Question**: 파일명과 코드 구조 정리를 어떤 범위로 적용할까?
- **Options**: 제품 기능과 묶어 수정하거나 구조 리팩터링 Feature로 분리할 수 있다.
- **Recommendation**: 구조 변경만 추적하면 기존 동작 보존을 독립 검증할 수 있다.
- **Answer**: 사용자는 “리팩토링, kebab-case와 fsd 패턴 적용” Feature를 추가하라고 했다.
- **Decision**: 파일명과 FSD를 독립 리팩터링 범위로 남긴다.
- **Spec Refs**: 구조·기존 계약 인수 조건

## D001: Next 라우트와 FSD·서버 경계 분리 (2026-11-28)

- **Context**: 사용자가 kebab-case와 FSD 리팩터링을 명시했다.
- **Decision**: Next 진입점은 src/app, UI 조립은 _app과 _pages 및 하위 FSD 레이어, 서버 인프라는 src/server에 둔다.
- **Rationale**: 프레임워크 규약을 지키며 슬라이스의 의존 방향을 알 수 있다.
- **Trace**: 통합 커밋 `4e3b2a4d7fa0`의 [Spec](spec.md) 구조·기존 계약 유지 인수 조건.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html).

## 문서 감사와 README 보류 (2026-11-29)

- [Feature README](../README.md)는 로컬 Feature를 `F00X-{name}`로 표시하고 프로젝트에 `feature-base/`가 있다고 설명한다. [Idea README](../../ideas/README.md)의 승격 예시도 `F00X-…`다.
- 실제 Foodle 등록은 생성 ID로 된 `<id>-<slug>` 디렉터리의 `.feature.json`에 있다. 로컬 CLI의 `docs get create-feature --json`은 CLI가 관리하는 템플릿과 등록 흐름을 안내한다.
- Foodle의 README 보호 규칙에 따라 명시적인 README 수정 요청이 없어 이 감사에서는 두 파일의 수정과 온보딩 영향 반영을 보류했다.
