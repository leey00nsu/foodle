# 결정 기록

- 자동 출제는 검수 가능한 초안을 생성한다. 검수한 미래 날짜 문제는 미리 게시 상태로 두고 기존 게임 조회의 KST 경계에서 노출한다.
- [출제와 게시 상태 흐름](artifacts/change-report.html)
- [OpenAI 구조화 출력](https://developers.openai.com/api/docs/guides/structured-outputs)
- [Leesfield 외부 API](https://leesfield.leey00nsu.com/api-docs)

## 실제 초안 검증

OpenAI GPT-6 Luna와 Leesfield Viggle로 2026-11-29 초안을 만들었다. 작업의 다섯 번째 진행에서 `draft`가 되었고 같은 날짜의 재요청도 `draft`를 반환했다. 사진 호스트는 `assets.leey00nsu.com`이며, 검수용 조회의 응답에는 날짜와 사진, 슬롯 5개 및 슬롯별 후보 5개만 들어갔다. 사람 검수와 실제 게시 단계는 실행하지 않았다. 첫 샘플에 시각 차이가 작은 빵 후보가 있어, 이후 출제 지시문에 외형이 비슷한 후보 쌍을 피하도록 예시를 덧붙였다.

독립 검수 의견을 반영해 반려된 초안의 레시피·URL·이유를 보존하고 같은 날짜에 재출제하는 명령을 추가했다. 첫 실제 초안도 반려 명령으로 보존한 뒤 11월 29일의 새 초안을 생성했다. OpenAI 응답 본문 연결 장애와 JSON 오류를 나누어 재시도하고, 조명·초점 표현 거절 사례를 추가했다. 모든 검증을 다시 실행했다. 구현 검수 한도가 1회인 설정에 따라 수정 커밋은 별도 독립 재검수를 받지 않았다.
