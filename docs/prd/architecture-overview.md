# Foodle 시스템 구조

## 실행 경계

Foodle은 단일 Next.js 앱과 PostgreSQL로 동작한다. Next.js 페이지는 `src/app`에서 열고, Route Handler는 `src/server`의 플레이, 출제, 랭킹과 날짜별 조회로 요청을 전달한다. 브라우저에서 읽는 공개 퍼즐 타입은 `src/entities/puzzle`에 둔다.

| 위치 | 역할 |
| --- | --- |
| `src/_app`, `src/_pages` | 앱 스타일과 루트 플레이·셰프 기록·도감 화면 조립 |
| `src/widgets`, `src/features`, `src/entities`, `src/shared` | 공용 내비게이션, 플레이와 공유 흐름, 공개 데이터, Leement 기반 공용 UI |
| `src/server`, `drizzle` | API 작업, 세션·DB·외부 공급자, 데이터 마이그레이션 |
| `scripts` | 로컬 마이그레이션, 검수용 시드, 출제와 게시 |

## 게임과 저장소

- 오늘 문제는 `daily_puzzles`의 KST 게시 상태로 선택한다. 익명 쿠키는 서버의 `game_sessions`를 찾는 데 사용한다. 브라우저는 선택 초안과 완료 판의 개인 기록을 보관한다.
- 같은 문제·조합의 이미지와 공급자 상태를 PostgreSQL에서 공유한다. 생성이 필요한 제출은 대기 상태로 복구하고, 이미지가 준비되면 세션의 `cook_attempts`와 횟수·종료를 함께 확정한다. 정답 조합은 목표 이미지를 쓴다.
- 랭킹 등록은 서버가 검증한 성공에 연결된다. 동일 시도 횟수에서 서버의 정답 접수 시각을 사용한다. 도감과 달력은 PostgreSQL의 실제 게시 내역을 읽고 현재 브라우저의 개인 기록과 결합한다.

## 출제와 외부 공급자

- 서버가 실존 레시피를 날짜별로 예약하고 최근 한 달 중복을 검사한다. 정답과 공통 입력을 보존한 상태에서 OpenAI에 후보용 구조화 출력을 요청한다.
- Leesfield는 목표·조리 사진과 픽셀 아이콘을 생성하고 자체 저장소의 공개 URL을 제공한다. PostgreSQL은 이미지 파일 대신 URL과 작업 식별 정보를 저장한다.
- `ingredient_catalog`는 영문 키에 한글 대표명과 픽셀 프롬프트를 연결한다. `ingredient_icon_cache`는 재료·모델별 URL과 진행 중 작업을 재사용한다. 게시 문제에는 사용한 그림 URL과 사진 생성 설정을 고정한다.

제품 공개 규칙은 [Foodle PRD](foodle-prd.md), 로컬 운영 환경과 API 응답 계약은 [런타임 문서](runtime-contract.md)를 따른다.
