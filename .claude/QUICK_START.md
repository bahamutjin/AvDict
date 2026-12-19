# Quick Start Commands

```bash
npm run web        # 웹 UI: http://localhost:4310
npm test           # 전체 테스트
npm run test:features -- --offline   # docs/feature-spec.md대로 화면 시험(AvDict를 끄고 실행)
node index.js SSIS-001 --json --lang kr --source javdb
node scripts/collect-kone.mjs        # 코네 글 전체 수집(서버가 켜져 있어야 함). 멈춰도 다시 실행하면 이어서 함
node scripts/fill-works.mjs [개수]   # 피드 품번 중 작품 정보 없는 것을 언급 많은 순으로 채움(서버 필요). 이어서 함
node scripts/work-summaries.mjs [--min 3] [--limit N] [--dry]   # 글이 3개 이상인 작품의 소개·반응 요약(작품_요약 표)을 AI로 만듦(서버 필요). 이어서 함
node scripts/image-codes.mjs --all [--dry]   # (맥) 품번 없는 코네 글의 받아 둔 이미지에서 품번을 읽어 규칙 통과분만 DB에, 나머지는 data/ocr-후보.csv
node scripts/oppai.mjs <일본어명...> [--dry]   # おっぱい名鑑에서 가슴 특징·평점·사진·댓글·출연작을 가슴 표들에(사진은 data/feed/actors/<배우>/breast/)

# 시험 서버: 실제 자료 대신 복사본을 사용
PORT=4399 AVDICT_DATA=<복사본 폴더> AVDICT_ENV=<임시.env> node web/server.js
```

- `web/server.js`나 import하는 모듈을 고치면 서버를 다시 켭니다. 먼저 진행 중인 작업이 없는지 확인합니다.
- `web/index.html`, `web/check.js`, `web/gather.js`, `web/feed-tab.js`, `web/undo.js`, `web/subtitles.js`, `web/naming.js`는 페이지를 새로고침하면 반영됩니다(`naming.js`는 서버도 쓰므로 재시작도 필요).
- 피드는 `turso dev --port 8090 --db-file <복사본>.db`로 시험합니다(`<임시.env>`에 `TURSO_URL=http://127.0.0.1:8090`). 복사본은 `.feed-samples/dev/`(git 제외)에 둡니다.
- 시험 서버에 `AVDICT_ENV`를 빼면 실제 `.env`의 `TURSO_URL`(없으면 `SHEETS_URL`)로 시험 자료가 올라갑니다.
