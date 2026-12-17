# 구글 시트 동기화를 Turso로 바꾸는 계획 (초안)

> 2026-12-17 작성. 같은 날 Turso로 진행하기로 정하고 3장을 구현했습니다. 4장(옮기기)은 아직입니다.

## 1. 왜

- 지금은 `web/gsheet.js`가 Apps Script 웹 앱(`SHEETS_URL`)으로 시트를 읽고 씁니다. 스크립트 버전(`SCRIPT_VERSION`)이 바뀔 때마다 두 PC에서 재배포가 필요하고, 응답이 느려 폴더를 고를 때 최대 15초(`PULL_LIMIT`)를 기다립니다.
- 자료는 작아서(작업 이력 약 530줄, 작품 목록 약 160줄, 배우 정보 약 1,050줄, 합쳐 1MB 미만) 무료 DB로 충분합니다.
- 사용량 추정: 하루 동기화 50번 × 배우 정보 약 1,700줄 읽기 = 하루 약 8.5만 줄, 한 달 약 250만 줄. 쓰기는 한 번에 몇 줄. Turso 무료 한도 안에 넉넉히 들어갑니다(2026-12-17 turso.tech/pricing 확인: 월 읽기 5억 줄, 월 쓰기 1,000만 줄, 저장 5GB, DB 100개). 한도를 넘으면 요금 없이 막힙니다(`BLOCKED`).
- **트랜잭션은 5초 안에 끝나야 하고, 연결은 10초 동안 요청이 없으면 닫힙니다**(docs.turso.tech/sdk/http/reference). 맥에서 도쿄 DB까지 요청 한 번은 연결을 다시 쓰면 약 0.3초, 새로 맺으면 약 1.3초입니다.
- 무료 요금제는 오래 쓰지 않으면 그룹이 보관(archive)되어 `turso group unarchive tokyo`로 풀어야 합니다. Gemini는 10일이라고 했지만 원문에서 기간은 확인하지 못했습니다.

## 2. 바꾸지 않는 것

- **로컬 CSV가 작업 사본이라는 구조는 그대로 둡니다.** folder-renamer(Python)가 `actress_sizes.csv`를 직접 읽고 쓰므로, DB를 직접 읽게 바꾸면 folder-renamer도 고쳐야 합니다. 이번에는 "CSV ↔ 원격" 운반만 바꿉니다.
- `mergeTable`(양방향 합치기 규칙, `docs/sheets-two-way-plan.md` 2장)과 `rowIds`는 그대로 씁니다. 원격이 시트에서 DB로 바뀌어도 입력은 같은 2차원 배열입니다.
- `createSheetSync`가 돌려주는 `{ start, sync, report }`와 `/api/sheets`, `/api/sheets-sync`의 응답 모양은 유지합니다. `web/server.js`는 어느 쪽을 만들지만 고릅니다.
- 기준 사본(`.sheets-base/`)과 보낸 기록(`.sheets-sent.json`)의 쓰임도 같습니다.

## 3. 설계 (구현함, 2026-12-17)

### 3.1 연결 방식: 추가 패키지 없이 `fetch`

Turso HTTP API(`POST <주소>/v2/pipeline`, `Authorization: Bearer <토큰>`)로 SQL을 보냅니다. `libsql://` 주소는 `https://`로 바꿔 씁니다. `@libsql/client`는 쓰지 않습니다.

### 3.2 표 구조: 시트 하나 = 표 하나

사용자가 시트를 직접 고치기도 하므로, Turso 웹 화면에서 표처럼 고칠 수 있게 **시트의 머리글을 실제 열(TEXT)로** 둡니다. 표 이름은 시트 이름(`작업 이력`, `작품 목록`, `배우 정보`)이고, `_r`(INTEGER PRIMARY KEY)이 줄 순서입니다. 새 열은 `ALTER TABLE … ADD COLUMN`으로 뒤에 붙입니다. 웹 화면에서 넣은 숫자나 NULL도 글자('' 포함)로 읽습니다.

### 3.3 `web/turso.js`: Apps Script와 같은 요청을 받아 같은 모양으로 답함

`web/sheets.gs`의 `doGet`, `doPost`를 JS로 옮긴 것이라 `web/gsheet.js`는 보내는 곳만 바꿨습니다(`request`). `mergeTable`, 묶음 해시, 기준 사본, 일정은 그대로입니다.

