# Foodle Reicon Filled 아이콘

- **기능 ID**: V2ACC4T7WRZE
- **작성일**: 2026-11-29
- **상태**: Approved

## 목표

Foodle의 시작·플레이·채점·결과·공유 화면, 이미지 대체 표시, 이전 슬롯 문제와 공통 모달에 합의한 Reicon Filled 아이콘을 적용한다.

## Spec 결정 확인

- **Clarification Status**: Complete
- **Clarification Summary**: 사용자는 전체 아이콘 비교안을 요청하고 Reicon Filled 27종 시안을 본 뒤 적용을 지시했다. 시안에는 모양이 달라지는 대안, 하트와 별의 두 상태, 과거 슬롯의 아이콘과 History의 동일한 두 변형이 모두 있었다. 승인된 시안으로 구현하는 데 추가 선택이 필요하지 않다.

## 인수 기준

- **AC-01** 27종을 비교 보고서의 React 컴포넌트에 일대일로 대응시키고 Reicon의 공식 Filled로 렌더링한다.
- **AC-02** 남은 기회와 획득한 별은 각각 빨강과 노랑으로 표시한다. 사용한 기회와 미획득 별은 옅은 갈색으로 구분한다. 기존 초록·빨강 정오답, 태그 고정과 오답, 색상 외의 의미 전달을 유지한다.
- **AC-03** 텍스트, 접근 가능한 이름, 버튼·다이얼로그 동작과 포커스, 게임 규칙, 브랜드 이미지와 복사/다운로드용 결과 문자를 보존한다. 앱의 직접 Lucide 의존성을 제거한다.

## 변경 비교

- [승인된 27종 비교 시안](artifacts/change-report.html)
- Design Refs: `docs/designs/design-system.md`
