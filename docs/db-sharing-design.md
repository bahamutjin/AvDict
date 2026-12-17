# 맥 수집 전용 + DB 공유 설계

> 2026-12-18 작성(맥). 코드는 아직 고치지 않았습니다. 윈도우의 Claude는 0장, 1장, 4장을 읽고 4장의 1단계(W1+W3)부터 진행합니다.
> **2026-12-18 검증 반영(재현 시험)**: 문서의 SQL과 `scripts/turso-master.sql`을 node:sqlite로 돌려 찾은 문제(역채움이 맥의 수정을 되돌림, 마스터 source 덮어쓰기, 140여 명 대부분이 `배우 정보`에 없음, 공유 캐시가 윈도우 결과를 바꿈)를 고쳤습니다. 3.1의 SQL은 재현 시험을 통과한 문안입니다. 사용자 결정(같은 날): 공유 캐시는 **번역만**, 작품 조회 결과·품번별 배우는 공유하지 않음(나중 검토).
> 줄 번호는 이 문서를 고친 때의 `main` 기준입니다. 코드가 바뀌었으면 함수 이름으로 찾습니다.

## 0. 먼저 알아 둘 사실(사용자 이해와 다른 점)

**윈도우는 지금 구글 시트에 쓰지 않습니다. Turso에만 씁니다.**

- `web/gsheet.js`의 `url()`(166줄)은 `.env`에 `TURSO_URL`이 있으면 Turso 주소를 먼저 돌려주고, 그때는 `SHEETS_URL`을 보지 않습니다. 시트와 Turso에 함께 쓰는 길은 코드에 없습니다.
- 윈도우 `.env`에는 2026-12-17에 `TURSO_URL`·`TURSO_TOKEN`을 넣었습니다(`docs/turso-migration-plan.md` 6장 H, `docs/windows-viewer.md` 3.3). 그 뒤로 두 PC 모두 `작업 이력`·`작품 목록`·`배우 정보`를 Turso의 같은 이름 표에 씁니다.
- 그래서 구글 시트의 이 세 장은 2026-12-17 마지막 동기화 상태에서 멈춰 있습니다.
- `SHEETS_URL`을 아직 쓰는 곳은 두 군데뿐이고 둘 다 맥만 합니다: 피드 사이트 목록 읽기(`/api/feed-sites`, `web/server.js:714`의 `readSheet('뮤즈-사이트')`)와 뮤즈 시트 합치기(`syncMuse`, `web/server.js:515-532`). 보기 전용 PC는 둘 다 막혀 있습니다(`WRITES` 54-55줄을 `handlerOf`가 막음 746줄, 뮤즈 타이머는 `server.listen` 안 814-815줄).
- **사용자가 윈도우에서 확인함(2026-12-18)**: 윈도우도 폴더 조회 결과를 Turso에 저장하고, 피드 내용은 DB에 넣지 않습니다. 위 코드 분석과 같습니다. 피드를 넣지 않는 것은 보기 전용 설정(`AVDICT_ROLE=viewer`)이 피드 수집·저장 API를 막기 때문이며 의도한 동작입니다.

따라서 "윈도우가 폴더 조회 결과를 DB에도 쓰게"는 **작업 이력·작품 목록·배우 정보는 이미 됩니다.** 빠진 것은 PC 로컬 번역 파일과 마스터 → 윈도우 방향입니다. 이 문서는 그 둘을 채웁니다.

## 1. 한 장 요약

| PC | 역할 |
|---|---|
| 맥 | 수집 전용: 사이트 글·작품·배우를 긁어 Turso에 넣음(피드, 가슴, 한국어명 채우기). **피드 표에 쓰는 PC는 맥뿐**. 폴더 조회 탭은 숨길 예정(8장) |
| 윈도우 | 지금처럼 폴더 품번 조회·폴더명 변경 + JAV 포털 보기(`AVDICT_ROLE=viewer`). Turso에는 폴더 정리 자료(`작업 이력`·`작품 목록`·`배우 정보`, 이 설계 뒤 `번역` 표)만 쓰고 피드 표는 읽기만 함 |
| Turso `avdict` | 유일한 원본. 로컬 파일은 작업 사본 |

```
            [맥: 수집]                                   [윈도우: 폴더 정리]
  사이트 글·작품·배우 ──직접 씀──▶ 마스터 배우정보 ◀──트리거── 배우 정보(동기화 표) ◀─양방향─▶ actress_sizes.csv
  fill-ko-names·oppai ─직접 씀──▶ 마스터 작품정보 ◀──트리거── 작품 목록 ◀─한 방향── works.csv ◀── history.csv
                                       │  │                    작업 이력 ◀─한 방향── history.csv
                                       │  │ (3.1.1 트리거) 빈 칸·사본 칸만 ──▶ 배우 정보 ──다음 동기화──▶ CSV ──▶ 폴더명
                                       │  └─(3.1.3) 처음 보는 배우를 등록할 때 마스터 값으로 ──▶ CSV 새 줄
  (3.2)  번역 표  ◀── 서버 켤 때 한 번 맞추기 + 새 번역 바로 쓰기 ──▶  두 PC의 translation_cache.json
```

새로 만드는 것은 세 가지입니다.

1. **역방향 채우기(W1)**: 마스터 `배우정보`의 ko·sizes를 `배우 정보` 대표 줄의 빈 칸(또는 마스터 사본인 칸)에 넣는 트리거. 윈도우는 다음 배우 정보 동기화 때 CSV로 받습니다. **이미 CSV에 있는 배우 몫이고, 주로 sizes를 채웁니다**(아래).
2. **등록할 때 마스터 먼저(W3, 필수)**: 처음 보는 배우를 agy로 추정하기 전에 마스터 `배우정보`를 봅니다. **맥이 채운 한국어명 140여 명은 대부분 이 길로만 윈도우에 갑니다.** 지금 있는 덮어쓰기 문제(3.1.2 S2)도 이것으로 막습니다.
3. **번역 공유(W2)**: `번역` 표 하나와 모듈 `web/shared-cache.js`. 서버를 켤 때 한 번 맞추고, 새 번역은 바로 씁니다. 작품 조회 결과·품번별 배우는 윈도우 폴더 조회 결과를 바꾸므로 공유하지 않습니다(사용자 결정, 부록 A에 나중 검토로 남김).

**140여 명이 어느 길로 가는지(맥 기준 사본 `.sheets-base/배우 정보.csv`, 1,067줄)**: ko가 빈 줄은 3줄, sizes가 빈 줄은 108줄입니다. 즉 W1은 기존 배우의 ko를 거의 채우지 않고 주로 sizes를 채웁니다. 140여 명은 대부분 피드에서 온 배우로 `배우 정보`에 줄이 없어서, 윈도우 폴더에 처음 나올 때 W3로 갑니다.

## 2. 지금 데이터 흐름

### 2.1 Turso로 가는 것

