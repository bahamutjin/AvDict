# 맥 수집 전용 + DB 공유 설계

> 2026-12-18 작성(맥). 코드는 아직 고치지 않았습니다. 윈도우의 Claude는 0장, 1장, 4장을 읽고 4장의 W1부터 진행합니다.
> 줄 번호는 이 문서를 쓴 때의 `main` 기준입니다. 코드가 바뀌었으면 함수 이름으로 찾습니다.

## 0. 먼저 알아 둘 사실(사용자 이해와 다른 점)

**윈도우는 지금 구글 시트에 쓰지 않습니다. Turso에만 씁니다.**

- `web/gsheet.js`의 `url()`(166줄)은 `.env`에 `TURSO_URL`이 있으면 Turso 주소를 먼저 돌려주고, 그때는 `SHEETS_URL`을 보지 않습니다. 시트와 Turso에 함께 쓰는 길은 코드에 없습니다.
- 윈도우 `.env`에는 2026-12-17에 `TURSO_URL`·`TURSO_TOKEN`을 넣었습니다(`docs/turso-migration-plan.md` 6장 H, `docs/windows-viewer.md` 3.3). 그 뒤로 두 PC 모두 `작업 이력`·`작품 목록`·`배우 정보`를 Turso의 같은 이름 표에 씁니다.
- 그래서 구글 시트의 이 세 장은 2026-12-17 마지막 동기화 상태에서 멈춰 있습니다.
- `SHEETS_URL`을 아직 쓰는 곳은 두 군데뿐이고 둘 다 맥만 합니다: 피드 사이트 목록 읽기(`/api/feed-sites`, `web/server.js:711`의 `readSheet('뮤즈-사이트')`)와 뮤즈 시트 합치기(`syncMuse`, `web/server.js:513-538`). 보기 전용 PC는 둘 다 막혀 있습니다(`WRITES`, `web/server.js:54-55`, 809줄).
- **사용자가 윈도우에서 확인함(2026-12-18)**: 윈도우도 폴더 조회 결과를 Turso에 저장하고, 피드 내용은 DB에 넣지 않습니다. 위 코드 분석과 같습니다. 피드를 넣지 않는 것은 보기 전용 설정(`AVDICT_ROLE=viewer`)이 피드 수집·저장 API를 막기 때문이며 의도한 동작입니다.

따라서 "윈도우가 폴더 조회 결과를 DB에도 쓰게"는 **작업 이력·작품 목록·배우 정보는 이미 됩니다.** 빠진 것은 PC 로컬 파일(번역, 조회 결과, 품번별 배우)과 마스터 → `배우 정보` 방향입니다. 이 문서는 그 둘을 채웁니다.

## 1. 한 장 요약

| PC | 역할 |
|---|---|
| 맥 | 수집 전용: 사이트 글·작품·배우를 긁어 Turso에 넣음(피드, 가슴, 한국어명 채우기). **피드 표에 쓰는 PC는 맥뿐**. 폴더 조회 탭은 숨길 예정(8장) |
| 윈도우 | 지금처럼 폴더 품번 조회·폴더명 변경 + JAV 포털 보기(`AVDICT_ROLE=viewer`). Turso에는 폴더 정리 자료(`작업 이력`·`작품 목록`·`배우 정보`, 이 설계 뒤 공유 캐시 표)만 쓰고 피드 표는 읽기만 함 |
| Turso `avdict` | 유일한 원본. 로컬 파일은 작업 사본 |

```
            [맥: 수집]                                   [윈도우: 폴더 정리]
  사이트 글·작품·배우 ──직접 씀──▶ 마스터 배우정보 ◀──트리거── 배우 정보(동기화 표) ◀─양방향─▶ actress_sizes.csv
  fill-ko-names·oppai ─직접 씀──▶ 마스터 작품정보 ◀──트리거── 작품 목록 ◀─한 방향── works.csv ◀── history.csv
                                       │                       작업 이력 ◀─한 방향── history.csv
                                       │  (새로 만듦 3.1)
                                       └──빈 칸만──▶ 배우 정보 ──다음 동기화──▶ 윈도우 CSV ──▶ 폴더명

  (새로 만듦 3.2)  번역 · 작품_조회 · 품번_배우 표  ◀──쓰기 / 읽기──▶  두 PC의 translation_cache.json,
                                                                     ~/.config/javinfo/cache.json, actress_names.json
```

새로 만드는 것은 두 가지입니다.

1. **역방향 채우기**: 마스터 `배우정보`의 ko·sizes를 `배우 정보`의 빈 칸에 넣는 SQLite 트리거. 윈도우는 코드 변경 없이 다음 배우 정보 동기화 때 CSV로 받습니다. CSV에 아직 없는 배우는 배우명 찾기 때 마스터에서 먼저 찾습니다.
2. **로컬 캐시 공유**: 번역·작품 조회·품번별 배우를 Turso 표 3개에 함께 두는 모듈 `web/shared-cache.js`. 로컬 파일은 그대로 두고, 없을 때 DB에서 받고, 새로 얻으면 DB에도 씁니다.

