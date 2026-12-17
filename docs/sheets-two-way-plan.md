# 배우 정보 양방향 동기화 계획

`배우 정보` 시트를 두 PC(맥, 윈도우)와 뮤즈가 함께 고치도록, 시트와 배우 CSV를 양방향으로 맞춥니다.
작업 이력과 작품 목록은 지금처럼(`VERSION = 3`, 바뀐 묶음만 보내기) AvDict → 시트 한 방향입니다.

> **2026-12-16 바뀜**: 맥도 Node 코드로 바꾸기로 해서, 이 작업은 두 브랜치와 cherry-pick이 아니라 공통 브랜치 `main`에서 한 번만 합니다. 순서는 `docs/archive/platform-split-analysis.md` 8장의 6단계입니다. 맥의 folder-renamer가 할 일은 `docs/archive/sheets-two-way-mac.md`에 있습니다.

> **끝남**: 구현, Apps Script 재배포, 맥·윈도우 첫 동기화를 마쳤습니다. 지금은 합치기 규칙(2장)과 `## 인터페이스`를 찾아볼 때 씁니다. 원격을 Turso로 바꾸는 일은 `docs/turso-migration-plan.md`에 있습니다.

## 전제

| 누가 | 무엇을 |
|---|---|
| 맥, 윈도우 | 둘 다 배우 정보를 고친다. 같은 때에 두 PC에서 작업하지는 않는다. |
| 뮤즈 | `배우 정보`만 고친다(그 밖에는 `뮤즈-`로 시작하는 자기 시트만). 일본어명(`ja`)은 지킨다. 없는 배우는 새 줄로 추가하고, 있는 배우는 빈 칸만 채운다. 새 열(`생년월일` 등)을 만들 수 있다. |
| 우선 | 같은 칸이 양쪽에서 바뀌면 CSV 값을 쓴다. |

- 일본어명을 고치는 일은 없다. 표기가 달라 같은 배우로 보지 못하면 새 줄이 생기는 것은 괜찮다.
- 배우 이름 정규화와 머지는 나중에 따로 만든다.

## 1. 배우 CSV에서 줄을 지우지 않는다

지금은 사이즈를 찾으면 이름만 있던 줄을 지우고 새 줄을 만든다. 이러면 뮤즈가 그 줄에 채운 `생년월일` 같은 값이 사라지고 시트에서도 줄이 지워진다.

- 사이즈를 찾으면 그 배우의 이름만 있는 줄에 채운다. 그런 줄이 없을 때만 새 줄을 추가한다.
- 저장할 때 이름만 있는 줄을 지우는 규칙을 없앤다. 묶기를 풀 때 지우던 이름만 있는 줄도 남긴다.
- 모르는 열(시트에서 온 열)을 버리지 않는다.

| 고칠 곳 | AvDict(`main`, 두 PC 공통) | 맥의 folder-renamer(같은 CSV를 씀) |
|---|---|---|
| 저장 규칙 | `web/people.js` `writeRows` | `common.py` `write_csv_rows` |
| 사이즈 추가 | `web/people.js` `update` | `rename_preview.py` `append_size_to_cache`, `cache_actress_sizes.py` |
| 묶기 풀기 | `web/people.js` `link` | (folder-renamer에는 없음) |

두 쪽은 같은 입력에 같은 결과를 내야 한다(`.claude/COMMON_MISTAKES.md` 1번).

## 2. 세 개를 비교해 합친다 (`web/gsheet.js`, 두 브랜치 공통)

### 줄 맞추기

`ja`의 앞뒤 공백을 지우고 NFC로 맞춘 값 + 같은 `ja` 안에서 몇 번째 줄인지(0부터). `web/sheets.gs`도 똑같이 계산해야 한다.

### 기준 사본

동기화에 성공할 때마다 그때의 시트 내용을 `.env`와 같은 폴더의 `.sheets-base/배우 정보.csv`에 남긴다(`.sheets-sent.json` 옆, git에 올리지 않음). 각 PC가 따로 가진다.

### 규칙

| 경우 | 처리 |
|---|---|
| CSV만 기준과 다름 | 시트에 그 칸만 쓴다. |
| 시트만 기준과 다름(다른 PC나 뮤즈가 고침) | CSV에 받는다. |
| 둘 다 기준과 다름 | CSV 값을 쓴다. |
| CSV에 그 열이 아예 없음 | 바뀌지 않은 것으로 보고 시트 값을 CSV로 받는다. |
| 시트에만 있는 새 줄 | CSV에 추가한다. |
| CSV에만 있는 새 줄 | 시트 맨 아래에 추가한다. |
| 기준에 있는데 시트에서 사라짐 | 시트에 다시 쓴다. |
| 기준에 있는데 CSV에서 사라짐 | 시트에 두고 CSV로 다시 가져오지 않는다. |

