# 맥에서 할 일: 배우 정보 양방향 동기화

계획 전체는 `docs/sheets-two-way-plan.md`에 있습니다. 이 문서는 맥(`local-web` 브랜치, folder-renamer)에서 할 일만 적습니다.

## 지금 할 일

- **Apps Script를 아직 재배포하지 않습니다.** `docs/sheets-redeploy.md`의 2단계는 아래 5단계까지 끝난 뒤에 합니다.
- 윈도우 쪽 공통 커밋이 `windows` 브랜치에 올라올 때까지 1단계부터 시작하지 않습니다. 올라오면 커밋 메시지에 "배우 정보 양방향"이 들어 있습니다.

## 1. 공통 코드 가져오기

```bash
git status -s                    # 고친 파일이 있으면 먼저 커밋하거나 사용자에게 묻는다
git pull                         # local-web
git fetch origin windows
git log --oneline origin/windows # 공통 커밋(web/gsheet.js, web/sheets.gs, test/gsheet.test.js만 바뀜)을 찾는다
git cherry-pick <공통 커밋>
```

충돌하면 `web/gsheet.js`는 공통 커밋을 따르고, `local-web`에만 있는 주석은 다시 넣습니다.

## 2. 배우 CSV 쓰기 함수 (`local-web`)

공통 코드는 합친 결과를 쓰는 함수를 배우 정보 설정에서 받습니다. 맥은 Python으로 씁니다.

- 지금의 `web/merge_sheet_actresses.py`(빈 칸만 채움)를 "합친 줄을 받아 쓰기만 하는" 스크립트로 바꿉니다.
  - 표준 입력: `{ "hash": 비교에 쓴 CSV의 sha256, "header": [...], "rows": [[...], ...] }`
  - `common.file_lock`으로 잠근 뒤 지금 CSV의 해시가 `hash`와 다르면 쓰지 않고 `{"written": false}`를 출력합니다. 공통 코드는 다음 동기화에서 다시 합칩니다.
  - 같으면 `rows`를 그대로 저장합니다. 모르는 열도 버리지 않습니다.
- `web/folder-renamer.js`의 `mergeSheet`와 `web/server.js`의 `createSheetSync` 호출을 공통 코드의 새 설정 형식에 맞춥니다.

## 3. 이름만 있는 줄을 지우지 않기 (folder-renamer 저장소, `main`)

| 파일 | 바꿀 것 |
|---|---|
| `common.py` `write_csv_rows` | 사이즈가 생긴 배우의 이름만 있는 줄을 지우는 필터를 없앤다. `fieldnames`를 `CSV_FIELDS` + 모르는 열로 해서 시트에서 온 열(`생년월일` 등)을 버리지 않는다. |
| `rename_preview.py` `append_size_to_cache` | 그 배우의 이름만 있는 줄이 있으면 그 줄에 사이즈를 채운다. 없을 때만 새 줄을 추가한다. |
| `cache_actress_sizes.py` | 위와 같다. |
| AvDict `web/link_actress.py` | 묶기를 풀 때 이름만 있는 줄을 지우지 않는다. |

윈도우의 `web/people.js`도 같은 규칙으로 바뀌므로, 두 쪽이 같은 입력에 같은 결과를 내는지 확인합니다(`.claude/COMMON_MISTAKES.md` 1번).

## 4. 폴더를 고를 때 받기 (`local-web`)

폴더를 읽는 API(`/api/scan`, `/api/check` 등) 앞에서 공통 코드의 "배우 정보 받기"를 부릅니다. 15초 안에 끝나지 않거나 실패하면 로컬 자료로 진행하고 화면에 알립니다. 두 탭이 함께 쓰는 공통 함수로 만듭니다.

## 5. 확인

```bash
npm test                         # AvDict
./venv/bin/python -m pytest      # folder-renamer
```

- 가짜 시트 테스트(`test/gsheet.test.js`)가 맥에서도 통과해야 합니다.
- folder-renamer에서 사이즈를 찾으면 이름만 있던 줄에 채워지고, `생년월일` 열이 남는지 봅니다.
- 실제 자료로 시험하지 않습니다. 시험 서버와 자료 복사본을 씁니다.

끝나면 커밋·푸시하고 사용자에게 알립니다. 그다음 사용자가 Apps Script를 한 번 재배포합니다(`docs/sheets-redeploy.md`, `VERSION = 3`).

## Claude Code에게

- 이 문서의 명령, 코드 수정, 테스트는 해도 됩니다. 실제 자료를 시험에 쓰지 않습니다.
- 서버를 다시 켜기 전에는 진행 중인 작업이 없는지 사용자에게 확인합니다.
- Apps Script 편집과 배포는 사용자가 합니다. 순서만 안내합니다.