- 읽기(`doGet`): `SELECT * … ORDER BY _r`. 표가 없으면 만들고 빈 목록.
- 쓰기(`doPost`): `BEGIN IMMEDIATE` → 표 읽기 → `plan`이 `sheets.gs`와 같은 규칙으로 바꿀 칸, 새 줄, 지울 줄 계산 → 쓰기 → **오류가 없을 때만** `COMMIT`을 따로 보냄. 한 요청 안에서는 앞 문장이 실패해도 뒤 문장을 실행하므로 COMMIT을 같은 요청에 넣으면 일부만 저장될 수 있습니다. 실패하면 `ROLLBACK`.
- 두 PC가 동시에 써도 `BEGIN IMMEDIATE`로 차례대로 처리됩니다(로컬 `turso dev`로 확인).
- `TURSO_URL`은 `*.turso.io`(https/libsql)와 시험용 `http://127.0.0.1:<포트>`만 받습니다. 토큰은 `.sheets-sent.json`에 남기지 않습니다.

### 3.4 바뀐 파일

| 파일 | 내용 |
|---|---|
| `web/turso.js` (새 파일) | `tursoTarget`, `tursoRequest`, `plan`, `tursoImport`(처음 옮기기) |
| `web/gsheet.js` | `TURSO_URL`이 있으면 Turso로 보냄. `report()`에 `remote`('구글 시트' 또는 'Turso') |
| `web/server.js` | 폴더를 고를 때 문구와 동기화 상태에 `remote` |
| `web/sheets.js`, `web/index.html` | 창 제목, 열기 링크를 `remote`로. Turso면 Apps Script 설정 안내를 숨김 |
| `scripts/sheets-to-turso.mjs` (새 파일) | 시트 세 장을 줄 순서 그대로 빈 Turso 표에 넣고 다시 읽어 비교(줄 수만 출력). 이미 줄이 있는 표는 건너뜀 |
| `test/turso.test.js` (새 파일) | 가짜 Turso(node:sqlite)로 규칙, 트랜잭션, 옮기기, `createSheetSync` 양방향 시험 |
| `README_kr.md` | `TURSO_URL`, `TURSO_TOKEN` 설명 |

### 3.4.1 마스터 표와 변경 이력 (2026-12-17 추가, Turso만)

동기화 표에 걸린 SQLite 트리거가 채운다(`scripts/turso-master.sql`, 설치·재설치는 `node scripts/turso-master.mjs [.env]`, 여러 번 실행해도 같음). AvDict 코드는 이 표를 모른다.

| 표 | 키 | 채우는 곳 |
|---|---|---|
| `배우정보` | `ja` | `배우 정보`의 대표 줄(`used='true'`, 없으면 맨 앞 줄) |
| `작품정보` | `품번` | `작품 목록`(같은 품번이 여러 줄이면 마지막으로 쓴 줄) |
| `배우정보_변경이력`, `작품정보_변경이력` | 자동 번호 | 마스터가 바뀔 때 |

- 빈 값 → 값: 마스터만 고친다. 값 → 빈 값: 무시한다(기존 값 유지).
- 값 → 다른 값: 마스터를 고치고, 감시하는 열이면 이력에 한 줄(열, 이전 값, 새 값, 한국 시각). 감시하는 열은 배우 `ko`, `sizes`, 작품 `한국어 제목`, `일본어 제목`, `배우`.
- 설치할 때 지금 자료로 채우며 이때는 이력을 남기지 않는다.
- 마스터에 이미 있는 배우는 `used=true` 줄이 있을 때만 갱신한다. 동기화가 칸을 하나씩 고치므로 `used`를 옮기는 중간에 대표가 없는 순간이 생기기 때문이다. 맨 앞 줄로 대신 고르는 것은 마스터에 아직 없는 배우뿐이다. `ja`가 바뀌면 예전 이름과 새 이름을 다시 계산한다.
- 보류(2026-12-17 Codex 검토): 같은 `ja`의 중간 줄이 사라지면 줄 번호(ja+n번째)가 밀리는 문제(원래 있던 줄 맞추기 한계), 동기화 표가 없을 때 설치하면 트리거가 빠지는 문제.
- 트리거의 `is_autocommit` 조건 때문에 요청은 `/v3/pipeline`(Hrana 3)으로 보낸다. 로컬 `turso dev`(v1.0.34)는 `/v2`에서 이 조건을 거부한다.

### 3.5 확인한 것

- `npm test` 전체 통과.
- 로컬 `turso dev`(실제 서버 프로그램)로 읽기·쓰기, 새 열, 묶음 줄 지우기, 실패 시 되돌리기, 동시 쓰기, 옮기기 스크립트, 시험 자료로 띄운 AvDict 서버의 `/api/sheets-sync`(Turso에서 고친 값이 CSV로 들어옴)까지 확인.
- 실제 Turso 클라우드 DB로는 아직 시험하지 않았습니다(4장 2번).

