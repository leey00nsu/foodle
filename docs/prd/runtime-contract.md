# Foodle 로컬 런타임 계약

이 문서는 오늘의 문제 조회, 제출 채점, 결과 공유, Leesfield 이미지 생성과 URL 재사용, 일일 문제 출제와 검수 게시 계약을 정의한다.

## 환경과 데이터베이스

- Node.js와 pnpm을 사용해 단일 Next.js App Router 앱을 실행한다.
- `docker compose up -d db`는 `127.0.0.1:55432`에 프로젝트 전용 PostgreSQL을 연다. 상태가 healthy가 된 뒤 마이그레이션과 시드를 실행한다.
- 앱과 DB 명령은 `DATABASE_URL`을 읽으며, 값이 없으면 Compose의 로컬 기본 접속값을 사용한다. `.env.local`은 로컬 전용이다.
- `pnpm db:migrate`는 커밋된 Drizzle 마이그레이션을 적용한다.
- `pnpm db:seed`는 현재 KST 날짜의 검수 문제를 입력한다. `FOODLE_SEED_DATE=YYYY-MM-DD`로 날짜를 고정할 수 있다. 같은 날짜에 이미 존재하는 행은 보존한다. 검수 문제의 내부 정답 프롬프트는 정답 선택에 공용 음식 태그 조립 규칙을 적용해 저장한다. 검수 문제의 목표 이미지는 로컬 SVG다.
- 서버는 `LEESFIELD_API_KEY`를 `X-API-Key`로 전송한다. `LEESFIELD_BASE_URL`의 기본값은 `https://leesfield.leey00nsu.com`, `LEESFIELD_ASSET_HOST`의 기본값은 `assets.leey00nsu.com`이다.
- `LEESFIELD_MODEL`은 새 검수 문제에 기록할 모델 키의 기본값을 정한다. 미설정 시 `viggle-qwen-image-2.1-viggle-turbo`를 사용한다. 유저 요리 생성 요청은 문제에 저장된 모델 키, 시드, 태그 매핑과 출력 설정을 사용한다.
- 공개 플레이에서 프록시가 실제 클라이언트 IP 하나로 덮어쓰는 헤더의 이름을 `FOODLE_TRUSTED_IP_HEADER`에 설정한다. 클라이언트가 원본 서버로 프록시를 우회할 수 없게 하고, 프록시가 외부 요청의 동일 이름 헤더를 항상 덮어쓰도록 설정한다. `FOODLE_GENERATION_LIMIT_SECRET`은 인스턴스 간에 공유하는 서버 전용 HMAC 비밀이다. 둘 중 하나를 설정하지 않거나 헤더에 단일 유효 IP가 없으면 공용 버킷을 쓴다. 로컬 검수에도 기본 공용 버킷이 적용된다.
- `FOODLE_DAILY_GENERATION_LIMIT`은 공개 플레이 전체의 KST 일일 신규 생성 상한이다. 기본값은 100이며 0으로 새 생성을 일시 중지할 수 있다. 빈 값, 음수, 정수가 아닌 값은 기본값을 사용한다. 세 환경변수는 `.env.example`에 있다. 비밀을 바꾸면 IP별 카운터에 새 키를 쓰므로 운영 중 교체는 KST 일 경계에 맞춘다.

## 로컬 실행

