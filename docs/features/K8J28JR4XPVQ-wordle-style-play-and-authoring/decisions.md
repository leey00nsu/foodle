# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

## 화면과 출제 초안

- [레퍼런스 분석과 HTML 후보](artifacts/change-report.html)
- [출제 지시문 초안](artifacts/authoring-guide.html)
- 2026-11-28 KST에 원본 사이트를 브라우저의 1440px·390px 폭에서 열었다. 쌍근은 하단의 4단 자모 입력과 대사 안내, 한글 워들은 가운데 6×5 타일(390px에서 60px)과 별도 입력부, 꼬들은 도움말을 통해 6자모 조합과 채점 색의 뜻을 설명하는 구성이다. HTML에는 이 배치 원리가 Foodle의 사진·세 줄·다섯 슬롯 입력에 어떤 영향을 주는지 적었다.
- 현재 화면은 로컬 Foodle의 모바일 캡처다. 후보는 `@leement/theme@0.3.1` 배포본의 기본 토큰과 Pretendard로 렌더링한 HTML 프로토타입이다. 브라우저에서 실제 서비스를 호출하지 않고 예제 태그로 채점한다. 실제 적용 시 기존 레지스트리의 Button, Card, Dialog, ToggleGroup과 필요한 Select·Spinner를 사용한다.
- 기존 푸들 셰프 자산을 D안에서 재사용했다. 데모 음식 사진은 기본 제공 ImageGen으로 생성한 정적 자산이며 Leesfield 운영 생성물과 별개다. 출제 가이드의 태그 전용 규칙은 제품 프롬프트에 적용한다.
- 세 번 제한, 슬롯당 정답 하나와 오답 네 개를 초안에 유지한다. 지난 요청의 후보 확대와 PRD에 근거해 새 표의 ‘오답 2~3개’는 예시 수로 해석했다.
- Chromium에서 390px·1440px의 네 후보를 열고 보드, 초기 제출 비활성화, D안의 시작·조리·비교·종료, 예제 음식별 슬롯 변경과 테마 전환을 확인했다. D안은 실제 모의 두 시도를 제출하고 클립보드·다운로드 요청을 가로채 이모지 결과와 PNG 데이터까지 검사했다. 브라우저 확인에는 로컬 HTTP를 사용했다.

## SC-01: 플레이 디자인 후보

- **Status**: RESOLVED
- **Question**: 어떤 후보를 제품 구현의 기준으로 삼을까요?
- **Options**: A 추리판은 시도 간 비교와 화면 밀도가 좋고 호출 위치를 처음 배워야 한다. B 재료 키보드는 후보를 모두 보여 주고 모바일 스크롤이 늘어난다. C 한 슬롯씩은 모바일에서 고르기 편하고 전체 후보 비교에 전환이 필요하다. D 셰프의 주방은 사진과 캐릭터를 강조하며 시작 동작이 한 번 추가된다.
- **Recommendation**: A 추리판을 기본 플레이로 삼는다. D 셰프의 주방은 첨부 레퍼런스의 단계 전환과 사진·캐릭터가 중요할 때 고른다.
- **Answer**: 사용자가 새 첨부와 같은 커스텀 UI, 시작·요리·대기·성공·실패와 펼친 태그, Motion을 직접 지정했다.
- **Decision**: 첨부를 최종 화면 디자인으로 적용하고 드롭다운 영역은 태그 그룹으로 바꾼다.
- **Spec Refs**: AC-01, AC-02

## SC-02: 채점 및 영어 이미지 태그에 넣을 단서 범위

- **Status**: RESOLVED
- **Question**: 새 표의 그릇·조명은 형식 예시로 볼까요, 실제 선택지와 이미지 태그에 넣을까요?
- **Options**: 음식 요소만 유지하면 현행 채점과 음식 전용 프롬프트가 이어진다. 음식·그릇까지 허용하면 접시와 뚝배기처럼 보이는 단서를 더 쓰되 프롬프트와 출제 검증을 확장한다. 그릇·조명까지 허용하면 음식 외의 환경도 정답이 되며 기존 프롬프트 정책을 변경한다.
- **Recommendation**: 음식 요소만 사용하고 조리 상태, 크기·절단 형태, 음식 색, 눈에 보이는 토핑으로 다섯 단서를 확보한다.
- **Answer**: 이전 요청에서 생성 프롬프트에 음식 태그만 쓰고 분위기와 조명을 제외하라고 직접 지시했다. 이번 요청은 첨부의 화면 디자인과 태그 입력 방식 변경이다.
- **Decision**: 슬롯은 음식별로 이름을 붙이고 항상 가시적인 음식 요소를 사용한다.
- **Spec Refs**: AC-03, AC-04

