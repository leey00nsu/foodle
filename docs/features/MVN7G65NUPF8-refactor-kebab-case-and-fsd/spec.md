# Feature Spec: 리팩토링 · kebab-case와 FSD 패턴 적용

## 개요

- **기능 ID**: MVN7G65NUPF8
- **대상 레포**: foodle
- **작성일**: 2026-11-28
- **상태**: Approved
- **통합일**: 2026-11-28 (KST)

## 목적

Foodle의 동작을 유지하면서 프로젝트 소스 이름과 프론트엔드 의존성 경계를 일관되게 만든다. 순서는 결과 공유와 생성량 제한 통합 이후로 잡는다.

## Spec 결정 확인

- **Clarification Status**: Complete
- **Clarification Summary**: 사용자가 별도 리팩터링 Feature로 kebab-case와 FSD를 지정했다. 제품 요구와 공개 계약을 유지하는 범위이며 레이어 배치와 검증은 구현 계획에서 상세화한다.

## 변경 전후 비교

| 변경 전 | 변경 후 |
| --- | --- |
| 화면과 상태, 서버의 배치에 공통 기준이 부족했다. | Next 라우트와 서버 인프라를 구분하고 UI를 FSD로 정리한다. |

- [코드 구조 비교](artifacts/change-report.html)

이 표는 이 Feature가 통합된 시점의 변화를 설명한다.

## 사용자 스토리

개발자는 기능과 공용 코드의 역할에 맞게 변경할 레이어를 고를 수 있다.

## 기능 요구사항

- **AC-01** 프로젝트가 관리하는 소스와 테스트·도구의 파일과 디렉터리는 kebab-case로 정리한다. 동적 제출 경로의 내부 매개변수도 포함한다. 프레임워크·도구에서 요구하는 예약 이름과 적용한 SQL 마이그레이션 경로는 기존 계약을 따른다.
- **AC-02** Next.js App Router는 기존 공개 경로에서 동작한다. 페이지와 라우트는 진입점으로 두고, UI·모델·API 연동을 실제 사용 범위에 맞는 FSD 레이어와 슬라이스로 이동한다.
- **AC-03** 슬라이스 간 소비는 명시적으로 내보내는 public API를 통한다. 서로 다른 같은 레이어의 슬라이스에 직접 의존하지 않으며, 서버 전용 DB와 키 로직은 브라우저의 import 경로에서 분리한다.
- **AC-04** 기존 문제 조회·채점, Leesfield 이미지 상태와 캐시, 자동 출제, 결과 공유와 생성량 제한을 같은 공개 계약으로 이용할 수 있다. URL 경로, 응답, DB 스키마, 환경변수 및 CLI 실행 계약을 보존한다. 단위·통합 검사와 프로덕션 빌드가 통과한다.

## 비기능 요구사항

경로 이동으로 공개 API, 데이터, 마이그레이션 및 게임 동작이 변하지 않는다.

## 관련 문서

- [FSD 레이어](https://feature-sliced.design/docs/reference/layers)
- [FSD Public API](https://feature-sliced.design/docs/reference/public-api)
- [Next.js와 FSD](https://feature-sliced.design/docs/guides/tech/with-nextjs)

- [NON-PRD] 제품 요구사항을 추가하지 않는 프로젝트 내부 개선이다.
- [구현 계획](plan.md)
- [SC와 ADR](decisions.md)
- [태스크와 실행 기록](tasks.md)
