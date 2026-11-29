# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

- 자동 출제는 검수 가능한 초안을 생성한다. 검수한 미래 날짜 문제는 미리 게시 상태로 두고 기존 게임 조회의 KST 경계에서 노출한다.
- [출제와 게시 상태 흐름](artifacts/change-report.html)
- [OpenAI 구조화 출력](https://developers.openai.com/api/docs/guides/structured-outputs)
- [Leesfield 외부 API](https://leesfield.leey00nsu.com/api-docs)

## 실제 초안 검증

OpenAI GPT-6 Luna와 Leesfield Viggle로 2026-11-29 초안을 만들었다. 작업의 다섯 번째 진행에서 `draft`가 되었고 같은 날짜의 재요청도 `draft`를 반환했다. 사진 호스트는 `assets.leey00nsu.com`이며, 검수용 조회의 응답에는 날짜와 사진, 슬롯 5개 및 슬롯별 후보 5개만 들어갔다. 사람 검수와 실제 게시 단계는 실행하지 않았다. 첫 샘플에 시각 차이가 작은 빵 후보가 있어, 이후 출제 지시문에 외형이 비슷한 후보 쌍을 피하도록 예시를 덧붙였다.

독립 검수 의견을 반영해 반려된 초안의 레시피·URL·이유를 보존하고 같은 날짜에 재출제하는 명령을 추가했다. 첫 실제 초안도 반려 명령으로 보존한 뒤 11월 29일의 새 초안을 생성했다. OpenAI 응답 본문 연결 장애와 JSON 오류를 나누어 재시도하고, 조명·초점 표현 거절 사례를 추가했다. 모든 검증을 다시 실행했다. 구현 검수 한도가 1회인 설정에 따라 수정 커밋은 별도 독립 재검수를 받지 않았다.

## Spec 결정 확인

세션에서 사용자가 지정한 결정이다. Options와 Recommendation은 결정 당시의 맥락을 설명하기 위해 소급 정리했다.

### SC-01: 자동 출제 모델과 이미지 공급자

- **Status**: RESOLVED
- **Question**: 자동 출제의 LLM 모델과 이미지 생성 공급자를 어떻게 고정할까?
- **Options**: 외부 LLM·이미지 공급자를 선택하고 환경에서 지정할 수 있다.
- **Recommendation**: 공급자 비밀과 모델을 서버 환경변수로 읽는다.
- **Answer**: 사용자는 OpenAI API 키와 모델을 환경에 두고 기본 6 Luna를 쓰며, 이미지는 Leesfield의 viggle-qwen-image-2.1-viggle-turbo를 쓰도록 지정했다.
- **Decision**: 출제는 gpt-6-luna, 목표 이미지는 지정 Leesfield 모델을 기본으로 설정한다.
- **Spec Refs**: AC-02, AC-03, AC-06

## D001: 날짜 단위 작업과 명시적 게시 (2026-11-28)

- **Context**: 예약 호출이나 공급자 응답을 재시도하더라도 미검수 문제는 공개할 수 없었다.
- **Decision**: 날짜별 지속 작업과 임대로 초안을 관리하고 검수·게시를 별도 상태 전이로 둔다.
- **Rationale**: 중복 생성과 부분 완료를 복구하면서 공개 시점을 통제한다.
- **Trace**: 통합 커밋 `5fb0bdc16584`의 [Spec](spec.md) 출제·검수·게시 인수 조건.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html).
