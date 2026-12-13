# Quick Start Commands

```bash
npm run web        # 웹 UI: http://localhost:4310
npm test           # 전체 테스트
node index.js SSIS-001 --json --lang kr --source javdb

# folder-renamer 테스트
(cd ../folder-renamer && ./venv/bin/python -m pytest -q)

# 시험 서버: 실제 자료 대신 복사본을 사용
PORT=4399 FOLDER_RENAMER=<복사본 폴더> AVDICT_ACTRESSES=<복사본.json> AVDICT_HISTORY=<임시.csv> AVDICT_SUBTITLES=<임시.json> AVDICT_WORKS=<임시.csv> AVDICT_ENV=<임시.env> node web/server.js
```

- `web/server.js`나 import하는 모듈을 고치면 서버를 다시 켭니다. 먼저 진행 중인 작업이 없는지 확인합니다.
- `web/index.html`, `web/check.js`, `web/undo.js`, `web/subtitles.js`, `web/naming.js`는 페이지를 새로고침하면 반영됩니다(`naming.js`는 서버도 쓰므로 재시작도 필요).
- 시험 서버에 `AVDICT_ENV`를 빼면 실제 `.env`의 `SHEETS_URL`로 시험 자료가 올라갑니다.
- `web/*.py`는 실행할 때마다 새로 읽습니다.