| 자료 | 로컬 | Turso 표 | 방향 | 코드 |
|---|---|---|---|---|
| 작업 이력 | `data/history.csv` | `작업 이력` | 로컬 → DB, 바뀐 묶음만 60초 뒤 | `web/server.js:67`, `web/gsheet.js` `push` |
| 작품 목록 | `data/works.csv`(history에서 만듦, `refreshWorks` 174-184) | `작품 목록` → 트리거 → `작품정보` | 로컬 → DB | 같음 |
| 배우 정보 | `actress_sizes.csv`(맥은 folder-renamer 것) | `배우 정보` → 트리거 → `배우정보` | 양방향(`mergeTable`, `web/gsheet.js:44-140`). 바뀐 칸은 칸마다 `UPDATE`, 새 줄은 `INSERT`(`web/turso.js:192-197`) | `web/server.js:68-75`, 폴더를 고를 때 `pullActresses`(189) |
| 피드·가슴·작품·배우 프로필 | 없음(이미지는 `data/feed`, Syncthing) | `게시글`, `가슴`, `배우정보`, `작품정보` 등 | 맥 → DB 직접 | `web/feed.js`(`saveWorks`·`fillEmpty` 1100-1125, 285줄), `scripts/fill-ko-names.mjs`, `scripts/oppai.mjs` |

마스터 `배우정보.source`는 **한국어명의 출처**입니다(`scripts/fill-ko-names.mjs`가 `(읽기 변환)`·`(커뮤니티 표기)`·`(AI 발음)`을 적고, 피드 화면 `web/feed-people.js:43-44`가 `(읽기 변환)`·`(AI 발음)`이면 "추정"을 붙임). CSV의 source는 쓰리사이즈 출처(`(minnano)` 등)로도 쓰입니다. 두 뜻이 한 칸에 섞여 있어 3.1.1에서 정방향 트리거를 함께 고칩니다.

### 2.2 PC 로컬에만 있는 것(맥 2026-12-18 기준 개수)

| 파일 | 내용 | 맥 | 쓰는 곳 | 공유 판단 |
|---|---|---|---|---|
| `data/translation_cache.json` | 일본어 제목 → 한국어 번역 | 1,591건, 417KB | `web/people.js` `translated`·`saveTranslation`(188-197), `web/server.js:307` | **공유(W2)**. 번역은 AI 사용량이 들고, 같은 제목을 두 PC가 다시 번역할 이유가 없음. `works.csv`·폴더명 제목의 근원 |
| `~/.config/javinfo/cache.json` | 품번별 사이트 조회 결과(제목, 배우, 발매일, 커버, 스크린샷 주소). 7일 지나면 다시 조회 | 837건, 764KB | `lib/cache.js`, `lib/fetcher.js:400-401`(CLI 자식 프로세스) | **로컬(사용자 결정, 나중 검토)**. 공유하면 윈도우가 맥이 받은 출처의 제목·배우를 쓰게 됨(3.3.1) |
| `data/actress_names.json` | `codes`(품번 → 일본어 배우명), `wiki`(av-wiki에서 찾은 품번), `names`(예전 이름 자료) | codes 18, names 0 | `web/actresses.js` `save`(55), 79·90줄 | **로컬(사용자 결정, 나중 검토)**. `castOf`가 `own.codes`를 먼저 써서(`web/actresses.js:30`) 공유하면 이미 정리한 폴더의 배우가 달라질 수 있음 |
| `data/size_lookups.json` | 배우별 사이트마다 읽은 쓰리사이즈, 고른 값 | 80명 | `web/people.js` `recordLookup` | **로컬(다음에)**. 고른 값은 이미 CSV → `배우 정보`로 감. 사이트별 값은 "다른 값 고르기" 목록에만 씀 |
| `data/subtitles.json` | 품번별 subtitlecat 검색 결과 | 32건 | `web/subtitlecat.js` | **로컬**. 7일마다 다시 찾는 자료이고 적음 |
| `data/uncensored.json` | 가린 단어를 되살려 번역한 품번 | 맥에 없음 | `web/server.js` `uncensored` | **로컬(다음에)**. 점검 탭의 "가린 제목" 표시에만 씀. 열린 결정 4 |
| `data/library.json` | 배우별 모아보기 폴더 위치 | 맥에 없음 | `web/library.js` | **로컬**. PC 경로 |
| `.sheets-sent.json`, `.sheets-base/` | 동기화 상태 | PC마다 | `web/gsheet.js` | **로컬**(설계상 PC별) |
| `~/.config/javinfo/config.json` | CLI 설정 | | `lib/cache.js` | 로컬 |

### 2.3 이어지지 않는 곳

- 마스터 `배우정보` → `배우 정보` 방향이 없습니다. 맥이 2026-12-18에 채운 한국어명 140여 명(source `(읽기 변환)`, `(AI 발음)`, `(커뮤니티 표기)`, `(수동 편집)`)은 윈도우 CSV에 오지 않아 폴더명에 쓰이지 않습니다. 대부분은 `배우 정보`에 줄이 없는 피드 배우입니다(1장).
- 폴더 없이 하는 조회(맥 계획의 조회 메뉴)는 `history.csv`에 남지 않으므로 `작품 목록`에도 가지 않습니다. 이것은 맥 쪽 공통 수집 함수가 마스터에 직접 씁니다(8장).
- `describeWork`(`web/server.js:553-563`)와 조회 탭 순서(`web/index.html:875-1000`)가 두 벌입니다. 맥 쪽 계획 4단계에서 합칩니다.

## 3. 설계

### 3.1 역방향 채우기: 마스터 `배우정보` → `배우 정보` → CSV

**어디에: 트리거(`scripts/turso-master.sql`)로 합니다.**

| 방법 | 장점 | 단점 |
|---|---|---|
| 트리거(추천) | 마스터에 쓰는 모든 곳(피드, `fill-ko-names`, `oppai`, Turso 웹 화면)에 한 번에 걸림. 윈도우 동기화 코드 변경 없음. 기존 설치 스크립트로 넣고 기존 시험(`test/turso-master.test.js`)에 붙일 수 있음 | 정방향 트리거와 서로 부르므로 조건을 조심해야 함(3.1.2) |
| 동기화 때 SQL 한 줄(`web/turso.js` 읽기 전에 `UPDATE`) | 순환 걱정 없음 | 두 PC 코드를 모두 고쳐야 하고, 동기화할 때마다 두 표를 다 읽음 |
| 맥 스크립트 | 단순 | 잊으면 안 됨. 자동이 아님 |

**규칙**