어느 쪽에서도 줄을 지우지 않는다.

### 배우 정보의 우선순위 (2026-12-17 추가)

위 규칙보다 먼저 적용한다(`ko`와 `sizes` 열이 있는 표만). 첫 동기화에도 적용하므로 이 경우는 값이 다른 칸 목록에 나오지 않는다.

1. `ko`(배우명): 이름이 있는 값이 빈 값보다 우선한다. 양쪽 이름이 다르면 위 규칙대로.
2. `sizes`: 컵 있는 쓰리사이즈(`B90(G컵)-W66-H96`) > 컵 없는 쓰리사이즈(`B86-W58-H88`) > 그 밖(빈 값 포함). 순위가 같으면 위 규칙대로.
3. `source`, `updated`, `used`: 그 줄의 `sizes`가 양쪽에서 달라 한쪽을 골랐으면 같은 쪽 값을 쓴다. 첫 동기화에서 순위가 같아 `sizes`가 값이 다른 칸으로 남으면 이 세 열도 양쪽 모두 그대로 둔다(출처가 섞이지 않게).

컵 있는 값을 컵 없는 값으로 고치면 다음 동기화가 컵 있는 값으로 되돌린다. 그럴 때는 양쪽(CSV와 원격)을 함께 고친다.

### 첫 동기화(그 PC에 기준 사본이 없을 때)

- 빈 칸 채우기와 새 줄 추가만 한다.
- 값이 다른 칸은 덮지 않고 동기화 창에 목록으로 보여준다(서버를 끌 때까지).
- 기준 사본에는 합친 뒤의 시트 내용을 남긴다. 그래서 값이 다른 칸은 기준 사본에 시트 값이 들어가고, 다음 동기화에서 "CSV만 기준과 다름"이 되어 CSV 값이 시트에 쓰인다. 결과(다음부터 CSV 값)는 처음 계획과 같다.
- 시트 값이 맞으면 다음 동기화 전에 CSV를 그 값으로 고친다.
- 기준 사본 파일이 비어 있으면 첫 동기화로 본다.

### CSV 쓰기

`createSheetSync`의 배우 정보 설정에 쓰기 함수를 넘긴다. 두 PC 모두 `people.js`가 `backup/`에 하루 하나 남기고 저장한다. 읽기부터 쓰기까지 기다리지 않고 한 번에 한다.
맥은 배우 CSV 위치가 folder-renamer의 `actress_sizes.csv`다(`docs/archive/platform-split-analysis.md` 8장).

## 3. Apps Script (`web/sheets.gs`)

- 읽기(`doGet`)는 그대로 둔다.
- 배우 정보는 줄 ID로 줄을 찾아 바뀐 칸만 쓰고, 새 줄은 맨 아래에 붙인다. 줄을 지우지 않는다(지금의 `deleteRow`를 배우 정보에는 쓰지 않음).
- 작업 이력과 작품 목록은 지금의 묶음 쓰기를 그대로 둔다.
- `VERSION = 3`은 아직 재배포하지 않았으므로 3을 그대로 쓴다.

## 4. 동기화 시점

| 시점 | 할 일 |
|---|---|
| 서버를 켤 때 | 세 시트 동기화(배우 정보는 양방향). 지금의 `start()`가 5초 뒤 실행 |
| 폴더를 고를 때(`/api/scan`, `/api/check`, 배우별 모아보기) | 폴더를 읽기 전에 배우 정보만 받는다. 15초 안에 끝나지 않거나 실패하면 로컬 자료로 진행하고 화면에 알린다. 두 탭이 함께 쓰는 공통 함수로 만든다. |
| CSV가 바뀐 뒤 1분 | 지금처럼 보낸다. |
| **지금 동기화** | 서버를 켤 때와 같다. |

## 5. 확인

| 테스트 | 내용 |
|---|---|
| 비교 함수 | 위 규칙의 각 경우, 열이 없는 CSV, 표기만 다른 `ja`, 같은 배우 여러 줄, 첫 동기화 |
| 가짜 시트 | 실제 `sheets.gs`를 가짜 시트 객체 위에서 실행(`vm`). 다른 PC의 변경 받기, 뮤즈가 채운 칸 받기, 바뀐 칸만 쓰기, 줄을 지우지 않기, 시트에만 있는 열 유지 |
| 배우 CSV | 사이즈를 찾으면 이름만 있던 줄에 채워지고 줄 수가 그대로인지(윈도우 `test/people.test.js`, 맥 folder-renamer 테스트) |
| 폴더 선택 | 시트가 응답하지 않아도 15초 안에 폴더 목록이 열리는지 |
| 시험 서버 | 실제 자료 복사본으로 켠다. 실제 시트에는 보내지 않는다. |

