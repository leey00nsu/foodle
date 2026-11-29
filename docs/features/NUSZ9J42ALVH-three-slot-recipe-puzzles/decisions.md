# 결정 기록

- 신규 게임은 3회 안에 슬롯별 후보 네 개를 추리한다. 기존 문제의 슬롯 수는 저장한 공개 데이터가 결정한다.
- 해물순두부찌개는 홍합이 들어간 실제 레시피를 기준으로 삼는다. 슬롯의 해물 형태를 구분할 수 있도록 굴과 새우를 같은 이미지에 별도 고정 태그로 넣지 않는다. [Maangchi 해물순두부찌개](https://www.maangchi.com/recipe/haemul-sundubu-jjigae)
- [게임 구성 비교](artifacts/change-report.html)
- 리뷰에서 지적된 하이픈 표기 변형과 고정 음식 단서를 포함하는 선택지를 출제와 재조립에서 차단했다. 모바일 세 열 배치를 디자인 시스템에 기록했다.

## Leesfield 실제 비교

- Luna가 해물·초록 고명·달걀 상태에 후보 네 개씩을 만들었다. 같은 레시피를 운영 조합 함수로 조립해 `viggle-qwen-image-2.1-viggle-turbo`, 시드 `772396953`, 1376×768, 6 steps로 네 장을 생성했다. 세 비교 요청에서는 대응하는 선택 태그 하나만 달랐다. 흰 순두부·붉은 국물과 `black earthenware pot, warm wooden tabletop, even neutral lighting`는 네 요청에서 같았다.
- 기준 이미지에서는 검은 홍합 껍질, 굵은 대파 고리, 가운데 온전한 노른자가 보였다. 껍질의 열림 여부는 일부에서 모호해 사용자 정답 라벨을 ‘검은 껍질 홍합’으로 좁혔다. [기준 이미지](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bd4gf01tq2jnsayn6c50w-source-png.png)
- 새우를 선택하면 분홍색 몸통이 검은 껍질을 대체했다. 초록 고추는 대파보다 수가 적고 가운데 씨가 보였다. 작은 화면에서는 두 녹색 후보의 차이가 좁다. [해물 비교](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bdsdj01tt2jnsebt7292x-source-png.png) · [고명 비교](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bda9t01tr2jns3zqvf7zo-source-png.png)
- 국물에 익힌 달걀은 둥근 노른자 대신 노란 줄기 모양으로 보였다. 뚝배기와 나무 상판, 순두부와 붉은 국물은 네 장에서 같았고 홍합과 고명의 개수·위치는 조금 달랐다. [달걀 비교](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1bdfxw01ts2jnscasncyeu-source-png.png)