- `배우 정보`의 칸이 **빈 칸이거나 바뀌기 전 마스터 값과 같을 때만** 새 마스터 값을 넣습니다. 바뀌기 전 마스터 값과 같다는 것은 그 칸이 마스터의 사본(역채움으로 받았거나 CSV가 마스터에 올린 값)이라는 뜻이라, 맥이 고친 값을 따라가게 합니다. 사본이 아닌 값(사용자가 CSV에서 다르게 적은 값)은 건드리지 않습니다(사용자 결정 "값이 있는 칸은 덮지 않음"과 같음).
- sizes는 `B숫자…-W숫자-H숫자` 모양일 때만 넣습니다.
- 같은 ja의 **대표 줄 하나만** 채웁니다. 대표 줄은 정방향 트리거와 같은 기준: `used='true'` 먼저, 그다음 작은 `_r`.
- **바꿀 것이 없으면 대표 줄을 UPDATE하지 않습니다**(WHERE에 같은 조건). 그냥 UPDATE하면 정방향 `배우정보_수정`이 매번 걸려 CSV 값(특히 source)으로 마스터를 다시 씁니다.
- `source`: ko를 채우는 줄의 `sizes`가 빈 칸이고 `source`가 `''`·`(AvDict)`·바뀌기 전 마스터 source일 때만 마스터 source로 바꿉니다. 사이즈가 있는 줄의 source(쓰리사이즈 출처)는 덮지 않습니다.
- `updated`는 바꾸지 않습니다.
- `배우 정보`에 없는 배우는 새 줄을 만들지 않습니다(CSV가 피드 배우 수천 명으로 커지는 것을 막음). 대신 3.1.3.
- **정방향 트리거도 고칩니다**: CSV가 ko를 바꾸지 않았고 마스터 source가 한국어명 출처(`(AI 발음)`·`(읽기 변환)`·`(커뮤니티 표기)`·`(수동 편집)`)이면 마스터 source를 그대로 둡니다. 고치지 않으면 사이즈가 있는 줄에 ko가 역채움될 때 마스터 source가 `(AI 발음)` → `(minnano)`로 바뀌어 피드의 "추정" 표시가 사라집니다(재현함, 3.1.2 M2).

#### 3.1.1 SQL(`scripts/turso-master.sql`)

블록은 기존처럼 `-- ;;`로 나눕니다. `-- 동기화: 배우 정보` 꼬리표는 **블록의 첫 줄**에 있어야 `scripts/turso-master.mjs`가 동기화 표가 없을 때 건너뜁니다(`sql.match(/^-- 동기화: (.+)/)`).

**(가) 정방향 트리거 고치기.** `배우정보_추가`(62줄)와 `배우정보_수정`(90줄)의 같은 줄 두 곳을 바꿉니다.

```sql
-- 지금
        source = coalesce(nullif(excluded.source, ''), source),
-- 바꿀 문안: CSV가 ko를 바꾸지 않았고 마스터 source가 한국어명 출처이면 그대로 둔다.
        source = CASE WHEN "배우정보".ko <> '' AND coalesce(nullif(excluded.ko, ''), "배우정보".ko) = "배우정보".ko
            AND "배우정보".source IN ('(AI 발음)', '(읽기 변환)', '(커뮤니티 표기)', '(수동 편집)')
            THEN "배우정보".source ELSE coalesce(nullif(excluded.source, ''), "배우정보".source) END,
```

DO UPDATE 안의 식은 모두 바꾸기 전 행을 봅니다. 기존 시험 13개는 이 문안으로도 통과합니다(재현 확인).

**(나) 파일 맨 끝에 추가.** `배우정보_역채움_추가`는 반드시 **파일 맨 끝**(정방향 `배우정보_추가`보다 뒤)에 둡니다. SQLite는 같은 때의 트리거를 **나중에 만든 것부터** 실행하므로, 그래야 역채움이 먼저 실행됩니다. 순서가 반대면 정방향이 새 줄의 `(AvDict)`로 마스터 source를 먼저 덮습니다((가)를 넣으면 이 경우도 막히지만, 순서 시험을 하나 둡니다).

```sql
-- ;;
DROP TRIGGER IF EXISTS "배우정보_역채움";

-- ;;
-- 동기화: 배우 정보
-- 마스터 ko·sizes가 바뀌면 동기화 표 대표 줄에 넣는다. 그 칸이 빈 칸이거나 바뀌기 전 마스터 값과 같을 때만
-- (같으면 마스터의 사본으로 본다). 바꿀 것이 없으면 대표 줄을 건드리지 않는다(정방향 트리거가 다시 걸리지 않게).
CREATE TRIGGER "배우정보_역채움"
AFTER UPDATE OF ko, sizes ON "배우정보"
WHEN (OLD.ko <> NEW.ko AND NEW.ko <> '')
    OR (OLD.sizes <> NEW.sizes AND NEW.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*')
BEGIN
    UPDATE "배우 정보" SET
        ko = CASE WHEN NEW.ko <> '' AND coalesce(ko, '') IN ('', OLD.ko) THEN NEW.ko ELSE ko END,
        sizes = CASE WHEN NEW.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*' AND coalesce(sizes, '') IN ('', OLD.sizes)
            THEN NEW.sizes ELSE sizes END,
        source = CASE WHEN NEW.ko <> '' AND coalesce(ko, '') <> NEW.ko AND coalesce(ko, '') IN ('', OLD.ko)
            AND coalesce(sizes, '') = '' AND coalesce(source, '') IN ('', '(AvDict)', OLD.source) AND NEW.source <> ''
            THEN NEW.source ELSE source END
    WHERE _r = (SELECT _r FROM "배우 정보" WHERE ja = NEW.ja ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1)
        AND ((NEW.ko <> '' AND coalesce(ko, '') <> NEW.ko AND coalesce(ko, '') IN ('', OLD.ko))
            OR (NEW.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*' AND coalesce(sizes, '') <> NEW.sizes
                AND coalesce(sizes, '') IN ('', OLD.sizes)));
END;

-- ;;
-- 동기화: 배우 정보
-- 설치할 때 한 번: 대표 줄의 빈 칸만 마스터 값으로 채운다(다시 실행해도 같은 결과).
UPDATE "배우 정보" SET
    ko = CASE WHEN coalesce(ko, '') = '' THEN coalesce((SELECT m.ko FROM "배우정보" AS m WHERE m.ja = "배우 정보".ja), '') ELSE ko END,
    sizes = CASE WHEN coalesce(sizes, '') = ''
            AND coalesce((SELECT m.sizes FROM "배우정보" AS m WHERE m.ja = "배우 정보".ja), '') GLOB 'B[0-9]*-W[0-9]*-H[0-9]*'
        THEN (SELECT m.sizes FROM "배우정보" AS m WHERE m.ja = "배우 정보".ja) ELSE sizes END,
    source = CASE WHEN coalesce(ko, '') = '' AND coalesce(sizes, '') = '' AND coalesce(source, '') IN ('', '(AvDict)')
            AND coalesce((SELECT m.ko FROM "배우정보" AS m WHERE m.ja = "배우 정보".ja), '') <> ''
            AND coalesce((SELECT m.source FROM "배우정보" AS m WHERE m.ja = "배우 정보".ja), '') <> ''
        THEN (SELECT m.source FROM "배우정보" AS m WHERE m.ja = "배우 정보".ja) ELSE source END
WHERE _r = (SELECT r2._r FROM "배우 정보" AS r2 WHERE r2.ja = "배우 정보".ja ORDER BY coalesce(r2.used, '') = 'true' DESC, r2._r LIMIT 1)
    AND EXISTS (SELECT 1 FROM "배우정보" AS m WHERE m.ja = "배우 정보".ja
        AND ((coalesce("배우 정보".ko, '') = '' AND m.ko <> '')
            OR (coalesce("배우 정보".sizes, '') = '' AND m.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*')));

-- ;;
DROP TRIGGER IF EXISTS "배우정보_역채움_추가";

-- ;;
-- 동기화: 배우 정보
-- 새 줄이 들어오면 대표 줄일 때 빈 칸을 마스터 값으로 채운다.
-- AFTER INSERT 트리거는 나중에 만든 것이 먼저 실행되므로 이 트리거는 파일 맨 끝에 둔다(정방향 "배우정보_추가"보다 먼저 실행).
CREATE TRIGGER "배우정보_역채움_추가"
AFTER INSERT ON "배우 정보"
WHEN NEW._r = (SELECT _r FROM "배우 정보" WHERE ja = NEW.ja ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1)
    AND EXISTS (SELECT 1 FROM "배우정보" AS m WHERE m.ja = NEW.ja
        AND ((coalesce(NEW.ko, '') = '' AND m.ko <> '')
            OR (coalesce(NEW.sizes, '') = '' AND m.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*')))
BEGIN
    UPDATE "배우 정보" SET
        ko = CASE WHEN coalesce(ko, '') = '' THEN (SELECT m.ko FROM "배우정보" AS m WHERE m.ja = NEW.ja) ELSE ko END,
        sizes = CASE WHEN coalesce(sizes, '') = ''
                AND (SELECT m.sizes FROM "배우정보" AS m WHERE m.ja = NEW.ja) GLOB 'B[0-9]*-W[0-9]*-H[0-9]*'
            THEN (SELECT m.sizes FROM "배우정보" AS m WHERE m.ja = NEW.ja) ELSE sizes END,
        source = CASE WHEN coalesce(ko, '') = '' AND coalesce(sizes, '') = '' AND coalesce(source, '') IN ('', '(AvDict)')
                AND (SELECT m.ko FROM "배우정보" AS m WHERE m.ja = NEW.ja) <> ''
                AND (SELECT m.source FROM "배우정보" AS m WHERE m.ja = NEW.ja) <> ''
            THEN (SELECT m.source FROM "배우정보" AS m WHERE m.ja = NEW.ja) ELSE source END
    WHERE _r = NEW._r;
END;
```

