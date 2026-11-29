# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

## 화면 원칙

- 모바일은 목표 이미지 다음에 한글 후보와 제출을 배치한다. 데스크톱은 이미지·이력을 왼쪽, 선택 폼을 오른쪽에 둔다.
- Leement 테마와 접근성 컴포넌트를 기반으로 Foodle의 식별 색과 레시피 상태를 지정한다. 버튼과 결과는 눈에 보이는 상태를 제공한다.
- 정답과 시도는 서버가 관리한다. 브라우저에는 문제별 초안과 연속 클리어 표시를 보관한다.
- [플레이 화면 배치 비교](artifacts/change-report.html)

## 푸들 셰프 에셋

Codex 내장 ImageGen에서 만든 투명 이미지를 512px WebP로 변환했다. 에셋은 [foodle-chef.webp](../../../public/foodle-chef.webp)에 있다.

> Use case: logo-brand. Asset type: a small mascot cutout for the Korean Foodle daily cooking puzzle web app. One charming apricot toy poodle from the chest up, facing forward, wearing a tall ivory chef toque with a small sage-green band and a deep sage apron, holding an oversized wooden spoon close to one cheek. Simple rounded silhouette and strong cocoa outlines, polished flat gouache illustration with subtle paper texture, expressive eyes and warm natural colors. Center the complete dog, chef hat and spoon within a square, with generous transparent margin on every edge and details readable at 64 pixels. Isolated on a truly transparent alpha background. No letters, wordmark, plate, food, ground shadow, frame, watermark, gradients, or extra objects.

## Spec 결정 확인

### SC-01: 요리 이미지 프롬프트 범위

- **Status**: RESOLVED
- **Question**: 선택한 음식 태그에 공통 촬영·분위기 문구를 추가할지
- **Options**: 공통 문구와 음식 태그를 함께 전송하거나, 선택한 음식 태그만 전송한다.
- **Recommendation**: 각 슬롯에서 선택한 음식 태그만 일관된 순서로 연결한다.
- **Answer**: 사용자는 음식 프롬프트를 태그 형태로 만들고 음식 외의 사진 구도, 조명, 무드를 제외하도록 지정했다.
- **Decision**: 요리 생성 프롬프트에는 음식의 재료, 조리, 소스와 토핑을 나타내는 선택 태그만 쉼표로 연결한다. 바뀐 프롬프트 버전은 신규 캐시와 재시도에도 반영한다.
- **Spec Refs**: AC-07, AC-08

## 구현 검수 반영

음식 태그에는 문장 부호와 알려진 사진·분위기 표현을 거절하는 검사를 추가했다. 이전 정답 후보가 폐기된 경우 복원뿐 아니라 UI 잠금에서도 제외한다. 수정 이후 전체 테스트와 키보드 브라우저 검증을 통과했다. 모션 설정 에뮬레이션과 날짜 변경 뒤 도착하는 응답의 브라우저 재현은 남아 있다. 기존 CSS 검사와 상태 단위 검사로 동작 일부를 확인했다. 검수 한도 1회에 따라 검수 후 변경을 재검수하지 않았다.

## D001: 서버 진행과 화면 초안 분리 (2026-11-28)

- **Context**: 재접속 시 확정된 채점과 아직 내지 않은 선택을 모두 복구해야 했다.
- **Decision**: 시도와 정답은 서버에서 받고 브라우저에 선택 초안과 표시용 기록을 둔다.
- **Rationale**: 초안 복구가 기존 채점이나 횟수를 변경하지 않는다.
- **Trace**: 통합 커밋 `33b0937d2ef0`의 [Spec](spec.md) 화면 상태·진행 복원 인수 조건.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html).

## D002: 음식 태그 전용 프롬프트와 캐시 버전 (2026-11-28)

- **Context**: 사용자가 음식 프롬프트에서 조명·분위기·촬영 문구를 빼고 태그로 보내라고 요청했다.
- **Decision**: 두 경로에서 음식 명사구를 쉼표로 조립하며 이전 캐시와 프롬프트 버전을 구분한다.
- **Rationale**: 이전 완료는 보존하고 새로운 문제에서 이전 생성물이 돌아오는 것을 막는다.
- **Trace**: 통합 커밋 `33b0937d2ef0`의 [Spec](spec.md) SC-01과 프롬프트·캐시 계약.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html).