```sh
docker compose up -d db
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

기본 화면은 `/`에서 연다. 사용자별 API 응답은 `Cache-Control: private, no-store`를 사용한다.

## 소스 구조

- `src/app`은 Next.js 진입점이다. `src/_app`은 전역 스타일, `src/_pages/play`는 플레이 화면 조립을 담당한다.
- 브라우저 화면은 `src/features`의 플레이·결과 공유 기능과 `src/entities/puzzle`의 공개 퍼즐 계약을 사용한다. `src/shared`에는 Leement UI와 공용 도구가 있다. 슬라이스 밖에서는 공개 진입점으로 가져온다.
- `src/server`에는 PostgreSQL, 세션, Leesfield·OpenAI 통신과 API 핸들러를 둔다. Next.js API 라우트와 `scripts`의 관리 명령에서 서버 진입점을 사용한다.

## 익명 세션과 API

- `GET /api/puzzles/today`는 게시된 KST 오늘 문제와 현재 브라우저의 진행을 함께 반환한다. 게시 문제가 없으면 `{ "status": "unavailable" }`을 반환한다. 진행 중에는 정답 레시피, 내부 메뉴명, 생성 프롬프트와 시드를 비공개로 유지한다.
- 문제 조회가 `foodle_session` 쿠키를 만든다. 쿠키는 HttpOnly, SameSite=Lax이며 운영 모드에서 Secure다. DB에는 토큰의 SHA-256 해시를 저장한다.
- `POST /api/cook` 본문은 `puzzleId`, UUID `submissionId`, 정확히 5개의 `{ slotId, optionId }` 선택을 받는다. 캐시 적중 또는 정답이면 `200`과 기존 채점 결과에 `imageUrl`을 추가해 반환한다. 정답은 게시된 목표 URL을 사용한다. 이전에 저장한 채점 결과에는 `imageUrl`이 없을 수 있다.
- 캐시 미적중은 `202`와 `{ "status": "pending", "puzzleId": "...", "submissionId": "..." }`을 반환한다. 오늘 문제 응답의 `progress.pending`에서 같은 객체를 다시 얻을 수 있다. 한 세션에서 진행 중인 제출이 있으면 다른 제출 ID는 `409 COOK_PENDING`으로 응답한다.
- `GET /api/cook/{submissionId}?puzzleId=...`는 같은 쿠키에서 진행 중이면 `202`, 채점을 마치면 `200`을 반환한다. 다른 세션과 알 수 없는 제출은 `404 SUBMISSION_NOT_FOUND`로 응답한다.
- 같은 제출 ID와 같은 선택은 기존 진행이나 완료 결과를 복원한다. 같은 ID와 다른 선택은 `409 SUBMISSION_CONFLICT`로 응답한다. 날짜가 바뀌어도 기존 완료 결과를 복원하고 접수된 pending은 원래 문제에서 마무리할 수 있다. 이전 문제의 신규 제출에는 `409 PUZZLE_EXPIRED`와 `reloadToday: true`를 반환한다.
- 시도 횟수와 제출 이력, 종료 상태는 이미지 URL이 준비된 시점에 세션 행 잠금 아래 함께 커밋한다. 성공 또는 세 번째 오답 뒤에 전체 레시피를 공개한다. 성공 별점은 첫째·둘째·셋째 시도에 3·2·1이고 세 번 실패하면 0이다.
- 새 이미지 예약은 IP별 UTC 고정 분당 5회, IP별 KST 일일 20회와 전체 KST 일일 상한을 같은 PostgreSQL 트랜잭션에서 적용한다. 카운터에는 IP의 HMAC 또는 공용 키를 저장한다. 포화된 버킷 중 마지막으로 열리는 시점까지의 초를 `429 GENERATION_RATE_LIMITED`의 `Retry-After`로 제공한다. 거절되거나 예약 후 제출 쓰기에 실패하면 세션, 생성 작업, 제출과 카운터를 함께 롤백한다.
- 정답, 캐시 적중, 진행 중 조합 공유, 같은 제출의 재시도는 신규 생성 예약을 사용하지 않는다. 실패하거나 만료된 작업에서 새 생성 세대를 열면 다시 예약한다. 앞서 승인된 작업이 실패해도 해당 생성 예약은 유지된다. 일일 문제의 정답 출제는 공개 플레이 한도의 적용 대상에서 제외한다.
- `GET /api/share-image?puzzleId=<uuid>&role=target|cook`는 해당 쿠키로 종료한 문제의 목표 또는 마지막 시도에 기록된 이미지를 반환한다. 종료 이력, 역할에 맞는 원본 또는 허용된 주소가 없으면 `404`, 잘못된 쿼리는 `400`, 공급자 응답 오류는 `502`다. 로컬 픽스처 경로와 설정한 Leesfield HTTPS 호스트를 허용한다. 외부에는 자격 증명을 전송하지 않으며 재지정 없이 최대 5초와 8 MiB로 PNG, JPEG, WebP를 읽고 미디어 서명을 확인한다. 모든 응답은 `private, no-store`다.

## 플레이 화면과 브라우저 복원

- 루트 화면은 목표 이미지, 슬롯별 한글 후보, 남은 기회와 시도 이력을 한 번에 제공한다. 다섯 종류를 모두 골랐을 때 제출할 수 있다. 이전 시도에서 맞힌 선택은 서버 이력을 기준으로 고정한다. 종료한 뒤 결과 창에서 서버가 공개한 별점과 레시피를 확인할 수 있다.
- 브라우저는 KST 날짜와 문제 ID별로 초안을 저장한다. 첫 제출을 보내기 전에 UUID와 선택을 기록한다. 새로고침하면 오늘 문제의 서버 이력과 대기 제출을 먼저 대조한다. 응답을 받지 못한 제출은 같은 UUID로 조회하며, 서버에 기록이 없고 원래 선택이 유효할 때 같은 요청을 다시 보낸다.
- 진행 중 연결이 끊기면 같은 제출을 다시 확인할 수 있다. 서버가 생성 실패를 확정하면 남은 기회를 유지하고 새 UUID로 제출할 수 있다. KST 날짜가 바뀌면 오늘 문제를 다시 조회하고 이전 결과는 새 화면에 반영하지 않는다.
- 생성 한도에 도달하면 선택과 남은 기회를 유지하고 응답에 표시된 대기 시간 뒤 다시 제출하도록 안내한다. 한도 거절에는 상태 조회를 시작하지 않는다.
- 종료 결과는 날짜, 성공 여부, 시도 횟수, 별점과 슬롯 순서의 정오답 이모지로 복사할 수 있다. 비교 PNG는 목표와 마지막 요리를 브라우저에서 합성해 내려받는다. 마지막 시도에 이미지가 없는 이력도 텍스트를 복사할 수 있다.
- 연속 성공은 같은 브라우저에서 KST 성공 날짜를 한 번씩 기록해 계산한다. 초안 저장소를 사용할 수 없어도 현재 페이지에서 선택할 수 있고, 새로고침하면 서버에 접수된 진행과 이력을 복원한다.

## 이미지 생성과 재사용

- 상태 조회가 문제와 선택 조합을 공유하는 생성 행의 lease를 확보해 모델을 조회하고 생성 요청을 접수하거나 기존 공급자 작업을 확인한다. 모델 키는 카탈로그의 단일 이미지 모델 ID로 해석한다. 런타임 스키마가 허용하는 고정 시드와 출력 설정을 보낸다. 공개 슬롯마다 선택한 영문 음식 태그의 공백을 정리한 뒤 슬롯 순서대로 쉼표와 공백으로 연결한다. 정답 이미지에도 같은 조립 규칙을 적용한다. 저장된 사진 스타일 문구는 유저 요리 프롬프트에 들어가지 않는다. 태그가 비어 있거나 쉼표 등 항목 구분 문자를 포함하면 공급자를 호출하기 전에 생성 실패를 반환한다.
- 클라이언트는 pending을 약 2초 간격으로 조회할 수 있다. 서버는 생성에 최대 2분을 허용한다. 공급자의 `Retry-After`와 일시 장애는 다음 확인 시점에 반영한다. 접수 응답이 유실되면 확정된 본문과 해당 생성 세대의 `Idempotency-Key`로 같은 작업을 복원한다.
- 완료 응답의 `result.images`에서 설정된 호스트의 공개 HTTPS URL을 고른다. 경로가 있어야 하며 사용자 정보, 명시적 포트, 쿼리, 프래그먼트가 없는 URL만 허용한다. 성공한 캐시에는 공급자가 반환한 URL과 작업 ID, 사용 횟수를 저장한다.
- 실패, 취소, 기한 초과 또는 사용할 수 있는 URL이 없는 결과는 `502 IMAGE_GENERATION_FAILED`로 처리한다. 시도와 공개 정답 상태는 유지된다. 다시 시도할 때는 새 제출 ID를 쓴다. 같은 조합이 실패한 경우 새 제출들이 다음 생성 세대를 공유한다.
- `comboKey`는 음식 태그 프롬프트 버전과 슬롯 ID순으로 정렬한 `(slotId, optionId)` 목록을 함께 해시한 값이다. 캐시는 문제 ID와 `comboKey`로 조회한다. 같은 문제에서 슬롯·선택 ID를 유지한 채 영문 태그 문구만 바꾸면 기존 키가 유지된다.
- 음식 태그 규칙을 도입하는 마이그레이션은 이전 앱 프로세스를 중지한 뒤 적용하고 새 앱을 시작한다. 마이그레이션은 미완료 제출을 실패로 기록하고 진행 중인 생성의 lease와 재전송 본문을 지운다. 이전 처리자의 늦은 응답은 적용되지 않는다. 이전 제출 UUID는 `502 IMAGE_GENERATION_FAILED`를 반환하며 시도 횟수는 유지된다. 새 UUID로 다시 제출할 수 있다. 완료 이력과 기존 캐시 URL, 게시된 목표 이미지는 보존한다.
- 이미지 파일은 Leesfield에 보관된다. 공급자에서 URL을 삭제하면 기존 캐시 URL 역시 사용할 수 없게 된다.

## 일일 문제 출제와 검수 게시

- 서버 출제에는 `OPENAI_API_KEY`와 `OPENAI_MODEL`을 사용한다. 기본 모델은 `gpt-6-luna`다. 예약 API에는 별도로 설정한 `FOODLE_AUTHORING_SECRET`이 필요하다. CLI는 다른 로컬 관리 명령과 같이 `DATABASE_URL`과 서버 설정을 읽는다.
- `POST /api/internal/daily-puzzle`은 `Authorization: Bearer`로 인증한다. 본문을 비우면 KST 기준 다음 날을, `{"date":"YYYY-MM-DD"}`를 보내면 해당 KST 날짜를 처리한다. 비밀이 없으면 `503`, 인증이 틀리면 `401`, 잘못된 날짜와 오늘보다 이른 날짜의 신규 출제는 `400`이다.
- 호출 한 번은 출제 후보 생성, Leesfield 모델과 접수 본문 준비, 이미지 작업 접수, 이미지 작업 확인 중 한 단계를 진행한다. 결과를 기다리는 호출은 `202 pending`이다. `200`과 함께 `draft`, `published`, `occupied`, 또는 실패 종류를 담은 `failed`를 반환하면 예약 호출을 종료할 수 있다. `occupied`는 해당 날짜에 이미 관리 대상 밖의 초안이 있다는 뜻이다.
- PostgreSQL의 날짜별 작업은 정답 태그, 모델, 시드, 출력 설정, 직렬화한 접수 본문, 멱등 키와 공급자 요청 ID를 저장한다. 이미지 접수 응답이 유실되면 저장된 본문과 키로 같은 작업을 확인한다. OpenAI 응답이 유실되면 텍스트 요청이 다시 전송될 수 있다. 저장한 레시피는 이어서 사용한다.
- 외부 작업 단계의 요청 제한은 25초, 자동 재시도 기한은 작업 시작부터 30분이다. 일시 오류는 다음 호출에서 재시도하며 Leesfield가 안내한 대기 시간을 반영한다. 기한이 지나거나 공급자가 확정 실패하면 운영자가 `retry`로 새 기한을 연다. 이미지 실패·취소나 잘못된 완료 URL이 확인된 경우 새 멱등 키를 사용한다. 결과가 불명확한 경우 기존 키와 확인된 요청 ID를 유지한다.
- 이미지가 설정한 공개 HTTPS 호스트에서 준비되면 초안을 저장한다. 기존 날짜의 문제는 보존한다. 검수 기록과 출제 초안의 게시 전환은 같은 DB 트랜잭션에 기록한다. 미래 날짜를 게시해도 해당 KST 날짜 자정까지 게임에 노출되지 않는다.

### 예약 실행

스케줄러가 매일 10:00~10:59 KST에 1분 간격으로 다음 요청을 보내도록 설정한다. UTC 기준 스케줄 식은 `* 1 * * *`이다. `FOODLE_BASE_URL`과 `FOODLE_AUTHORING_SECRET`은 스케줄러의 환경에 설정한다.

```sh
curl --silent --show-error --fail-with-body --max-time 35 \
  --request POST \
  --header "Authorization: Bearer ${FOODLE_AUTHORING_SECRET:?}" \
  "${FOODLE_BASE_URL:?}/api/internal/daily-puzzle"
