# 결정 기록

- 채점 태그와 기본 요소를 분리한다. 그릇은 카탈로그에 지정하고 고른 조명을 같은 유형의 기본값으로 둔다. 마늘과 설탕처럼 이미지에서 역할을 구분하기 어려운 재료는 현재 기본 태그에서 제외한다.
- [프롬프트 구성 비교](artifacts/change-report.html)
- 리뷰에서 재현한 그릇과 조명 변형 표현을 새 문제의 채점 태그에서 차단했다. 기존 문제의 태그 검증과 0007 마이그레이션 전후 요청 보존 검증을 유지했다.

## Leesfield 비교 검증

- `viggle-qwen-image-2.1-viggle-turbo`, 시드 `772396953`, 1376×768, 6 steps로 두 장을 생성했다. 운영 조합 함수로 만든 접수 본문을 비교해 국물 태그 하나만 달라졌고, 나머지 태그와 `black earthenware pot, even neutral lighting`이 같음을 확인했다.
- 두 이미지에 검은 뚝배기가 나왔다. 국물은 적갈색에서 맑은 색으로 달라졌다. 달걀의 위치와 고기 색도 바뀌었고, 두부는 두 이미지 모두 분간하기 어려웠다. 공통 프롬프트와 시드가 다른 재료의 구도나 가시성을 고정한다고 볼 수는 없다. [붉은 국물](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1a40uy01to2jnsclzwhbrh-source-png.png) · [맑은 국물](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx1a46f801tp2jns0hiibqzm-source-png.png)
- 기존 태그 전용 이미지에는 흰 그릇과 두부가 보였다. 기본 프롬프트를 더한 비교 이미지는 뚝배기를 반영했지만 두부 단서가 더 분명해지지는 않았다. 실제 퍼즐의 태그 판별성은 게시 전 검수에서 확인한다. [기존 목표 이미지](https://assets.leey00nsu.com/cmjwsuzk20002qm2d42ck1x2j/cmx19kir801tm2jnshqzsh7lu-source-png.png)