설치 문장은 `UPDATE … FROM` 대신 정방향 트리거와 같은 상관 서브쿼리로 썼습니다(SQLite 판에 따른 분기 없음).

#### 3.1.2 순환과 서로 부르기

순서: 마스터 UPDATE → `배우정보_역채움`이 `배우 정보` 대표 줄 UPDATE → 정방향 `배우정보_수정`이 마스터에 upsert → 마스터 AFTER UPDATE.

- 두 번째 마스터 UPDATE에서는 값이 같으므로 `OLD.ko <> NEW.ko`가 거짓입니다. `WHEN`에서 끝납니다. 또 SQLite 기본값 `recursive_triggers=OFF`라 이미 실행 중인 `배우정보_역채움`은 다시 걸리지 않습니다.
- 윈도우가 CSV ko를 A→B로 고치면: 정방향이 마스터를 B로 → 역채움 WHEN은 참이지만 대표 줄 ko가 이미 B라 WHERE에서 걸러져 UPDATE 0줄.
- **"변경이력 0줄"만으로는 안전하다고 할 수 없습니다.** `배우정보_기록`은 ko·sizes만 남기므로 source 덮어쓰기(아래 M2)는 이력에 보이지 않습니다. 시험에서 마스터 source도 직접 비교합니다(3.1.4).

재현 시험에서 찾아 이 문안으로 고친 경우(`/private/tmp/claude-501/s/210653790838/scratchpad/v2/sim4.mjs`):

| # | 경우 | 고치기 전 | 고친 문안 |
|---|---|---|---|
| S3 | 마스터 `''`→`추정` 역채움 → 맥이 `고침`으로 수정 → 윈도우가 그 배우의 sizes·source만 고침 | 맥 수정이 `배우 정보`에 안 가고(`OLD.ko=''` 거짓), 정방향이 마스터를 `추정`으로 되돌림 | 사본 칸(`= OLD.ko`)이라 `고침`이 전달되고 마스터는 `고침`·`(수동 편집)` 유지 |
| M2 | 사이즈 있는 줄(`(minnano)`)에 ko 역채움 | 마스터 source `(AI 발음)` → `(minnano)` | (가) 정방향 고침으로 `(AI 발음)` 유지 |
| M2 | 바꿀 것이 없는 마스터 수정 | 대표 줄을 매번 UPDATE해 정방향이 걸림 | WHERE에서 걸러 UPDATE 0줄 |
| S2 | 윈도우가 처음 보는 배우를 agy 이름으로 등록(`web/actresses.js:62` `register`, `web/people.js:81` 새 줄 `used='true'`) | 다음 동기화의 `INSERT`에서 정방향 `배우정보_추가`가 `ko = coalesce(nullif(excluded.ko,''), ko)`로 맥이 다듬은 마스터 ko를 agy 추정으로 덮음 | **SQL로는 막지 않습니다.** 새 줄에 이미 ko가 있으므로 트리거로는 어느 쪽이 맞는지 모릅니다. W3(3.1.3)가 등록할 때 마스터 값을 쓰게 해서 막습니다. 그래서 W3는 W1과 같은 순위입니다 |

남는 한계(그대로 둠): CSV 대표 줄의 ko가 마스터와 **다르게** 남아 있으면(사용자가 CSV에서 다르게 적음), 맥이 마스터를 고쳐도 그 줄은 따라가지 않고, 윈도우가 그 줄의 다른 칸을 고치는 순간 정방향이 마스터를 CSV 값으로 되돌립니다. 지금도 같은 동작(CSV 우선)이고 사용자 결정과 맞습니다.

#### 3.1.3 CSV에 없는 배우: 등록할 때 마스터 먼저(W3, 필수)

윈도우 폴더에 처음 보는 배우가 나오면 지금은 agy로 발음을 추정합니다(`web/server.js:59` `toKorean`, `web/actresses.js` `fillKorean` 103). 그 앞에서 마스터를 봅니다.

