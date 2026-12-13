# Common Mistakes

### 1. folder-renamer의 함수를 안 쓰는 줄 알고 지움

`web/*.py`가 folder-renamer의 `common.py`, `rename_preview.py`, `web_runner.py`, `lookup_actress_size.py`를 import합니다.
**확인**: folder-renamer를 고치기 전에 AvDict `web/*.py`도 검색하고, 고친 뒤 두 프로젝트의 테스트를 모두 실행합니다.

### 2. 품번이 같으면 같은 작품이라고 봄

다른 작품이 같은 품번을 쓰기도 합니다(예: `NHMS-001`).
**확인**: 다른 사이트의 정보를 합칠 때 발매일이나 제목도 비교합니다(`web/actresses.js`의 `sameWork`).

### 3. 시험하다가 실제 자료를 바꿈

`/api/*`는 `history.csv`, `actress_names.json`, folder-renamer의 `actress_sizes.csv`와 `translation_cache.json`에 저장합니다.
**확인**: `.claude/QUICK_START.md`의 시험 서버로 복사본을 씁니다.

### 4. 폴더 이름의 한글 비교와 길이

macOS는 한글 경로를 NFD로 줄 수 있고, SMB는 긴 이름을 목록에서 숨깁니다.
**확인**: 비교 전에 `normalize('NFC')`를 하고, 길이는 `web/naming.js`의 `fits`로 검사합니다(250자, NFD 500바이트).

### 5. 실패한 테스트를 놓치고 커밋함

`| tail`로 넘기면 테스트의 종료 코드가 사라집니다.
**확인**: 테스트와 커밋을 한 번에 실행할 때 `set -e -o pipefail`을 먼저 씁니다.
