# 구글 시트 동기화를 Turso로 바꾸는 계획 (초안)

> 2026-12-17 작성. 아직 결정 전입니다. 맨 아래 "정할 것"을 사용자가 정한 뒤 진행합니다.

## 1. 왜

- 지금은 `web/gsheet.js`가 Apps Script 웹 앱(`SHEETS_URL`)으로 시트를 읽고 씁니다. 스크립트 버전(`SCRIPT_VERSION`)이 바뀔 때마다 두 PC에서 재배포가 필요하고, 응답이 느려 폴더를 고를 때 최대 15초(`PULL_LIMIT`)를 기다립니다.
- 자료는 작아서(작업 이력 약 530줄, 작품 목록 약 160줄, 배우 정보 약 1,050줄, 합쳐 1MB 미만) 무료 DB로 충분합니다.
- 사용량 추정: 하루 동기화 50번 × 배우 정보 약 1,700줄 읽기 = 하루 약 8.5만 줄, 한 달 약 250만 줄. 쓰기는 한 번에 몇 줄. Turso 무료 한도(월 읽기 수억 줄, 저장 수 GB, 쉬어도 멈추지 않음) 안에 넉넉히 들어갑니다. **한도는 진행 전에 공식 페이지에서 다시 확인합니다.**

## 2. 바꾸지 않는 것

- **로컬 CSV가 작업 사본이라는 구조는 그대로 둡니다.** folder-renamer(Python)가 `actress_sizes.csv`를 직접 읽고 쓰므로, DB를 직접 읽게 바꾸면 folder-renamer도 고쳐야 합니다. 이번에는 "CSV ↔ 원격" 운반만 바꿉니다.
- `mergeTable`(양방향 합치기 규칙, `docs/sheets-two-way-plan.md` 2장)과 `rowIds`는 그대로 씁니다. 원격이 시트에서 DB로 바뀌어도 입력은 같은 2차원 배열입니다.
- `createSheetSync`가 돌려주는 `{ start, sync, report }`와 `/api/sheets`, `/api/sheets-sync`의 응답 모양은 유지합니다. `web/server.js`는 어느 쪽을 만들지만 고릅니다.
- 기준 사본(`.sheets-base/`)과 보낸 기록(`.sheets-sent.json`)의 쓰임도 같습니다.

## 3. 설계

### 3.1 연결 방식: 추가 패키지 없이 `fetch`

프로젝트는 프레임워크·빌드 없이 Node 내장 기능을 씁니다. Turso는 HTTP API(`POST https://<db>.turso.io/v2/pipeline`, `Authorization: Bearer <토큰>`)로 SQL을 보낼 수 있으므로 `@libsql/client` 없이 `fetch`로 붙습니다. (요청 형식은 구현 전에 Turso 문서로 확인)

- 대안: `@libsql/client`의 embedded replica(로컬 SQLite 사본 자동 동기화). 오프라인에도 강하지만 CSV를 이미 로컬 사본으로 쓰고 있어 사본이 둘이 되므로 이번에는 쓰지 않습니다.

### 3.2 표 구조

열이 늘어날 수 있고(시트에서 온 `생년월일` 등) 지금 규칙이 "모르는 열을 버리지 않는다"이므로, 줄을 JSON으로 넣는 범용 표 두 개로 둡니다.

```sql
CREATE TABLE IF NOT EXISTS headers (
  sheet   TEXT PRIMARY KEY,          -- '작업 이력', '작품 목록', '배우 정보'
  columns TEXT NOT NULL              -- JSON 배열, 열 순서
);
CREATE TABLE IF NOT EXISTS rows (
  sheet   TEXT NOT NULL,
  id      TEXT NOT NULL,             -- 한 방향: 묶음 키(첫 열 값)+순번 / 양방향: rowIds 값
  seq     INTEGER NOT NULL,          -- 표시 순서(추가된 순)
  data    TEXT NOT NULL,             -- JSON 객체 { 열 이름: 값 }
  updated TEXT NOT NULL,
  PRIMARY KEY (sheet, id)
);
```

### 3.3 동작 (Apps Script가 하던 일과 1:1)

| 지금 (Apps Script) | 바꾼 뒤 (Turso) |
|---|---|
| 한 방향: 바뀐 묶음(첫 열 값이 같은 줄)만 POST, 시트는 그 묶음 줄만 고치거나 추가 | 바뀐 묶음의 줄을 지우고 다시 넣기(한 트랜잭션). 다른 묶음은 건드리지 않음 |
| 양방향: `?name=배우 정보`로 시트 전체 받기 | `SELECT data FROM rows WHERE sheet=? ORDER BY seq` + 머리글 |
| 양방향: `changes`(바뀐 칸, 새 줄) POST | 바뀐 칸은 JSON 합쳐 `UPDATE`, 새 줄은 `INSERT`. 줄은 지우지 않음(지금 규칙과 같음) |
| `SCRIPT_VERSION` 확인 | 필요 없음. 표가 없으면 `CREATE TABLE IF NOT EXISTS` |
| `SHEETS_URL`이 Apps Script 주소인지 검사 | `TURSO_URL`이 `https://<이름>.turso.io` 또는 `libsql://<이름>.turso.io`인지 검사(자료가 다른 곳으로 나가지 않게) |