- `web/server.js:59` `toKorean(ja)`: Turso가 설정돼 있으면 `SELECT ko, sizes, source FROM 배우정보 WHERE ja = ?`(1행 읽기). ko가 있으면 그 값을, 없으면 지금처럼 agy(source `(AI 발음)`).
- 돌려주는 값을 `{ ko, sizes, source }`로 넓힙니다. 부르는 곳 세 군데를 함께 고칩니다: `web/actresses.js` `fillKorean`(103-108)·`register`(62), `web/server.js:497` `linkNames`의 `store.add(main, ko || await toKorean(main), !ko)`.
- `web/people.js` `add`(84): `add(ja, ko, guessed)`를 **`add(ja, ko, { source, sizes })`**로 바꿔, 새 줄의 source에 **마스터 source를 그대로** 넣고 sizes도 넣습니다. agy로 정했으면 source `(AI 발음)`. 새 줄에 `(AI 발음)`이나 `(AvDict)`를 적으면 정방향 트리거가 마스터 source(`(수동 편집)`·`(커뮤니티 표기)`·`(읽기 변환)`)를 덮습니다(`web/people.js:86`).
- 새 줄은 그대로 `배우 정보`로 올라가고, 값이 마스터와 같으므로 정방향 트리거가 마스터를 바꾸지 않습니다. 남은 빈 칸은 3.1.1의 `배우정보_역채움_추가`가 채웁니다.
- `web/people.js:59`: `guessed` 판정을 `(AI 발음)` 하나에서 `(AI 발음)`·`(읽기 변환)` 둘로 넓힙니다(`web/kana-ko.js`의 `SOURCE_AI`, `SOURCE_RULE`). 피드 화면(`web/feed-people.js:43-44`)은 이미 둘 다 "추정"으로 봅니다.
- DB에 닿지 못하면 조용히 agy로 넘어갑니다(지금 동작).

#### 3.1.4 시험

1. `test/turso-master.test.js`(node:sqlite)에 추가. 아래는 모두 `/private/tmp/claude-501/s/210653790838/scratchpad/v2/sim4.mjs`에서 이 문안으로 통과한 경우입니다(옮겨 쓰면 됨).
   - 마스터 ko를 `''`→값으로 바꾸면 `배우 정보` 대표 줄의 빈 ko만 채워지고, 대표가 아닌 줄과 다른 값이 있는 줄은 그대로.
   - **S3**: `''`→`추정`(역채움) → 마스터 `고침`·`(수동 편집)` → `배우 정보`도 `고침`·`(수동 편집)` → 그 줄의 sizes·source를 고쳐도 마스터 ko `고침`, source `(수동 편집)`. 이력은 `추정→고침` 1줄.
   - **M2**: 사이즈·`(minnano)`가 있는 줄에 ko 역채움 → `배우 정보` source `(minnano)` 그대로, **마스터 source `(AI 발음)` 그대로**(이력이 아니라 값을 비교).
   - 바꿀 것이 없는 마스터 수정(대표 줄 값이 OLD와 다름) → `배우 정보` UPDATE 0줄(시험용 AFTER UPDATE 기록 트리거로 셈).
   - 사이즈가 있는 줄의 source는 그대로, `(AvDict)`·빈 source는 마스터 source로.
   - 모양이 다른 sizes(`88cm`)는 넣지 않음.
   - 역채움 뒤 `배우정보_변경이력` 0줄, 마스터 값 그대로.
   - 새 `배우 정보` 줄(ko 빈 칸, `(AvDict)`)이 마스터 ko·sizes·source로 채워지고 마스터 source는 그대로.
   - **실행 순서**: `배우정보_역채움_추가`를 정방향보다 먼저 만든 DB에서는(고치기 전 정방향과 함께) 마스터 source가 `(AvDict)`로 덮이는 것을 확인해, 파일 끝에 두는 이유를 시험으로 남김.
   - 윈도우가 CSV ko를 A→B로 고치면 마스터 B, CSV source도 마스터로 감(기존 시험 `source='자료'`와 같은 동작).
   - 설치 문장을 두 번 실행해도 결과가 같고, 마스터 source가 그대로.
2. `npm test` 전체.
3. 로컬 `turso dev`로 `node scripts/turso-master.mjs <임시.env>` 설치가 되는지(`.claude/QUICK_START.md`). **`turso-master.mjs`는 `TURSO_TOKEN`이 비면 멈추므로** 임시 `.env`에 `TURSO_TOKEN=dev`처럼 아무 값을 넣습니다.
4. 실제 DB에 설치(4장 1단계). 설치 전·후 아래 수를 비교합니다(읽기만).

```sql
SELECT
  sum(coalesce(r.ko, '') = '' AND m.ko <> '') AS ko_빈칸,
  sum(coalesce(r.sizes, '') = '' AND m.sizes GLOB 'B[0-9]*-W[0-9]*-H[0-9]*') AS sizes_빈칸
FROM "배우 정보" r JOIN 배우정보 m ON m.ja = r.ja
WHERE r._r = (SELECT _r FROM "배우 정보" WHERE ja = r.ja ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1);
```

   설치 뒤 둘 다 0이어야 합니다. 설치 전 수는 ko 몇 줄, sizes 수십 줄로 예상합니다(1장).

5. 윈도우에서 받기 확인. 동기화 창에는 CSV로 받은 칸 수가 나오지 않으므로(`mergeTable`의 `pulled`를 화면에 쓰지 않음) 파일로 셉니다.
   - **지금 동기화 전에** `actress_sizes.csv`를 복사해 둡니다(오늘 다른 저장이 없었다면 `backup/actress_sizes-오늘날짜.csv`도 동기화 전 상태).
   - 동기화 뒤 두 파일에서 ko·sizes가 채워진 줄 수를 세어 차이가 4번의 설치 전 수와 비슷한지 봅니다.

```powershell
node -e "import('./web/history.js').then(({toRows})=>{const fs=require('fs');for(const f of process.argv.slice(1)){const r=toRows(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));console.log(f,'줄',r.length,'ko',r.filter(x=>x.ko).length,'sizes',r.filter(x=>x.sizes).length)}})" "<복사본.csv>" "<actress_sizes.csv>"
```

### 3.2 번역 공유(W2)

**범위: 번역만**(사용자 결정 2026-12-18). 작품 조회 결과와 품번별 배우는 윈도우 폴더 조회 결과를 바꾸므로(3.3.1) 공유하지 않고 각 PC 로컬에 둡니다. 나중에 검토할 때 쓸 문안은 부록 A에 남깁니다.

#### 3.2.1 표(Turso, 새로 만듦)

Turso 웹 화면에서 고칠 수 있게 값은 보통 글자로 둡니다. 시각은 DB가 정합니다(두 PC의 시계 차이를 피함).

```sql
CREATE TABLE IF NOT EXISTS 번역 (
    원문 TEXT PRIMARY KEY,           -- titleBody 결과(일본어 제목)
    번역 TEXT NOT NULL,
    갱신 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', '+9 hours')),
    PC TEXT NOT NULL DEFAULT ''     -- 'mac' 또는 'windows'(process.platform으로)
);
```

#### 3.2.2 모듈 `web/shared-cache.js`(새 파일)

`createSharedCache(envFile, { dataDir })` → `{ sync, push }`. `web/feed.js`의 `database()`(166-169)처럼 `.env`의 `TURSO_URL`·`TURSO_TOKEN`으로 `tursoRun`을 씁니다. 둘 중 하나라도 없거나 `AVDICT_SHARED_CACHE=off`이면 모든 함수가 아무것도 하지 않습니다.

