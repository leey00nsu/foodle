# Reicon Filled 적용 계획

- **기능 ID**: V2ACC4T7WRZE
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: docs/features/V2ACC4T7WRZE-reicon-filled-icons/artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: 28450c2e24ebd171455901e5c880e71923b45addec29b685beb4cec45eef6d60
- **Plan 검수 Plan Hash**: a913c9456c78beb8ba01e98dc75cf99fa1a5583c89bf8180db965d90b8ffe445

## 구현

- `reicon-react@1.2.6`을 고정하고 Lucide 직접 의존성을 제거한다. 시작·플레이·결과·히스토리·사진 대체·공유·공통 다이얼로그에서 승인된 React 컴포넌트와 `weight="Filled"`를 사용한다. 이전 문제의 동적 아이콘도 같은 prop을 전달한다.
- 하트와 별은 Filled의 currentColor로 두 상태를 표시한다. SVG 모양에만 적용한 fill/stroke 속성을 정리하며 기존 레이아웃과 정오답 배경색, aria 속성과 텍스트를 보존한다.
- 브라우저에서 실제 React UI의 SVG를 배포 패키지 Filled 경로와 대조한다. 목표 사진과 조리 응답은 선택지와 결과를 재현할 수 있는 응답으로 대체해 유료 호출 없이 확인한다. 롤백은 피처 커밋을 되돌려 기존 manifest와 lockfile을 함께 복구한 뒤 빌드와 모달 닫기 검사를 반복하는 방식으로 가능하다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: NONE
- **Onboarding entrypoint**: NONE
- **Operational/runtime contract**: NONE
- **Reason**: UI 그림과 표현만 변경하며 API, 게임 규칙, 설정 방법은 동일하다.

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: DECLARED

| Kind | Decision | Target | Reason |
| --- | --- | --- | --- |
| design-system-ux | UPDATE | docs:designs/design-system.md | UI 아이콘 패키지와 Filled 기준, 하트·별 표시 원칙을 기록한다. |

## Verification Contract

- **유형**: EXISTING_BEHAVIOR
- **위험도**: LOW

| 계약 | 결정 | 수준 | 확인 조건 |
| --- | --- | --- | --- |
| AC-01 | NONE | 정적 및 브라우저 | 승인 보고서의 27종 목록을 기준으로 실제 JSX 이름과 Filled prop을 대조한다. 시작·플레이·요리 중·히스토리의 체크/X·이미지 없음·결과·공유와 이전 슬롯의 안정적인 제목/컨트롤을 fixture로 열어 Filled 경로를 대조한다. 공통 모달 기본 닫기는 공유 컴포넌트 JSX에서 별도로 확인한다. History에 Filled를 전달하는지도 확인한다. |
| AC-02·03 | NONE | 브라우저 | 390px·1440px에서 하트 #df4960/#baa398와 별 #ffc531/#baa398, 정오답 텍스트와 체크/X, 고정 재료와 비활성 오답 및 도움말·닫기 버튼 이름을 확인한다. 키보드로 도움말을 열고 Escape 후 초점 반환, 두 번 만에 결과, 공유 문자열 및 PNG 보존을 확인한다. |
| AC-01~03 | NONE | 앱 | `pnpm test`와 `pnpm build`로 기존 동작과 프로덕션 타입·번들을 확인한다. 앱 import와 직접 의존성, lockfile에서 Lucide 제거를 확인한다. 표시만 바뀌므로 영구 테스트 및 연동 테스트 추가는 생략한다. |

- [승인된 27종 비교 시안](artifacts/change-report.html)