## 2. 지금 데이터 흐름

### 2.1 Turso로 가는 것

| 자료 | 로컬 | Turso 표 | 방향 | 코드 |
|---|---|---|---|---|
| 작업 이력 | `data/history.csv` | `작업 이력` | 로컬 → DB, 바뀐 묶음만 60초 뒤 | `web/server.js:67`, `web/gsheet.js` `push` |
| 작품 목록 | `data/works.csv`(history에서 만듦, `refreshWorks` 174-184) | `작품 목록` → 트리거 → `작품정보` | 로컬 → DB | 같음 |
| 배우 정보 | `actress_sizes.csv`(맥은 folder-renamer 것) | `배우 정보` → 트리거 → `배우정보` | 양방향(`mergeTable`, `web/gsheet.js:44-140`) | `web/server.js:68-75`, 폴더를 고를 때 `pullActresses`(189) |
| 피드·가슴·작품·배우 프로필 | 없음(이미지는 `data/feed`, Syncthing) | `게시글`, `가슴`, `배우정보`, `작품정보` 등 | 맥 → DB 직접 | `web/feed.js`(`saveWorks`·`fillEmpty` 1100-1125, 285줄), `scripts/fill-ko-names.mjs`, `scripts/oppai.mjs` |

### 2.2 PC 로컬에만 있는 것(맥 2026-12-18 기준 개수)

| 파일 | 내용 | 맥 | 쓰는 곳 | 공유 판단 |
|---|---|---|---|---|
| `data/translation_cache.json` | 일본어 제목 → 한국어 번역 | 1,591건, 417KB | `web/people.js` `translated`·`saveTranslation`(188-197), `web/server.js:307` | **공유**. 번역은 AI 사용량이 들고, 같은 제목을 두 PC가 다시 번역할 이유가 없음. `works.csv`·폴더명 제목의 근원 |
| `~/.config/javinfo/cache.json` | 품번별 사이트 조회 결과(제목, 배우, 발매일, 커버, 스크린샷 주소). 7일 지나면 다시 조회 | 837건, 764KB | `lib/cache.js`, `lib/fetcher.js:400-419`(CLI 자식 프로세스) | **공유**. 맥이 수집하며 조회한 품번을 윈도우가 사이트에 다시 묻지 않게(Chrome·사람 확인 대기가 줄어듦) |
| `data/actress_names.json` | `codes`(품번 → 일본어 배우명), `wiki`(av-wiki에서 찾은 품번), `names`(예전 이름 자료) | codes 18, names 0 | `web/actresses.js` `save`(55), 79·90줄 | **`codes`·`wiki`만 공유**. `castOf`가 이 값을 먼저 써서 폴더명 배우가 정해짐. `names`는 비어 있고 예전 형식이라 로컬 |
| `data/size_lookups.json` | 배우별 사이트마다 읽은 쓰리사이즈, 고른 값 | 80명 | `web/people.js` `recordLookup` | **로컬(다음에)**. 고른 값은 이미 CSV → `배우 정보`로 감. 사이트별 값은 "다른 값 고르기" 목록에만 씀 |
| `data/subtitles.json` | 품번별 subtitlecat 검색 결과 | 32건 | `web/subtitlecat.js` | **로컬**. 7일마다 다시 찾는 자료이고 적음 |
| `data/uncensored.json` | 가린 단어를 되살려 번역한 품번 | 맥에 없음 | `web/server.js` `uncensored` | **로컬(다음에)**. 점검 탭의 "가린 제목" 표시에만 씀. 열린 결정 6 |
| `data/library.json` | 배우별 모아보기 폴더 위치 | 맥에 없음 | `web/library.js` | **로컬**. PC 경로 |
| `.sheets-sent.json`, `.sheets-base/` | 동기화 상태 | PC마다 | `web/gsheet.js` | **로컬**(설계상 PC별) |
| `~/.config/javinfo/config.json` | CLI 설정 | | `lib/cache.js` | 로컬 |

### 2.3 이어지지 않는 곳

- 마스터 `배우정보` → `배우 정보` 방향이 없습니다. 맥이 2026-12-18에 채운 한국어명 140여 명(source `(읽기 변환)`, `(AI 발음)`, `(커뮤니티 표기)`, `(수동 편집)`)은 윈도우 CSV에 오지 않아 폴더명에 쓰이지 않습니다.
- 폴더 없이 하는 조회(맥 계획의 조회 메뉴)는 `history.csv`에 남지 않으므로 `작품 목록`에도 가지 않습니다. 이것은 맥 쪽 공통 수집 함수가 마스터에 직접 씁니다(8장).
- `describeWork`(`web/server.js:551-561`)와 조회 탭 순서(`web/index.html:875-1000`)가 두 벌입니다. 맥 쪽 계획 4단계에서 합칩니다.

## 3. 설계

