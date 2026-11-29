# Decisions Log

기존 기록과 아래 ADR은 이 Feature의 통합 시점을 설명한다. 번호가 부여된 ADR은 세션 결정과 통합 커밋을 대조해 소급 작성했다. 당시 검수 결과는 원래 검수 파일과 Git 이력에 남아 있다.

## Spec 결정 확인

### SC-01: 이미지 원본의 저장 위치

- **Status**: RESOLVED
- **Question**: Foodle에서 생성 결과를 업로드할지, Leesfield 보관 URL을 재사용할지
- **Options**: Foodle 저장소에 이미지 복제 또는 Leesfield에 저장된 이미지 URL 사용
- **Recommendation**: Foodle은 검증한 결과 URL과 생성 요청 ID를 PostgreSQL에 저장한다.
- **Answer**: 사용자는 Leesfield가 자체 저장소에 저장하므로 반환 경로만 저장하면 되지 않겠냐고 요청했다.
- **Decision**: 결과 URL을 그대로 게임과 캐시에 사용한다. 서명 파라미터나 별도 접근 키가 필요한 결과는 게시·캐시 가능한 이미지로 처리하지 않는다.
- **Spec Refs**: AC-03, AC-04, AC-05

## 운영 계약 사전 확인

2026-11-28에 기본 Viggle 모델로 음식 사진 1장을 생성했다. 접수 상태는 `pending`이었고 약 17초 뒤 `completed`가 됐다. `result.images[0].url`은 쿼리 문자열이 없는 `assets.leey00nsu.com` HTTPS 주소였다. API 키 없는 Range GET은 HTTP 206과 `image/png`를 반환했고 localhost 웹 Origin에 대한 CORS 헤더가 있었다. 이 관찰은 보존 기간을 증명하지 않는다.

- [Leesfield 공개 API](https://leesfield.leey00nsu.com/api-docs)
- [현재와 제안 흐름](artifacts/change-report.html)

## Performance Evidence

2026-11-28 KST. 변경 전에는 이미지 캐시 적중 경로가 없어 비교 기준선을 측정하지 못했다. 변경 후에는 로컬 Next.js와 Docker Compose PostgreSQL에서 캐시를 예열하고 신규 익명 세션 30개의 POST 응답 시간만 모았다. 루프백 테스트 공급자를 둔 통합 검사에서 p95는 16.44ms였고 측정 구간의 공급자 호출은 0건이었다. 가짜 공급자 POST 직전부터 첫 완료 관측까지의 단일 표본은 2,228.07ms이며 실제 Leesfield 시간과 비교할 수 없다.

실제 공급자와 연결한 로컬 프로덕션 앱에서는 두 익명 세션의 동시 미적중 제출부터 이미지 결과까지 12,303ms가 걸렸다. PostgreSQL에 보존된 공급자 작업 ID는 1개였고, 두 결과 URL이 일치했다. URL의 익명 Range GET은 206이었다. 같은 조합을 신규 세션 30곳에서 다시 제출한 캐시 적중 p95는 23.9ms였다. 실제 공급자 연결은 단일 생성 표본이라 전체 지연 분포를 판정할 수 없다.

- [통합 검사](../../../tests/integration/game-api.test.ts)
- [실제 공급자와 로컬 앱 측정 출력](artifacts/performance/live-api-smoke.json)

실측 코드는 프로젝트 루트에서 생산 빌드 후 `node --env-file=.env.local docs/features/VL6RPEMQLA9F-leesfield-image-cache/artifacts/performance/live-api-smoke.mjs`로 실행한다. 원래 30개 개별 표본과 최초 202 응답 지연은 보존하지 못했다. 실제 공급자의 앱 내부 POST부터 첫 완료까지 걸린 시간도 별도 관측하지 않았다. 재실행 스크립트에는 캐시 적중 개별 표본과 두 세션의 접수 완료까지 시간을 출력하도록 추가했다.

## 구현 검수 반영

기존 플레이어가 상태를 조회하지 않아 생성이 만료된 경우, 다음 플레이어는 새 생성 세대를 사용한다. 이전 세대의 실패와 미차감이 유지되는 통합 사례를 추가했다. 승인된 검수 한도가 1회라 이 수정과 측정 증거 보강을 적용한 코드의 독립 재검수는 실행하지 않는다.

## D001: Leesfield URL을 저장 원본으로 사용 (2026-11-28)

- **Context**: 공급자가 이미지를 보관하고 URL을 반환한다는 점을 사용자가 확인했다.
- **Decision**: 별도 업로드 없이 URL과 공급자 요청 ID를 저장하고 동일 문제·조합의 생성 소유권을 공유한다.
- **Rationale**: 중복 저장과 비용을 줄이며 응답 유실이 나도 같은 제출을 이어갈 수 있다.
- **Trace**: 통합 커밋 `0f53f0e8d953`의 [Spec](spec.md) 이미지 재사용·생성 복구 인수 조건.
- **Evidence**: [태스크 완료 및 테스트 기록](tasks.md), [통합 변경 보고서](artifacts/change-report.html), [공급자 실측](artifacts/performance/live-api-smoke.json).
