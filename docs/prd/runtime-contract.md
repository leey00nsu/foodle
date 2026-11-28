# Foodle 로컬 런타임 계약

이 문서는 오늘의 문제 조회, 제출 채점, Leesfield 이미지 생성과 URL 재사용을 로컬에서 실행하는 계약을 정의한다.

## 환경과 데이터베이스

- Node.js와 pnpm을 사용해 단일 Next.js App Router 앱을 실행한다.
- `docker compose up -d db`는 `127.0.0.1:55432`에 프로젝트 전용 PostgreSQL을 연다. 상태가 healthy가 된 뒤 마이그레이션과 시드를 실행한다.
- 앱과 DB 명령은 `DATABASE_URL`을 읽으며, 값이 없으면 Compose의 로컬 기본 접속값을 사용한다. `.env.local`은 로컬 전용이다.
- `pnpm db:migrate`는 커밋된 Drizzle 마이그레이션을 적용한다.
- `pnpm db:seed`는 현재 KST 날짜의 검수 문제를 입력한다. `FOODLE_SEED_DATE=YYYY-MM-DD`로 날짜를 고정할 수 있다. 같은 날짜에 이미 존재하는 행은 보존한다. 검수 문제의 목표 이미지는 로컬 SVG다.
- 서버는 `LEESFIELD_API_KEY`를 `X-API-Key`로 전송한다. `LEESFIELD_BASE_URL`의 기본값은 `https://leesfield.leey00nsu.com`, `LEESFIELD_ASSET_HOST`의 기본값은 `assets.leey00nsu.com`이다.
- `LEESFIELD_MODEL`은 새 검수 문제에 기록할 모델 키의 기본값을 정한다. 미설정 시 `viggle-qwen-image-2.1-viggle-turbo`를 사용한다. 생성 요청은 문제에 저장된 모델 키, 시드, 프롬프트와 출력 설정을 사용한다.

## 로컬 실행

```sh
docker compose up -d db
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

기본 화면은 `/`에서 연다. 사용자별 API 응답은 `Cache-Control: private, no-store`를 사용한다.

## 익명 세션과 API

- `GET /api/puzzles/today`는 게시된 KST 오늘 문제와 현재 브라우저의 진행을 함께 반환한다. 게시 문제가 없으면 `{ "status": "unavailable" }`을 반환한다. 진행 중에는 정답 레시피, 내부 메뉴명, 생성 프롬프트와 시드를 비공개로 유지한다.
- 문제 조회가 `foodle_session` 쿠키를 만든다. 쿠키는 HttpOnly, SameSite=Lax이며 운영 모드에서 Secure다. DB에는 토큰의 SHA-256 해시를 저장한다.
- `POST /api/cook` 본문은 `puzzleId`, UUID `submissionId`, 정확히 5개의 `{ slotId, optionId }` 선택을 받는다. 캐시 적중 또는 정답이면 `200`과 기존 채점 결과에 `imageUrl`을 추가해 반환한다. 정답은 게시된 목표 URL을 사용한다. 이전에 저장한 채점 결과에는 `imageUrl`이 없을 수 있다.
- 캐시 미적중은 `202`와 `{ "status": "pending", "puzzleId": "...", "submissionId": "..." }`을 반환한다. 오늘 문제 응답의 `progress.pending`에서 같은 객체를 다시 얻을 수 있다. 한 세션에서 진행 중인 제출이 있으면 다른 제출 ID는 `409 COOK_PENDING`으로 응답한다.
- `GET /api/cook/{submissionId}?puzzleId=...`는 같은 쿠키에서 진행 중이면 `202`, 채점을 마치면 `200`을 반환한다. 다른 세션과 알 수 없는 제출은 `404 SUBMISSION_NOT_FOUND`로 응답한다.
- 같은 제출 ID와 같은 선택은 기존 진행이나 완료 결과를 복원한다. 같은 ID와 다른 선택은 `409 SUBMISSION_CONFLICT`로 응답한다. 날짜가 바뀌어도 기존 완료 결과를 복원하고 접수된 pending은 원래 문제에서 마무리할 수 있다. 이전 문제의 신규 제출에는 `409 PUZZLE_EXPIRED`와 `reloadToday: true`를 반환한다.
- 시도 횟수와 제출 이력, 종료 상태는 이미지 URL이 준비된 시점에 세션 행 잠금 아래 함께 커밋한다. 성공 또는 세 번째 오답 뒤에 전체 레시피를 공개한다. 성공 별점은 첫째·둘째·셋째 시도에 3·2·1이고 세 번 실패하면 0이다.

## 이미지 생성과 재사용

- 상태 조회가 문제와 선택 조합을 공유하는 생성 행의 lease를 확보해 모델을 조회하고 생성 요청을 접수하거나 기존 공급자 작업을 확인한다. 모델 키는 카탈로그의 단일 이미지 모델 ID로 해석한다. 런타임 스키마가 허용하는 고정 시드와 출력 설정을 보내고 공개 슬롯 순서대로 프롬프트를 조립한다.
- 클라이언트는 pending을 약 2초 간격으로 조회할 수 있다. 서버는 생성에 최대 2분을 허용한다. 공급자의 `Retry-After`와 일시 장애는 다음 확인 시점에 반영한다. 접수 응답이 유실되면 확정된 본문과 해당 생성 세대의 `Idempotency-Key`로 같은 작업을 복원한다.
- 완료 응답의 `result.images`에서 설정된 호스트의 공개 HTTPS URL을 고른다. 경로가 있어야 하며 사용자 정보, 명시적 포트, 쿼리, 프래그먼트가 없는 URL만 허용한다. 성공한 캐시에는 공급자가 반환한 URL과 작업 ID, 사용 횟수를 저장한다.
- 실패, 취소, 기한 초과 또는 사용할 수 있는 URL이 없는 결과는 `502 IMAGE_GENERATION_FAILED`로 처리한다. 시도와 공개 정답 상태는 유지된다. 다시 시도할 때는 새 제출 ID를 쓴다. 같은 조합이 실패한 경우 새 제출들이 다음 생성 세대를 공유한다.
- 이미지 파일은 Leesfield에 보관된다. 공급자에서 URL을 삭제하면 기존 캐시 URL 역시 사용할 수 없게 된다.

## 검증 명령

- `pnpm test`는 KST 경계, 형식·채점과 Leesfield 모델·이미지 URL 계약을 검사한다.
- `pnpm test:integration`은 일회용 PostgreSQL DB와 루프백의 가짜 Leesfield 공급자를 사용한다. PostgreSQL 관리자 연결은 `FOODLE_INTEGRATION_ADMIN_URL`로 바꿀 수 있다. 기존 Foodle 문제와 플레이 기록은 테스트 대상에서 제외된다. 통합이 시작한 앱과 공급자 프로세스, 테스트 DB는 종료 시 정리한다.
- `pnpm build`는 프로덕션 번들과 TypeScript를 검사한다.