### 3.1 역방향 채우기: 마스터 `배우정보` → `배우 정보` → CSV

**어디에: 트리거(`scripts/turso-master.sql`)로 합니다.**

| 방법 | 장점 | 단점 |
|---|---|---|
| 트리거(추천) | 마스터에 쓰는 모든 곳(피드, `fill-ko-names`, `oppai`, Turso 웹 화면)에 한 번에 걸림. 윈도우 코드 변경 없음. 기존 설치 스크립트로 넣고 기존 시험(`test/turso-master.test.js`)에 붙일 수 있음 | 순환을 조심해야 함(아래) |
| 동기화 때 SQL 한 줄(`web/turso.js` 읽기 전에 `UPDATE`) | 순환 걱정 없음 | 두 PC 코드를 모두 고쳐야 하고, 동기화할 때마다 두 표를 다 읽음 |
| 맥 스크립트 | 단순 | 잊으면 안 됨. 자동이 아님 |

**규칙**

- 빈 칸만 채웁니다. `배우 정보`의 ko가 빈 칸이면 마스터 ko, sizes가 빈 칸이면 마스터 sizes(`B숫자…-W숫자-H숫자` 모양일 때만). 값이 있는 칸은 건드리지 않습니다(사용자 결정).
- 같은 ja의 **대표 줄 하나만** 채웁니다. 대표 줄은 정방향 트리거와 같은 기준: `used='true'` 먼저, 그다음 작은 `_r`.
- `source`: ko를 채우는 줄의 `sizes`가 빈 칸이고 `source`가 `''` 또는 `(AvDict)`일 때만 마스터 source로 바꿉니다. 그 밖에는 둡니다. CSV의 source는 쓰리사이즈 출처로도 쓰이므로, 사이즈가 있는 줄의 출처를 덮지 않기 위해서입니다.
- `updated`는 바꾸지 않습니다.
- `배우 정보`에 없는 배우는 새 줄을 만들지 않습니다(CSV가 피드 배우 수천 명으로 커지는 것을 막음). 대신 3.1.3.

#### 3.1.1 SQL(`scripts/turso-master.sql` 끝에 추가)

`-- 동기화: 배우 정보` 꼬리표를 붙여야 `scripts/turso-master.mjs`가 동기화 표가 없을 때 건너뜁니다. 블록은 기존처럼 `-- ;;`로 나눕니다.

```sql
-- ;;
DROP TRIGGER IF EXISTS "배우정보_역채움";

-- ;;
-- 동기화: 배우 정보
-- 마스터 ko·sizes가 빈 값에서 값으로 바뀌면 동기화 표 대표 줄의 빈 칸에 넣는다.
CREATE TRIGGER "배우정보_역채움"
AFTER UPDATE OF ko, sizes ON "배우정보"
WHEN (OLD.ko = '' AND NEW.ko <> '') OR (OLD.sizes = '' AND NEW.sizes <> '')
BEGIN
    UPDATE "배우 정보" SET
        ko = CASE WHEN coalesce(ko, '') = '' THEN NEW.ko ELSE ko END,
        sizes = CASE WHEN coalesce(sizes, '') = '' AND NEW.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*' THEN NEW.sizes ELSE sizes END,
        source = CASE WHEN coalesce(ko, '') = '' AND NEW.ko <> '' AND coalesce(sizes, '') = ''
            AND coalesce(source, '') IN ('', '(AvDict)') AND NEW.source <> '' THEN NEW.source ELSE source END
    WHERE _r = (SELECT _r FROM "배우 정보" WHERE ja = NEW.ja ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1);
END;
```

새 줄이 `배우 정보`에 들어올 때(PC가 배우를 등록)도 마스터 값으로 빈 칸을 채웁니다. 이것은 `배우정보_역채움_추가`(`AFTER INSERT ON "배우 정보"`)로, 본문은 위와 같되 `NEW.ko`·`NEW.sizes`·`NEW.source` 대신 `(SELECT ko|sizes|source FROM "배우정보" WHERE ja = NEW.ja)`를 쓰고, 조건에 `NEW._r`이 대표 줄일 때만을 더합니다.

설치할 때 한 번 채우는 문장(재설치해도 같은 결과):

```sql
-- ;;
-- 동기화: 배우 정보
UPDATE "배우 정보" AS r SET
    ko = CASE WHEN coalesce(r.ko, '') = '' THEN m.ko ELSE r.ko END,
    sizes = CASE WHEN coalesce(r.sizes, '') = '' AND m.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*' THEN m.sizes ELSE r.sizes END,
    source = CASE WHEN coalesce(r.ko, '') = '' AND m.ko <> '' AND coalesce(r.sizes, '') = ''
        AND coalesce(r.source, '') IN ('', '(AvDict)') AND m.source <> '' THEN m.source ELSE r.source END
FROM "배우정보" AS m
WHERE m.ja = r.ja
    AND ((coalesce(r.ko, '') = '' AND m.ko <> '') OR (coalesce(r.sizes, '') = '' AND m.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*'))
    AND r._r = (SELECT _r FROM "배우 정보" WHERE ja = r.ja ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1);
```

