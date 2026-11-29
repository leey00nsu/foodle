# Foodle 프로젝트 규칙

제품은 [PRD](../prd/foodle-prd.md), 실행 사실은 추적된 코드·설정과 [런타임 계약](../prd/runtime-contract.md), 공용 UI는 [디자인 시스템](../designs/design-system.md)을 기준으로 확인한다.

## Feature 운영

- 활성 Feature는 ID 또는 해당 브랜치로 고르고, 로컬 Lee Spec Kit의 `docs get create-feature --json`과 `workflow-stage <feature-ref> --json` 결과를 확인한다.
- 생성된 Spec·Plan·Tasks·Decisions 구조를 따른다. 사용자가 결정한 제품 선택을 SC에, 구현의 중요한 기술 선택과 이력·검증 근거를 ADR에 기록한다. 사용자 결정과 인수 조건이 달라지면 관련 문서와 전후 비교를 함께 갱신한다.
- 통합한 작업의 기존 검수 해시, 승인 증빙, 커밋과 테스트 기록은 당시의 검수 대상을 추적한다. 과거 문서를 보완하는 경우 복구 근거와 시점을 기록한다.
- 변경 완료 전 활성 Feature의 `workflow-stage`와 프로젝트 `docs-audit --json --enforce`를 확인한다. 승인과 리뷰는 workflow에 정의된 단계 및 설정을 따른다.

## 화면과 출제

- 화면은 Leement 기반 공용 컴포넌트와 Foodle 버튼 역할을 사용한다. 조작 아이콘은 Reicon Filled, 정오답은 공용 원형 체크·X를 쓰고 조작 접근성과 동작 줄이기를 지원한다.
- 실제 레시피에 고정한 선택 재료와 공통 음식·장면 입력을 구분한다. 음식 사진 태그는 사진에서 읽히는 특징, 픽셀 모델은 짧은 영문 단수 명사구를 사용한다. 대표명과 그림 캐시는 등록된 영문 재료 키를 따른다.
- 검수용 임시 데이터는 로컬 기본 데이터와 구분한다. 실제 외부 생성이나 현재 문제 교체 여부는 작업의 요청 범위를 따른다.