- **로컬 파일은 지금처럼 작업 사본**입니다. 화면과 폴더명은 지금처럼 로컬 파일만 동기 함수로 읽습니다(`translated`). DB는 그 파일을 채우거나 바깥으로 내보내기만 합니다.
- **`sync()`: 서버를 켤 때 한 번 맞추기.** `server.listen` 안에서 부르고 기다리지 않습니다(`.catch`로 서버 창에 한 줄).
  1. 표 만들기(`CREATE TABLE IF NOT EXISTS`, 3.2.1). 보기 전용 PC도 만듭니다(피드 표와 달리 폴더 정리 자료라서).
  2. `SELECT 원문, 번역 FROM 번역`으로 DB 전체를 받습니다(맥 1,591건 약 0.4MB, 한 번).
  3. **DB에만 있는 원문** → `web/people.js`의 새 함수 `mergeTranslations(entries)`로 로컬에 더함(로컬에 없는 키만, 거절 문구 `isRefusal`·한글 없는 값은 버림).
  4. **로컬에만 있는 원문** → 같은 거절 검사를 거쳐 `INSERT … ON CONFLICT(원문) DO NOTHING`으로 50줄씩 올림. 묶음마다 `번역 올림 n/전체`를 서버 창에 씁니다.
  5. 둘 다 있고 값이 다르면 건드리지 않습니다(각 PC는 자기 값을 씀).
- **`push(원문, 번역)`**: `translateAndSave`가 저장한 직후 한 줄 upsert(`ON CONFLICT(원문) DO UPDATE SET 번역 = excluded.번역, 갱신 = strftime(…), PC = excluded.PC`, 다시 번역도 반영. DEFAULT는 UPDATE 때 걸리지 않으므로 갱신을 직접 씀). 기다리지 않습니다.
- **실패와 오프라인**: 쓰기가 실패하면 서버 창에 한 줄만 쓰고 버립니다. 로컬에는 남아 있으므로 **다음에 서버를 켤 때 `sync`가 다시 올립니다**. outbox 파일과 받은 시각 파일은 두지 않습니다. 놓치는 것은 "다시 번역"으로 바꾼 값의 push가 실패한 경우뿐입니다(DB에 옛 값이 남음, 해가 작음). 토큰은 오류 메시지에서 가립니다(`gsheet.js` `request`처럼).
- **처음 켤 때가 곧 옮기기**입니다. 로컬에만 있는 번역을 모두 올리므로 따로 옮기기 스크립트(예전 W4)가 필요 없습니다. 맥은 약 1,600줄, 무료 한도(월 쓰기 1,000만 줄) 안입니다.
- 다른 PC의 새 번역은 서버를 다시 켤 때 받습니다(실시간이 아님). 그 전에 같은 제목을 만나면 지금처럼 번역합니다.
- 로컬 파일이 바뀌면 `web/server.js:809`의 `watchFile`이 `refreshWorks`를 불러 `works.csv`도 따라 고쳐집니다.

#### 3.2.3 시험

- 가짜 Turso: `test/turso.test.js:17`의 `fakeTurso`는 그 파일 안의 함수라 가져다 쓸 수 없습니다. `test/fake-turso.js`(이름이 `.test.js`가 아니어야 시험으로 실행되지 않음)로 옮겨 export하고 `test/turso.test.js`는 그것을 import합니다.
- `test/shared-cache.test.js`(새 파일):
  - `sync`: DB에만 있는 키는 로컬에 더하고, 로컬에만 있는 키는 DB에 올리고, 둘 다 있으면 양쪽 그대로, 거절 문구·한글 없는 값은 어느 쪽으로도 안 옮김
  - `sync`를 두 번 돌리면 두 번째는 쓰기 0
  - `push` 실패 → 예외 없이 끝나고, 다음 `sync`가 올림
  - `TURSO_URL`이 없거나 `AVDICT_SHARED_CACHE=off`이면 아무 요청도 하지 않음
- 시험 서버(`PORT=4399 AVDICT_DATA=<복사본> AVDICT_ENV=<임시.env>`, DB는 `turso dev`)로: 복사본의 `translation_cache.json`에서 한 건을 지우고 켜면 다시 채워지는지, 새 번역이 `번역` 표에 들어가는지.
- `npm test` 전체.

### 3.3 윈도우 폴더 조회 결과를 DB에도 쓰기

| 결과 | 지금 | 이 설계 뒤 |
|---|---|---|
| 조회·배우명 찾기·이름 변경 기록 | `history.csv` → `작업 이력`(됨) | 같음 |
| 품번별 제목·배우·발매일·쓰리사이즈 | `works.csv` → `작품 목록` → `작품정보`(됨) | 같음 |
| 배우 한국어명·쓰리사이즈 | CSV ↔ `배우 정보` → `배우정보`(됨) | + 마스터 → `배우 정보`(3.1.1), 등록 때 마스터 먼저(3.1.3) |
| 제목 번역(사전) | 로컬만 | `번역` 표(3.2) |
| 사이트 조회 원본 | 로컬만 | 로컬 그대로(사용자 결정, 나중 검토) |
| 품번별 배우(av-wiki, JAVDB) | 로컬만 | 로컬 그대로(사용자 결정, 나중 검토) |
| 사이트별 쓰리사이즈, 자막 검색, 가린 제목 | 로컬만 | 로컬 그대로(2.2 판단) |

훅을 거는 곳(모두 결과를 돌려준 **뒤** 비동기, 실패해도 화면 결과는 같음):

| 곳 | 줄 | 할 일 |
|---|---|---|
| `web/server.js` 모듈 위쪽 | 66 근처 | `const shared = createSharedCache(ENV_FILE, { dataDir: DATA })` |
| `toKorean` | 59 | 3.1.3 마스터 먼저(W3) |
| `translateAndSave` | 307 `store.saveTranslation` 다음 | `shared.push(title, ko)` |
| `server.listen` | 805-816 | 켤 때 `shared.sync().catch(…)`(기다리지 않음) |

`readFolders`(203, `pullActresses`를 기다리는 곳은 205)에는 훅을 걸지 않습니다. 폴더 읽기 속도와 동작은 지금과 같습니다.

바뀌지 않는 것: 화면, API 응답 모양, 폴더명 규칙(`web/naming.js`), `mergeTable`, 동기화 일정, 보기 전용 막기 목록, 사이트 조회 결과(`lookup`)와 품번별 배우(`castOf`).

#### 3.3.1 윈도우 결과가 바뀌는 것

사용자 요구는 "윈도우는 그대로"이므로, 이 설계가 윈도우의 폴더 조회·폴더명에 주는 변화를 따로 적습니다.