`UPDATE … FROM`은 SQLite 3.33 이상입니다. 로컬 `turso dev`나 Turso가 거부하면 상관 서브쿼리로 바꿉니다.

#### 3.1.2 순환 막기

순서: 마스터 UPDATE → `배우정보_역채움`이 `배우 정보` UPDATE → 정방향 `배우정보_수정`이 마스터에 upsert → 마스터 AFTER UPDATE가 다시 걸림.

- 두 번째 마스터 UPDATE에서는 ko·sizes가 이미 값이 있으므로 `OLD.ko = ''` 조건이 거짓입니다. `WHEN`에서 끝납니다.
- SQLite 기본값 `recursive_triggers=OFF`도 같은 트리거가 자기 안에서 다시 실행되지 않게 막습니다(이중 안전).
- `배우정보_기록`(변경 이력)은 값이 같으므로 이력을 남기지 않습니다.
- 정방향 트리거는 빈 값으로 마스터를 지우지 않으므로, 사용자가 CSV에서 ko를 지우면 마스터는 그대로이고 역채움도 다시 걸리지 않습니다(마스터 값이 바뀌지 않았으므로). 단 3.1.1의 설치 문장을 다시 돌리면 그 빈 칸을 다시 채웁니다(5장).

#### 3.1.3 CSV에 없는 배우: 배우명 찾기 때 마스터 먼저

윈도우 폴더에 처음 보는 배우가 나오면 지금은 agy로 발음을 추정합니다(`web/server.js:59` `toKorean`, `web/actresses.js` `fillKorean` 103). 그 앞에서 마스터를 봅니다.

- `web/server.js:59` `toKorean(ja)`: Turso가 설정돼 있으면 `SELECT ko, sizes, source FROM 배우정보 WHERE ja = ?`(1행 읽기). ko가 있으면 그 값을, 없으면 지금처럼 agy.
- 돌려주는 값을 `{ ko, sizes, guessed }`로 넓히고, `web/actresses.js` `fillKorean`·`register`(62)가 `shared.add(ja, ko, guessed, sizes)`로 넘깁니다. `guessed`는 source가 `(AI 발음)`·`(읽기 변환)`일 때 참.
- `web/people.js` `add`(84): `sizes` 인자를 받아 새 줄에 넣습니다. 새 줄은 그대로 `배우 정보`로 올라가고, 3.1.1의 추가 트리거가 남은 빈 칸을 채웁니다.
- `web/people.js:59`: `guessed` 판정을 `(AI 발음)` 하나에서 `(AI 발음)`·`(읽기 변환)` 둘로 넓힙니다(`web/kana-ko.js`의 `SOURCE_AI`, `SOURCE_RULE`). 피드 화면(`web/feed-people.js:42`)은 이미 둘 다 "추정"으로 봅니다.
- DB에 닿지 못하면 조용히 agy로 넘어갑니다(지금 동작).

#### 3.1.4 시험

1. `test/turso-master.test.js`(node:sqlite)에 추가:
   - 마스터 ko를 `''`→값으로 바꾸면 `배우 정보` 대표 줄의 빈 ko만 채워지고, 대표가 아닌 줄과 값이 있는 줄은 그대로.
   - 사이즈가 있는 줄의 source는 그대로, `(AvDict)`·빈 source는 마스터 source로.
   - 모양이 다른 sizes(`88cm`)는 넣지 않음.
   - 역채움 뒤 `배우정보_변경이력`이 0줄(순환 없음), 마스터 값 그대로.
   - 마스터 값 → 다른 값은 `배우 정보`를 바꾸지 않음.
   - 새 `배우 정보` 줄(ko 빈 칸)이 마스터 ko로 채워짐.
   - 설치 문장을 두 번 실행해도 결과가 같음.
2. `npm test` 전체.
3. 로컬 `turso dev`로 `node scripts/turso-master.mjs <임시.env>` 설치가 되는지(`.claude/QUICK_START.md`).
4. 실제 DB에 설치(4장 W1). 설치 전·후 아래 수를 비교합니다(읽기만).

```sql
SELECT count(*) FROM "배우 정보" r JOIN 배우정보 m ON m.ja = r.ja
WHERE coalesce(r.ko, '') = '' AND m.ko <> ''
  AND r._r = (SELECT _r FROM "배우 정보" WHERE ja = r.ja ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1);
```

5. 윈도우에서 **지금 동기화** → 동기화 창에서 CSV로 받은 칸 수가 위 수와 비슷한지, `actress_sizes.csv`에서 그 배우의 ko가 채워졌는지.

### 3.2 로컬 캐시 공유

#### 3.2.1 표(Turso, 새로 만듦)

Turso 웹 화면에서 고칠 수 있게 값은 보통 글자로 둡니다. 시각은 DB가 정합니다(두 PC의 시계 차이를 피함).