## 데모 음식 사진 생성 프롬프트

Create one square contact sheet containing four separate original photorealistic food images in a perfectly even 2 by 2 grid, with each square image filling its entire quadrant and no gutters, frames, collage boundaries beyond the contact seams, text or logos. These will be cropped into individual thumbnails in a Korean cooking deduction web game prototype. Consistent simple neutral gray tabletops and framing, food takes up most of each quadrant with small margin. Upper left quadrant: a cheeseburger clearly showing a domed golden sesame bun, one thick grilled dark brown beef patty, melting orange cheddar, ruffled green lettuce, and a bright opaque red tomato sauce visible as a distinct stripe or drip. Upper right quadrant: a nearly matching burger at the same distance with a smooth plain bun, the same single grilled beef patty and the same ruffled green lettuce, pale melted mozzarella, and a distinct creamy ivory sauce visibly dripping. Lower left quadrant: a white plate centered with long round spaghetti, deep red tomato sauce, sliced browned mushrooms, bright whole green basil leaves and a scattering of thin white parmesan shavings, three-quarter overhead view. Lower right quadrant: a Korean bingsu bowl centered with bright white finely shaved milk ice, chunky ruby red halved strawberries, small black chocolate crumbs, small round white sticky rice cakes and visible red strawberry syrup drizzle, three-quarter overhead view. Each food is cleanly separated from the other three quadrants. Colorful convincing edible textures. No people, cutlery, text, ingredients outside the food, or graphic styling.

## 실제 화면 자산 생성 프롬프트

기본 제공 ImageGen을 사용했다. 모든 요청에서 사용자가 제공한 최종 화면은 시각 참조로 사용했다.

### kitchen

Use case illustration-editorial. Reference attachment is the Foodle design's art direction. Generate ONLY the background plate behind the upper-left game screen: a cozy warmly lit bakery kitchen, cream ceramic tiled wall, soft blurred wood shelves and hanging copper cookware around the edges, leafy vine and warm pendant lamp at the upper left, pink and ivory gingham countertop cloth running across the lower 26 percent. View straight on, square composition, warm caramel and cream, polished soft stylized 3D illustration with photographic depth and gentle shadows, center intentionally quiet as game interface will cover it. No text, no UI, no logo, no labels, no poodle, no food, no plates in foreground, no frames. One immersive continuous background art for Foodle.

### chef

Use case illustration-editorial. Image 1 is the Foodle reference and character model. Create a single transparent contact sheet exactly TWO BY TWO equal square quadrants, with four isolated sticker illustrations of the same apricot poodle chef shown in this reference: warm cream face and curly apricot ears, bold dark chocolate outlines, oversize white chef hat, red neckerchief, clean kawaii commercial Korean mobile game style, subtle warm shading. Upper left full-body hero mascot standing and winking while holding a gray cooking spatula, small white apron with a simple brown paw print. Upper right waist-up happy chef peeking with paws and waving, no cookware. Bottom left chef with eyes closed stirring a big open red-orange pot on a small countertop burner, orange flame with two small steam curls, tomato and cheese and bowl of greens on the counter, closely follow the reference loading vignette, horizontal composition contained within its quadrant. Bottom right disappointed but determined chef with raised spoon and a soft smile, no tears, chest up. Ensure fully transparent outside all four stickers with generous padding and empty edges; no elements across quadrant boundaries. No text, no mockup, no border, no guide lines, no scenery.

### logo

Use case logo-brand. Reference Image 1 belongs to the Foodle design and the top-left logo is the reference. Deliver just that game's transparent playful stacked logo as an isolated high-resolution game asset. Top line exact Korean word '푸들' in oversized thick cream-colored playful rounded block letters with chocolate extrusion and a tiny white chef toque integrated atop. Bottom line exact English word 'Foodle' in bold rounded golden yellow three-dimensional letters with warm yellow gradient, subtle brown extrusion, a paw detail centered inside one o if room permits. Thick dark-chocolate border and clean pale-cream outer sticker rim like the reference. Maintain a straight centered compact shape and readability of both words. No tagline, no extra text, no photo, no UI, no mascot, no background scene. Keep genuine transparency and tidy soft outline.

### 로컬 검수용 비빔밥