| 원인 | 바뀌는 것 | 판단 |
|---|---|---|
| W1 역채움 sizes | 기존 배우의 빈 sizes가 마스터 값으로 채워져 폴더명에 들어감(`web/naming.js:35` `personOf`, 105-108). 점검 탭의 "빠진 정보 넣기" 제안이 늘어남 | 이 설계의 목적. 적용은 지금처럼 사용자가 눌러야 함 |
| W1 역채움 ko(사본 칸 따라가기 포함) | 맥이 고친 한국어명이 윈도우 CSV에도 반영됨 | 목적 |
| W3 등록 때 마스터 먼저 | 처음 보는 배우의 한국어명이 agy 추정 대신 마스터 값 | 목적. 140여 명이 가는 길 |
| W2 번역 | 같은 제목을 윈도우가 다시 번역하지 않고 맥의 번역을 씀(번역기 답이 달랐다면 제목이 다를 수 있음) | 목적. AI 사용량을 줄임 |
| (하지 않음) 작품 조회 결과 공유 | 했다면 윈도우가 맥이 받은 출처의 제목·배우·발매일을 쓰고, DB 기한이 로컬(7일)보다 길면 오래된 결과를 씀 | 사용자 결정으로 공유 안 함(나중 검토) |
| (하지 않음) 품번별 배우 공유 | 했다면 `castOf`가 `own.codes`를 먼저 써서(`web/actresses.js:30`) 이미 정리한 폴더의 배우가 달라지고 점검 탭이 이름 변경을 제안할 수 있음 | 사용자 결정으로 공유 안 함(나중 검토) |

### 3.4 구글 시트(`SHEETS_URL`)를 계속 쓸지

| 선택지 | 내용 | 평가 |
|---|---|---|
| 1. 지금대로: DB만, `SHEETS_URL`은 남김(추천) | 세 표는 Turso만. `SHEETS_URL`은 맥의 피드 사이트 목록·뮤즈 시트용으로 둠 | 코드 변경 없음. 이 문서의 설계와 충돌 없음 |
| 2. 시트와 DB 둘 다 | `createSheetSync`를 원격 둘로 | 추천하지 않음. `배우 정보`는 양방향인데 기준 사본이 PC당 하나라(`.sheets-base/`, 원격이 바뀌면 지움) 세 곳 합치기를 새로 만들어야 함. 시트를 보고 싶으면 대신 "Turso → 시트 한 방향 내보내기"(맥, 하루 한 번)를 붙임(`docs/turso-migration-plan.md` 5장 1) |
| 3. DB만, `SHEETS_URL` 지움 | Apps Script 코드도 정리 | 먼저 피드 사이트 목록(`뮤즈-사이트`)과 뮤즈 시트 합치기를 Turso로 옮겨야 함. 6장 I 결정과 같이 정함 |

## 4. 단계와 담당

| 순서 | 단계 | 담당 | 먼저 끝나야 함 | 확인 |
|---|---|---|---|---|
| 1 | **W1+W3 함께(필수)**. W1: 3.1.1 (가) 정방향 source 고침 + (나) 역채움·설치 문장·`배우정보_역채움_추가`(파일 맨 끝), 3.1.4의 1~3. W3: 3.1.3(`toKorean` 넓히기, `add(ja, ko, { source, sizes })`, 부르는 곳 세 군데, `guessed` 넓히기). 둘 다 시험이 통과하면 실제 DB 설치(3.1.4의 4) | 윈도우(오늘 저녁) | — | `npm test`(S3·M2·순서 시험 포함), 설치 전후 수(둘 다 0이 됨), 동기화 전후 CSV 비교(3.1.4의 5), 시험 서버에서 CSV에 없고 마스터에 있는 배우로 배우명 찾기 → agy 대신 마스터 ko·source, `(읽기 변환)`이면 `추정` 표시, 그 뒤 마스터 ko·source가 그대로 |
| 2 | **W2(번역만)**: `web/shared-cache.js`(`sync`, `push`), 3.3 훅 표, `people.js` `mergeTranslations`, `test/fake-turso.js`, `test/shared-cache.test.js` | 윈도우(오늘 저녁, 1단계 뒤 시간이 남으면) | — | `npm test`, 시험 서버(3.2.3). 실제로 켜기 전에 `translation_cache.json`을 백업(5장) |
| 3 | W5: `README_kr.md`(배우 등록 때 마스터 먼저, 번역 공유, `AVDICT_SHARED_CACHE`), 이 문서 6장 상태 고치기, 커밋·푸시, `docs/HANDOFF.md` "맥이 할 일"에 M1 적기 | 윈도우 | 1(2를 했으면 2도) | `git status`에 비밀 파일 없음 |
| — | M1: `git pull`, 서버 다시 켜기. 켤 때 `sync`가 맥 번역 약 1,600건을 올림(서버 창 `번역 올림 n/전체`). 맥도 W3 코드로 등록하게 됨 | 맥 | 3 | 서버 창 수, 윈도우를 다시 켠 뒤 맥이 번역한 제목이 다시 번역되지 않음 |
| — | M2: 맥 화면 계획 1~6단계(8장) | 맥 | M1 | 각 단계 문서 |
| — | U: 열린 결정(7장) | 사용자 | — | — |

공유 캐시는 번역만 합니다(사용자 결정). 작품 조회 결과·품번별 배우는 단계에 없습니다. 예전 W4(옮기기 스크립트 `scripts/cache-to-turso.mjs`)도 없앴습니다. 번역은 `sync`가 처음 켤 때 옮깁니다.

시간이 모자라면 1단계만 합니다. **W1만 하고 W3를 빼면 안 됩니다**: 140여 명은 대부분 W3로만 가고, W3 없이 W1만 설치하면 agy 등록이 맥이 다듬은 마스터 ko를 덮는 지금의 문제(S2)가 그대로 남습니다.

## 5. 위험과 되돌리기

| 위험 | 막는 법 | 되돌리기 |
|---|---|---|
| 트리거 순환·서로 부르기 | `OLD.ko <> NEW.ko` 조건, 바꿀 것 없으면 UPDATE 안 함, `recursive_triggers` 기본 OFF. 시험에서 이력과 **마스터 source 값**을 함께 확인 | `DROP TRIGGER "배우정보_역채움"; DROP TRIGGER "배우정보_역채움_추가";` 그리고 **`scripts/turso-master.sql`에서도 두 트리거와 설치 문장을 뺍니다**(남겨 두면 다음 설치 때 다시 만들어짐). 정방향 source 고침은 옛 줄로 되돌린 뒤 `turso-master.mjs`로 다시 설치. 채운 값은 `배우 정보`에 남음 |
| 잘못된 추정 한국어명이 폴더명에 들어감 | source로 `추정` 표시(3.1.3), 사본이 아닌 값은 덮지 않음 | CSV나 Turso에서 고치면 다음 동기화로 퍼짐 |
| 역채움된 값을 빈 칸으로 되돌리고 싶음 | — | **CSV만 지우면 안 됩니다.** 동기화의 ko 규칙은 한쪽이 비면 값이 있는 쪽을 고르므로(`web/gsheet.js:77`) 다음 동기화 때 다시 채워집니다. Turso `배우 정보`의 그 칸과 CSV를 **함께** 지웁니다. 마스터 값이 바뀌지 않는 한 트리거는 다시 걸리지 않지만, 설치 문장을 다시 돌리면 다시 채웁니다 |
| 공유 캐시 때문에 폴더 조회가 느려짐 | `sync`는 켤 때 기다리지 않고, 폴더 읽기에는 훅이 없음 | `.env`에 `AVDICT_SHARED_CACHE=off` |
| 다른 PC 번역이 로컬 파일에 섞임 | 로컬에 없는 키만 더함 | **W2를 처음 켜기 전에** `translation_cache.json`을 날짜를 붙여 복사해 둡니다. 되돌릴 때 `AVDICT_SHARED_CACHE=off`로 끄고 복사본으로 바꿉니다 |
| DB 장애·보관(archive)·한도 | 실패해도 로컬로 동작, 다음 켤 때 `sync`가 다시 올림 | 그대로 쓰다가 풀리면 다시 켬. 보관은 `turso group unarchive tokyo` |
| 시험 중 실제 자료를 바꿈 | 시험 서버와 복사본(`.claude/COMMON_MISTAKES.md` 3) | `actress_sizes.csv`는 `backup/`에 하루 하나씩 남음 |