```sql
CREATE TABLE IF NOT EXISTS 번역 (
    원문 TEXT PRIMARY KEY,           -- titleBody 결과(일본어 제목)
    번역 TEXT NOT NULL,
    갱신 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', '+9 hours')),
    PC TEXT NOT NULL DEFAULT ''     -- 'mac' 또는 'windows'(process.platform으로)
);
CREATE INDEX IF NOT EXISTS 번역_갱신 ON 번역 (갱신);

CREATE TABLE IF NOT EXISTS 작품_조회 (
    키 TEXT PRIMARY KEY,             -- lib/cache.js getCacheKey: 'SSIS-001' 또는 'javdb:SSIS-001'
    품번 TEXT NOT NULL,
    출처 TEXT NOT NULL DEFAULT '',   -- data.source(JAVDB, JavLibrary 등)
    자료 TEXT NOT NULL,              -- lib/fetcher.js 결과 JSON 그대로
    조회일 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', '+9 hours')),
    PC TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS 품번_배우 (
    품번 TEXT PRIMARY KEY,
    배우 TEXT NOT NULL,              -- JSON 배열(일본어명), actress_names.json codes[품번]
    "av-wiki" TEXT NOT NULL DEFAULT '',   -- av-wiki에서 찾았으면 'true'(actress_names.json wiki)
    갱신 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', '+9 hours')),
    PC TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS 품번_배우_갱신 ON 품번_배우 (갱신);
```

표 하나에 종류별 키·값을 모으는 방법도 있지만, 번역을 Turso 화면에서 바로 고치기 어렵고 피드 표들과 이름 방식이 달라 따로 둡니다.

#### 3.2.2 모듈 `web/shared-cache.js`(새 파일)

`createSharedCache(envFile, { dataDir })` → `{ pull, push, lookup, flush }`. `web/feed.js:166-169`처럼 `.env`의 `TURSO_URL`·`TURSO_TOKEN`으로 `tursoRun`을 씁니다. 둘 중 하나라도 없으면 모든 함수가 아무것도 하지 않습니다(구글 시트로 되돌린 PC).

- **로컬 파일은 지금처럼 작업 사본**입니다. 화면과 폴더명은 지금처럼 로컬 파일만 동기 함수로 읽습니다(`translated`, `castOf`). DB는 그 파일을 채우거나 바깥으로 내보내기만 합니다.
- 표 만들기: 첫 호출 때 3.2.1의 `CREATE … IF NOT EXISTS`를 함께 보냅니다(읽는 행 0). 보기 전용 PC도 만들 수 있게 합니다(피드 표와 달리 폴더 정리 자료라서).
- **읽기 순서: 로컬 → DB → 사이트.**

| 자료 | 받기(pull) | 쓰기(push) |
|---|---|---|
| 번역 | `SELECT 원문, 번역, 갱신 FROM 번역 WHERE 갱신 >= ?`(지난번 받은 시각, 처음엔 전부). 로컬에 **없는 원문만** 더함 | `translateAndSave` 저장 직후 upsert(`ON CONFLICT(원문) DO UPDATE`, 다시 번역도 반영) |
| 품번_배우 | 같은 방식. 로컬 `codes`에 없는 품번만 더하고 `av-wiki`가 'true'면 `wiki`에도 | `actresses.js`가 `codes[code]`를 저장한 직후 upsert |
| 작품_조회 | 미리 받지 않음. 조회할 때 한 건씩(`lookup`) | 사이트 조회가 성공한 직후 upsert |

- 받은 시각은 `.env` 옆 `.shared-pulled.json`에 표마다 남깁니다(`.sheets-sent.json`처럼 git 제외). 같은 초에 쓴 줄을 놓치지 않게 `>=`로 받고, 로컬에 있으면 건너뛰므로 다시 받아도 같습니다.
- 받기 때: 서버를 켤 때(`server.listen`, `web/server.js:802`)와 폴더를 읽을 때(`readFolders` 205줄, `pullActresses` 옆). **기다리지 않습니다**(`.catch`로 기록만). 폴더 읽기 속도는 지금과 같습니다.
- 로컬 파일 쓰기는 각 파일의 주인 모듈에 함수를 하나씩 더해 맡깁니다.
  - `web/people.js`: `mergeTranslations(entries)` — `translation_cache.json`에 없는 키만 더하고, 거절 문구(`isRefusal`)와 한글이 없는 값은 버림. 파일이 바뀌면 `web/server.js:807`의 `watchFile`이 `refreshWorks`를 불러 `works.csv`도 따라 고쳐집니다.
  - `web/actresses.js`: `mergeCodes(rows)` — `codes`에 없는 품번만, `wiki` 합치기. 그리고 `createActresses`에 4번째 인자 `onCodes(code, names, wiki)`를 더해 79·90줄의 `save` 뒤에 부릅니다.