```

### 수동 출제와 검수

```sh
pnpm puzzle:daily advance YYYY-MM-DD
pnpm puzzle:daily retry YYYY-MM-DD
pnpm puzzle:daily hints YYYY-MM-DD
pnpm puzzle:daily answer YYYY-MM-DD
pnpm puzzle:daily reject YYYY-MM-DD --reason "시각적으로 구분하기 어려운 후보"
pnpm puzzle:daily publish YYYY-MM-DD --blind --reviewer "검수자 이름" --attempts 2 --evidence "검수 기록 참조"
```

날짜를 생략한 `advance`는 KST 내일을 처리한다. `pending`이면 같은 날짜로 반복한다. `retry`는 실패 작업을 다시 진행할 수 있게 하고, 다음 `advance`가 단계를 실행한다.

MVP에서는 모든 날짜에 블라인드 검수 근거를 요구한다. 독립 검수자에게 `hints`의 목표 이미지와 한글 후보를 전달한다. 운영자는 별도로 `answer`에서 정답과 영문 태그를 확인하고 검수자에게 슬롯별 정오답을 안내할 수 있다. 검수자가 3회 이내에 정답을 맞히면 운영자가 `--blind`, 검수자 이름, 성공까지 걸린 시도 횟수, 검수 근거를 기록해 게시한다.

검수 기준을 충족하지 못한 미게시 초안은 `reject`로 반려한다. 기존 레시피, 이미지 URL, 요청 ID와 반려 사유는 출제 작업에 보존된다. 다음 `advance`가 같은 날짜의 새 문제를 만든다. 게시된 문제에는 반려 명령이 적용되지 않는다.

## 검증 명령

- `pnpm test`는 KST 경계, 형식·채점, 정답을 제외한 공유 문자열, 브라우저 초안·제출 복원, OpenAI 출제 응답 형식, Leesfield 모델·이미지 URL 계약을 검사한다.
- `pnpm test:integration`은 일회용 PostgreSQL DB와 루프백의 모의 OpenAI·Leesfield 공급자를 사용한다. 공유 원본의 세션 권한과 크기 제한, 생성 한도의 동시 예약과 롤백을 검사한다. PostgreSQL 관리자 연결은 `FOODLE_INTEGRATION_ADMIN_URL`로 바꿀 수 있다. 기존 Foodle 문제와 플레이 기록은 테스트 대상에서 제외된다. 통합이 시작한 앱과 공급자 프로세스, 테스트 DB는 종료 시 정리한다.
- `pnpm build`는 프로덕션 번들과 TypeScript를 검사한다.
- 운영 점검에서는 배포 DB의 마이그레이션, 프록시의 IP 헤더 덮어쓰기와 일일 상한, 예약 호출 등록, Leesfield 자산 URL과 저장 URL 일치, 첫 주 블라인드 검수 결과를 확인한다.
