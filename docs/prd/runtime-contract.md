# Foodle 런타임 계약

이 문서는 로컬 실행과 운영 배포, 오늘의 문제 조회와 제출 채점, 결과 공유, 요리 도감과 날짜별 기록, Leesfield 이미지 생성과 URL 재사용, 일일 문제의 자동 출제와 수동 검수 게시 계약을 정의한다.

## 로컬 환경과 데이터베이스

- Node.js와 pnpm을 사용해 Next.js App Router 앱과 독립 출제 워커를 실행한다.
- `docker compose up -d db`는 `127.0.0.1:55432`에 프로젝트 전용 PostgreSQL을 연다. 상태가 healthy가 된 뒤 마이그레이션과 시드를 실행한다.
- 앱과 DB 명령은 `DATABASE_URL`을 읽으며, 값이 없으면 Compose의 로컬 기본 접속값을 사용한다. `.env.local`은 로컬 전용이다.
- `pnpm db:migrate`는 커밋된 Drizzle 마이그레이션을 적용한다.
- `pnpm db:seed`는 현재 KST 날짜의 검수 문제를 입력한다. `FOODLE_SEED_DATE=YYYY-MM-DD`로 날짜를 고정할 수 있다. 같은 날짜에 이미 존재하는 행은 보존한다. 검수 문제의 내부 정답 프롬프트는 정답 선택에 공용 음식 태그 조립 규칙을 적용해 저장한다. 검수 문제의 목표 이미지는 기존 로컬 SVG URL에서 렌더링하는 비빔밥 사진이다.
- 서버는 `LEESFIELD_API_KEY`를 `X-API-Key`로 전송한다. `LEESFIELD_BASE_URL`의 기본값은 `https://leesfield.leey00nsu.com`, `LEESFIELD_ASSET_HOST`의 기본값은 `assets.leey00nsu.com`이다.
- `LEESFIELD_DAILY_MODEL`은 신규 일일 출제의 모델 키를 정한다. 기본값은 `modal-z-image-turbo-t2i`다. 이전 문제는 저장된 모델·시드·출력 설정을 사용한다. `LEESFIELD_MODEL`은 로컬 검수용 시드 문제의 키이며 기본값은 `viggle-qwen-image-2.1-viggle-turbo`다. 출제 워커 설정을 바꾼 뒤 `retry` 하면 배치를 준비하기 전에 실패한 날짜에 새 모델을 적용한다. 준비된 요청은 본문과 멱등 키를 보존한다.
- 최초 한 번 Leesfield에서 자산 프로젝트 `Foodle`을 만들고 해당 프로젝트 ID를 로컬 `.env.local` 또는 워커 실행 환경의 `LEESFIELD_PROJECT_ID`로 설정한다. 프로젝트를 API로 만들 때는 `POST /api/external/assets/projects`에 이름을 보내며 생성 작업에 `assets:manage-projects` 권한이 필요하다. 워커 키는 `models:read`, `generations:create`, `generations:read`, `assets:read`, `assets:update`를 사용한다. 이미 만든 프로젝트는 같은 ID를 재사용한다. 프로젝트 구성이 유효하지 않으면 신규 출제가 멈춘다.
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

기본 화면은 `/`에서 연다. 나의 셰프 기록은 `/records`, 나의 요리 도감은 `/cookbook`에서 연다. 사용자별 API 응답은 `Cache-Control: private, no-store`를 사용한다.

## 운영 배포

### GitHub와 Coolify 설정