- **실패와 오프라인**: push는 먼저 `.shared-outbox.json`에 적고 보냅니다. 성공하면 지우고, 실패하면 남겨 두었다가 다음 push·pull 때 함께 보냅니다(5분 간격 재시도는 `gsheet.js`의 `RETRY`와 같게). 화면에는 오류를 띄우지 않고 서버 창에 한 줄만 씁니다. 토큰은 오류 메시지에서 가립니다(`gsheet.js` `request`처럼).
- **두 PC 동시 쓰기**: 모두 한 문장 upsert라 줄이 깨지지 않습니다. 같은 키를 동시에 쓰면 나중 것이 남습니다. 받는 쪽은 로컬에 이미 있으면 바꾸지 않으므로, 두 PC의 번역이 서로 다르게 남을 수 있습니다(같은 제목을 두 PC가 거의 동시에 번역할 때만). 이 경우는 드물고 해가 작아 그대로 둡니다.
- **끄는 법**: `.env`에 `AVDICT_SHARED_CACHE=off`이면 아무것도 하지 않습니다(되돌리기용).

#### 3.2.3 작품 조회 결과(`lookup`)

`lookup`(`web/server.js:243-251`)은 CLI를 자식 프로세스로 부르고, CLI가 `~/.config/javinfo/cache.json`을 7일 동안 씁니다(`lib/fetcher.js:400`). 서버에서 이렇게 감쌉니다.

1. `again`이 아니면 `getCache(code, source)`(`lib/cache.js`, 서버에서 import). 있으면 CLI를 부르지 않고 그 값으로 `{ status: 'found', data }`.
2. 없으면 `shared.lookup(키)`: `SELECT 자료, 조회일 FROM 작품_조회 WHERE 키 = ?`. 있고 조회일이 30일 안이면 `setCache`로 로컬에 넣고 그 값을 돌려줌(열린 결정 3).
3. 없으면 지금처럼 CLI. 결과가 `found`이면 `push('작품_조회', …)`.
4. `again`(다시 조회)은 1·2를 건너뛰고, 결과로 DB도 덮어씁니다.

`setCache`는 파일 전체를 다시 쓰므로 CLI 자식이 동시에 쓰면 한쪽이 사라질 수 있습니다. 지금도 CLI 여러 개가 동시에 돌면 같은 문제가 있고, 사라져도 다시 조회하면 되는 자료라 그대로 둡니다.

`describeWork`(551)와 `/api/lookup`, `translateTitle`, `renameItem`, `findActresses` 모두 `lookup`을 거치므로 이 한 곳만 고치면 됩니다.

#### 3.2.4 기존 파일 한 번 옮기기: `scripts/cache-to-turso.mjs`(새 파일)

- 사용: `node scripts/cache-to-turso.mjs [--dry]`. `.env`는 스크립트가 읽습니다(`scripts/fill-ko-names.mjs`와 같은 방식).
- 읽는 것: `data/translation_cache.json`(거절·한글 없는 값 제외), `~/.config/javinfo/cache.json`(기한이 지난 것도 넣고 `조회일`은 `cachedAt`), `data/actress_names.json`의 `codes`·`wiki`. `AVDICT_DATA`가 있으면 그 폴더.
- 쓰기: `INSERT … ON CONFLICT DO NOTHING`(먼저 들어간 것을 덮지 않음). 50줄씩 `tursoRun`, 매번 `저장 n/전체` 출력.
- 끝나면 표마다 "넣음 / 이미 있음 / 값이 달라 안 넣음" 수를 출력하고, 값이 다른 것은 `.feed-samples/cache-to-turso-다름.txt`(git 제외)에 남깁니다.
- 두 PC에서 각각 한 번 실행합니다. 다시 실행해도 결과가 같습니다.
- 쓰기 양: 맥 약 2,450줄. 무료 한도(월 쓰기 1,000만 줄) 안입니다.

#### 3.2.5 시험

- `test/shared-cache.test.js`(새 파일): `test/turso.test.js`의 가짜 Turso(node:sqlite)로
  - pull이 로컬에 없는 키만 더하고 있는 키는 그대로 둠, 거절 문구 버림
  - push 실패 → outbox에 남음 → 다음 호출에 보내고 지움
  - `TURSO_URL`이 없거나 `AVDICT_SHARED_CACHE=off`이면 아무 요청도 하지 않음
  - `lookup`: 로컬 있음 → DB 안 읽음, 로컬 없음·DB 있음 → `setCache` 후 반환, 30일 지난 DB 값 → CLI
- 옮기기 스크립트: `--dry`로 수만 확인 → 로컬 `turso dev` 복사본에 실제 실행 → 두 번째 실행에서 "넣음 0".
- 시험 서버(`PORT=4399 AVDICT_DATA=<복사본> AVDICT_ENV=<임시.env>`, 피드 DB는 `turso dev`)로: 복사본의 `translation_cache.json`에서 한 건을 지우고 켜면 다시 채워지는지, 새 번역이 `번역` 표에 들어가는지.
- `npm test` 전체.

