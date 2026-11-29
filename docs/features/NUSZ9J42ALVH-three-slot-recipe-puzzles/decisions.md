# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

- 신규 게임은 3회 안에 슬롯별 후보 네 개를 추리한다. 기존 문제의 슬롯 수는 저장한 공개 데이터가 결정한다.
- 해물순두부찌개는 홍합이 들어간 실제 레시피를 기준으로 삼는다. 슬롯의 해물 형태를 구분할 수 있도록 굴과 새우를 같은 이미지에 별도 고정 태그로 넣지 않는다. [Maangchi 해물순두부찌개](https://www.maangchi.com/recipe/haemul-sundubu-jjigae)
- [게임 구성 비교](artifacts/change-report.html)
- 리뷰에서 지적된 하이픈 표기 변형과 고정 음식 단서를 포함하는 선택지를 출제와 재조립에서 차단했다. 모바일 세 열 배치를 디자인 시스템에 기록했다.

## Leesfield 실제 비교

- Luna가 해물·초록 고명·달걀 상태에 후보 네 개씩을 만들었다. 같은 레시피를 운영 조합 함수로 조립해 `viggle-qwen-image-2.1-viggle-turbo`, 시드 `772396953`, 1376×768, 6 steps로 네 장을 생성했다. 세 비교 요청에서는 대응하는 선택 태그 하나만 달랐다. 흰 순두부·붉은 국물과 `black earthenware pot, warm wooden tabletop, even neutral lighting`는 네 요청에서 같았다.
- 기준 이미지에서는 검은 홍합 껍질, 굵은 대파 고리, 가운데 온전한 노른자가 보였다. 껍질의 열림 여부는 일부에서 모호해 사용자 정답 라벨을 ‘검은 껍질 홍합’으로 좁혔다. [기준 이미지](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bd4gf01tq2jnsayn6c50w-source-png.png)
- 새우를 선택하면 분홍색 몸통이 검은 껍질을 대체했다. 초록 고추는 대파보다 수가 적고 가운데 씨가 보였다. 작은 화면에서는 두 녹색 후보의 차이가 좁다. [해물 비교](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bdsdj01tt2jnsebt7292x-source-png.png) · [고명 비교](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bda9t01tr2jns3zqvf7zo-source-png.png)
- 국물에 익힌 달걀은 둥근 노른자 대신 노란 줄기 모양으로 보였다. 뚝배기와 나무 상판, 순두부와 붉은 국물은 네 장에서 같았고 홍합과 고명의 개수·위치는 조금 달랐다. [달걀 비교](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bdfxw01ts2jnscasncyeu-source-png.png)

## Spec 결정 확인

세션에서 사용자가 지정한 결정이다. Options와 Recommendation은 결정 당시의 맥락을 설명하기 위해 소급 정리했다.

### SC-01: 고정 장면과 세 번의 재료 선택

- **Status**: RESOLVED
- **Question**: 새 요리 문제에 몇 재료와 후보를 제공할까?
- **Options**: 다섯 슬롯을 유지하거나 음식별 세 슬롯과 슬롯마다 네 후보로 줄일 수 있다.
- **Recommendation**: 배경·그릇·조명을 고정하고 시각 단서가 있는 세 재료만 고르게 한다.
- **Answer**: 사용자는 사진에서 구분되는 세 슬롯에 후보 네 개씩, 최대 세 번과 실제 순두부찌개 샘플을 확정했다.
- **Decision**: 세 슬롯·후보 네 개·최대 삼회와 실제 이미지 비교를 적용한다.
- **Spec Refs**: 세 슬롯·고정 프롬프트·순두부찌개 비교 인수 조건

## D001: 문제 형식별 검증과 고정 음식·장면 저장 (2026-11-29)

- **Context**: 사용자가 세 슬롯에 네 후보씩과 실제 순두부찌개 비교를 요청했다.
- **Decision**: 정답에 관여하는 세 재료와 고정 음식·장면을 분리하며 문제에 저장된 형식으로 검증한다.
- **Rationale**: 이전 다섯 슬롯 문제와 함께 시각적 단서 세 개가 있는 문제를 제공할 수 있다.
- **Trace**: 통합 커밋 `9a2a3b353260`의 [Spec](spec.md) 세 슬롯·기본 프롬프트·실제 비교 인수 조건.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html), 이 문서의 Leesfield 비교 기록.