1. 로컬 통합과 배포 작업을 승인받은 뒤 `origin`이 `https://github.com/leey00nsu/foodle.git`인지 확인하고 통합된 `main`을 푸시한다. `git rev-parse main`과 `git ls-remote origin refs/heads/main`의 커밋을 비교하고 Coolify 배포 로그의 빌드 커밋까지 대조한다.
2. 기존 Coolify 서버에 Foodle의 Git 기반 Docker Compose 앱을 등록한다. 저장소는 `leey00nsu/foodle`, 브랜치는 `main`, 베이스 디렉터리는 `/`다. API/CLI에서는 `docker_compose_location=/compose.prod.yaml`, 서비스 도메인 매핑은 `web=https://foodle.code-orangutan.site:3000`을 사용한다. `:3000`은 프록시의 컨테이너 대상 포트다. [Coolify Git 기반 Compose 설정](https://coolify.io/docs/applications/builds/docker-compose)
3. Cloudflare 호스트가 의도한 Coolify 원본으로 연결되는지 확인한다. 프록시 라우트는 `web` 한 곳에만 붙이고 `db`, `migrate`, `authoring-worker`는 전용 Compose 네트워크에서 실행한다. 배포 후 공개 브라우저와 HTTP 요청은 `https://foodle.code-orangutan.site`를 사용해 TLS와 사이트 응답을 확인한다.
4. Coolify에서 아래 값을 런타임 전용으로 설정한 뒤 배포한다. 빌드 로그에 표시된 커밋과 배포 결과를 확인하고, DB와 웹의 `healthy`, 워커 한 개의 `healthy` 및 `authoring_worker_started`, `migrate`의 종료 코드 0과 Drizzle 저널을 대조한다. Coolify v4.7.10은 `restart: "no"`인 일회성 서비스를 앱 집계 헬스에서 제외한다. 종료 코드는 마이그레이션 컨테이너에서 확인한다. [Coolify 런타임 환경변수](https://coolify.io/docs/applications/configuration/environment-variables) · [Coolify v4.7.10 상태 집계 코드](https://github.com/coollabsio/coolify/blob/v4.7.10/app/Traits/CalculatesExcludedStatus.php)
5. Coolify 앱의 종료 유예 시간을 95초로 설정한다. Coolify의 Compose 재배포는 앱에 설정된 시간을 docker stop에 전달한다. 워커의 OpenAI 호출과 DB 쓰기가 진행 중일 때 DB를 먼저 내리면 결과를 기록하지 못할 수 있다. [Coolify v4.7.10 종료 처리](https://github.com/coollabsio/coolify/blob/v4.7.10/app/Jobs/ApplicationDeploymentJob.php#L6016-L6031)
6. 재배포나 실패 복구에는 같은 Coolify 앱과 PostgreSQL 볼륨을 사용한다. Coolify 서버 쉘에서 해당 앱의 Compose 서비스 `authoring-worker` 컨테이너를 확인한다. PostgreSQL을 실행한 채 해당 컨테이너에 `docker stop --time 95 <worker-container>`를 실행하고 `docker logs <worker-container>`에서 `authoring_worker_stopped`와 종료 코드 0을 확인한다. 이후 같은 앱을 재배포한다. 마이그레이션 실패가 있으면 해결한 뒤 재시도한다. 볼륨 삭제와 DB 초기화는 기존 문제, 플레이 기록과 저널을 잃게 한다.

### 운영 환경변수

| 설정 | 적용 범위와 용도 |
| --- | --- |
| `FOODLE_DB_PASSWORD` | 필수. `openssl rand -hex 32`로 생성하거나 URL 비예약 문자(`A–Z`, `a–z`, `0–9`, `-`, `.`, `_`, `~`)로 구성한 긴 비밀번호를 사용한다. 같은 값이 DB의 `POSTGRES_PASSWORD`와 웹·워커·마이그레이션의 `DATABASE_URL`에 들어간다. 이미 초기화한 볼륨에서 Coolify 값만 바꾸면 DB 사용자의 비밀번호와 어긋난다. |
| `OPENAI_API_KEY`, `LEESFIELD_API_KEY` | 출제 워커와 워커 안에서 실행하는 CLI의 공급자 키다. `OPENAI_MODEL`과 Leesfield 모델·기본 URL·자산 호스트는 필요할 때 지정하고, `LEESFIELD_PROJECT_ID`에는 기존 Foodle 프로젝트 ID를 지정한다. |
| `FOODLE_AUTHORING_SECRET` | 웹에서 기존 내부 출제 API를 켜는 선택 시크릿이다. 웹을 통한 첫 출제에만 필요하며, 워커 CLI는 DB와 공급자 설정을 사용한다. |
| `FOODLE_WEB_OPENAI_API_KEY`, `FOODLE_WEB_LEESFIELD_API_KEY` | 내부 출제 API로 직접 단계를 진행할 때 웹에만 주는 선택 공급자 키다. 첫 출제에 임시로 썼다면 완료 후 제거하고 런타임을 갱신한다. 기존 생성형 문제를 웹에서 운영할 때는 캐시 미적중에 웹의 Leesfield 키가 필요하다. |
| `FOODLE_TRUSTED_IP_HEADER`, `FOODLE_GENERATION_LIMIT_SECRET`, `FOODLE_DAILY_GENERATION_LIMIT` | 웹의 생성 제한 설정이다. 프록시 헤더의 덮어쓰기와 원본 우회 차단을 확인한 뒤 신뢰 헤더를 지정한다. |

일반 Docker Compose에서 설정을 점검할 때는 별도의 프로젝트 이름과 임시 URL-safe 비밀번호가 들어 있는 `--env-file`을 사용한다. `docker compose --env-file <임시-파일> -p <임시-프로젝트> -f compose.prod.yaml config -q`로 유효성을 확인한다. 운영 환경변수의 확인 기록에는 값 대신 이름과 주입 대상만 남긴다.

Coolify는 앱의 `.env`를 각 서비스의 `env_file`에 추가한다. 운영 Compose는 서비스별 `environment`를 우선 적용하고 사용하지 않는 시크릿에는 빈 값을 지정한다. [Coolify v4.7.10 Compose 파서](https://github.com/coollabsio/coolify/blob/v4.7.10/bootstrap/helpers/parsers.php#L2563-L2565)

### 첫 문제 출제와 공개 검증

1. 공개 `/`와 `GET /api/puzzles/today`가 HTTP 200인지 확인한다. 오늘 문제 API의 `unavailable`은 배포 DB에 게시된 KST 오늘 문제가 아직 없음을 뜻한다.
2. 오늘 문제가 비어 있으면 워커 터미널에서 `node --import tsx scripts/daily-puzzle.ts advance YYYY-MM-DD`를 KST 오늘 날짜로 한 번 실행한다. 워커가 저장된 작업을 이어서 이미지 배치를 준비하고 게시한다. 최초 배포에 한해 Coolify의 Post-deployment command에서 대상 컨테이너를 `authoring-worker`로 지정해 같은 CLI 명령을 실행할 수 있다. 첫 날짜의 작업이 등록된 뒤 일회성 명령을 제거한다. 날짜를 생략한 CLI는 KST 내일을 대상으로 한다.
3. 워커 터미널을 사용할 수 없으면 웹에 `FOODLE_AUTHORING_SECRET`과 웹 전용 공급자 키를 런타임으로 설정한다. 해당 비밀을 Bearer 인증으로 쓰는 `POST /api/internal/daily-puzzle`에 KST 오늘 날짜를 `date`로 보내 작업을 초기화한다. CLI와 HTTP 모두 같은 날짜별 작업을 사용하므로 워커가 이어서 처리한다.
4. 작업의 게시 상태와 `auto_published_at`을 확인하고, 공개 오늘 문제 API가 같은 날짜·문제 ID와 목표 이미지를 반환하는지 확인한다. 같은 브라우저 세션에서 서로 다른 재료 세 개를 선택해 새 UUID로 `POST /api/cook`을 보낸다. HTTP 200과 선택 조합의 채점, 공개 HTTPS 이미지 응답을 확인한다. 반환된 `imageUrl`은 해당 조합의 저장 URL과 비교한다.
5. 단일 워커와 다음 KST 날짜의 출제 작업 한 건을 로그 또는 DB에서 확인한다. 다음 날짜 작업은 KST 10시부터 시작한다. 22시 이후에는 워커의 `authoring_readiness` 로그와 해당 날짜의 게시 상태를 대조한다.

## 소스 구조

레이어와 데이터의 전체 흐름은 [Foodle 시스템 구조](architecture-overview.md)에 정리한다.

- `src/app`은 Next.js 진입점이다. `src/_app`은 전역 스타일, `src/_pages`는 플레이·기록·도감 화면 조립을, `src/widgets/foodle-navigation`은 공통 페이지 이동을 담당한다.
- 브라우저 화면은 `src/features`의 플레이·결과 공유 기능과 `src/entities/puzzle`의 공개 퍼즐 계약을 사용한다. `src/shared`에는 Leement UI와 공용 도구가 있다. 슬라이스 밖에서는 공개 진입점으로 가져온다.
- `src/server`에는 PostgreSQL, 세션, Leesfield·OpenAI 통신과 API 핸들러를 둔다. Next.js API 라우트와 `scripts`의 관리 명령에서 서버 진입점을 사용한다.

## 익명 세션과 API

- `GET /api/puzzles/today`는 게시된 KST 오늘 문제와 현재 브라우저의 진행을 함께 반환한다. 게시 문제가 없으면 `{ "status": "unavailable" }`을 반환한다. 새 픽셀 문제의 공개 재료 목록은 `{ id, iconUrl, labelLength }`이다. `labelLength`는 공백을 뺀 표시 이름의 글자 수다. 기존 텍스트 문제는 `{ id, label }`을 유지한다. 진행 중에는 정답 레시피, 내부 역할·메뉴명, 생성 프롬프트와 시드를 비공개로 유지한다.
- 문제 조회가 `foodle_session` 쿠키를 만든다. 쿠키는 HttpOnly, SameSite=Lax이며 운영 모드에서 Secure다. DB에는 토큰의 SHA-256 해시를 저장한다.
- `POST /api/cook` 본문은 `puzzleId`, UUID `submissionId`, 재료 문제에서는 서로 다른 재료 ID 세 개를 선택한다. 재료 선택은 기존 `{ slotId, optionId }` 형태의 양쪽에 같은 불투명 재료 ID를 넣는다. 슬롯형 문제는 대상 문제의 슬롯마다 한 후보를 선택한다. 캐시 적중 또는 정답이면 `200`과 기존 채점 결과에 `imageUrl`을 추가해 반환한다. 정답은 게시된 목표 URL을 사용한다. 사전 생성 문제는 준비된 조합을 읽는다. 이미지 행이 없거나 주소가 유효하지 않으면 `502 IMAGE_GENERATION_FAILED`를 반환하며 횟수를 유지한다. 이전에 저장한 채점 결과에는 `imageUrl`이 없을 수 있다.
- 기존 생성형 문제의 캐시 미적중은 `202`와 `{ "status": "pending", "puzzleId": "...", "submissionId": "..." }`을 반환한다. 오늘 문제 응답의 `progress.pending`에서 같은 객체를 다시 얻을 수 있다. 한 세션에서 진행 중인 제출이 있으면 다른 제출 ID는 `409 COOK_PENDING`으로 응답한다.
- `GET /api/cook/{submissionId}?puzzleId=...`는 같은 쿠키에서 진행 중이면 `202`, 채점을 마치면 `200`을 반환한다. 다른 세션과 알 수 없는 제출은 `404 SUBMISSION_NOT_FOUND`로 응답한다.
- 같은 제출 ID와 같은 선택은 기존 진행이나 완료 결과를 복원한다. 같은 ID와 다른 선택은 `409 SUBMISSION_CONFLICT`로 응답한다. 날짜가 바뀌어도 기존 완료 결과를 복원하고 접수된 pending은 원래 문제에서 마무리할 수 있다. 이전 문제의 신규 제출에는 `409 PUZZLE_EXPIRED`와 `reloadToday: true`를 반환한다.
- 시도 횟수와 제출 이력, 종료 상태는 이미지 URL이 준비된 시점에 세션 행 잠금 아래 함께 커밋한다. 픽셀 문제의 완료 채점에는 선택한 세 재료의 `label`을 포함하고 다른 세션에 공개하지 않는다. 요리 생성 중 또는 실패 응답에는 이름이 없다. 재료 문제의 새 제출에는 누적 정답이 모두 있어야 하고 누적 오답은 제외해야 한다. 성공 또는 세 번째 오답 뒤에 전체 레시피를 공개한다. 성공 별점은 첫째·둘째·셋째 시도에 3·2·1이고 세 번 실패하면 0이다.
- 새 제출의 접수 시각은 서버가 `POST /api/cook` 처리에 사용한 시각이다. 정답과 캐시 적중은 `cook_attempts.submitted_at`에 바로 저장한다. 이미지 생성이 필요하면 `pending_cooks.submitted_at`에 먼저 저장한 뒤 완료 시 시도 이력으로 옮긴다. 중복 제출과 상태 조회에서도 최초 접수 시각을 유지한다. 기존 행에는 두 열의 값이 비어 있을 수 있다. 제출 시각은 내부 데이터이며 클라이언트 본문에서 읽거나 API 응답에 실어 보내지 않는다.
- 기존 생성형 문제의 새 이미지 예약은 IP별 UTC 고정 분당 5회, IP별 KST 일일 20회와 전체 KST 일일 상한을 같은 PostgreSQL 트랜잭션에서 적용한다. 카운터에는 IP의 HMAC 또는 공용 키를 저장한다. 포화된 버킷 중 마지막으로 열리는 시점까지의 초를 `429 GENERATION_RATE_LIMITED`의 `Retry-After`로 제공한다. 거절되거나 예약 후 제출 쓰기에 실패하면 세션, 생성 작업, 제출과 카운터를 함께 롤백한다.
- 정답, 캐시 적중, 진행 중 조합 공유, 같은 제출의 재시도는 신규 생성 예약을 사용하지 않는다. 실패하거나 만료된 작업에서 새 생성 세대를 열면 다시 예약한다. 앞서 승인된 작업이 실패해도 해당 생성 예약은 유지된다. 워커의 일일 사전 생성은 자체 공급자 호출 간격과 재시도 정책을 사용한다.
- `GET /api/share-image?puzzleId=<uuid>&role=target|cook`는 해당 쿠키로 종료한 문제의 목표 또는 마지막 시도에 기록된 이미지를 반환한다. 종료 이력, 역할에 맞는 원본 또는 허용된 주소가 없으면 `404`, 잘못된 쿼리는 `400`, 공급자 응답 오류는 `502`다. 로컬 픽스처 경로와 설정한 Leesfield HTTPS 호스트를 허용한다. 외부에는 자격 증명을 전송하지 않으며 재지정 없이 최대 5초와 8 MiB로 PNG, JPEG, WebP를 읽고 미디어 서명을 확인한다. 모든 응답은 `private, no-store`다.

## 오늘의 셰프 랭킹

- `GET /api/leaderboard`는 오늘 KST에 게시된 문제의 `{ date, stats, registeredCount, entries, myEntry }`를 반환한다. 미게시일에는 `404 PUZZLE_UNAVAILABLE`로 응답한다. `stats`는 `{ completed, successRate, distribution: { firstTry, secondTry, thirdTry, failed } }`이다. 분포는 인원수이며 성공률은 0~100 범위에서 소수점 한 자리로 반올림한다. 완료 세션이 없으면 성공률은 `null`이다.
- `entries`에는 최대 20개의 `{ rank, nickname, attempts, stars }`를 싣는다. SQL `RANK()`는 성공까지의 시도 횟수와 정답 제출의 서버 접수 시각 순으로 계산한다. 접수 시각이 없는 기존 이력은 해당 시도의 `created_at`, 해당 시도 행이 없으면 세션의 `updated_at`을 사용한다. 두 기준이 같으면 공동 순위를 부여하고 세션 ID 오름차순으로 표시한다. 등록 시각은 순위 계산에 사용하지 않는다. `myEntry`는 쿠키에 해당하는 등록 행에 `topIndex`를 붙인다. 목록 안에서는 0부터 시작하는 위치, 목록 밖에서는 `null`이다. 쿠키가 없거나 미등록이면 `myEntry`는 `null`이다. 제출·등록 시각, 문제 ID, 세션 ID, 토큰·해시, 답안은 응답에 포함하지 않는다.
- `POST /api/leaderboard`는 JSON `{ puzzleId, nickname }`만 받는다. 닉네임은 앞뒤 공백을 제거하고 정규화한 1~20자로, 문자나 숫자를 포함하며 공백과 `# . _ -`도 허용한다. 첫 성공 등록과 중복 재시도는 같은 응답 형식의 `200`을 반환하며, 처음 저장한 닉네임을 유지한다. 완료와 점수는 PostgreSQL 세션을 읽는다. 등록일이 지난 문제나 미게시 문제는 `409 REGISTRATION_CLOSED`, 미완료·실패·다른 세션은 `403 REGISTRATION_INELIGIBLE`, 쿠키 누락은 `401 SESSION_REQUIRED`, 잘못된 본문은 `400 INVALID_REGISTRATION`이다. 저장이나 조회에 실패하면 `503 LEADERBOARD_UNAVAILABLE`을 반환한다. 오류 형식은 `{ error: { code } }`이며 양쪽 메서드의 모든 응답은 `private, no-store`다.
- `leaderboard_entries`는 기존 `game_sessions`를 참조한다. 접수 시각 마이그레이션은 두 개의 nullable 열을 추가하고 기존 행의 값을 그대로 둔다. 되돌릴 때는 이전 앱 버전으로 전환하며 테이블, 접수 시각 열과 저장한 등록을 유지한다. 브라우저는 마지막으로 등록한 닉네임을 다음 등록의 입력 기본값으로만 쓴다.

- 결과 화면에서는 등록 전에도 랭킹을 열 수 있다. 랭킹 조회와 등록은 8초 대기 뒤 다시 시도할 수 있다. 저장과 순위 읽기 결과를 같은 트랜잭션으로 확인한다. 이미 저장된 등록은 처음 공개된 닉네임과 현재 순위를 반환하며 화면에 등록 이름을 보여 준다. 오늘과 날짜별 순위표의 메달은 응답의 `rank`를 기준으로 표시한다. 공동 1위 다음 행의 순위가 3위이면 동메달을 표시한다.

## 요리 도감과 날짜별 기록

- `/cookbook`은 KST 오늘보다 이른 게시 문제에서 날짜, 정답의 요리 제목, 목표 이미지 URL을 읽어 최신 날짜순으로 표시한다. 알려진 카탈로그 메뉴의 날짜별 카드만 해당 분류에 포함한다. 전체에는 분류 없는 게시 요리도 포함한다. 이전에 저장한 성공 기록의 문제 ID와 날짜가 둘 다 일치하면 해당 카드에 별점을 붙인다.
- `/records`의 달력에는 KST 오늘까지 게시한 문제 날짜만 전달한다. 게시일을 선택하면 `GET /api/puzzles/archive/{date}`를 호출한다. 지난 게시일은 누구나, 오늘은 해당 문제를 완료한 세션이 HTTP 200과 `{ date, title, imageUrl, ingredientLabels, leaderboard: { registeredCount, entries, myEntry } }`를 받는다. 오늘 문제의 완료를 확인할 수 없는 경우 HTTP 200과 `{ date, locked: true, leaderboard: { registeredCount, entries, myEntry } }`만 반환한다. 서버는 게시 여부와 완료 여부, 순위를 같은 반복 가능 읽기 스냅샷에서 확인하고, 정답 공개가 허용된 경우에만 정답 필드를 조회한다. 공개 응답은 재료 풀형과 기존 슬롯형 레시피에서 정답 재료의 한국어 표시 이름을 순서대로 `ingredientLabels` 문자열 배열에 담는다. 픽셀 문제는 같은 순서로 정답 그림 URL을 `ingredientIconUrls`에 추가한다. 순위는 일일 랭킹과 같은 공개 상위 목록과 쿠키 소유 행을 사용한다. 순위가 비어 있으면 등록한 셰프가 없음을 안내한다. 정답 공개가 허용된 경우에는 목표 사진과 사진 아래 요리명 및 정답 재료 태그도 보여 준다.
- 날짜는 `YYYY-MM-DD` 형식의 유효한 달력 날짜다. 오류는 `{ error: { code } }`로 반환한다. 잘못된 날짜는 `400 INVALID_DATE`, 문제 누락·초안·미래 날짜는 `404 PUZZLE_UNAVAILABLE`, 조회 실패는 `503 ARCHIVE_UNAVAILABLE`이다. 모든 응답은 `private, no-store`다. 화면은 조회 실패 시 같은 날짜를 다시 읽을 수 있다. 공개 날짜 목록이 실패해도 브라우저의 개인 기록을 표시하고 목록만 다시 불러올 수 있다. 열린 달력과 도감은 브라우저가 KST 날짜 변경을 감지하면 서버에서 목록을 다시 읽는다.

## 플레이 화면과 브라우저 복원

- 루트 `/`는 오늘 문제와 익명 세션의 진행을 조회해 시작 화면을 표시한다. 시작 CTA와 안내의 `게임 시작하기`는 오늘 미완료 세션을 `/play`로, 오늘 완료 세션을 `/play/result`로 연다. 로고는 `/`로 이동한다. 홈에서 직접 들어오면 제출 복원은 게임 진입 시 시작한다. 공통 레이아웃은 앱 내 이동 중 오늘 조회, 초안과 이미 활성화된 제출 요청을 유지한다.
- `/play`에서 새 제출이나 대기 제출 복원이 완료를 확정하면 `/play/result`를 브라우저 이력에 추가한다. 이미 완료한 채로 게임 주소를 열면 완료 상태의 시도 이력과 `결과 보기`를 표시한다. 결과에서 `게임판으로 돌아가기`를 선택하면 `/play`로 이동해 이력을 볼 수 있다.
- `/play/result` 직접 진입과 새로고침에서는 오늘 문제 조회가 같은 세션의 완료를 확인한 뒤 결과를 표시한다. 오늘 진행이 미완료임을 확인하면 해당 이력 항목을 `/play`로 교체한다. 조회 실패와 미게시 상태에서는 요청한 주소에서 복구와 준비 안내를 각각 표시한다. KST 날짜 변경 시 이전 화면 데이터를 숨기고 새 조회로 상태를 판별한다.
- 새 문제의 픽셀 재료 후보는 카테고리 없는 네 열 그리드에 나타난다. 미공개 이름의 자리에 글자 수만큼 네모를 표시하고 재료 번호는 접근성 이름으로 쓴다. 받은 채점 이력에서 해당 버튼의 한글 이름을 확인한다. 서로 다른 재료 3개를 선택하면 제출할 수 있다. 기존 문제는 각 슬롯을 하나씩 고른다. 이미지 생성 요청 중에는 조리 상태 창이 열리고 완료 또는 오류 시 닫힌다. 새 비종료 결과가 도착하면 맞힌 태그 수, 두 사진, 이번 제출의 재료별 정오답과 남은 횟수를 모달로 보여 준다. 기존 슬롯형은 슬롯별로 표시한다. 닫으면 조리 버튼으로 초점이 돌아오며, 버튼이 비활성 상태라면 선택 가능한 첫 재료로 이동한다. 이미 채점된 시도는 새로고침 후 이력에서 확인한다. 회차 비교는 게임 주소에서 모달로 열리고, 닫으면 해당 회차 버튼으로 초점이 돌아간다. 진행 중인 제출을 복원하고 새 채점 결과를 받으면 모달이 열리며, 로컬 초안 없이도 채점 응답으로 제출 태그를 복원한다. 맞힌 재료는 서버 이력을 기준으로 고정하고 틀린 재료는 비활성화한다. 모달을 닫으면 목표 옆에서 직전 요리를 본다.
- 첫 방문 안내는 홈에서 미완료 문제를 불러온 뒤 열린다. `게임 시작하기`는 로컬 저장소의 `foodle:onboarding:v1`에 `yes`를 기록한다. `다음에 다시 보기`와 닫기는 현재 방문에서만 안내를 닫는다. 저장소를 사용할 수 없어도 현재 화면에서는 게임을 시작할 수 있다. 사용자는 `게임 방법`에서 같은 안내를 다시 열 수 있다. 문제 조회에 실패했다가 복구되면 첫 방문 안내를 이어서 표시한다.
- 브라우저는 KST 날짜와 문제 ID별로 초안을 저장한다. 첫 제출을 보내기 전에 UUID와 선택을 기록한다. 새로고침하면 오늘 문제의 서버 이력과 대기 제출을 먼저 대조한다. 응답을 받지 못한 제출은 같은 UUID로 조회하며, 서버에 기록이 없고 원래 선택이 유효할 때 같은 요청을 다시 보낸다.
- 응답이 유실되거나 처리 상태를 알 수 없으면 실패 모달의 `같은 제출 다시 확인`에서 기존 UUID를 GET으로 조회한다. 서버가 `IMAGE_GENERATION_FAILED`를 반환하면 `다시 시도하기`에서 기존 선택으로 새 UUID를 POST한다. 실패 모달을 닫아도 선택과 시도 이력을 유지한다. 오늘 문제 조회 오류는 다시 불러올 수 있고, 미공개 문제는 준비 상태를 표시한다. KST 날짜가 바뀌면 오늘 문제를 다시 조회하고 이전 결과는 새 화면에 반영하지 않는다.
- 생성 한도에 도달하면 선택과 남은 기회를 유지한다. `Retry-After`가 있으면 대기 시간을 안내하고 해당 화면에서 시간이 지나면 조리 버튼을 다시 활성화한다. 한도 거절에는 상태 조회를 시작하지 않는다.
- 결과의 요리명, 슬롯 이름, 정답 값은 완료 진행의 `recipe`에서 읽는다. 모든 회차의 서버 채점과 정답 ID를 대조해 맞힌 재료에는 체크, 끝까지 맞히지 못한 정답 재료에는 X를 붙인다. 종료한 픽셀 문제의 `recipe.distractors`에는 나머지 후보의 공개 ID와 이름을 담아 이름 왼쪽에 당시의 픽셀 그림을, 오른쪽에 X를 표시한다. 섞인 재료는 서버가 돌려준 재료를 나열하고 픽셀 문제가 있으면 선택판과 같은 그림을 이름 왼쪽에 표시한다. 슬롯형은 슬롯 이름과 정답 값을 짝지어 표시한다. 성공은 목표 사진을, 실패는 마지막 시도의 이미지가 있을 때 그 사진을 쓴다. KST 자정 카운트다운과 날짜 갱신에는 같은 날짜 계산을 쓴다.
- 종료 결과 화면에서 날짜, 성공 여부, 시도 횟수, 별점과 각 시도의 정오답 이모지를 텍스트로 복사할 수 있다. 공유 텍스트에는 요리명이나 재료 태그를 넣지 않는다. 마지막 시도에 이미지가 없는 이력도 텍스트를 복사할 수 있다.
- 오늘의 요리 전체 순위 모달의 하단에는 `결과 공유하기` 버튼을 둔다. 버튼을 누르면 복사 버튼과 공유 텍스트를 펼치거나 접는다. 자동 복사가 거부되면 텍스트를 직접 선택해 복사할 수 있다. 헤더의 `순위 닫기` 버튼이나 Escape로 모달을 닫으면 `전체 순위 보기` 버튼에 초점이 돌아간다.
- 완료 시 `foodle:record:v1:<문제 ID>`에 KST 날짜, 성공 여부, 시도 횟수, 별점, 공개된 레시피 제목과 목표 사진을 저장한다. 이미 유효한 기록은 유지하며 다른 문제는 별도 키를 쓴다. 손상된 항목은 무시하고, 저장할 수 없으면 열린 탭에서 페이지를 이동해도 기록과 초안을 유지한다. 새로고침 후에는 서버에 접수된 오늘 진행과 이력을 복원한다.
- 기존 `foodle:clears`의 성공 날짜는 완료 기록과 합쳐 달력과 연속 성공에만 쓴다. 성공 평균과 시도 분포는 성공한 상세 기록만 집계한다. 같은 날 성공 기록이 없고 실패가 확인되면 현재 연속 성공이 끝난다.
- 성공 응답과 완료한 오늘 문제 응답에는 카탈로그에서 확인된 경우에만 메뉴 ID와 분류를 붙인다. 이전 정답명과 별칭도 대조한다. 자정 전에 제출한 조리가 확정되면 원래 문제 날짜의 기록으로 저장하고, 화면에는 새 날짜의 문제를 유지한다.

## 이미지 생성과 재사용

- 사전 생성 문제는 정답과 오답 모두 `image_cache`의 준비된 조합을 조회한다. 플레이에서 공급자 접수, 폴링과 OpenAI 호출은 발생하지 않는다. 조합 전체 URL과 요청 정보는 서버에 보관한다.
- 기존 생성형 문제의 상태 조회가 같은 문제와 선택 조합의 생성 행에서 lease를 확보해 공급자 작업을 접수하거나 확인한다. 설계도 문제는 공개 재료 ID 세 개를 카탈로그 키로 바꾸고, 정렬된 키에 해당하는 영문 묘사 세 개를 음식 베이스와 촬영 조건 사이에 붙인다. 요청에는 목표 이미지에서 사용한 모델 ID·시드·출력 설정을 그대로 쓴다. 이미 저장된 본문과 공급자 요청 ID는 재개 시 재사용한다. 정답은 목표 URL을 즉시 반환하고, 오답은 캐시 미적중 시에만 생성할 수 있다. 프롬프트가 유효하지 않으면 `502 IMAGE_GENERATION_FAILED`를 반환하며 시도 횟수를 유지한다. 플레이는 OpenAI를 호출하지 않는다. 설계도, 프롬프트와 생성 설정은 오늘 문제, 조리 결과, 아카이브 응답에서 비공개로 유지한다.
- 조합 프롬프트 맵을 저장한 문제는 해당 버전의 공개 재료 ID 조합으로 기존 문장을 읽는다. 맵 이전 문제는 저장된 음식 태그와 공통 요소, 기본 문구를 당시 규칙으로 조립한다. 태그나 기본 문구가 유효하지 않으면 공급자를 호출하기 전에 생성 실패를 반환한다.
- 클라이언트는 pending을 약 2초 간격으로 조회할 수 있다. 서버는 생성에 최대 2분을 허용한다. 공급자의 `Retry-After`와 일시 장애는 다음 확인 시점에 반영한다. 접수 응답이 유실되면 확정된 본문과 해당 생성 세대의 `Idempotency-Key`로 같은 작업을 복원한다.
- 완료 응답의 `result.images`에서 설정된 호스트의 공개 HTTPS URL을 고른다. 경로가 있어야 하며 사용자 정보, 명시적 포트, 쿼리, 프래그먼트가 없는 URL만 허용한다. 성공한 캐시에는 공급자가 반환한 URL과 작업 ID, 사용 횟수를 저장한다.
- 실패, 취소, 기한 초과 또는 사용할 수 있는 URL이 없는 결과는 `502 IMAGE_GENERATION_FAILED`로 처리한다. 시도와 공개 정답 상태는 유지된다. 다시 시도할 때는 새 제출 ID를 쓴다. 같은 조합이 실패한 경우 새 제출들이 다음 생성 세대를 공유한다.
- 캐시는 문제 ID와 `comboKey`로 조회한다. 설계도 문제의 키는 설계도 규칙 버전과 정렬한 카탈로그 키 세 개로 계산한다. 이전 문제는 저장 당시의 조합 맵 또는 음식 태그 캐시 키를 그대로 쓴다.
- 음식 태그 규칙을 도입하는 마이그레이션은 이전 앱 프로세스를 중지한 뒤 적용하고 새 앱을 시작한다. 마이그레이션은 미완료 제출을 실패로 기록하고 진행 중인 생성의 lease와 재전송 본문을 지운다. 이전 처리자의 늦은 응답은 적용되지 않는다. 이전 제출 UUID는 `502 IMAGE_GENERATION_FAILED`를 반환하며 시도 횟수는 유지된다. 새 UUID로 다시 제출할 수 있다. 완료 이력과 기존 캐시 URL, 게시된 목표 이미지는 보존한다.
- 이미지 파일은 Leesfield에 보관된다. 공급자에서 URL을 삭제하면 기존 캐시 URL 역시 사용할 수 없게 된다.

## 일일 문제 출제와 게시

- 신규 출제의 레시피 목록에는 실존 메뉴별 원문 URL, 이름·별칭, 음식 베이스와 정답 후보의 근거를 둔다. 출제 풀은 한 달 중복 제외에 필요한 32개 이상의 메뉴를 유지한다. 정답의 카탈로그 키는 해당 레시피와 조리 상태에 맞아야 한다. 카탈로그 밖이라도 원문에 근거가 있는 재료는 공통 베이스에 들어갈 수 있다. 후보 12개는 순서를 섞고 공개 ID를 붙여 문제에 저장한다. 후보 순서와 ID는 플레이와 블라인드 검수에서 동일하다.
- 메뉴 중복은 출제 대상인 KST 달력 날짜로 판단한다. 두 날짜 중 늦은 쪽에서 한 달을 뺀 날짜부터 같은 메뉴를 함께 사용할 수 없다. 전월에 같은 일자가 없으면 전월 말일까지 포함한다. 예를 들어 2024년 3월 31일의 문제는 2월 29일의 메뉴를 제외한다. 두 날짜의 예약 순서와 관계없이 같은 규칙을 적용한다.
- PostgreSQL에서 후보 조회와 예약을 직렬화한다. 게시 문제, 초안, 진행·실패 작업이 차지한 메뉴를 제외하며 이전 데이터의 제목도 목록의 정식 이름과 별칭에 대조한다. 같은 날짜에 반려한 메뉴는 그 날짜의 다음 자동 출제에서 제외한다. 후보가 소진되면 `menu_unavailable`로 기록한다. 이 경우 OpenAI와 Leesfield를 호출하지 않는다.

- 서버 출제에는 `OPENAI_API_KEY`와 `OPENAI_MODEL`을 사용한다. 기본 모델은 `gpt-6-luna`다. 내부 출제 API에는 별도로 설정한 `FOODLE_AUTHORING_SECRET`이 필요하다. 워커와 CLI는 `DATABASE_URL`과 서버 공급자 설정을 읽는다.
- `POST /api/internal/daily-puzzle`은 `Authorization: Bearer`로 인증한다. 본문을 비우면 KST 기준 다음 날을, `{"date":"YYYY-MM-DD"}`를 보내면 해당 KST 날짜를 처리한다. 비밀이 없으면 `503`, 인증이 틀리면 `401`, 잘못된 날짜와 오늘보다 이른 날짜의 신규 출제는 `400`이다.
- 호출 한 번은 설계도 예약, Leesfield 모델·프로젝트와 배치 준비, 배치 접수·상태 조회·실패 항목 재시도, 초안 저장 중 한 단계를 진행한다. 결과를 기다리는 호출은 `202 pending`이다. `200`과 함께 `draft`, `published`, `occupied`, 또는 실패 종류를 담은 `failed`를 반환하면 호출 반복을 종료할 수 있다. `occupied`는 해당 날짜에 관리 범위 밖의 초안이 있다는 뜻이다.
- 고정 카탈로그 작업의 기한은 2시간이다. 설계도를 요청하는 단계는 최대 70초, 해당 lease는 최대 85초다. 다른 외부 요청의 기본 제한은 25초다. 신규 사전 생성의 설계도 검증 실패는 진단을 저장하고 60초 뒤 교정 또는 다음 메뉴 요청을 진행한다. 명시적인 거절이나 설정 오류는 즉시 실패로 기록한다. 타임아웃, `429`, `5xx` 등 일시적인 OpenAI 오류는 10초 뒤 같은 논리적 시도에서 재개한다. 저장된 설계도나 목표 요청이 일치하지 않으면 `combination_prompts_invalid`로 출제를 멈춘다.
- 워커는 설계도를 220개 조합으로 열거하고 `POST /api/external/generations/batches`에 `{type, model, projectIds, items}`를 보낸다. `type`은 `image`이며 모델 ID와 Foodle 프로젝트 ID는 한 번 지정한다. `items`는 `comboKey` 오름차순으로 정렬하고 각 `dynamicParams`에 프롬프트와 공통 시드·256×256 출력·고급 설정을 기록한다. 요청 전 본문과 결정적 멱등 키를 날짜 행에 저장한다. 접수한 뒤 공급자 배치 ID를 저장하고 `GET /api/external/generations/batches/{batchId}` 한 번으로 상태를 조회한다. 응답의 배치 ID와 중복 없는 220개 조합 키를 확인하고 완료된 항목의 공개 HTTPS URL과 공급자 요청 ID를 저장한다. 출제 시작, 설계도 저장, 배치 접수, 항목별 준비 및 게시 등록 시각을 남긴다.
- 접수 응답이 유실되면 같은 본문과 멱등 키로 복원한다. `429` 및 일시 오류에서 다음 확인 시각을 저장하며 `Retry-After`를 재개에도 적용한다. `failed`이면서 `retryable`인 조합은 세 번째 공급자 시도 전까지만 해당 배치의 `/retry`에 보낸다. 정렬된 조합·실패 시도 번호와 해당 재시도 요청의 멱등 키를 함께 저장하고, 응답이 유실되면 같은 요청을 재전송한다. 접수된 항목의 시도만 기록한다. 명시적으로 거절된 항목은 다음 공개 상태에서 다시 실패·재시도 가능으로 확인된 경우 새 요청으로 보낸다. `reconciliation_required` 조합은 공급자의 상태 확인을 기다린다. 장애 복구나 기한 연장 후에도 같은 배치에서 이어가며 이미 저장한 조합을 재사용한다.
- 신규 출제의 아이콘 12개는 `/foodle-art/ingredients/` 아래 불투명 파일명을 사용하는 고정 WebP다. 정답을 포함한 올바른 조합 220개가 유효한 공개 HTTPS URL을 갖추면 초안과 조리 이미지 참조를 한 트랜잭션에서 저장한다. 수동 게시와 자동 게시는 설계도·후보·정답·아이콘·목표 URL 및 조합 220개의 요청과 저장 이미지가 일치할 때 진행한다. 두 테이블의 상태는 같은 트랜잭션에서 갱신한다. 자동 게시는 `daily_puzzle_authoring.auto_published_at`에, 수동 게시는 검수 근거와 검수 시각에 기록한다. 미래 날짜를 게시해도 해당 KST 날짜 자정부터 게임에 노출된다.
- 배치 본문과 멱등 키를 도입하기 전에 개별 조합 요청으로 준비된 작업은 저장된 개별 요청으로 재개한다. 신규 배치 작업은 접수부터 완료까지 배치 경로를 사용한다. 기존 레시피·버전·공급자 요청을 보존한다. 조합 맵형 작업은 유효한 묶음과 이미 저장한 항목을 재사용하고 남은 문장만 생성한다. 구형 픽셀 작업은 30분 기한을 사용하고, 저장한 모델 키와 등록 재료 키로 진행 중인 요청·이전 이미지 URL을 복원한다. 기존의 한글 재료 키 자산은 카탈로그 이름과 별칭으로 찾아 이어 쓴다.

### 날짜별 설계도 예약

- 서버 함수 `reserveDailyPuzzleBlueprint(database, { date, previewCategory }, now, openai)`는 날짜별 설계도 예약을 진행한다. 생략한 날짜는 KST 기준 다음 날이다. 격리 미리보기의 선택 인자 `previewCategory`는 `korean`, `chinese`, `western`, `japanese`, `dessert` 중 하나다. 생략하면 전체 출제 목록에서 적격 메뉴를 찾는다. 사전 생성 작업은 저장된 시드로 적격 메뉴 하나를 고르고, 이미 고른 메뉴가 적격하면 같은 메뉴를 유지한다. 분류는 메뉴 선택에 적용하며 출력 스키마와 검증 규칙은 동일하다. 사용자 정의 OpenAI 어댑터를 전달할 때는 최초 출제와 같은 메뉴의 교정 메서드를 함께 제공한다.
- OpenAI Responses 요청 `daily_food_puzzle_blueprint`는 선택한 메뉴의 ID, 한글 메뉴명, 레시피 원문 URL과 음식 근거를 전달한다. 최초 검증에 실패하면 같은 메뉴와 `correction`의 검증 단계, 규칙 코드, 확인 가능한 필드 경로를 보내 전체 설계도의 교정을 요청한다. 카탈로그 120종의 ID, 공식 영문 키, 한글 대표명과 영문명을 항상 함께 보낸다. 반환 설계도의 `puzzleDate`, `sourceId`, `dishNameKo`는 요청 값과 맞아야 한다. `basePromptEn`과 `scenePromptEn`을 분리하고, `baseIngredientKeys`에는 베이스에서 사용한 공식 키를 적는다. 고유한 `correctKeys` 3개는 해당 출처에 근거하며 고유한 후보 12개의 부분집합이어야 한다. 후보의 `dishPromptEn`은 해당 재료의 조리 상태와 배치를 묘사한다. 서버는 공식 키 열거형, 재료 대표명과 별칭, 베이스·후보 충돌 및 촬영 조건의 분리를 확인한다.
- PostgreSQL은 공급자 응답을 기다리는 동안 날짜별 lease를 유지한다. 응답 검증 후 메뉴 잠금 안에서 한 달 구간의 게시·초안·예약과 별칭을 다시 확인하고, 설계도·선택한 출처·12개 고정 아이콘을 연결한 재료 풀을 함께 저장한다. 먼저 완료한 유효 예약의 `reserved` 결과는 같은 날짜의 이후 호출에서 재사용한다. 교정도 검증에 실패하면 해당 날짜의 자동 요청에서 그 메뉴를 제외한다. 다른 날짜에서 선택 메뉴를 먼저 예약하면 적격한 다른 메뉴를 고른다. 남은 메뉴가 없으면 `menu_unavailable`을, 기한이 지나면 `deadline`을 남기며 두 경우 모두 마지막 설계도 진단을 보존한다.
- 작업과 문제 테이블은 설계도용 `blueprint_version`, `blueprint` 열을 사용한다. 설계도 예약에는 `daily-blueprint-v1`을 기록한다. 예약 함수는 설계도까지만 저장하며, 이후 내부 API·CLI·워커의 일반 출제 단계가 동일한 예약을 사용해 조합 220개를 준비한다.
- `daily_puzzle_authoring.blueprint_recovery`는 nullable JSONB다. 복구 이력이 없는 작업은 NULL에서 시작한다. 진행 중인 메뉴와 단계(`current`), 논리적 시도 번호(`attempt`), 제외 메뉴(`excludedMenuIds`), 마지막 검증 실패(`lastFailure`)를 저장한다. 만료되거나 교체된 lease의 응답은 상태와 로그에 반영되지 않는다. 공급자 응답을 확정하기 전에 작업이 중단되면 같은 논리적 시도의 요청이 공급자에 다시 전달될 수 있다. 기한 실패를 `retry`로 열면 이미 제외한 메뉴를 다시 평가할 수 있으며, 아직 유효한 교정 단계와 마지막 진단은 보존한다. 이전 코드로 되돌리면 해당 코드는 이 열을 무시하고 기존 방식으로 메뉴를 요청한다.
- 서버는 검증 실패를 날짜 행에 반영한 뒤 표준 오류 스트림에 `authoring_blueprint_validation_failed` JSON 로그를 출력한다. 저장 직후 프로세스가 종료되면 로그가 빠질 수 있으며, 날짜 행의 `lastFailure`에서 가장 최근 실패를 확인할 수 있다. 필드는 `timestamp`, KST 문제 `date`, 등록 메뉴 `menuId`, 논리적 `attempt`, `stage`(`decode`, `schema`, `content`), 규칙 `code`와 확인 가능한 `fieldPath`다. 로그와 `lastFailure`에는 공급자 원문, 프롬프트, 인증 정보, 정답 조합을 저장하지 않는다.

### 독립 출제 워커

운영 배포에서는 Compose의 일회성 마이그레이션이 종료 코드 0을 반환한 뒤 웹과 워커 한 개가 시작한다. 기존 행은 기존 이미지 모드와 저장된 이미지 URL·캐시·진행 중 요청·시도 이력을 유지한다. 새 규칙의 예약이나 게시가 생긴 DB에서는 해당 규칙을 이해하는 웹과 워커 버전을 유지한다. 출제를 멈춰야 할 때는 워커를 중지한다.

로컬에서는 PostgreSQL과 마이그레이션을 준비하고 `.env.local`에 서버 공급자 설정을 넣은 뒤 `pnpm puzzle:worker`를 실행한다. Compose에서는 DB 서비스만 기본으로 실행된다. 워커를 함께 쓰려면 다음 순서로 실행한다.

```sh
docker compose up -d --wait db
pnpm db:migrate
docker compose --env-file .env.local --profile authoring up -d --build authoring-worker
docker compose --profile authoring logs -f authoring-worker
docker compose --profile authoring stop authoring-worker
```

Compose 워커는 기본으로 같은 프로젝트의 `db:5432`에 연결한다. 별도 DB를 쓰면 `FOODLE_WORKER_DATABASE_URL`을 지정하고 그 DB에 먼저 마이그레이션을 적용한다. 공급자 설정은 실행 환경이나 `--env-file`로 전달한다. 한 번 시작한 Compose 워커는 `restart: unless-stopped` 정책에 따라 Docker 데몬이 다시 시작될 때 재시작하며, 운영자가 중지한 경우에는 중지 상태를 유지한다.

워커의 PostgreSQL 풀은 연결 수립과 풀에서 연결을 받기까지 각각 최대 5초를 기다린다. 워커의 기본 제한은 서버에서 SQL 문당 4초, 클라이언트에서 쿼리 응답당 5초다. 워커가 SIGTERM 또는 SIGINT를 받으면 새 작업을 시작하지 않고 진행 중인 작업과 DB 풀 정리를 기다린다. 90초 안에 정리를 마치지 못하면 `authoring_worker_shutdown_timeout`을 기록하고 종료 코드 1로 끝낸다. Compose의 정리 유예 시간은 95초다. 워커의 제한은 OpenAI 요청 최대 70초와 DB 마무리 시간을 포함한다.

시작 즉시 날짜를 확인하고 최대 5초 간격으로 다시 확인한다. 사전 생성 중에는 저장된 다음 접수·조회 시점에 맞춰 더 일찍 확인할 수 있다. KST 10시 이후에는 다음 날의 작업을 시작하거나 재개한다. KST 자정이 지나면 그날 이미 시작한 작업이나 준비된 초안도 같은 날짜로 이어서 처리한다. 해당 날짜에 게시된 문제나 미관리 초안이 있으면 보존한다. 자정까지 게시 문제를 준비하지 못하면 기존 준비 중 응답을 사용하며, 늦게 등록하면 이후 오늘 문제 조회에서 바로 읽힌다.

KST 22시 이후 첫 점검은 다음 날의 등록 상태를 JSON 로그 `authoring_readiness`에 남긴다. 필드는 `timestamp`, 대상 KST `date`, `status`, `ready`이며 준비 전에는 `reason`을 포함한다. 예를 들어 기한 만료는 `status=failed`, `ready=false`, `reason=deadline`이다. 점검 자체가 실패하면 `authoring_readiness_check_failed`를 남기고 다음 주기에 다시 확인한다. 완료한 점검은 같은 프로세스에서 날짜별 한 번 기록하며 재시작하면 다시 기록될 수 있다. 이후 진행 결과는 일정을 계속 따르므로 점검 로그는 확인 시점의 상태를 나타낸다. 실패 사유는 `authoring_failed` 로그에서 확인한다. 설정·요청 오류 또는 기한 문제를 해결한 뒤 같은 날짜에 `pnpm puzzle:daily retry YYYY-MM-DD`로 이어갈 수 있다. 한 조합의 확정 실패가 세 생성 세대에 걸쳐 반복되면 해당 출제는 실패 상태로 유지된다. 상태 진행 중 예외는 `authoring_progress_error`에 단계와 오류 코드로 기록한다.

### 수동 출제와 검수

사람 검수로 출제할 날짜가 있다면 먼저 워커를 중지한다. Compose에서 `docker compose --profile authoring stop authoring-worker`를 실행하거나 pnpm 워커에 SIGTERM을 보내 종료 로그를 확인한다. 처리 중인 내부 작성 API도 끝난 뒤 `advance`와 검수를 진행한다. 수동 게시 등록을 마친 다음 워커를 다시 시작한다. 워커가 이미 자동 게시한 문제에 수동 게시를 호출하면 기존 결과가 반환되고 검수 기록은 새로 붙지 않는다.

봉인 재료가 없는 예전 초안에는 자동 게시가 적용되지 않는다. 운영자는 워커를 중지한 상태에서 구형 수동 게시 조건을 충족하는 초안을 수동으로 게시하거나, 반려한 뒤 신규 출제를 진행할 수 있다. 워커 로그의 `authoring_progress_error`에서 `operation=publish`, `reason=draft_unavailable`을 확인한다.

```sh
pnpm puzzle:daily advance YYYY-MM-DD
pnpm puzzle:daily retry YYYY-MM-DD
pnpm puzzle:daily hints YYYY-MM-DD
pnpm puzzle:daily answer YYYY-MM-DD
pnpm puzzle:daily reject YYYY-MM-DD --reason "시각적으로 구분하기 어려운 후보"
pnpm puzzle:daily publish YYYY-MM-DD --blind --reviewer "검수자 이름" --attempts 2 --evidence "검수 기록 참조"
```

날짜를 생략한 `advance`는 KST 내일을 처리한다. `pending`이면 같은 날짜로 반복한다. `retry`는 실패 작업을 다시 진행할 수 있게 하고, 실행 중인 워커가 다루는 날짜라면 다음 주기에 재개하며, 수동으로는 다음 `advance`가 단계를 실행한다.

수동 `publish` 명령에는 블라인드 검수 근거를 요구한다. 독립 검수자에게 `hints`의 목표 이미지와 아이콘 후보를 전달한다. 기존 텍스트 문제는 한글 후보를 전달한다. 운영자는 별도로 `answer`에서 정답, 영문 태그, 새 출제 작업의 레시피 출처를 확인한다. 픽셀 문제의 운영자 전용 `answerIngredients`는 정답 후보의 공개 ID와 한국어 이름을 담으며, 운영자는 검수자가 제출한 ID와 대조해 재료별 정오답을 안내한다. 기존 슬롯형의 검수에서는 슬롯별로 안내한다. 출처는 블라인드 검수 자료와 공개 플레이 응답에 포함하지 않는다. 검수자가 3회 이내에 정답을 맞히면 운영자가 `--blind`, 검수자 이름, 성공까지 걸린 시도 횟수, 검수 근거를 기록해 게시한다.

검수 기준을 충족하지 못한 미게시 초안은 `reject`로 반려한다. 레시피, 설계도, 확인한 출처, 이미지 URL, 정확한 목표 요청 본문과 식별자, 반려 사유를 보존하면서 해당 날짜의 예약을 해제한다. 다음 `advance`는 같은 날짜에 반려 이력이 없는 메뉴로 새 세대를 준비한다. 해당 날짜 작업의 프롬프트 버전과 재료 정책은 반려 후에도 유지한다. 반려는 미게시 초안에만 적용한다.

## 검증 명령

- `pnpm test`는 워커의 KST 일정·재시작·종료와 공개 조회 경계, 형식·채점, 정답을 제외한 공유 문자열, 브라우저 초안·제출 복원, OpenAI 출제 응답 형식, Leesfield 모델·이미지 URL 계약을 검사한다.
- `pnpm test:integration`은 일회용 PostgreSQL DB와 루프백의 모의 OpenAI·Leesfield 공급자를 사용한다. 설계도 진단·교정·메뉴 전환과 lease 인계, 조합 220개의 사전 생성 설정과 프로젝트 귀속, 단일 배치 접수 및 상태 조회, 유실 응답과 `Retry-After` 복구, 조합별 재시도, 재개 후 게시 검증, 플레이의 저장 사진 조회, 기존 버전 호환 및 KST 공개를 확인한다. 공유 원본의 세션 권한과 크기 제한, 생성 한도의 동시 예약과 롤백, 도감과 날짜별 순위의 KST 공개 경계와 오늘의 완료 권한도 검사한다. PostgreSQL 관리자 연결은 `FOODLE_INTEGRATION_ADMIN_URL`로 바꿀 수 있다. 기존 Foodle 문제와 플레이 기록은 테스트 대상에서 제외된다. 통합이 시작한 앱과 공급자 프로세스, 테스트 DB는 종료 시 정리한다.
- `pnpm build`는 프로덕션 번들과 TypeScript를 검사한다.
- 2026-12-01 격리 출제 실행에서는 저장된 우동 설계도로 실제 Leesfield 배치 한 건을 접수하고 등록까지 65분 53초를 기록했다. 접수에 2.36초, 접수 후 220장 확인까지 65분 47초가 걸렸다. 실행기 기록은 접수 1회, 상태 조회 688회, 항목 재시도 0회였다. 고유 조합 키·URL·요청 ID 각각 220개와 Foodle 프로젝트의 256×256 자산 220개를 확인했다. 같은 문제에서 조리 API 30회는 외부 호출 0회를 기록했다.
- 운영 점검에서는 배포 DB의 마이그레이션, 프록시의 IP 헤더 덮어쓰기와 일일 상한, 단일 워커의 22시 점검 로그와 다음 날짜 공개, Leesfield 자산 URL과 저장 URL 일치를 확인한다. 초기 7일은 PRD의 블라인드 품질 점검 결과도 확인한다. 이 점검은 자동 게시의 전제 조건에 포함하지 않는다.
