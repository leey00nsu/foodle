# Implementation Plan: portfolio-readme

## 개요

- **기능 ID**: 261208083344GQCR9N
- **대상 레포**: foodle
- **작성일**: 2026-12-08
- **상태**: Approved
- **Plan 검수**: Done
- **Plan 검수 Evidence**: artifacts/plan-review.json
- **Plan 검수 Decision**: 결정: changes_requested · 게임 문구 및 격리 실행의 판정 보강
- **Plan 검수 Round**: 1
- **Plan 검수 Spec Hash**: c58a0af450896d1d782b33b595053adf712bae10c22b29f4e6d1770a4815483d
- **Plan 검수 Plan Hash**: 949372f72482113cfddb5cc64295ddbeb4433c5edbc16107a89e64778e16992a

## 기술 스택

| 구분 | 선택 | 이유 |
| --- | --- | --- |
| 저장소 README | GitHub Markdown과 정렬·로고용 HTML | 개인 블로그와 lee-spec-kit에서 사용한 패턴과 같은 방식으로 표시한다. |
| 이미지와 배지 | 추적된 Foodle WebP 로고, Shields.io 배지 | 기존 브랜드 자산과 공개 데모를 사용한다. |
| 로컬 시작 안내 | pnpm과 Docker Compose | 앱의 현재 설치·DB 마이그레이션·시드 명령을 그대로 기록한다. |

## 아키텍처

한국어·영어 README를 루트에 두고 상대 링크로 연결한다. 게임의 규칙과 스택을 요약하고 환경변수의 역할, 로컬 실행, 검증과 운영의 상세 사항은 기존 문서로 연결한다. 빠른 시작은 구형 슬롯 시드의 화면을 여는 절차이며 실제 신규 데일리 문제와의 차이를 밝힌다.

## 파일 구조

- `README.md` · 한국어 프로젝트 소개와 시작 안내
- `README.en.md` · 같은 구조의 영어 버전
- 참조 · `public/foodle-art/logo.webp`, `.env.example`, `package.json`, `compose.yaml`, 기존 PRD·운영·설계 문서

## Technical Decisions

- **ADR Status**: None
- **ADR Rationale**: Markdown README 두 개에 현재 동작과 정본 링크를 제공하는 변경이다. 시스템 경계, 의존성, 데이터, 인증과 배포 구성을 변경하지 않는다.

## Curated Documentation Impact

- **Schema**: 2
- **Assessment**: Complete
- **Product requirements**: NONE
- **System architecture**: NONE
- **Onboarding entrypoint**: ADD
- **Operational/runtime contract**: NONE
- **Reason**: 루트에 한·영 저장소 소개와 시작 진입점을 추가한다. 기존 계약이 설명하는 현재 단계와 명령을 그대로 연결한다.
- **Targets**: project:README.md, project:README.en.md

## Additional Curated Impacts

- **Assessment**: Complete
- **Decision**: NONE

## Verification Contract

### 변경 분류

- **유형**: COPY
- **위험도**: LOW

### 관찰 가능한 계약

- **지원해야 하는 동작**: 두 README의 공통 구성, 언어 전환, 운영 게임 링크, 로컬 샘플 설치, 기존 문서로 이동.
- **전제조건**: 저장소 권한, Node.js와 pnpm, Docker Compose.
- **성공 후 보장**: 두 언어에서 같은 로컬 명령으로 샘플을 확인하고 공개 게임의 현재 규칙과 정본 문서를 찾을 수 있다.
- **중요한 실패 후 보장**: 미확인 라이선스나 공급자 키를 넣지 않는다. 격리 DB·서버는 테스트 종료 후 정리한다.
- **의도적으로 지원하지 않는 사례**: 운영 환경 재설정, 실제 공급자 배치 생성과 비용 측정, 시드 데이터 확장.

### 테스트 결정

| 계약 / 요구사항 | 결정 | 테스트 수준 | 보호할 현실적인 회귀 | 독립적인 Oracle |
| --- | --- | --- | --- | --- |
| FR-1 · 상단과 언어 전환 | NONE | 비테스트 · 문서 검사 | 빠진 로고, 한·영 순서 불일치, 링크 오류 | 블로그와 lee-spec-kit README, 저장소의 실제 파일 경로, 공개 홈의 최종 URL과 문서 언어 |
| FR-2 · 로컬 실행 | NONE | 비테스트 · 격리 스모크 | 안내대로 실행하면 샘플이 준비되지 않음 | 빈 PostgreSQL에서 오늘 KST 날짜와 `available` 상태, 시드 슬롯, 두 언어 홈의 문서 언어와 시작 화면 문구 |
| FR-2 · 운영 설명 | NONE | 비테스트 · 소스 대조 | 환경변수, 기능 또는 기술과 구현 불일치 | 예제 환경변수, package.json, 현재 운영 계약과 소스. KST 자정 공개, 제출 시 선택한 이름과 채점 공개, 종료 시 레시피 공개를 각각 확인 |

### 의도적으로 제외하는 테스트

- 제품 동작 테스트 추가, 운영 설정 변경, 외부 AI 및 이미지 생성 호출.

### 검증 실행

- **구현 중**: 한·영 문서의 상대 경로, Markdown 앵커, 섹션과 명령 블록의 대응을 확인한다.
- **태스크 완료 전**: 한·영 운영 주소의 최종 경로와 문서 언어를 확인한다. 빈 PostgreSQL은 격리 Compose 프로젝트의 비어 있는 로컬 포트에 연다. 마이그레이션, 시드, 개발 서버에 해당 `DATABASE_URL`을 명시하고 실행 후 격리 리소스를 정리한다.
- **Feature 완료 전**: 구성된 `pnpm test`, `pnpm build`와 lee-spec-kit 검사를 실행한다.
- **수동/UI 검증**: 보고서 스케치와 README 공용 헤더·레이아웃을 비교한다.
- **전체 테스트 필요 여부**: Yes · 저장소의 기존 Feature 검사를 그대로 실행한다. 문서 범위의 확인은 링크와 명령 스모크에 집중한다.

## 관련 문서

- [기능 명세](spec.md)
- [결정과 근거](decisions.md)