### 3.3 윈도우 폴더 조회 결과를 DB에도 쓰기

| 결과 | 지금 | 이 설계 뒤 |
|---|---|---|
| 조회·배우명 찾기·이름 변경 기록 | `history.csv` → `작업 이력`(됨) | 같음 |
| 품번별 제목·배우·발매일·쓰리사이즈 | `works.csv` → `작품 목록` → `작품정보`(됨) | 같음 |
| 배우 한국어명·쓰리사이즈 | CSV ↔ `배우 정보` → `배우정보`(됨) | + 마스터 → `배우 정보` 빈 칸(3.1) |
| 제목 번역(사전) | 로컬만 | `번역` 표(3.2) |
| 사이트 조회 원본 | 로컬만 | `작품_조회` 표(3.2.3) |
| 품번별 배우(av-wiki, JAVDB) | 로컬만 | `품번_배우` 표(3.2) |
| 사이트별 쓰리사이즈, 자막 검색, 가린 제목 | 로컬만 | 로컬 그대로(2.2 판단) |

훅을 거는 곳(모두 결과를 돌려준 **뒤** 비동기, 실패해도 화면 결과는 같음):

| 곳 | 줄 | 할 일 |
|---|---|---|
| `web/server.js` 모듈 위쪽 | 66 근처 | `const shared = createSharedCache(ENV_FILE, { dataDir: DATA })` |
| `toKorean` | 59 | 3.1.3 마스터 먼저 |
| `lookup` | 243-251 | 3.2.3 |
| `translateAndSave` | 307 `store.saveTranslation` 다음 | `shared.push('번역', { 원문: title, 번역: ko })` |
| `createActresses` | 60 | 4번째 인자 `onCodes` → `shared.push('품번_배우', …)` |
| `readFolders` | 205 | `shared.pull().catch(…)`(기다리지 않음) |
| `server.listen` | 802-807 | 켤 때 `shared.pull()`, `shared.flush()` |

바뀌지 않는 것: 화면, API 응답 모양, 폴더명 규칙(`web/naming.js`), `mergeTable`, 동기화 일정, 보기 전용 막기 목록. 다른 PC에서 받은 번역·배우가 로컬에 더해지므로 **폴더명에 들어가는 값이 전보다 채워질 수는 있습니다**(이것이 목적).

### 3.4 구글 시트(`SHEETS_URL`)를 계속 쓸지

| 선택지 | 내용 | 평가 |
|---|---|---|
| 1. 지금대로: DB만, `SHEETS_URL`은 남김(추천) | 세 표는 Turso만. `SHEETS_URL`은 맥의 피드 사이트 목록·뮤즈 시트용으로 둠 | 코드 변경 없음. 이 문서의 설계와 충돌 없음 |
| 2. 시트와 DB 둘 다 | `createSheetSync`를 원격 둘로 | 추천하지 않음. `배우 정보`는 양방향인데 기준 사본이 PC당 하나라(`.sheets-base/`, 원격이 바뀌면 지움) 세 곳 합치기를 새로 만들어야 함. 시트를 보고 싶으면 대신 "Turso → 시트 한 방향 내보내기"(맥, 하루 한 번)를 붙임(`docs/turso-migration-plan.md` 5장 1) |
| 3. DB만, `SHEETS_URL` 지움 | Apps Script 코드도 정리 | 먼저 피드 사이트 목록(`뮤즈-사이트`)과 뮤즈 시트 합치기를 Turso로 옮겨야 함. 6장 I 결정과 같이 정함 |

## 4. 단계와 담당

| # | 단계 | 담당 | 먼저 끝나야 함 | 확인 |
|---|---|---|---|---|
| W1 | 역방향 트리거(3.1.1)와 시험(3.1.4 1~3), 실제 DB 설치 | 윈도우(오늘 저녁) | — | `npm test`, 설치 전후 수(3.1.4 4), 윈도우 지금 동기화 뒤 CSV에 ko 채워짐 |
| W2 | `web/shared-cache.js`, 훅(3.3 표), `people.js`·`actresses.js` 함수, `test/shared-cache.test.js` | 윈도우(오늘 저녁) | — | `npm test`, 시험 서버(3.2.5) |
| W3 | 3.1.3(배우명 찾기 때 마스터 먼저, `guessed` 넓히기) | 윈도우(오늘 저녁, 시간이 남으면) | W1 | 시험 서버에서 CSV에 없는 배우를 배우명 찾기 → agy 대신 마스터 ko, `추정` 표시 |
| W4 | `scripts/cache-to-turso.mjs`, 윈도우 파일 옮기기 | 윈도우 | W2 | `--dry` → 실제 → 두 번째 실행 "넣음 0" |
| W5 | `README_kr.md`(공유 캐시, `AVDICT_SHARED_CACHE`), `.gitignore`(`.shared-pulled.json`, `.shared-outbox.json`), 이 문서 6장 상태 고치기, 커밋·푸시, `docs/HANDOFF.md` "맥이 할 일"에 M1 적기 | 윈도우 | W1~W4 | `git status`에 비밀 파일 없음 |
| M1 | `git pull`, 서버 다시 켜기, `node scripts/cache-to-turso.mjs`로 맥 파일(번역 1,591, 조회 837, 품번 18) 옮기기 | 맥 | W5 | 스크립트 수, 윈도우에서 맥이 번역한 제목이 다시 번역되지 않음 |
| M2 | 맥 화면 계획 1~6단계(8장) | 맥 | M1 | 각 단계 문서 |
| U | 열린 결정(7장) | 사용자 | — | — |

