# 맥에서 할 일: 배우 정보 양방향 동기화

> **2026-12-16 바뀜**: 맥도 AvDict의 Node 코드를 쓰기로 했습니다(`docs/platform-split-analysis.md` 8장). 그래서 전에 적었던 "공통 커밋 cherry-pick"과 "Python 쓰기 스크립트"는 하지 않습니다. 맥에서 남은 일은 folder-renamer가 AvDict와 같은 규칙으로 배우 CSV를 쓰게 하는 것뿐입니다.

계획 전체는 `docs/sheets-two-way-plan.md`에 있습니다.

## 언제

`docs/platform-split-analysis.md` 8장의 4단계(맥 어댑터와 folder-renamer 호환 수정)에서 합니다. 그 전에 Apps Script를 재배포하지 않습니다.

## 지금 상태 (2026-12-16)

- AvDict `main`: 양방향 동기화와 배우 CSV 규칙이 들어갔다(`105ee3a` `web/platform.js`, `170802e` 공통 코드와 `people.js`, `36875ea` 서버·화면 연결). 아직 원격에 푸시하지 않았다.
- folder-renamer: 아래 표의 수정이 윈도우 PC의 folder-renamer 작업 폴더(`main`)에 있다. **커밋 전**이다. 고친 파일은 `common.py`, `rename_preview.py`, `cache_actress_sizes.py`, `tests/test_common.py`, 새 파일 `tests/test_avdict_compat.py`.
- 맥은 `.env`에 `ACTRESS_CSV=<folder-renamer 폴더>/actress_sizes.csv`를 넣는다. 환경 변수 `AVDICT_ACTRESS_CSV`가 있으면 그것이 먼저다.

## folder-renamer에서 고칠 것 (`main` 브랜치)

맥의 AvDict(Node)와 folder-renamer(Python)가 같은 `actress_sizes.csv`를 쓰므로, 한쪽이 저장할 때 다른 쪽의 줄이나 열을 지우면 안 됩니다.

| 파일 | 바꿀 것 | 상태 |
|---|---|---|
| `common.py` `read_csv_rows` | `encoding="utf-8-sig"`로 읽는다. AvDict는 파일 맨 앞에 BOM을 붙여 저장해서, 지금처럼 읽으면 첫 열 이름이 `ja`가 아니게 된다. | 고침(커밋 전) |
| `common.py` `write_csv_rows` | 사이즈가 생긴 배우의 이름만 있는 줄을 지우는 필터를 없앤다. `fieldnames`를 `CSV_FIELDS` + 모르는 열로 해서 시트에서 온 열(`생년월일` 등)을 버리지 않는다. | 고침(커밋 전). 모르는 열 유지도 이 수정에 들어 있다 |
| `common.py` `add_size_row` | 새 함수. 그 배우의 사이즈가 빈 줄이 있으면 그 줄에 `sizes`, `used`, `source`, `updated`를 채우고(`ko`, `original`은 비어 있을 때만), 없을 때만 새 줄을 추가한다. | 고침(커밋 전) |
| `rename_preview.py` `append_size_to_cache` | `add_size_row`를 쓴다. | 고침(커밋 전) |
| `rename_preview.py` `load_used_sizes` | 이름만 있는 줄이 사이즈 있는 줄을 덮지 않게 한다. | 고침(커밋 전) |
| `cache_actress_sizes.py` | `merge_new_rows`로 새로 찾은 줄을 합친다(`add_size_row` 사용). | 고침(커밋 전) |
| `web_runner.py` `_update_actress_locked` | 아래 "맥에서 정할 것" (b) | 안 고침 |
| `.gitignore` | 아래 "맥에서 정할 것" (f) | 안 고침 |

`origin/003-hardening`을 합칠지는 이 수정과 겹치는지 보고 정한다.

AvDict의 `web/people.js`도 같은 규칙으로 바뀌므로, 같은 입력에 같은 결과를 내는지 확인합니다(`.claude/COMMON_MISTAKES.md` 1번).

## 맥에서 정할 것

Python(folder-renamer)과 Node(AvDict `web/people.js`, `web/sizes.js`)를 비교해 남은 차이입니다. 같은 CSV를 쓰므로 맞출지, 차이를 둘지 정합니다.

| # | 차이 | Node(AvDict) | Python(folder-renamer) |
|---|---|---|---|
| a | 이름만 있는 줄에 사이즈를 채울 때 그 줄의 `ko` | `update`가 새 `ko`로 덮는다 | `add_size_row`가 기존 `ko`를 둔다(비어 있을 때만 채움) |
| b | 사이즈를 고칠 줄 | 사이즈가 빈 줄에 채운다 | `web_runner.py` `_update_actress_locked`는 아직 첫 줄을 고친다 |
| c | 배우의 대표값 고르기 | `people()` | `load_used_sizes`. 고르는 값이 3가지 경우에서 다르다 |
| d | 값 앞의 `'`(`-`, `=`, `+`, `@`로 시작하는 값에 붙음) | 뗀다 | 떼지 않는다 |
| e | 쓰리사이즈 사이트 해석 | avwikidb·minnano에서 배우명이 페이지에 있어야 값을 쓴다. 전각 숫자를 읽는다 | 다르다 |
| f | `backup/` 폴더 | AvDict가 배우 CSV 옆에 `backup/`을 만든다. 맥에서는 folder-renamer 폴더 안이다 | `.gitignore`에 없으므로 넣어야 한다 |

- (c), (e)는 `.claude/COMMON_MISTAKES.md` 1번에 해당한다. 맞추면 `test/people.test.js`, `test/sizes.test.js`와 folder-renamer 테스트를 함께 실행한다.
- 맥이 AvDict(Node)로 배우를 찾게 되면 (c), (e)는 folder-renamer 화면에만 남는다. 그때 맞출지 정한다.

## 확인

```bash
./venv/bin/python -m pytest      # folder-renamer
```

- AvDict가 저장한(BOM이 붙은) CSV를 folder-renamer가 읽고 저장해도 줄 수, 열, `생년월일` 값이 그대로인지 봅니다. 자료 복사본으로 합니다.
- 사이즈를 찾으면 이름만 있던 줄에 채워지는지 봅니다.

## Claude Code에게

- 이 문서의 코드 수정과 테스트는 해도 됩니다. 실제 자료로 시험하지 않습니다.
- folder-renamer 커밋·푸시는 사용자에게 확인한 뒤 합니다.