문서: `README_kr.md`, `docs/feature-spec.md` 11장, `docs/archive/sheets-redeploy.md`, `.claude/ARCHITECTURE_MAP.md`

## 6. 순서

1. `main`이 생기고 두 PC가 `main`으로 옮긴 뒤 시작한다(`docs/archive/platform-split-analysis.md` 8장 1~5단계).
2. `main`에서 1~5를 만들어 커밋·푸시한다. **구현 완료**(`170802e`, `36875ea`). 푸시는 아직이다.
3. 맥: folder-renamer를 `docs/archive/sheets-two-way-mac.md`대로 고친다. **끝남**(folder-renamer `b373cc6`).
4. 두 PC가 `main`을 받은 뒤 Apps Script를 한 번 재배포한다(`docs/archive/sheets-redeploy.md`).
5. 배우 자료가 더 최신인 PC부터 첫 동기화를 하고, 동기화 창의 "값이 다른 칸" 목록을 확인한다.

## 인터페이스

`main`의 실제 구현입니다(`170802e`, `36875ea`). 고치면 이 절도 고칩니다.

### 파일

| 파일 | 맡는 일 |
|---|---|
| `web/gsheet.js` | `rowIds`, `mergeTable`, `createSheetSync`(기준 사본, 첫 동기화의 값이 다른 칸) |
| `web/sheets.gs` | `changes` 요청을 받아 줄 ID로 바뀐 칸만 쓰고 새 줄을 붙임. `rowIds`가 `gsheet.js`와 같음 |
| `web/people.js` | `createPeople(dir, { csv })`, `writeSheet`, 줄을 지우지 않는 `writeRows`, `update`, `link` |
| `web/platform.js` | `actressCsv(envFile, data)`: 배우 CSV 위치 |
| `web/server.js` | 동기화 둘(`sheets`, `actorSheet`), `pullActresses`, `readFolders`의 `sheetNote`, `sheetsReport` |
| `web/sheets.js`, `web/index.html` | 동기화 창 설명과 값이 다른 칸 표, 폴더를 읽은 뒤 `sheetNote` 표시 |
| `test/gsheet.test.js`, `test/sheets-pull.test.js`, `test/people.test.js`, `test/platform.test.js` | 5장의 확인 |

### 줄 ID (`rowIds(values)`)

- `ja`의 앞뒤 공백을 지우고 NFC로 맞춘 값 + `\u0001` + 같은 `ja` 안에서 몇 번째 줄인지(0부터).
- `ja`가 비면 `''`이며 맞추지 않는다.
- `web/gsheet.js`와 `web/sheets.gs`의 `rowIds`는 글자까지 같아야 한다.

### `mergeTable({ local, sheet, base })` (`web/gsheet.js`)

인자는 모두 머리글이 첫 줄인 2차원 배열입니다. `local`은 CSV, `sheet`는 시트, `base`는 기준 사본이며 `null`이면 첫 동기화입니다.

| 돌려주는 값 | 내용 |
|---|---|
| `rows` | CSV에 쓸 줄(객체 목록, 열은 CSV 열 + 시트에만 있고 이름이 빈 것이 아닌 열). 받을 칸·줄이 없고 시트에 새 열도 없으면 `null` |
| `changes` | 시트에 보낼 `[{ id, values: { 열: 값 } }]`. 바뀐 칸만 있고, 시트에 없는 줄은 줄 전체 |
| `conflicts` | 첫 동기화에서 값이 달라 덮지 않은 칸 `[{ ja, nth, column, csv, sheet }]`(`nth`는 같은 `ja` 안의 순서, 0부터) |
| `pulled` | CSV로 받은 칸 수 + 줄 수 |
| `table` | 합친 뒤의 시트 내용(다음 기준 사본). 열은 시트 열 + CSV에만 있는 열 |

- `ja` 열은 비교하지 않는다(표기만 다른 `ja`를 어느 쪽도 고치지 않음).
- CSV에 없는 열은 시트 값을 받고, 시트에 없는 열은 CSV 값이 있을 때만 쓴다.

### `createSheetSync(envFile, files, twoWay = {})` (`web/gsheet.js`)

