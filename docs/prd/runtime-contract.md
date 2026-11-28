# Foodle 로컬 런타임 계약

## 범위

이 문서는 오늘의 문제 조회와 서버 채점을 로컬에서 실행하는 계약을 정의한다. 외부 이미지·텍스트 생성, 이미지 변환, 운영 배포는 이 단계에서 호출하거나 검증하지 않는다.

## 환경과 데이터베이스

- Node.js와 pnpm을 사용해 단일 Next.js App Router 앱을 실행한다.
- `docker compose up -d db`는 `127.0.0.1:55432`에 프로젝트 전용 PostgreSQL을 연다. 상태가 healthy가 된 뒤 마이그레이션과 시드를 실행한다.
- 앱과 DB 명령은 `DATABASE_URL`을 읽으며, 값이 없으면 Compose의 로컬 기본 접속값을 사용한다. `.env.local`은 로컬 전용이며 커밋하지 않는다.
- `pnpm db:migrate`는 커밋된 Drizzle 마이그레이션을 적용한다.
- `pnpm db:seed`는 현재 KST 날짜의 검수 문제를 입력한다. `FOODLE_SEED_DATE=YYYY-MM-DD`로 날짜를 고정할 수 있다. 같은 날짜에 이미 존재하는 행은 수정하거나 추가하지 않는다.
- `LEESFIELD_API_KEY`, `LEESFIELD_MODEL`, `OPENAI_API_KEY`, `OPENAI_MODEL`은 서버 전용 계약이다. 이 단계의 앱 경로는 값을 읽거나 공급자를 호출하지 않는다.

## 로컬 실행

```sh
docker compose up -d db
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

기본 화면은 `/`, 공개 문제는 `GET /api/puzzles/today`, 제출은 `POST /api/cook`에서 확인한다. 사용자별 응답은 `Cache-Control: private, no-store`를 사용한다.

## 익명 세션과 API

- 문제 조회가 `foodle_session` 쿠키를 만든다. 쿠키는 HttpOnly, SameSite=Lax이며 운영 모드에서 Secure다. DB에는 원문 토큰 대신 SHA-256 해시를 저장한다.
- `GET /api/puzzles/today`는 게시된 KST 오늘 문제와 현재 쿠키의 진행만 반환한다. 상태와 제출 이력은 같은 DB 스냅샷에서 읽는다. 문제가 없으면 `{ "status": "unavailable" }`을 반환한다. 진행 중에는 정답 레시피, 내부 메뉴명, 생성 프롬프트, 시드를 반환하지 않는다.
- `POST /api/cook` 본문은 `puzzleId`, UUID `submissionId`, 정확히 5개의 `{ slotId, optionId }` 선택을 받는다. 쿠키가 없거나 선택이 유효하지 않으면 시도를 만들지 않는다.
- 유효 제출은 세션 행 잠금 아래 단일 트랜잭션으로 제출 이력과 종료 상태를 함께 기록한다. 같은 제출 ID와 같은 선택은 저장된 첫 결과를 반환하고, 같은 ID와 다른 선택은 `SUBMISSION_CONFLICT`로 거절한다.
- 새 제출이 이전 날짜 문제를 가리키면 `PUZZLE_EXPIRED`와 `reloadToday: true`를 반환한다. 이미 기록된 동일 제출 재시도는 날짜 검사보다 먼저 복원한다.
- 성공 또는 세 번째 오답 뒤에만 전체 레시피를 반환한다. 성공 별점은 첫째·둘째·셋째 시도에 3·2·1이고 세 번 실패하면 0이다.

## 검증 명령

- `pnpm test`: KST 경계, 제출 형식, 슬롯 채점과 별점 단위 검사
- `pnpm test:integration`: Foodle Compose 서버에 일회성 별도 DB를 만들고 마이그레이션, 반복 시드, 실제 HTTP 조회·제출, 세션 격리, 멱등성, 마지막 시도 경합, 트랜잭션 롤백을 검사한 뒤 해당 DB를 제거
- `pnpm build`: 프로덕션 번들과 TypeScript 검사

통합 검사는 기존 `foodle` 데이터베이스의 문제·세션·제출 행을 변경하지 않는다. 검사가 시작한 Next.js 프로세스는 종료 단계에서 반드시 정리한다.
