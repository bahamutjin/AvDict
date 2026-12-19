# Architecture Map

```
index.js             CLI (jav)
lib/                 사이트 조회(fetcher), 캐시, Chrome 읽기, 주연 배우 선별(actress)
web/server.js        로컬 서버와 /api/*
web/index.html       조회 탭과 두 탭의 공통 화면 함수(api, apiWithLogin, job)
web/check.js         정리한 폴더 점검 탭
web/gather.js        배우별 모아보기 탭
web/feed-tab.js      피드 탭 화면과 화면 이동(주소 # 부분). web/feed-ui.js 피드 화면들이 함께 쓰는 함수(요소 만들기, 링크, 사진 크게 보기)
web/feed-home.js, feed-people.js, feed-works.js, feed-ranks.js, feed-sns.js, feed-oppai.js, feed-explore.js   피드 탭의 홈·수집 현황 / 배우·보관 / 작품 / 순위 / SNS / 가슴 / 사진 격자·전체 검색·글 상세
web/feed.js          사이트 글·순위·이미지 수집과 저장(Turso). web/feed-schema.js 표 정의, web/feed-view.js 탭에 줄 자료, web/feed-sites.js 주소별 수집기
web/sheet-mirror.js, web/portal-sheet.js   Turso → 구글 시트 내보내기(작업 이력·작품 목록·배우 정보·뮤즈-*, 포털-* 탭). 수동 실행 scripts/sheet-mirror.mjs [--dry]
scripts/collect-kone.mjs   코네 글 전체 수집. 글마다 시작·완료를 data/kone-collect.json에 적어 이어서 함
web/oppai.js, scripts/oppai.mjs   おっぱい名鑑 배우 페이지 해석과 읽기(가슴, 가슴_이미지·플레이·댓글·작품 표)
web/stage-names.js   같은 사람인지 확인할 배우를 고르는 규칙(저장은 feed.js)
web/kone.js, ksk.js, memorylane*.js, avkenkyukai.js, eenuki.js, tweets.js   사이트별 파서
web/undo.js          이름 변경 되돌리기 창(두 탭 공통)
web/subtitles.js      자막 검사 화면(두 탭 공통), web/subtitlecat.js가 사이트를 읽음
web/sheets.js        구글 시트 동기화 창(두 탭 공통). web/gsheet.js가 작업 이력·작품 목록은 바뀐 묶음만 보내고, 배우 정보는 시트·CSV·기준 사본을 비교해 양방향으로 맞춤(mergeTable). web/sheets.gs가 시트에서 읽고 씀. .env에 TURSO_URL이 있으면 web/turso.js가 sheets.gs 대신 Turso(시트 하나 = 표 하나)에서 같은 규칙으로 읽고 씀
web/naming.js        폴더명 규칙(서버와 페이지가 함께 사용)
start-web.cmd, start-web.command(맥), web/start.js   더블클릭 실행(서버를 켜고 Chrome으로 화면을 염)
web/version.js       켜진 뒤 코드가 바뀌었는지 확인
web/platform.js      Windows·macOS에 따라 다른 부분(폴더 선택 창, 폴더 열기, 브라우저 열기, 배우 CSV 위치)
web/windows.js, web/choose-folder.ps1   Windows 폴더 선택 창(platform.js가 부름)
web/bridge.js        서버와 Chrome 확장 프로그램 연결(할 일을 주고 HTML을 받음)
web/wait-limit.js    사람 확인을 기다리는 시간(요일·시각·공휴일). 공휴일 목록은 해마다 더함
extension/           평소 쓰는 Chrome에서 페이지를 읽는 확장 프로그램. 고치면 manifest.json의 version을 올림
web/paths.js         Windows 경로 함수(서버와 페이지가 함께 사용)
web/save.js          파일 저장과 잠긴 파일(Excel) 안내
web/works.js         이력에서 품번별 제목, 배우, 발매일, 쓰리사이즈를 모아 works.csv에 채움
web/ggjav.js         다른 사이트에서 못 받은 커버와 스크린샷을 ggjav.com에서 찾음
web/actresses.js     배우 찾기와 저장
web/people.js        배우 자료, 쓰리사이즈 기록, 번역 저장(actress_sizes.csv 등)
web/sizes.js         쓰리사이즈 사이트 목록, 해석, 값 고르기
web/agy.js, web/gemini.js, web/grok.js   제목 번역
web/claude.js        배우별 X 게시물 요약에서 agy가 실패하면 이어받음(Claude Code)
web/scan.js, rename.js, screenshots.js, history.js   폴더 읽기, 이름 변경, 이미지, 이력
web/library.js       폴더 이름에서 배우를 읽어 위치 목록(data/library.json) 관리
web/move.js          폴더 이동(드라이브가 다르면 복사, 비교, 원본 삭제)
test/                Vitest
```

## Data

사용자 자료는 모두 `data/`에 있고 git에 올리지 않습니다. `AVDICT_DATA`로 위치를 바꿉니다.

- 배우 자료: `actress_sizes.csv`. 고치기 전 파일은 하루에 하나씩 그 옆 `backup/`에 남습니다. 키는 일본어명, `main`은 대표 이름입니다. 줄을 지우지 않습니다. 위치는 `.env`의 `ACTRESS_CSV`(또는 `AVDICT_ACTRESS_CSV`)로 바꾸며, 맥은 folder-renamer의 `actress_sizes.csv`를 씁니다(`web/platform.js` `actressCsv`).
- 구글 시트: `.env` 옆의 `.sheets-sent.json`(보낸 묶음), `.sheets-base/`(배우 정보의 기준 사본, 마지막으로 맞춘 시트 내용. `SHEETS_URL`이 바뀌면 지움). 둘 다 PC마다 따로 가지며 git에 올리지 않습니다.
- 번역: `translation_cache.json`, 사이트별 쓰리사이즈 기록: `size_lookups.json`
- 그 밖의 파일: `actress_names.json`(품번별 배우), `history.csv`(이력, 백업은 `history.backup-*.csv`), `works.csv`(품번별 한국어·일본어 제목, 배우, 발매일, 쓰리사이즈, 직접 고친 값 유지), `subtitles.json`(자막 사이트 검색 결과), `.env`

## Flows

- 배우 찾기: 저장된 배우 자료 → av-wiki → JAVDB·JavLibrary → agy → Claude → Grok 한국어 표기(추정). AVDBS는 읽지 않고 링크만 준다
- 번역: agy → Gemini API → Grok
