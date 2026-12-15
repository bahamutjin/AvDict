# macAvDict / winAvDict 작업 영역 분리와 공통 모듈 분석

- 작성: 2026-12-16, platform-analyst
- 읽은 ref: AvDict `origin/windows`(8013eda), `origin/local-web`(ba2154c), folder-renamer `origin/main`(4a5ace7), `origin/003-hardening`(26d7aa3)
- 이 PC의 작업 폴더가 아니라 위 ref를 `git show`, `git ls-tree`, `git diff`로 읽었다. 실제 자료(`data/`, `actress_sizes.csv`, `.env`)는 읽지 않았다.
- 코드로 확인하지 못한 내용에는 **미확인**을 붙였다.

## 요약

- 윈도우판(`windows`)은 이미 folder-renamer의 배우 자료, 쓰리사이즈, Gemini 번역을 Node로 옮겼다(`web/people.js`, `web/sizes.js`, `web/gemini.js`). 이 세 파일에는 플랫폼 코드가 없다. 맥에서도 그대로 쓸 수 있다.
- 플랫폼에 따라 달라지는 곳은 적다. Chrome 읽기, 폴더 선택 창, 경로의 루트(`G:\` ↔ `/Volumes/…`), 폴더 이름 길이 제한, agy 실행 파일 위치, 실행 스크립트 정도다.
- 공통 모듈 후보는 16개다(4장).
- 추천 방식은 **저장소 하나, 브랜치 하나, 플랫폼 어댑터 파일 하나**다. macAvDict와 winAvDict는 각 PC에 받은 같은 저장소의 작업 폴더로 둔다(5장). 단, 진행 중인 배우 정보 양방향 동기화는 지금 계획대로 브랜치 두 개와 cherry-pick으로 먼저 끝낸다.
- 맥이 Python(folder-renamer)을 남길지가 가장 큰 결정이다. 이 결정에 따라 `docs/sheets-two-way-mac.md`의 2~3단계(Python 쓰기 함수, `common.py` 수정)를 할지가 달라진다(7장).

## 1. 지금 구조

### 1.1 브랜치 상태

| 항목 | 값 |
|---|---|
| 두 브랜치의 공통 조상 | `432772f` docs: add spec for the Windows edition |
| `windows`에만 있는 커밋 | 17개. Chrome 확장, Python 제거, 255자, 평가 유지, 모아보기 탭, ggjav, 시트 변경 줄만 보내기 등 |
| `local-web`에만 있는 커밋 | 4개. 모두 `windows`의 시트 커밋 4개(`4427cbd`, `936cae0`, `31afd38`, `8013eda`)를 cherry-pick한 것 |
| folder-renamer `003-hardening` | `main`보다 1커밋 앞섬(`26d7aa3`). `write_csv_rows`가 모르는 열을 버리지 않게 함. `main`에는 아직 없음 |

즉 지금은 이미 "브랜치 두 개 + 공통 커밋 cherry-pick" 방식으로 움직이고 있다. 공통 커밋은 맥으로 잘 넘어갔지만(시트 파일 3개는 주석 1줄 빼고 같음), 그 밖의 윈도우 기능 13개 커밋은 맥에 없다.

### 1.2 파일 목록(역할별)

`git ls-tree -r`과 `git diff --stat origin/local-web origin/windows`로 확인했다.

| 역할 | 두 브랜치에서 같음 | 두 브랜치에서 다름 | `windows`에만 | `local-web`에만 |
|---|---|---|---|---|
| 조회 CLI | `index.js`, `lib/actress.js`, `lib/cache.js`, `lib/display.js`, `lib/i18n.js` | `lib/fetcher.js`(38줄), `lib/chrome.js`(80줄) | `lib/chrome-page.js` | |
| 서버 | | `web/server.js`(300줄) | `web/start.js`, `web/version.js`, `start-web.cmd`, `avdict.ico` | |
| 화면 | `web/sheets.js`, `web/subtitles.js` | `web/index.html`(142줄), `web/check.js`(106줄), `web/undo.js`(6줄) | `web/gather.js` | |
| 폴더명 규칙 | `web/ignore_phrases.txt` | `web/naming.js`(124줄), `web/rename.js`, `web/scan.js`(44줄) | `web/paths.js` | |
| 이력, 작품 목록 | | `web/history.js`(28줄), `web/works.js`(30줄) | `web/save.js`, `web/move.js`, `web/library.js` | |
| 배우, 쓰리사이즈 | `web/avdbs.js`, `web/avwiki.js` | `web/actresses.js`(주석만) | `web/people.js`, `web/sizes.js` | `web/folder-renamer.js`, `web/add_actress.py`, `web/link_actress.py`, `web/actress_size.py`, `web/merge_sheet_actresses.py` |
| 번역 | | `web/agy.js`(경로 1줄), `web/grok.js`(24줄), `web/titles.js`(+4줄) | `web/gemini.js`, `web/uncensor.js`, `web/censored_words.txt`, `.claude/agents/agy-translate.mjs`, `gemini-translator.md` | `web/translate_title.py` |
| 사이트 읽기 | `web/sites.json` | `web/javdb.js`(4줄), `web/login.js`(62줄), `web/subtitlecat.js` | `web/bridge.js`, `extension/*`, `web/ggjav.js` | |
| 폴더 선택 | | `web/server.js` 안 | `web/windows.js`, `web/choose-folder.ps1` | |
| 시트 동기화 | `web/sheets.gs`, `web/sheets.js`, `docs/sheets-*.md` | `web/gsheet.js`(주석 1줄) | | |
| 이미지 | `web/screenshots.js` | | `web/ggjav.js` | |
| 테스트 | `test/gsheet`, `actress`, `actresses`, `cache`, `display`, `rename`, `scan`, `subtitlecat` | `agy`, `fetcher`, `grok`, `history`, `naming`, `screenshots`, `works` | `people`, `sizes`, `paths`, `bridge`, `move`, `library`, `windows`, `gemini`, `uncensor`, `refusal`, `version`, `agy-translate`, `features/*` | `test/folder-renamer.test.js` |
| 문서, 설정 | `docs/INDEX.md`, `README*.md`(번역본) | `.claude/*`, `CLAUDE.md`, `README_kr.md`, `docs/windows-port-spec.md`, `package.json`, `.gitignore` | `.gitattributes`, `docs/feature-spec.md` | |

테스트 파일 수: `windows` 30개, `local-web` 16개.

folder-renamer(`origin/003-hardening`, `.omm/`, `.specify/`, `specs/`, `.claude/` 제외):

| 역할 | 파일 |
|---|---|
| 배우 자료 규칙, 잠금 | `common.py`(250줄) |
| 이름 바꾸기 CLI, 사이트 읽기, Gemini 번역 | `rename_preview.py`(1113줄) |
| 쓰리사이즈 해석 | `lookup_actress_size.py`, `lookup_batch.py` |
| 폴더명에서 배우 등록 | `cache_actress_sizes.py` |
| 단독 웹 화면(포트 8765, 여배우 검색 탭) | `web_runner.py`(1109줄) |
| 그 밖 | `download_images.py`, `screenshot_downloader.py`, `google_login.py`, `log_util.py`, `sites.txt`, `*.command`(맥 실행 파일 2개) |
| 자료(git에 있음) | `actress_sizes.csv`, 테스트 `tests/` 9개 |

### 1.3 맥이 folder-renamer를 부르는 곳 ↔ 윈도우의 같은 일

맥 `web/folder-renamer.js`의 `createFolderRenamer(dir)`와 윈도우 `web/people.js`의 `createPeople(dir)`는 거의 같은 함수 묶음을 돌려준다. 서버는 이 묶음 하나만 바꿔 끼운다.

- 맥: `origin/local-web:web/server.js:28-29`(`FOLDER_RENAMER` → `createFolderRenamer`), 반환은 `origin/local-web:web/folder-renamer.js:143`
- 윈도우: `origin/windows:web/server.js:40,46`(`AVDICT_DATA` → `createPeople`), 반환은 `origin/windows:web/people.js:220`

| 기능 | 맥(local-web + folder-renamer) | 윈도우(windows) |
|---|---|---|
| 배우 목록 `people()`, 품번별 배우 `codes()` | `folder-renamer.js`가 CSV를 직접 읽음(JS) | `people.js` `people`, `codes` |
| 배우 추가 `add` | `add_actress.py` → `common.py` | `people.js` `add` |
| 이름 묶기 `link` | `link_actress.py` → `common.py` | `people.js:88` `link` |
| 배우 수정 | `web_runner.py:180` `update_actress`(Python, `actress_size.py`가 부름) | `people.js:117` `update` |
| 저장 규칙 | `common.py:212` `write_csv_rows` | `people.js:36` `writeRows` |
| 시트 내용 합치기 `mergeSheet` | `merge_sheet_actresses.py` | `people.js:192` `mergeSheet` |
| 쓰리사이즈 사이트 목록 | `actress_size.py sites` ← folder-renamer `sites.txt` | `sizes.js:5` `SITES` |
| 사이트 글 해석 | `lookup_actress_size.parse_site_text`, `rename_preview.fetch_actress_info` | `sizes.js` `parseSite`, `parseStrict`, `parseLoose`, … |
| 값 고르기 | `actress_size.py:32` `pick` + `common.consensus_size` | `sizes.js:104` `agreedSize`, `sizes.js:121` `pickSize` |
| 순위 | `actress_size.py:23` `PRIORITY` | `sizes.js:14` `PRIORITY`(같은 값) |
| 사이트별 기록 | `common.record_size_lookup` | `people.js:144` `recordLookup` |
| 제목 번역(Gemini) | `translate_title.py` → `rename_preview._translate_title_gemini` | `gemini.js` `translateWithGemini` |
| 번역 저장 | `translate(title, ko)` | `saveTranslation(title, ko)` |
| 파일 잠금 | `common.py:147` `file_lock`(fcntl, 윈도우는 msvcrt) | 없음. 서버 하나가 동기로 씀 |
| 자료 위치 | folder-renamer 폴더 + AvDict 폴더(`AVDICT_HISTORY` 등 5개 변수) | `data/` 하나(`AVDICT_DATA`) |

함수 이름 차이: 맥은 `translate`, `canTranslate`가 있고 윈도우는 `saveTranslation`, `update`가 있다. 나머지 9개는 이름이 같다.

## 2. macAvDict 작업 영역

맥용 AvDict와 folder-renamer를 하나로 합친 작업 영역. 선택지는 셋이다.

| 선택지 | 내용 | 장점 | 단점 |
|---|---|---|---|
| **M1. Python 유지** | folder-renamer를 AvDict 저장소 안(예: `python/`)으로 옮기고 지금처럼 부른다 | 작업이 가장 적다. folder-renamer 단독 화면(8765), `.command`, `rename_preview.py` CLI를 계속 쓴다 | 배우 규칙이 JS(윈도우)와 Python(맥) 두 벌로 남는다. 양방향 동기화의 "이름만 있는 줄 지우지 않기"를 두 번 만들고 결과를 계속 맞춰야 한다(`COMMON_MISTAKES.md` 1번). venv와 Python 의존성이 남는다 |
| **M2. 윈도우의 Node 코드로 바꿈(추천)** | `people.js`, `sizes.js`, `gemini.js`를 맥도 쓴다. `folder-renamer.js`와 `web/*.py` 6개를 버린다 | 배우 규칙이 한 벌이 된다. 윈도우의 테스트(`people`, `sizes`, `gemini`)를 맥도 쓴다. `sheets-two-way-mac.md` 2~3단계가 필요 없어진다 | folder-renamer의 단독 기능(여배우 검색 화면, 이름 바꾸기 CLI, javfree 스크린샷, URL 이미지 받기)을 잃는다. 윈도우도 아직 배우 관리 탭이 없다(3장). 자료를 `data/`로 옮겨야 한다 |
| M3. 둘 다 | AvDict는 Node 코드를 쓰고, folder-renamer는 따로 두고 단독 도구로만 쓴다 | 단독 기능을 지킨다 | 두 프로그램이 같은 `actress_sizes.csv`를 쓰면 잠금이 맞지 않는다(Node는 잠그지 않음). 따로 쓰면 배우 자료가 둘로 갈라진다 |

M2에서 꼭 확인할 것:

- **CSV 첫 글자(BOM)**: 윈도우 `toCsv`는 BOM을 붙여 쓴다(`origin/windows:web/history.js:41-42`). folder-renamer는 `encoding="utf-8"`로 읽어(`origin/main:common.py:204`) 첫 열 이름이 `\ufeffja`가 된다. M1·M3처럼 Python과 Node가 같은 CSV를 쓰면 Python이 `ja` 열을 못 찾는다. M2로 Python을 없애면 문제없다.
- **Chrome 읽기**: 맥은 AppleScript(`origin/local-web:lib/chrome.js`, `web/login.js:51-59`, `web/server.js:392`), 윈도우는 확장 프로그램(`web/bridge.js`, `extension/`). `bridge.js`와 `extension/background.js`에는 플랫폼 코드가 없다(`grep`으로 확인). 확장 프로그램이 맥 Chrome에서 사람 확인을 통과하는지는 **미확인**이다. 통과하면 AppleScript를 버리고, 아니면 맥만 AppleScript를 쓰는 어댑터로 둔다. `people.js`·`sizes.js`는 `fetchPage(url, selector)`만 받으므로 어느 쪽이든 바꿀 필요가 없다.
- **javdb**: 맥 `lib/fetcher.js`는 curl과 쿠키로 JAVDB를 읽고, 윈도우는 Chrome으로 읽는다(`origin/local-web:lib/fetcher.js:112,168`). 확장 프로그램을 쓰면 윈도우 방식으로 같아진다.

## 3. winAvDict 작업 영역

`windows` 브랜치가 이미 "AvDict + folder-renamer 통합(Node)"이다. 새 작업 영역은 이 브랜치를 그대로 쓰면 된다.

### 3.1 이미 합쳐진 것(코드로 확인)

| 스펙(`docs/windows-port-spec.md`) | 파일 |
|---|---|
| R5 Python 기능 옮기기 | `web/people.js`, `web/sizes.js`, `web/gemini.js`, `test/people.test.js`, `test/sizes.test.js` |
| R1 폴더 선택 | `web/windows.js`, `web/choose-folder.ps1` |
| R2 Chrome(방식 B) | `extension/`, `web/bridge.js`, `lib/chrome-page.js` |
| R3 경로 | `web/paths.js`, `web/scan.js:66` `isGone` |
| R4 255자, NFD 이름 | `web/naming.js:7`, `web/scan.js` `actualPath` |
| R7 저장 실패 | `web/save.js` |
| R9 실행 | `start-web.cmd`, `web/start.js`, `.gitattributes` |
| 자료 위치 | `data/`, `AVDICT_DATA`(`web/server.js:40`) |

### 3.2 아직 남은 것

| 항목 | 근거 |
|---|---|
| 배우 관리 탭(`web/people-tab.js`) | 파일 없음. `web/`에 "배우 관리" 문구 없음 |
| 점검 탭의 "폴더명의 배우 정보 등록"(`cache_actress_sizes.py` 대체) | 해당 API·문구 없음 |
| R8 Mac 자료 가져오기(`scripts/import-data.js`) | `scripts/` 폴더 없음 |
| Windows CI | **미확인**(CI 파일은 두 브랜치에서 같음) |
| Python↔Node 결과 비교(스펙 6장) | **미확인** |
| 배우 정보 양방향 동기화 | 진행 중(`docs/sheets-two-way-plan.md`). 이 PC 작업 폴더에 커밋하지 않은 변경이 있음 |

### 3.3 옮기는 방법

- 새 저장소를 만들 필요는 없다. 윈도우 PC에서 `windows` 브랜치를 받은 폴더를 `winAvDict`로 부르면 된다.
- 5장의 추천을 따르면 나중에 `windows` 브랜치가 두 PC의 공통 브랜치가 된다. 그때 이름을 `main` 등으로 바꿀지만 정한다.

## 4. 공통 모듈 후보

16개. "차이"는 `git diff origin/local-web origin/windows`로 본 것이다.

| # | 후보 | 지금 위치(맥 / 윈도우) | 차이 | 공통으로 만들 때 바꿀 것 | 플랫폼에 따라 달라지는 부분 | 위험 |
|---|---|---|---|---|---|---|
| 1 | 폴더명 규칙 `naming.js` | 둘 다 `web/naming.js` | 윈도우: 255자, NFD 제한 없음(`:7`). 맥: 250자 + NFD 500바이트(`origin/local-web:web/naming.js:9-10`). 윈도우에만 평가(`RATING`, `headOf`) | 평가 기능은 그대로 공통. 길이 제한만 설정값으로 받는다 | 길이 제한. 맥 SMB는 NFD 512바이트를 넘으면 목록에서 숨김 | 페이지도 이 파일을 쓰므로 설정값을 서버에서 넘겨야 한다. 맥이 윈도우와 같은 공유 폴더를 보면 윈도우도 NFD 제한이 필요하다 |
| 2 | 경로 `paths.js` | 맥: `web/history.js:131` `movePath`, `basename` / 윈도우: `web/paths.js` | 윈도우는 `\`와 `/`를 모두 구분자로 봄. 맥은 `/`만 | 그대로 공통. `rootOf`에 `/Volumes/이름` 추가 | `rootOf`의 루트 모양 | 낮음. `upperDrive`는 맥 경로에 영향 없음 |
| 3 | 폴더 있음 확인 `isGone` | 맥: `web/server.js:115-117`(`/Volumes`) / 윈도우: `web/scan.js:66` | 윈도우는 `actualPath`로 NFD 이름도 찾음 | 윈도우 것을 공통으로. 루트는 2번 `rootOf` | 루트 모양, 시스템 폴더 이름(`$RECYCLE.BIN` ↔ `.Trashes` 등) | 루트를 못 읽으면 "없음"으로 보지 않는 규칙을 지킨다 |
| 4 | 이력 `history.js` | 둘 다 | 윈도우: `paths.js`, `save.js` 사용, `폴더 이동` 기록 | 윈도우 것을 공통으로 | 없음 | 낮음 |
| 5 | 저장 재시도 `save.js` | 윈도우에만 | Excel 잠금 재시도 | 그대로 공통 | 없음(맥에서는 재시도할 일이 거의 없을 뿐) | 낮음 |
| 6 | 배우 자료 `people.js` | 맥: `folder-renamer.js` + `*.py` + `common.py` / 윈도우: `web/people.js` | 1.3절 표. 같은 함수 9개, 이름이 다른 함수 2쌍 | M2를 고르면 윈도우 것을 공통으로. M1이면 `createFolderRenamer`가 같은 함수 묶음을 돌려주게 맞춘다 | 자료 위치(`AVDICT_DATA`), M1이면 잠금 | 저장 규칙이 다르면 시트 동기화가 엇갈린다. BOM(2장) |
| 7 | 쓰리사이즈 `sizes.js` | 맥: `actress_size.py` + folder-renamer 해석기 / 윈도우: `web/sizes.js` | 순위는 같음. 맥은 해석을 folder-renamer에 맡김 | 윈도우 것을 공통으로. 맥 구현과 결과 비교 | 없음. 페이지 읽기는 `fetchPage`로 받음 | `COMMON_MISTAKES.md` 1번. 비교를 마치기 전에는 바꾸지 않는다 |
| 8 | Gemini 번역 `gemini.js` | 맥: `translate_title.py` / 윈도우: `web/gemini.js` | 윈도우는 REST, 키를 헤더로 | 윈도우 것을 공통으로 | 없음 | 낮음. 같은 모델·프롬프트인지 **미확인** |
| 9 | 번역 순서, 거절 판단 `titles.js`, `uncensor.js` | 맥: `titles.js` / 윈도우: `titles.js` + `isRefusal`, `uncensor.js` | 윈도우에만 거절 판단, 가린 단어 복원 | 그대로 공통 | 없음 | 낮음 |
| 10 | agy, grok 찾기 `agy.js`, `grok.js` | 둘 다 | agy 경로 1줄(`origin/windows:web/agy.js:17` ↔ `origin/local-web:web/agy.js:17`). grok은 윈도우가 `grok.exe`도 찾음 | 실행 파일 위치를 플랫폼 표에서 고른다 | 실행 파일 경로 | `#!/bin/sh` 가짜 프로그램 테스트가 두 플랫폼에서 되는지 |
| 11 | 시트 동기화 `gsheet.js`, `sheets.gs`, `sheets.js` | 둘 다 | 주석 1줄 | 이미 공통. 계획대로 CSV 쓰기 함수만 받는다 | CSV 쓰기 함수(M1일 때만) | 낮음. 이미 cherry-pick으로 맞춰 옴 |
| 12 | 사이트 조회 `lib/` | 둘 다 | `fetcher.js`: 맥은 JAVDB를 curl, 윈도우는 Chrome. `chrome.js`: AppleScript ↔ 확장 프로그램 | `fetcher.js`는 윈도우 것을 공통으로. `chrome.js`만 어댑터 | Chrome 읽기 방식 | 확장 프로그램이 맥에서 되는지 **미확인** |
| 13 | Chrome 연결 `bridge.js`, `extension/`, `login.js` | 맥: AppleScript(`login.js`, `lib/chrome.js`) / 윈도우: `bridge.js`, `extension/` | 방식이 다름 | 확장 프로그램이 맥에서 되면 윈도우 것을 공통으로 | 되지 않으면 맥만 AppleScript | 사람 확인 통과 여부 |
| 14 | 폴더 선택 | 맥: `web/server.js:51-60`(osascript) / 윈도우: `web/windows.js`, `choose-folder.ps1` | 방식이 다름 | 같은 모양 `chooseFolder(start, signal) → { path }`으로 맞춘다 | 전부 | 낮음 |
| 15 | 실행 `start.js` | 윈도우에만(`start-web.cmd`) | 맥은 `npm run web`(실행 파일 없음) | `start.js`의 상태 확인은 공통, 브라우저 열기만 플랫폼별 | Chrome 경로, 실행 파일(`.cmd` ↔ `.command`) | 낮음 |
| 16 | 화면 `index.html`, `check.js`, `undo.js`, `gather.js` | 둘 다(`gather.js`는 윈도우에만) | 경로 나누기, 평가, 모아보기 탭 등 | 2번 `paths.js`를 쓰면 윈도우 것을 공통으로 | 폴더 경로 입력 안내 문구(`G:\…` ↔ `/Volumes/…`) | 화면 시험(`npm run test:features`)이 맥에서 되는지 **미확인** |

플랫폼 코드가 없어 그대로 공통인 파일: `web/works.js`, `web/library.js`, `web/move.js`, `web/ggjav.js`, `web/version.js`, `web/avdbs.js`, `web/avwiki.js`, `web/screenshots.js`, `web/subtitlecat.js`, `web/actresses.js`, `web/javdb.js`. 단, `move.js`의 "드라이브가 다르면 복사"가 `/Volumes`에서 맞게 판단하는지는 **미확인**이다(2번 `rootOf`에 달림).

## 5. 공통 모듈을 나누는 방식

| 방식 | 지금 브랜치 상태와 맞는가 | 시트 공통 커밋 cherry-pick 계획과 | 장점 | 단점 |
|---|---|---|---|---|
| **A. 저장소 하나, 브랜치 하나, 어댑터 파일(추천)** | `windows`가 이미 맥 쪽 기능을 거의 다 가짐. 다른 곳은 4장의 플랫폼 칸뿐 | 동기화를 끝낸 뒤 옮기면 충돌 없음 | 공통 수정이 한 번이면 끝. 파일 이동이 거의 없음. 플랫폼 차이가 `web/platform.js` 한 곳에 모임 | 처음에 맥에서 `windows` 코드를 시험하는 단계가 필요 |
| B. 저장소 하나에 `core/`, `mac/`, `win/` | 거의 모든 파일 경로가 바뀜 | 진행 중인 cherry-pick이 모두 충돌 | 구분이 눈에 보임 | 이동량이 크고, 스펙의 "파일 배치를 크게 바꾸지 않는다"와 어긋남 |
| C. 공통 npm 패키지 + 저장소 둘 | 저장소를 새로 나눠야 함 | 패키지 버전을 올려야 맥이 받음 | 경계가 뚜렷함 | 사용자 한 명에게는 과함. 고칠 때마다 배포 단계가 생김 |
| D. git submodule | 공통 부분을 따로 저장소로 | 서브모듈 갱신 커밋이 두 번 생김 | 공통 코드 버전 고정 | 다루기 어렵고 실수하기 쉬움 |
| E. 지금처럼 브랜치 둘 + cherry-pick | 지금 방식 | 계획 그대로 | 당장 바꿀 것 없음 | 이미 35개 파일이 다르다. 공통 수정마다 `server.js`, `index.html`에서 충돌할 수 있다. 윈도우 기능 13개 커밋이 맥에 없다 |

**추천: A.** 다만 지금 진행 중인 양방향 동기화는 E로 끝낸다. 그 뒤 A로 옮긴다.

- 어댑터는 파일 하나(`web/platform.js`)로 시작한다. `process.platform`으로 고르고, 4장의 "플랫폼에 따라 달라지는 부분"만 둔다: 폴더 선택, 경로 루트, 길이 제한, agy·grok 경로, Chrome 경로, (필요하면) Chrome 읽기.
- macAvDict와 winAvDict는 각 PC에서 같은 저장소를 받은 폴더다. 자료는 각 폴더의 `data/`에 따로 둔다. 시트 동기화는 이미 "동시에 작업하지 않는다"는 전제로 두 PC가 각자 기준 사본을 가진다(`docs/sheets-two-way-plan.md` 2장).

## 6. 옮기는 순서

| 단계 | 내용 | 확인 |
|---|---|---|
| 0 | 양방향 동기화를 지금 계획대로 끝낸다(윈도우 공통 커밋 → 맥 cherry-pick). **단, 7장 1번을 먼저 정한다.** M2면 `sheets-two-way-mac.md` 2~3단계(Python 쓰기, `common.py` 수정)는 최소한으로 하거나 건너뛴다 | `test/gsheet.test.js` 두 PC 통과. 첫 동기화의 "값이 다른 칸" 목록 확인 |
| 1 | 맥에서 `windows` 브랜치를 **다른 폴더**에 받아 시험한다(지금 쓰는 서버 폴더는 그대로). 확장 프로그램을 맥 Chrome에 설치하고 JavLibrary, JAVDB, avdbs, 쓰리사이즈 사이트를 읽어 본다 | 품번 10개 조회 결과가 `local-web`과 같은지. 사람 확인 통과 여부 |
| 2 | 맥에서 Python과 Node의 결과를 비교한다(스펙 6장). 실제 자료 복사본과 저장한 사이트 페이지 사용 | 배우 수, 대표값, 묶은 이름, 쓰리사이즈 결과가 같음 |
| 3 | `windows`에 `web/platform.js`를 만들고 4장의 플랫폼 부분을 옮긴다. 윈도우 동작은 바꾸지 않는다 | 윈도우: `npm test`, `npm run test:features -- --offline`. 새 테스트: 맥 경로의 `rootOf`, `movePath`, 맥 길이 제한 |
| 4 | 맥 어댑터를 채운다: osascript 폴더 선택, `/Volumes` 루트, NFD 500바이트, `~/.local/bin/agy`, (필요하면) AppleScript Chrome | 맥: `npm test`. 시험 서버(`AVDICT_DATA`, `AVDICT_ENV` 복사본)로 폴더 불러오기, 이름 변경, 되돌리기 |
| 5 | 맥 자료를 `data/`로 옮긴다(R8의 맥판: AvDict 폴더 + folder-renamer 작업 폴더의 파일). 경로 변환은 없음 | 배우 수와 대표값이 원본과 같음. BOM이 붙은 CSV를 Excel에서 열어 확인 |
| 6 | 맥 서버를 새 폴더로 바꾼다. `local-web`은 고치지 않고 남긴다. folder-renamer는 7장 2번에 따라 보관하거나 단독 도구로 둔다 | 며칠 사용. 시트 동기화가 두 PC에서 정상 |
| 7 | 남은 윈도우 작업(배우 관리 탭, 폴더명 배우 등록)을 공통 코드로 만든다. 이제 한 번만 만들면 두 PC에 적용된다 | 두 플랫폼에서 테스트 |

양방향 동기화와의 관계:

- `web/gsheet.js`, `web/sheets.gs`, `test/gsheet.test.js`는 이미 공통이라 어느 방식에서도 그대로 간다.
- 갈리는 것은 "CSV 쓰기 함수"와 "이름만 있는 줄 지우지 않기"다. M1이면 Python과 JS 두 번, M2면 `people.js` 한 번이다.
- 0단계를 M1 방식(Python)으로 끝내고 나중에 M2로 바꾸면 Python 작업은 버려진다. 맥은 첫 동기화 전에 배우 CSV가 시트에서 줄을 잃지 않아야 하므로, 최소한 `common.py`의 줄 지우기 필터는 어느 쪽이든 필요할 수 있다(**미확인**: 맥 첫 동기화를 언제 할지에 달림).

## 7. 정할 것

1. 맥도 Python(folder-renamer)을 버리고 윈도우의 Node 코드(`people.js`, `sizes.js`, `gemini.js`)로 바꿀까요? (M1 유지 / M2 바꿈 / M3 둘 다)
2. folder-renamer의 단독 기능 중 맥에서 계속 쓰는 것이 있나요? 여배우 검색 화면(포트 8765), `rename_preview.py` 이름 바꾸기, javfree 스크린샷, URL 이미지 받기, `쓰리사이즈_추출.command`.
3. "새 작업 영역" macAvDict, winAvDict는 새 저장소 이름인가요, 아니면 같은 저장소를 각 PC에 받은 폴더 이름인가요?
4. 맥의 Chrome 읽기를 확장 프로그램으로 바꾸는 시험(6장 1단계)을 해 볼까요, AppleScript를 유지할까요?
5. 맥의 양방향 동기화(`sheets-two-way-mac.md` 2~3단계)를 지금 Python으로 할까요, 1번 결정 뒤 Node로 옮길 때까지 미룰까요? 미루면 그동안 맥에서 배우 정보 동기화를 끌지도 정해야 합니다.
6. 맥과 윈도우가 같은 공유 폴더를 볼 일이 있나요? 있으면 폴더 이름 길이 제한을 두 플랫폼 중 더 엄격한 쪽(맥의 NFD 500바이트)으로 맞춰야 합니다.
7. A로 옮긴 뒤 공통 브랜치 이름을 `windows`로 둘까요, `main` 등으로 바꿀까요?

## 8. 결정 (2026-12-16)

7장에 대한 사용자의 답과, 사용자가 맡긴 3번·7번의 판단이다. 이 절이 위의 추천보다 우선한다.

| # | 결정 |
|---|---|
| 1 | 맥도 Node 코드로 바꾼다. 배우 자료, 쓰리사이즈, 번역은 윈도우의 `web/people.js`, `web/sizes.js`, `web/gemini.js`를 쓴다. |
| 2 | folder-renamer의 단독 기능(여배우 검색 화면, 이름 바꾸기, javfree 스크린샷 등)은 맥에서 계속 쓴다. folder-renamer는 맥 전용 Python 도구로 남긴다. |
| 3 | **저장소는 AvDict 하나.** folder-renamer는 지금 저장소를 그대로 둔다. 아래 "작업 영역" 참고. |
| 4 | 맥의 Chrome 읽기를 확장 프로그램으로 바꾸는 시험은 맥에서 따로 한다(`docs/mac-chrome-test.md`). 결과로 `web/platform.js`에 AppleScript를 남길지 정한다. |
| 5 | 맥을 Node로 바꾼 뒤에 배우 정보 양방향 동기화를 한다. cherry-pick 계획(`sheets-two-way-mac.md`의 Python 쓰기 함수)은 하지 않는다. |
| 6 | 두 PC는 같은 공유 폴더를 보지만 폴더 이름 길이는 맞추지 않는다. 윈도우는 255자 규칙을 그대로 쓴다. 맥에서 보이지 않는 폴더는 윈도우에서 이름을 바꾼다. |
| 7 | **공통 브랜치는 `main`.** |

### 작업 영역

| 이름 | 무엇 | 위치 |
|---|---|---|
| winAvDict | AvDict 저장소의 `main`을 받은 윈도우 폴더 | 예: `C:\ClaudeCode Project\winAvDict` |
| macAvDict | AvDict 저장소의 `main`을 받은 맥 폴더 + 옆의 folder-renamer 폴더. 둘을 담은 VS Code 작업 영역 파일 `macAvDict.code-workspace` | 예: `~/…/macAvDict/`, `~/…/folder-renamer/` |

- 새 폴더로 받는 이유: 지금 쓰는 폴더(`AvDict`, `local-web`)를 고치지 않고 남겨 두었다가, 새 폴더가 잘 되는 것을 본 뒤 바꾼다.
- 저장소를 하나로 두는 이유: 4장의 공통 모듈 16개를 한 번만 고치면 두 PC에 들어간다. 두 저장소로 나누면 공통 수정마다 옮기는 일이 생긴다(5장 C, E의 단점).
- folder-renamer를 합치지 않는 이유: 맥에서만 쓰는 Python 도구이고 자기 테스트와 실행 환경(`venv`)이 따로 있다. AvDict에 넣으면 윈도우 저장소에 쓰지 않는 Python이 들어온다.

### 브랜치 이름을 `main`으로 하는 이유

- `master`는 원래 프로젝트(gdjdkid/AvDict)의 코드이고 지금도 그 상태다. 겹치지 않게 다른 이름을 쓴다.
- `windows`, `local-web`은 옮긴 뒤 지우지 않고 그대로 보관한다.

### 맥이 folder-renamer와 같이 쓰는 배우 CSV

맥의 AvDict(Node)와 folder-renamer(Python)는 같은 `folder-renamer/actress_sizes.csv`를 쓴다. 그래서 다음이 필요하다.

- AvDict는 배우 CSV 위치를 설정으로 받는다(맥은 folder-renamer의 파일). 함께 써야 하는 다른 파일(번역 등)은 맥 시험 때 정한다(**미확인**).
- folder-renamer `common.py`가 같은 규칙을 따른다: BOM이 있어도 읽음(`utf-8-sig`), 이름만 있는 줄을 지우지 않음, 사이즈를 그 줄에 채움, 모르는 열을 지킴(`003-hardening`에 일부 있음).
- 잠금: folder-renamer는 `.lock` 파일로 잠그지만 Node는 이 잠금에 참여하지 못한다. 동시에 작업하지 않는다는 전제와, 양쪽 모두 임시 파일에 쓴 뒤 바꿔 넣는 저장으로 충분하다고 본다.

### 바뀐 순서

| 단계 | 내용 | 확인 | 상태(2026-12-16) |
|---|---|---|---|
| 1 | 맥에서 Chrome 확장 프로그램 시험 | `docs/mac-chrome-test.md`의 결과표 | 맥에서 할 일 |
| 2 | 맥에서 Python과 Node의 배우 자료 결과 비교(6장 2단계) | 배우 수, 대표값, 묶은 이름, 쓰리사이즈가 같음 | 윈도우에서 코드로 비교함. 남은 차이는 `docs/sheets-two-way-mac.md`의 "맥에서 정할 것" |
| 3 | `origin/windows`에서 `main`을 만들고 `web/platform.js`로 플랫폼 부분을 모은다. 윈도우 동작은 그대로 | 윈도우: `npm test`, `npm run test:features -- --offline` | **완료**(`105ee3a`). `main`은 아직 원격에 없음 |
| 4 | 맥 어댑터(폴더 선택, `/Volumes`, agy 위치, 1단계 결과에 따른 Chrome), 배우 CSV 위치 설정, folder-renamer 호환 수정 | 맥: `npm test`, folder-renamer 테스트, 시험 서버 | 일부. 폴더 선택(osascript), Finder 열기, Chrome 열기, `start-web.command`, 배우 CSV 위치(`ACTRESS_CSV`)는 `main`에 있음. folder-renamer 수정은 작업 폴더에 있음(커밋 전). 남은 것은 아래 |
| 5 | winAvDict, macAvDict 폴더로 받아 며칠 사용 | 두 PC에서 조회, 이름 변경, 이미지 저장 | 남음 |
| 6 | `main`에서 배우 정보 양방향 동기화(`docs/sheets-two-way-plan.md`) → Apps Script 한 번 재배포 → 첫 동기화 | 계획 5장 | 코드 **완료**(`170802e`, `36875ea`). 재배포 **완료**(2026-12-16, 예전 `groups` 요청도 그대로 받음). 윈도우 첫 동기화 **완료**. 맥 첫 동기화가 남음 |
| 7 | 남은 윈도우 작업(배우 관리 탭, 폴더명 배우 등록)을 `main`에서 | 두 PC에서 테스트 | 남음 |

4단계에서 남은 맥 항목(2026-12-16: `rootOf`와 `otherDrives`는 코드를 고쳤고, 맥에서 확인만 남음):

| 곳 | 지금 | 맥에서 생기는 일 |
|---|---|---|
| `web/paths.js` `rootOf` | **고침**: `/Volumes/이름/`도 루트로 본다. 모아보기(`web/gather.js`)도 맥 경로를 `/`로 잇는다(`separatorOf`). 고치기 전에는 | `/Volumes/…` 경로에 `''`를 준다. `web/scan.js` `isGone`이 늘 `false`여서 앱 밖에서 옮긴 폴더를 `history.csv`에 고쳐 쓰지 않는다. 배우별 모아보기(`web/gather.js`)는 드라이브별로 묶지 못하고, 옮길 때 같은 디스크도 다른 드라이브로 센다 |
| `web/platform.js` `otherDrives` | **고침**: 맥은 시동 디스크를 뺀 `/Volumes/*`를 준다. 고치기 전에는 `A:\`~`Z:\`만 찾아서 | 배우별 모아보기의 **모든 드라이브**가 맥에서 아무것도 찾지 못한다 |
| `web/agy.js` `agyCli` | **고침**(2026-12-16): 윈도우 `AppData/Local/agy/bin/agy.exe`, 맥 `~/.local/bin/agy` 순서로 찾는다. 맥에서 같은 옵션으로 번역되는 것을 확인함. 고치기 전에는 | 맥에서 agy를 찾지 못해 agy 번역, 제목 줄이기, 한국어 배우명이 안 된다 |