## 4. 옮기는 순서

두 PC가 같은 원격을 써야 하므로 **한 PC씩 바꾸면 그 사이 두 PC의 자료가 갈라집니다.** 그래서 아래 순서를 지킵니다.

1. Turso DB 만들기(`turso db create avdict`), 주소(`turso db show avdict --url`)와 토큰(`turso db tokens create avdict`) 받기.
2. 실제 DB로 시험: 시험 서버(`.claude/QUICK_START.md`)에 자료 복사본과 임시 `.env`(`TURSO_URL`, `TURSO_TOKEN`)를 주고 동기화. 끝나면 시험용으로 만든 표를 지웁니다(옮기기 스크립트는 빈 표에만 넣으므로).
3. 두 PC 모두 지금 방식으로 마지막 동기화(**지금 동기화**), 그 뒤 두 PC의 AvDict를 끕니다.
4. 한 PC에서 `.env`에 `TURSO_URL`, `TURSO_TOKEN`을 넣고(`SHEETS_URL`은 둠) `node scripts/sheets-to-turso.mjs`. 세 표 모두 "같음"이 나와야 합니다.
5. 다른 PC의 `.env`에도 같은 두 줄을 넣습니다. 토큰은 메신저 등에 붙여 넣지 말고 그 PC에서 `turso db tokens create`로 따로 받는 것이 안전합니다.
6. 맥 먼저 켜서 동기화 → 동기화 창에 값이 다른 칸이 없는지 확인 → 윈도우도 같은 확인.
   - 원격이 바뀌면 `state.target`이 달라져 기준 사본을 지우고 첫 동기화로 시작합니다. 내용이 같으므로 값이 다른 칸은 0개여야 합니다.
7. 며칠 써 본 뒤 문제가 없으면 `SHEETS_URL`과 Apps Script 관련 코드를 지울지 정합니다.

**되돌리기:** `.env`에서 `TURSO_URL`을 지우면 구글 시트로 돌아갑니다. 단, 옮긴 뒤 Turso에만 들어간 변경은 다음 시트 동기화 때 CSV에서 시트로 올라갑니다(CSV가 작업 사본이므로).

## 5. 정한 것 (2026-12-17)

1. 구글 시트를 직접 고치기도 하지만 Turso로 진행한다. 고칠 때는 Turso 웹 화면(app.turso.tech → DB → 표)에서 고친다. 시트처럼 편하지 않으면 나중에 Turso → 시트 한 방향 내보내기를 붙일지 정한다.
2. 연결은 `fetch`로 HTTP API(패키지 추가 없음).
3. 두 PC를 같은 날 바꾸지 않기로 함: 맥은 2026-12-17에 바꿈. 윈도우는 사용자가 따로 바꿈(6장 H의 윈도우 절차).

## 6. 진행 상황과 다음 할 일

> 새 세션은 여기부터 읽고 이어갑니다. 단계가 끝나면 이 표를 고칩니다.

