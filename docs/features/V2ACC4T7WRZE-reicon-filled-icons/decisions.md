# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

- [승인된 27종 비교 시안](artifacts/change-report.html)
- D001. 배포 패키지의 공식 Filled를 따르고, Filled와 Outline이 같은 History도 시안의 컴포넌트를 유지한다. 하트와 별의 활성·비활성은 시안의 색으로 구분한다.
- Plan 검수 1회차에서 요청한 슬롯·히스토리·빈 이미지 대조와 색/키보드 기대값, 복구 확인을 계획에 구체화했다. 공통 다이얼로그의 기본 닫기는 현재 제품 화면에서 비활성화되므로 정적 검사로 확인한다. 변경한 계획은 설정된 검수 한도에 따라 재검수 없이 승격한다.
- Chromium 390px와 1440px에서 패키지 Filled 경로와 앱의 27종을 대조했다. 하트·별 색, 태그 고정·오답 소거, 이미지 오류, 키보드 포커스 복귀, 공유 텍스트, PNG 해상도·제목을 확인했다. 서버 응답은 재현 가능한 fixture로 대체했다.

- Feature 검수 결과에 따라 비교 보고서에 Lucide·Feather·Reicon 원문 라이선스를 추가하고 디자인 시스템에서 재료 잠금과 기존 슬롯의 체크를 구체적으로 기록했다. 비교 보고서는 재배포된 두 SVG 라이브러리의 원문을 담고, 앱 번들의 Reicon SVG 사용 허가문은 public/licenses/reicon.txt에서 제공한다. 검수 후의 변경은 사용 허가문 제공과 설명 정리로 제한됐다.

<!-- lee-spec-kit:workflow-sync sha256:abb5e29fe63ff75aa5d3dc18fcdc6443de73544c9c88a1bae7406a59a6da969e -->

## Spec 결정 확인

세션에서 사용자가 지정한 결정이다. Options와 Recommendation은 결정 당시의 맥락을 설명하기 위해 소급 정리했다.

### SC-01: Reicon 스타일

- **Status**: RESOLVED
- **Question**: Reicon의 어떤 스타일로 전체 인터페이스 아이콘을 교체할까?
- **Options**: 기존 Lucide와 Reicon 스타일별 대응을 비교할 수 있다.
- **Recommendation**: 전환 전에 아이콘별 의미와 상태 표현을 함께 확인한다.
- **Answer**: 사용자는 Filled로 비교하라고 요청한 뒤 적용에 동의했다.
- **Decision**: 공용 인터페이스 아이콘은 Reicon Filled를 적용한다.
- **Spec Refs**: 아이콘 매핑 인수 조건

## D001: Reicon Filled 자산과 공용 React 래퍼 (2026-11-29)

- **Context**: 사용자가 대응표를 확인하고 Filled 적용을 승인했다.
- **Decision**: 공용 모듈에서 대응 SVG를 제공하고 해당 화면의 아이콘 사용을 옮긴다.
- **Rationale**: 화면별 의미, 크기와 색 사용을 유지하고 의존성을 한 곳에서 관리할 수 있다.
- **Trace**: 통합 커밋 `1a00450517b6`의 [Spec](spec.md) Filled 대응표와 접근성 인수 조건.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html).