Use case photorealistic-natural. Create a square Korean beef bibimbap food photograph for the local Foodle puzzle based on its exact ingredients. A round bowl filled with steamed white short-grain rice visibly occupying the left quarter, a distinct heap of sliced grilled beef with browned edges on the right, dark green blanched spinach leaves at the top, one fried egg with bright yolk in the center, and a vivid dark red spoonful of gochujang sauce visible near the bottom. All five are distinct and easy to identify at thumbnail size. Cozy warm-toned plain restaurant table, appetizing close angle slightly above the bowl, no additional toppings, utensils, people, text or watermark. This is just a locally seeded demonstration photo, not a generation prompt for game sessions.

웹 자산은 `public/foodle-art/`와 `public/fixture-target.svg`에 저장했다. 배경과 로고를 WebP로 정리하고 셰프는 투명 영역을 유지한 네 장으로 분리했다. 검수 이미지의 URL은 기존 로컬 픽스처와 호환된다.


## 구현 검증

- [구현 화면 캡처](artifacts/change-report.html)에는 시작·태그·조리 중·성공·실패가 있다. Chromium 1440px/390px에서 화면을 검증했다.
- 다섯 그룹의 25개 버튼, Motion의 포인터 누름과 복귀 계산값, 로컬 목표 사진 표시, 시도 사진 비교와 새로고침 시 서버 정답 잠금 복원, 성공 별 두 개, 세 번째 오답 후 별 없음과 정답 공개를 확인했다.
- 생성 및 게임 응답은 목을 사용했다. 실제 공급자 생성을 호출하지 않았다. 클립보드와 다운로드를 가로채 이모지 두 행과 PNG 출력 바이트를 확인했다.
- 설계의 조리 진행률 대신 응답이 올 때까지 상태 문구와 진행 표시를 쓴다. 결과의 노란 버튼은 비교 PNG 저장을 실행한다. 항상 펼친 태그와 세 번 기회는 기존 플레이 규칙을 따른다.

### 독립 코드 검토 반영

- 키보드 초점을 커스텀 버튼 그림자와 별도로 표시한다. 이전 오답이 선택됐을 때의 스타일을 따로 지정하고 세로 태그는 방향키 위·아래로 이동한다. 브라우저에서 이전 오답 태그의 초점·선택 색 변화에 통과했다.
- 목표·결과 사진의 전체 영역을 보존하고 긴 한글 슬롯명을 줄바꿈한다. 실행 중 목표와 결과의 이미지 맞춤 방식, 1440px·390px 결과 창의 60자 라벨을 확인했다.
- 출제 응답과 저장 레시피의 공용 태그 합성에서 조명, 장식용 그릇, 품질 표현 사례를 거부한다. 음식명인 흰밥 덮밥과 시각적 조리 상태는 유지하는 회귀 검사를 추가했다. 키와 정상 영문 태그의 순서에는 변화가 없다.
- 조리 중 브라우저에서 동작 줄이기 환경을 켰을 때 셰프와 대기 표시가 모두 멈췄다. 접수 응답이 끊긴 흐름을 재실행하고 같은 UUID 결과가 한 번만 시도 이력에 남는 것을 확인했다.

## D001: 펼친 태그와 상태별 Leement 화면 (2026-11-28)

- **Context**: 사용자가 첨부 기반 화면, 펼친 태그와 순차 등장·누름 효과를 지정했다.
- **Decision**: Leement에서 시작·플레이·대기·완료 화면을 조립하고 정적 캐릭터와 식탁 이미지는 ImageGen으로 만든다.
- **Rationale**: 조작 접근성을 지키며 사진 비교와 후보 선택을 연결한다.
- **Trace**: 통합 커밋 `7e3f9548c887`의 [Spec](spec.md) AC-01, AC-02 및 SC-01.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html).

## D002: 사진에서 보이는 단서로 후보 생성 (2026-11-28)

- **Context**: 후보가 음식에 어울리면서 사진에 식별 가능한 차이를 만들어야 했다.
- **Decision**: 같은 역할의 후보를 생성하고 색·형태·겉면의 긍정 예와 맛·향·조명·품질의 제외 예를 지시한다.
- **Rationale**: 정답을 모르는 검수자가 사진만으로 세 번 안에 풀이 가능 여부를 판단할 수 있다.
- **Trace**: 통합 커밋 `7e3f9548c887`의 [Spec](spec.md) AC-03, AC-04 및 SC-02.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html).