| # | 단계 | 담당 | 상태 | 먼저 끝나야 함 | 비고 |
|---|---|---|---|---|---|
| — | 계획 문서 | Claude | 끝남 | — | `f6e7f1f` |
| — | 3장 구현(`web/turso.js` 등)과 시험 | Claude | 끝남 | — | `1e6378b`, `origin/main`에 푸시. `npm test` 313개 통과. 로컬 `turso dev`로 확인 |
| A | 구현 검토(`web/turso.js`, `web/gsheet.js`, `scripts/sheets-to-turso.mjs`, `test/turso.test.js`): 트랜잭션, 일부만 저장되는 경우, SQL 이스케이프, 주소 검사 | Codex(`codex:codex-rescue`, 읽기만) | 끝남 | — | 고칠 것: 첫 요청 실패 때 ROLLBACK 없음, 옮기기 비교가 COMMIT 뒤, 잘못된 토큰이 오류 메시지에 나옴, baton 없는 응답 확인. 보류: `RAISE(ROLLBACK)` 트리거, 큰 `_r` |
| B | 같은 파일 두 번째 검토(A와 다른 관점) | Grok(`grok:grok-delegate`, `--write` 없이) | 중단 | — | 결과 없이 길어져 끊음(A는 약 1분). A 결과만으로 진행 |
| C | Turso 무료 한도를 공식 페이지에서 다시 확인(1장) | Gemini(`agy --mode plan`, 읽기만) | 끝남 | — | 1장에 적음. 5초 트랜잭션 제한은 원문 확인 |
| D | 4장 1번: `avdict` DB를 도쿄(`aws-ap-northeast-1`)에 만들고 주소·토큰 받기 | Claude | 끝남 | — | 그룹 `tokyo`, 주소 `libsql://avdict-bahamutjin.aws-ap-northeast-1.turso.io`. 시험용 토큰은 맥 세션 임시 폴더에만 둠(git에 없음) |
| E | A·B에서 나온 문제 고치기. 5초 제한 때문에 트랜잭션을 요청 한 번(`batch`와 조건)으로 보내는 방식도 검토 | Codex(`--write`) | 끝남 | A, B | 쓰기는 요청 2번(조건 달린 `batch`로 쓰기·COMMIT·ROLLBACK), 옮기기는 3번(COMMIT 전에 다시 읽어 비교). `npm test` 319개 통과 |
| F | 4장 2번: 실제 DB로 시험 | Claude | 끝남 | D, E | 2026-12-17: 옮기기 스크립트로 세 표(948·317·1052줄) 모두 "같음", 약 27초(대부분 시트 읽기). 시험 서버 첫 동기화 3.5초, 값이 다른 칸 0개. Turso에서 고친 칸이 CSV로, CSV에서 고친 칸이 Turso로 들어옴. 시험 뒤 세 표를 지워 DB는 빈 상태 |
| G | 이 표와 README 최신화 | Codex(`--write`, 문서만) | 끝남 | F | README_kr.md에 토큰 형식, 옮기기 비교, 5초 제한, 보관 해제(`turso group unarchive tokyo`)를 적음 |
| H | 4장 3~6번: 두 PC 전환 | 사용자(맥 확인은 Claude) | **끝남** | G | 2026-12-17 맥: 시트와 마지막 동기화 → 실제 `.env`에 `TURSO_URL`·`TURSO_TOKEN` 추가(`SHEETS_URL` 둠) → 옮기기 스크립트 세 표 "같음"(948·317·1052줄) → Turso로 동기화, 값이 다른 칸 0개, 줄 수 그대로. 윈도우: `git pull`, 그 PC에서 `turso db tokens create avdict`로 토큰을 받아 `.env`에 두 줄 추가, 동기화 창에서 값이 다른 칸 0개 확인. 2026-12-17 윈도우 끝남: 보기 전용(`AVDICT_ROLE=viewer`)으로 Turso 첫 동기화. 값이 다른 칸 목록은 놓쳤으나 맥이 기준 사본과 비교해 덮어쓴 칸 없음을 확인 |
| J | 배우 정보 동기화 우선순위(이름 > 쓰리사이즈, 컵 우선)와 마스터 표·변경 이력(3.4.1) | Codex 구현, Claude 검토·시험 | 끝남 | — | `615c812`. 로컬 `turso dev`로 이력이 쌓이는 것 확인, 실제 DB에 설치(배우 1,041명, 작품 317개), 설치 뒤 실제 동기화 정상 |
| I | 4장 7번: `SHEETS_URL`과 Apps Script 코드를 지울지 결정 | 사용자 | 안 함 | H 뒤 며칠 | 피드의 사이트 목록(`/api/feed-sites`)도 `SHEETS_URL`로 구글 시트를 읽으므로, 지우려면 이것부터 옮긴다. 2026-12-17 08시 맥 동기화 정상(이력 527·작품 162·배우 1,066줄, 값이 다른 칸 0개) |

순서: A·B·C·D를 동시에 → E → F → G(커밋·푸시) → H.

나누는 규칙(전역 `~/.claude/MULTI_AGENT.md`를 따름):

- 2026-12-17 사용량: Claude 5시간 15%·주간 78%(12-20 09:00 초기화), Codex 5시간·주간 1%, Gemini 5시간 4%·주간 10%. Claude가 가장 적게 남아 검토·수정·문서는 Codex, 웹 확인은 Gemini에 주고, Claude는 D·F와 테스트 실행·커밋만 함.
- 단계를 시작할 때마다 사용량을 다시 봄(`claude -p "/usage"`, `clanker-usage codex`, `agy usage`). 12-20 Claude 주간 초기화 뒤에는 비율을 다시 정함.
- Turso 토큰과 `.env` 내용은 Codex, Grok, 하위 에이전트 어디에도 넘기지 않음. D와 F는 Claude만 함.
- 한 파일을 동시에 두 AI에 맡기지 않음. 커밋은 Claude만 함.

- 맥은 2026-12-17부터 Turso로 동기화합니다. 윈도우는 `.env`를 바꾸기 전까지 구글 시트로 동기화하므로, 그 사이 윈도우에서 바뀐 자료는 Turso에 들어가지 않습니다. 윈도우를 빨리 바꿉니다.
- 윈도우 PC는 `git pull`만 하면 코드를 받습니다. `.env`를 바꾸기 전까지 동작은 같습니다.