## 6. 진행 상황

| # | 상태 | 비고 |
|---|---|---|
| 설계 | 끝남(2026-12-18, 맥) | 이 문서 |
| 검증 | 끝남(2026-12-18, 맥) | 재현 시험으로 S1~S3·M1~M6 반영. 3.1 SQL은 `sim4.mjs`(26개 확인)와 기존 `turso-master` 시험 13개 통과 확인(실제 DB는 쓰지 않음) |
| 공유 범위 | 정함(2026-12-18, 사용자) | 번역만. 작품 조회 결과·품번별 배우는 로컬(나중 검토) |
| 1단계(W1+W3) | 안 함 | 윈도우 오늘 저녁 |
| 2단계(W2 번역) | 안 함 | |
| W5, M1, M2 | 안 함 | |

## 7. 열린 결정(사용자)

정한 것(2026-12-18): 공유 캐시는 **번역만**. 작품 조회 결과(`~/.config/javinfo/cache.json`)와 품번별 배우(`actress_names.json`)는 공유하지 않고 각 PC 로컬에 둡니다. 맥 쪽 조회 메뉴(8장)를 쓰면서 필요해지면 부록 A로 다시 검토합니다.

1. **CSV에 없는 배우**: 3.1.3처럼 등록할 때 마스터에서 받을지(추천, 4장 1단계에 넣음), 마스터의 한국어명 있는 배우를 모두 `배우 정보`에 새 줄로 넣을지(CSV와 folder-renamer 목록이 수천 줄로 커짐).
2. **쓰리사이즈도 역방향으로 채울지**: 마스터 sizes 일부는 피드 글에서 읽은 값입니다. W1이 실제로 채우는 것은 주로 sizes입니다(1장). 추천은 모양 검사를 거쳐 채움. 채운 값은 폴더명에 들어가고 점검 탭의 "빠진 정보 넣기" 제안이 늘어납니다(3.3.1).
3. **`(읽기 변환)`도 폴더 정리 화면에서 `추정`으로 볼지**: 추천 예(지금은 `(AI 발음)`만). 4장 1단계에 넣었습니다.
4. **나중에 공유할 것**: `size_lookups.json`, `uncensored.json`을 다음 단계에서 공유할지.
5. **`SHEETS_URL`**: 3.4 선택지 1(추천), 2, 3.
6. **정방향 source 고침(3.1.1 (가))**: 추천 적용(4장 1단계에 넣음). 빼면 사이즈가 있는 배우에 ko가 역채움될 때 피드의 "추정" 표시가 사라집니다.

## 8. 맥 쪽 계획(별도 진행, 요약)

맥은 폴더 대신 품번·배우명 하나로 조회하고 결과를 DB에 넣습니다.

1. JAV 포털에서 글이 없는 배우·품번도 열리게 함
2. 품번 상세 화면
3. JAV 포털 > **조회** 메뉴(품번 또는 배우명 입력)
4. 공통 수집 함수 `collectWork(품번)`, `collectActor(배우명)`: 조회 탭과 `describeWork`(`web/server.js:553`)의 두 벌 로직을 하나로. 결과는 마스터 `작품정보`·`배우정보`(빈 칸만)와 3.2의 `번역` 표에 씀
5. 맥의 폴더 탭 숨김(`.env` 설정 하나)
6. 작업 현황 화면

3.2의 `web/shared-cache.js`를 맥도 같이 쓰므로, 4단계는 W2가 끝난 뒤 시작합니다.

## 부록 A. 나중 검토: 작품 조회 결과·품번별 배우 공유

**지금은 하지 않습니다**(사용자 결정 2026-12-18). 다시 검토할 때 쓸 메모입니다. 하게 되면 3.2와 같은 방식(서버 켤 때 맞추기 + 새 값 바로 쓰기)을 기본으로 하고, 3.3.1의 "하지 않음" 두 줄이 윈도우 결과를 바꾼다는 점을 사용자에게 다시 확인합니다.

```sql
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
```

- **작품_조회**: 미리 받지 않고 조회할 때 한 건씩. `lookup`(`web/server.js:243-251`)을 감쌉니다. DB 기한은 로컬과 같은 **7일**(더 길면 윈도우 결과를 더 바꿈).
  1. `again`이 아니면 `getCache(code, source)`(`lib/cache.js`). 있으면 CLI를 부르지 않고 그 값으로 `{ status: 'found', data }`. 단 `lib/fetcher.js:401`과 같이 **JavLibrary 결과인데 `screenshots`가 없으면 쓰지 않고** 다시 조회합니다.
  2. 없으면 `SELECT 자료, 조회일 FROM 작품_조회 WHERE 키 = ?`. 있고 7일 안이면 1과 같은 JavLibrary 조건을 거쳐 `setCache`로 로컬에 넣고 돌려줌.
  3. 없으면 지금처럼 CLI. 결과가 `found`이면 upsert.
  4. `again`(다시 조회)은 1·2를 건너뛰고, 결과로 DB도 덮어씁니다.
  - `setCache`는 파일 전체를 다시 쓰므로 CLI 자식이 동시에 쓰면 한쪽이 사라질 수 있습니다(지금도 같음, 다시 조회하면 되는 자료).
- **품번_배우**: `createActresses`에 4번째 인자 `onCodes(code, names, wiki)`를 더해 79·90줄의 `save` 뒤에 부르고, `web/actresses.js`에 `mergeCodes(rows)`(로컬 `codes`에 없는 품번만, `wiki` 합치기)를 둡니다. 시작 전에 `actress_names.json`을 백업합니다.
- 맥의 기존 조회 결과(837건, 764KB)는 옮기기 스크립트(`--dry` → 실제 → 두 번째 실행 "넣음 0", `ON CONFLICT DO NOTHING`, 50줄씩 진행 수 출력)로 따로 옮깁니다.
- 증분 받기(변경분만 받기)가 필요해지면: 받은 시각은 **받은 줄의 `max(갱신)`**으로 남기고(PC 시계를 쓰지 않음), upsert의 `DO UPDATE`에서 `갱신 = strftime(…)`을 직접 씁니다(DEFAULT는 UPDATE 때 걸리지 않음). `>=`로 받고 로컬에 있으면 건너뜁니다.
