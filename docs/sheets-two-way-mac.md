# 맥에서 할 일: 배우 정보 양방향 동기화

> **2026-12-16 바뀜**: 맥도 AvDict의 Node 코드를 쓰기로 했습니다(`docs/platform-split-analysis.md` 8장). 그래서 전에 적었던 "공통 커밋 cherry-pick"과 "Python 쓰기 스크립트"는 하지 않습니다. 맥에서 남은 일은 folder-renamer가 AvDict와 같은 규칙으로 배우 CSV를 쓰게 하는 것뿐입니다.

계획 전체는 `docs/sheets-two-way-plan.md`에 있습니다.

## 언제

`docs/platform-split-analysis.md` 8장의 4단계(맥 어댑터와 folder-renamer 호환 수정)에서 합니다. 그 전에 Apps Script를 재배포하지 않습니다.

## folder-renamer에서 고칠 것 (`main` 브랜치)

맥의 AvDict(Node)와 folder-renamer(Python)가 같은 `actress_sizes.csv`를 쓰므로, 한쪽이 저장할 때 다른 쪽의 줄이나 열을 지우면 안 됩니다.

| 파일 | 바꿀 것 |
|---|---|
| `common.py` `read_csv_rows` | `encoding="utf-8-sig"`로 읽는다. AvDict는 파일 맨 앞에 BOM을 붙여 저장해서, 지금처럼 읽으면 첫 열 이름이 `ja`가 아니게 된다. |
| `common.py` `write_csv_rows` | 사이즈가 생긴 배우의 이름만 있는 줄을 지우는 필터를 없앤다. `fieldnames`를 `CSV_FIELDS` + 모르는 열로 해서 시트에서 온 열(`생년월일` 등)을 버리지 않는다. `origin/003-hardening`에 모르는 열을 지키는 수정이 있으니 먼저 합친다. |
| `rename_preview.py` `append_size_to_cache` | 그 배우의 이름만 있는 줄이 있으면 그 줄에 사이즈를 채운다. 없을 때만 새 줄을 추가한다. |
| `cache_actress_sizes.py` | 위와 같다. |

AvDict의 `web/people.js`도 같은 규칙으로 바뀌므로, 같은 입력에 같은 결과를 내는지 확인합니다(`.claude/COMMON_MISTAKES.md` 1번).

## 확인

```bash
./venv/bin/python -m pytest      # folder-renamer
```

- AvDict가 저장한(BOM이 붙은) CSV를 folder-renamer가 읽고 저장해도 줄 수, 열, `생년월일` 값이 그대로인지 봅니다. 자료 복사본으로 합니다.
- 사이즈를 찾으면 이름만 있던 줄에 채워지는지 봅니다.

## Claude Code에게

- 이 문서의 코드 수정과 테스트는 해도 됩니다. 실제 자료로 시험하지 않습니다.
- folder-renamer 커밋·푸시는 사용자에게 확인한 뒤 합니다.