### 3.4 파일

| 파일 | 할 일 |
|---|---|
| `web/turso.js` (새 파일) | `createTursoSync(envFile, files, twoWay)`. `request`·`push`·`both`만 Turso용으로 쓰고 나머지는 공통 |
| `web/gsheet.js` | `mergeTable`, `rowIds`, 일정 관리(`sync`, `schedule`, `report`, `start`)를 원격과 상관없는 부분으로 나눠 `turso.js`와 함께 씀. 원격 함수(`read(name)`, `write(name, …)`)만 주입받게 함 |
| `web/server.js` | `.env`에 `TURSO_URL`이 있으면 Turso, 없으면 지금처럼 `SHEETS_URL` |
| `web/sheets.js` (화면) | 동기화 창 문구. Turso일 때는 "스크립트 복사" 단추를 숨김 |
| `scripts/sheets-to-turso.mjs` (새 파일) | 처음 한 번, 지금 시트 내용(세 장)을 Turso에 넣음 |
| `.env` | `TURSO_URL`, `TURSO_TOKEN` 추가. `.env`는 git에 넣지 않음(지금과 같음) |
| `README_kr.md`, `docs/INDEX.md` | 기능이 바뀌므로 함께 고침 |

### 3.5 시험

- `test/gsheet.test.js`의 `mergeTable` 시험은 그대로 통과해야 합니다.
- `test/turso.test.js`(새 파일): `fetch`를 가짜로 바꿔 보낸 SQL과 인자를 확인. 한 방향은 바뀐 묶음만, 양방향은 바뀐 칸과 새 줄만 보내는지. 빈 CSV로 원격을 지우지 않는지. 주소 검사.
- 실제 Turso 시험은 별도 시험용 DB와 자료 복사본(`AVDICT_DATA`, `AVDICT_ENV`)으로 합니다. 실제 `data/`로 하지 않습니다.

## 4. 옮기는 순서

두 PC가 같은 원격을 써야 하므로 **한 PC씩 바꾸면 그 사이 두 PC의 자료가 갈라집니다.** 그래서 아래 순서를 지킵니다.

1. Turso 계정·DB 만들기, 토큰 발급(사용자). 무료 한도 확인.
2. 맥에서 구현과 시험(`npm test`). 이 동안 두 PC 모두 구글 시트로 계속 씁니다.
3. 두 PC 모두 지금 방식으로 마지막 동기화(`/api/sheets-sync`), 그 뒤 두 PC의 AvDict를 끕니다.
4. `scripts/sheets-to-turso.mjs`로 시트 세 장을 Turso에 넣고, 줄 수를 시트와 비교합니다.
5. 두 PC의 `.env`에 `TURSO_URL`, `TURSO_TOKEN`을 넣습니다. `SHEETS_URL`은 지우지 않고 둡니다(되돌리기용).
6. 맥 먼저 켜서 동기화 → 값이 다른 칸이 없는지 확인 → 윈도우도 같은 확인.
   - 원격이 바뀌면 `state.target`이 달라져 기준 사본을 지우고 첫 동기화로 시작합니다. 내용이 같으므로 값이 다른 칸은 0개여야 합니다.
7. 며칠 써 본 뒤 문제가 없으면 `SHEETS_URL`과 Apps Script 관련 코드를 지울지 정합니다.

**되돌리기:** `.env`에서 `TURSO_URL`을 지우면 구글 시트로 돌아갑니다. 단, 옮긴 뒤 Turso에만 들어간 변경은 다음 시트 동기화 때 CSV에서 시트로 올라갑니다(CSV가 작업 사본이므로).

## 5. 정할 것

1. **구글 시트를 보기용으로 남길지.** 지금 시트에서 손으로 값을 고치나요?
   - 고친다 → 시트 대신 편집할 곳이 필요합니다. Turso 웹 화면은 SQL 편집기라 시트만큼 편하지 않습니다. 이 경우 Supabase(표 편집 화면 있음, 7일 안 쓰면 일시 정지)가 나을 수 있습니다.
   - 안 고친다(보기만) → Turso로 가고, 필요하면 한 방향(Turso → 시트) 내보내기를 나중에 붙입니다.
2. 연결 방식: `fetch`로 HTTP API(추천, 패키지 추가 없음) 또는 `@libsql/client`.
3. 윈도우 PC를 바꾸는 날(4장 3~6번은 두 PC를 같은 날 해야 함).
