# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

- 채점 태그와 기본 요소를 분리한다. 그릇은 카탈로그에 지정하고 고른 조명을 같은 유형의 기본값으로 둔다. 마늘과 설탕처럼 이미지에서 역할을 구분하기 어려운 재료는 현재 기본 태그에서 제외한다.
- [프롬프트 구성 비교](artifacts/change-report.html)
- 리뷰에서 재현한 그릇과 조명 변형 표현을 새 문제의 채점 태그에서 차단했다. 기존 문제의 태그 검증과 0007 마이그레이션 전후 요청 보존 검증을 유지했다.

## Leesfield 비교 검증

- `viggle-qwen-image-2.1-viggle-turbo`, 시드 `772396953`, 1376×768, 6 steps로 두 장을 생성했다. 운영 조합 함수로 만든 접수 본문을 비교해 국물 태그 하나만 달라졌고, 나머지 태그와 `black earthenware pot, even neutral lighting`이 같음을 확인했다.
- 두 이미지에 검은 뚝배기가 나왔다. 국물은 적갈색에서 맑은 색으로 달라졌다. 달걀의 위치와 고기 색도 바뀌었고, 두부는 두 이미지 모두 분간하기 어려웠다. 공통 프롬프트와 시드가 다른 재료의 구도나 가시성을 고정한다고 볼 수는 없다. [붉은 국물](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1a40uy01to2jnsclzwhbrh-source-png.png) · [맑은 국물](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1a46f801tp2jns0hiibqzm-source-png.png)
- 기존 태그 전용 이미지에는 흰 그릇과 두부가 보였다. 기본 프롬프트를 더한 비교 이미지는 뚝배기를 반영했지만 두부 단서가 더 분명해지지는 않았다. 실제 퍼즐의 태그 판별성은 게시 전 검수에서 확인한다. [기존 목표 이미지](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx19kir801tm2jnshqzsh7lu-source-png.png)

## Spec 결정 확인

세션에서 사용자가 지정한 결정이다. Options와 Recommendation은 결정 당시의 맥락을 설명하기 위해 소급 정리했다.

### SC-01: 공통 장면 입력과 선택 재료의 경계

- **Status**: RESOLVED
- **Question**: 조명과 그릇처럼 선택하지 않는 사진 요소를 어디에 둘까?
- **Options**: 모든 입력을 태그로 주거나 고정 장면과 선택 재료를 분리할 수 있다.
- **Recommendation**: 두 생성 경로의 기본 장면은 공통으로 주고 선택 재료만 채점한다.
- **Answer**: 사용자는 순두부찌개 프롬프트에서 그릇과 조명 등은 기본으로 넣고 선택에 맡기지 않으려 했다.
- **Decision**: 이 Feature는 그릇·조명을 분리한다. 고정 음식과 추가 장면 범위는 후속 3슬롯 Feature에 기록한다.
- **Spec Refs**: 공통 프롬프트·기존 문제 인수 조건

## D001: 고정 장면 지시를 채점 대상과 구분 (2026-11-29)

- **Context**: 사용자가 순두부찌개를 예로 그릇과 조명 같은 공통 사진 요소를 요청했다.
- **Decision**: 서버가 공통 그릇·조명과 음식 태그를 따로 보관하고 문제 프로필에 맞춰 조립한다.
- **Rationale**: 두 사진에 같은 설정을 주고 다른 프롬프트 규칙의 캐시를 섞지 않는다.
- **Trace**: 통합 커밋 `c331069d96ba`의 [Spec](spec.md) 공통 프롬프트·기존 문제 호환 인수 조건.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html), 이 문서의 Leesfield 비교 기록.