- `files`: `{ 시트 이름: CSV 경로 }`. 주소는 `envFile`의 `SHEETS_URL`.
- `twoWay`: `{ 시트 이름: { write(rows) } }`. 여기 준 시트만 양방향이다. `rows`는 `mergeTable`의 `rows`이며, `write`는 CSV 전체를 바꾼다.
- 돌려주는 값: `{ start, sync(again), report }`. `sync`는 끝난 뒤의 `report()`를 돌려준다.
- `report()`: `{ ready, rows, time, error, sheet, conflicts }`. `conflicts`는 `{ 시트 이름: mergeTable의 conflicts }`이며 첫 동기화에서만 채우고 서버를 끌 때까지 남는다.

양방향 시트 한 번의 순서:

1. 시트를 받는다(`GET ?name=`).
2. 그다음 CSV를 읽는다(받는 동안 바뀌었을 수 있음). CSV가 비어 있으면 아무것도 하지 않는다.
3. `mergeTable`로 합친다. `rows`가 있으면 `write(rows)`.
4. `changes`가 있으면 시트에 보낸다.
5. 기준 사본을 `table`로 바꾼다. 실패하면 기준 사본을 바꾸지 않는다.

### 기준 사본

- 위치: `envFile`과 같은 폴더의 `.sheets-base/시트 이름.csv`(git에서 뺌). 각 PC가 따로 가진다.
- `SHEETS_URL`이 바뀌면 `.sheets-base/`를 지우고 첫 동기화부터 한다.
- 파일이 없거나 비어 있으면 첫 동기화다.

### Apps Script 요청 (`web/sheets.gs`, `VERSION = 3`)

- 양방향: `POST { name, key: 'ja', header, changes: [{ id, values }] }`. `header`는 CSV 머리글.
  - 열은 제목으로 맞춘다. 시트에 없는 `header` 열은 오른쪽에 새로 만든다.
  - 줄 ID가 시트에 있으면 `values`의 칸 중 값이 다른 것만 쓴다. 없으면 시트 열 위치에 맞춰 맨 아래에 붙인다(시트에만 있는 열은 빈 칸).
  - 줄을 지우지 않는다. `header`에 `key` 열이 없으면 "머리글에 ja 열이 없습니다." 오류.
- 한 방향(작업 이력, 작품 목록): 지금의 `{ name, header, groups }` 그대로.

### 배우 CSV (`web/people.js`, `web/platform.js`)

- `createPeople(dir, { csv })`: `csv`는 배우 CSV 위치(기본 `dir/actress_sizes.csv`). `backup/`은 그 옆에 남긴다.
- `writeSheet([header, ...values])`: 시트와 합친 배우 정보로 CSV 전체를 바꾼다. `ja`가 빈 줄만 빼고, 모르는 열도 쓴다.
- `writeRows`: 줄을 지우지 않는다. `link`로 묶기를 풀어도 이름만 있는 줄을 남긴다.
- `update`: 사이즈를 넣을 때 그 배우의 사이즈가 빈 줄에 채운다. 없으면 첫 줄을 고친다.
- 대표 줄: `used=true`이고 사이즈가 있는 줄 → 사이즈가 있는 줄 → 첫 줄.
- `actressCsv(envFile, data)`: 환경 변수 `AVDICT_ACTRESS_CSV` → `.env`의 `ACTRESS_CSV` → `data/actress_sizes.csv` 순서. 맥은 folder-renamer의 `actress_sizes.csv`를 준다.

### 서버 (`web/server.js`)

- 동기화를 둘로 나눈다. `sheets`는 작업 이력·작품 목록(한 방향), `actorSheet`는 배우 정보(양방향).
- `pullActresses(limit = 15000)`: 배우 정보만 받는다. 시트를 연결하지 않았으면 바로 `''`. 받는 중에 다시 부르면 같은 받기를 기다린다.
  - 15초를 넘기면 기다리지 않고 받기는 뒤에서 계속한다. 문구: " 구글 시트의 배우 정보를 15초 안에 받지 못해 이 PC의 배우 자료로 읽었습니다. 받기는 뒤에서 계속합니다."
  - 실패하면: " 구글 시트의 배우 정보를 받지 못해 이 PC의 배우 자료로 읽었습니다(오류)."
- `readFolders`가 폴더를 읽기 전에 `pullActresses`를 부르고 결과에 `sheetNote`를 붙인다. 조회, 정리한 폴더 점검, 배우별 모아보기가 함께 쓴다.
- `/api/sheets`, `/api/sheets-sync`는 두 동기화의 상태를 `sheetsReport`로 합친다. `conflicts`는 배우 정보 쪽 값이다.