W1과 W2는 서로 기다리지 않습니다. 시간이 모자라면 W1만 끝내도 "140여 명을 윈도우 폴더명에"의 기존 배우 몫은 됩니다.

## 5. 위험과 되돌리기

| 위험 | 막는 법 | 되돌리기 |
|---|---|---|
| 트리거 순환 | `WHEN OLD.ko = ''` 조건 + `recursive_triggers` 기본 OFF, 시험에서 이력 0줄 확인 | `DROP TRIGGER "배우정보_역채움"; DROP TRIGGER "배우정보_역채움_추가";`. 채운 값은 `배우 정보`에 남음(빈 칸이었던 곳만이라 잃는 값 없음) |
| 잘못된 추정 한국어명이 폴더명에 들어감 | source로 `추정` 표시(3.1.3), 값이 있는 칸은 덮지 않음 | CSV나 Turso에서 고치면 다음 동기화로 퍼짐 |
| CSV에서 일부러 지운 ko가 재설치 때 다시 채워짐 | 재설치는 드묾 | 다시 지움. 필요하면 설치 문장을 빼고 트리거만 둠 |
| 공유 캐시 때문에 폴더 조회가 느려짐 | 받기는 기다리지 않음. 조회 때 DB는 1건 읽기 | `.env`에 `AVDICT_SHARED_CACHE=off` |
| DB 장애·보관(archive)·한도 | 실패해도 로컬로 동작, outbox에 남김 | 그대로 쓰다가 풀리면 자동으로 보냄. 보관은 `turso group unarchive tokyo` |
| 옮기기 스크립트가 다른 PC 값을 덮음 | `ON CONFLICT DO NOTHING` | 표를 지우고(`DROP TABLE 번역` 등) 다시 옮기기. 로컬 파일은 건드리지 않으므로 원본은 남음 |
| 시험 중 실제 자료를 바꿈 | 시험 서버와 복사본(`.claude/COMMON_MISTAKES.md` 3) | `actress_sizes.csv`는 `backup/`에 하루 하나씩 남음 |

## 6. 진행 상황

| # | 상태 | 비고 |
|---|---|---|
| 설계 | 끝남(2026-12-18, 맥) | 이 문서 |
| W1~W5 | 안 함 | |
| M1, M2 | 안 함 | |

## 7. 열린 결정(사용자)

1. **CSV에 없는 배우**: 3.1.3처럼 배우명 찾기 때만 마스터에서 받을지(추천), 마스터의 한국어명 있는 배우를 모두 `배우 정보`에 새 줄로 넣을지(CSV와 folder-renamer 목록이 수천 줄로 커짐).
2. **쓰리사이즈도 역방향으로 채울지**: 마스터 sizes 일부는 피드 글에서 읽은 값입니다. 추천은 모양 검사를 거쳐 채움.
3. **DB 조회 결과를 며칠까지 믿을지**: 추천 30일(로컬은 7일). 기한 없이 쓰고 "다시 조회"로만 새로 받는 방법도 있습니다.
4. **`(읽기 변환)`도 폴더 정리 화면에서 `추정`으로 볼지**: 추천 예(지금은 `(AI 발음)`만).
5. **`SHEETS_URL`**: 3.4 선택지 1(추천), 2, 3.
6. **나중에 공유할 것**: `size_lookups.json`, `uncensored.json`을 다음 단계에서 공유할지.

## 8. 맥 쪽 계획(별도 진행, 요약)

맥은 폴더 대신 품번·배우명 하나로 조회하고 결과를 DB에 넣습니다.

1. JAV 포털에서 글이 없는 배우·품번도 열리게 함
2. 품번 상세 화면
3. JAV 포털 > **조회** 메뉴(품번 또는 배우명 입력)
4. 공통 수집 함수 `collectWork(품번)`, `collectActor(배우명)`: 조회 탭과 `describeWork`(`web/server.js:551`)의 두 벌 로직을 하나로. 결과는 마스터 `작품정보`·`배우정보`(빈 칸만)와 3.2의 공유 표에 씀
5. 맥의 폴더 탭 숨김(`.env` 설정 하나)
6. 작업 현황 화면

3.2의 `web/shared-cache.js`를 맥도 같이 쓰므로, 4단계는 W2가 끝난 뒤 시작합니다.
