# Common Mistakes

### 1. 쓰리사이즈 해석이나 배우 저장 규칙을 원본과 다르게 고침

`web/sizes.js`와 `web/people.js`는 folder-renamer(Python)에서 옮긴 것이고, 원본과 결과가 같은지 비교해 맞췄습니다.
**확인**: 정규식이나 고르는 순서를 바꾸면 `test/sizes.test.js`, `test/people.test.js`를 실행하고, 실제 사이트 페이지로도 확인합니다.

### 2. 품번이 같으면 같은 작품이라고 봄

다른 작품이 같은 품번을 쓰기도 합니다(예: `NHMS-001`).
**확인**: 다른 사이트의 정보를 합칠 때 발매일이나 제목도 비교합니다(`web/actresses.js`의 `sameWork`).

### 3. 시험하다가 실제 자료를 바꿈

`/api/*`는 `data/`의 `history.csv`, `actress_names.json`, `actress_sizes.csv`, `translation_cache.json` 등에 저장합니다.
**확인**: `.claude/QUICK_START.md`의 시험 서버로 복사본을 씁니다.

### 4. 폴더 이름의 한글 비교와 길이

macOS에서 만든 폴더는 한글 이름이 NFD일 수 있고, Windows는 폴더 이름을 255자까지만 허용합니다.
**확인**: 비교 전에 `normalize('NFC')`를 하고, 길이는 `web/naming.js`의 `fits`로 검사합니다(255자).

### 5. 실패한 테스트를 놓치고 커밋함

`| tail`로 넘기면 테스트의 종료 코드가 사라집니다.
**확인**: 테스트와 커밋을 한 번에 실행할 때 `set -e -o pipefail`을 먼저 씁니다.
