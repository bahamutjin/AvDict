# Architecture Map

```
index.js             CLI (jav)
lib/                 사이트 조회(fetcher), 캐시, Chrome 읽기, 주연 배우 선별(actress)
web/server.js        로컬 서버와 /api/*
web/index.html       조회 탭과 두 탭의 공통 화면 함수(api, apiWithLogin, job)
web/check.js         정리한 폴더 점검 탭
web/undo.js          이름 변경 되돌리기 창(두 탭 공통)
web/subtitles.js      자막 검사 화면(두 탭 공통), web/subtitlecat.js가 사이트를 읽음
web/sheets.js        구글 시트 동기화 창(두 탭 공통), web/gsheet.js가 CSV를 보내고 web/sheets.gs가 시트에서 받음
web/naming.js        폴더명 규칙(서버와 페이지가 함께 사용)
web/bridge.js        서버와 Chrome 확장 프로그램 연결(할 일을 주고 HTML을 받음)
extension/           평소 쓰는 Chrome에서 페이지를 읽는 확장 프로그램. 고치면 manifest.json의 version을 올림
web/paths.js         Windows 경로 함수(서버와 페이지가 함께 사용)
web/save.js          파일 저장과 잠긴 파일(Excel) 안내
web/works.js         이력에서 품번별 제목, 배우, 발매일, 쓰리사이즈를 모아 works.csv에 채움
web/actresses.js     배우 찾기와 저장
web/folder-renamer.js, web/*.py   folder-renamer 연동
web/agy.js, web/grok.js           제목 번역
web/scan.js, rename.js, screenshots.js, history.js   폴더 읽기, 이름 변경, 이미지, 이력
test/                Vitest
```

## Data

- 배우 자료: `../folder-renamer/actress_sizes.csv` 하나를 두 프로젝트가 함께 씁니다. 키는 일본어명, `main`은 대표 이름입니다.
- 번역: `../folder-renamer/translation_cache.json`
- git에 올리지 않는 파일: `actress_names.json`(품번별 배우), `history.csv`(이력, 백업은 `history.backup-*.csv`), `works.csv`(품번별 한국어·일본어 제목, 배우, 발매일, 쓰리사이즈, 직접 고친 값 유지), `subtitles.json`(자막 사이트 검색 결과), `.env`

## Flows

- 배우 찾기: folder-renamer 자료 → avdbs → av-wiki → (점검 탭만) JAVDB·JavLibrary → agy 한국어 표기
- 번역: agy → folder-renamer의 Gemini API → Grok
