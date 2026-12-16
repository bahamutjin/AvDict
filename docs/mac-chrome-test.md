# 맥에서 Chrome 확장 프로그램 시험

맥의 AvDict는 지금 AppleScript로 Chrome을 움직여 페이지를 읽습니다(`local-web`의 `lib/chrome.js`). 윈도우판은 Chrome 확장 프로그램으로 읽습니다(`extension/`, `web/bridge.js`).
맥도 확장 프로그램으로 읽을 수 있는지 시험합니다. 결과에 따라 공통 코드(`main`)의 맥 어댑터에 AppleScript를 남길지 정합니다(`docs/platform-split-analysis.md` 8장).
공통 브랜치 `main`에 들어간 맥 동작(`web/platform.js`: 실행, 폴더 선택, Finder 열기)도 함께 확인합니다(2장 2절).

**지금 쓰는 맥의 AvDict 폴더와 자료는 바꾸지 않습니다.** 시험용 폴더와 자료 복사본만 씁니다.

> **시작 전 주의 (2026-12-16)**: Apps Script는 새 버전으로 재배포되었습니다. 맥의 지금 AvDict(`local-web`)는 배우 정보를 예전 묶음 방식으로 보내므로, 보낸 묶음 안의 남는 줄을 시트에서 지울 수 있습니다. **`local-web` AvDict는 켜지 않습니다.** 켜져 있으면 진행 중인 작업이 없는지 확인한 뒤 끕니다. 시험이 끝나면 5장대로 `main`으로 옮깁니다.

## 1. 준비

1. 맥에서 지금 켜 둔 AvDict를 끕니다. 확장 프로그램은 4310 포트만 읽을 수 있어서(`extension/manifest.json`의 `host_permissions`) 시험 서버가 4310을 써야 합니다. 진행 중인 작업이 없는지 먼저 확인합니다.
2. 공통 브랜치 `main`을 다른 폴더에 받습니다. **`main`이 원격에 푸시된 뒤에** 합니다. 아직 없으면(`git ls-remote --heads origin main`이 비어 있으면) 사용자에게 푸시했는지 묻습니다.

   ```bash
   cd ~/시험할-위치
   git clone -b main https://github.com/bahamutjin/AvDict.git avdict-chrome-test
   cd avdict-chrome-test
   npm ci
   npm test               # 모두 통과해야 한다. 실패하면 오류를 적고 사용자에게 알린다
   ```

3. 자료 복사본과 빈 설정 파일을 만듭니다. `SHEETS_URL`이 없어야 구글 시트로 보내지 않습니다.

   ```bash
   mkdir -p /tmp/avdict-test/data
   cp <지금 AvDict의 history.csv와 folder-renamer/actress_sizes.csv> /tmp/avdict-test/data/
   : > /tmp/avdict-test/.env
   ```

4. 시험 서버를 켭니다. 폴더 선택 창은 맥에서 osascript로 뜹니다(2장 2절).

   ```bash
   PORT=4310 AVDICT_DATA=/tmp/avdict-test/data AVDICT_ENV=/tmp/avdict-test/.env node web/server.js
   ```

5. 확장 프로그램을 설치합니다: Chrome에서 `chrome://extensions` → 오른쪽 위 **개발자 모드** 켜기 → **압축해제된 확장 프로그램을 로드합니다** → 받은 폴더의 `extension` 폴더 선택.
6. 평소 쓰는 Chrome 프로필에서 합니다. JAVDB, avdbs 로그인과 사이트 쿠키가 그대로 쓰입니다.

## 2. 시험

### 2.1 확장 프로그램

다른 터미널에서, 받은 폴더 안에서 실행합니다. 품번은 평소 조회하던 것으로 바꿔도 됩니다.

| # | 시험 | 명령 또는 방법 | 통과 기준 |
|---|---|---|---|
| 1 | 확장 프로그램 연결 | `node lib/chrome-page.js https://www.javlibrary.com/ja/ body \| head -c 300` | HTML이 나옴. "확장 프로그램이 연결되지 않았습니다"가 아님 |
| 2 | JavLibrary 조회 | `node index.js SSIS-001 --json --source javlibrary --refresh` | 제목, 배우, 스크린샷 주소가 나옴 |
| 3 | 사람 확인(Cloudflare) | 2번에서 사람 확인이 뜨면 직접 누름 | 누른 뒤 조회가 이어짐. 탭이 저절로 닫힘 |
| 4 | JAVDB 조회 | `node index.js SSIS-001 --json --source javdb --refresh` | 결과가 나옴. 로그인이 필요하면 5번 |
| 5 | 로그인 창 | `curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: http://localhost:4310' -d '{"site":"javdb"}' http://localhost:4310/api/login` 실행 후 뜬 탭에서 로그인 | 로그인하면 `{"ok":true}`. avdbs도 `"site":"avdbs"`로 같게 |
| 6 | 쓰리사이즈 사이트 5곳 | `curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: http://localhost:4310' -d '{"ja":"葵つかさ"}' http://localhost:4310/api/sizes` | 사이트별 결과가 나옴. `failed`에 있는 사이트를 적음 |
| 7 | 탭을 직접 닫음 | 2번을 다시 실행하고 열린 탭을 바로 닫음 | "탭이 닫혀서 건너뛰었습니다"로 끝남. 서버가 멈추지 않음 |
| 8 | Chrome을 끈 상태 | Chrome을 끄고 1번 실행 | 약 40초 뒤 "확장 프로그램이 연결되지 않았습니다" |
| 9 | 오래 쉰 뒤 | Chrome을 켜 둔 채 5분 기다렸다가 1번 실행 | HTML이 나옴(서비스 워커가 다시 연결됨) |
| 10 | 지금 방식과 비교 | 같은 품번 3개를 지금 맥 AvDict(AppleScript)와 2번으로 조회 | 제목, 배우, 발매일이 같음 |

### 2.2 맥 기본 동작

받은 폴더(`avdict-chrome-test`)에서 합니다. 시험 서버를 끈 뒤 1번을 하고, 2~5번은 1번으로 켠 AvDict에서 합니다.
이 폴더의 `data/`는 비어 있고 `.env`도 없으므로 실제 자료와 구글 시트는 바뀌지 않습니다. 시험할 폴더는 복사본이나 빈 시험 폴더를 씁니다.

| # | 시험 | 방법 | 통과 기준 |
|---|---|---|---|
| 11 | 더블클릭 실행 | Finder에서 `start-web.command`를 더블클릭. 확인되지 않은 개발자 경고가 뜨면 Control-클릭 → **열기** | 터미널 창이 뜨고 Chrome에 화면이 열림. 처음이면 `npm ci --omit=dev`가 먼저 돌아감 |
| 12 | 다시 실행 | 켜 둔 채 11번을 한 번 더 | 서버를 또 켜지 않고 "AvDict가 이미 켜져 있어 화면만 엽니다." |
| 13 | 폴더 선택 | **폴더 선택**을 누름 | 맥 폴더 선택 창이 앞에 뜸. 고르면 그 경로로 품번을 읽음. 한글 이름 폴더도 됨 |
| 14 | 폴더 선택 취소 | 창에서 **취소** | 취소했다고 알리고 목록은 그대로 |
| 15 | 폴더 선택 권한 | 13번에서 "폴더 선택 창을 열지 못했습니다. 경로를 직접 입력하세요."가 나오면 | 터미널에서 `osascript -e 'choose folder'`를 실행해 오류 번호를 적음. `-1743`(권한 없음)이면 **시스템 설정 → 개인정보 보호 및 보안 → 자동화**에서 터미널을 허용하고 다시 13번 |
| 16 | Finder 열기 | **배우별 모아보기** 탭에서 시험 폴더를 읽고 줄 끝의 **폴더 열기**를 누름 | Finder 창으로 그 폴더가 열림 |

## 3. 결과 기록

아래 표를 채워 사용자에게 보여주고, 이 문서 끝에 날짜와 함께 붙입니다.

| # | 결과(통과/실패) | 메모(오류 문구, 걸린 시간) |
|---|---|---|
| 1 | | |
| … | | |

- **모두 통과**: 맥도 확장 프로그램을 씁니다. 공통 코드에서 AppleScript(`lib/chrome.js`의 맥 부분)를 뺍니다.
- **3번이나 5번 실패**(사람 확인, 로그인): 맥은 AppleScript를 유지하고 `web/platform.js`에서 고릅니다.
- **그 밖의 실패**: 오류 문구를 그대로 적고 사용자와 정합니다.

## 4. 끝내기

1. 시험 서버를 끄고(`Ctrl+C`) 확장 프로그램을 끄거나 그대로 둡니다(사용자에게 묻기).
2. 예전(`local-web`) AvDict는 다시 켜지 않습니다. 5장대로 `main`으로 옮깁니다.
3. `/tmp/avdict-test`와 받은 폴더는 지워도 됩니다(사용자에게 묻기).

## 5. 맥을 `main`으로 옮기기

시험 결과와 관계없이 합니다. 3번이나 5번 시험이 실패했으면 먼저 `web/platform.js`에 AppleScript 방식을 넣습니다(`docs/platform-split-analysis.md` 8장).

1. 맥 AvDict 작업 폴더에서 `git fetch && git switch main` 후 `npm ci`. `npm test`가 통과하는지 봅니다.
2. folder-renamer에서 `git pull`(`b373cc6`, AvDict 호환 수정).
3. folder-renamer `.gitignore`에 `backup/`이 있는지 봅니다(AvDict가 배우 CSV 옆에 하루 하나씩 백업을 만듭니다).
4. 맥 `.env`(AvDict 폴더)에 두 줄을 넣습니다.
   - `ACTRESS_CSV=<folder-renamer 폴더>/actress_sizes.csv`
   - `SHEETS_URL=` 윈도우와 같은 웹 앱 주소(배포 관리의 `…/exec`)
5. 첫 동기화 전에 folder-renamer의 `actress_sizes.csv`를 따로 복사해 둡니다.
6. `start-web.command`로 켭니다. 켜지면 맥의 첫 동기화가 돌아갑니다.
7. 동기화 창의 "값이 다른 칸" 목록을 봅니다. 다음 동기화부터 이 칸에는 CSV 값이 시트에 쓰이므로, 시트 값이 맞으면 그 전에 CSV를 고칩니다.
8. 시트 `배우 정보`의 줄 수가 줄지 않았고 `생년월일` 열이 남았는지, CSV 줄이 줄지 않았는지 봅니다.
9. 확인할 것: 모아보기의 **모든 드라이브**가 `/Volumes`의 볼륨을 읽는지, 같은 볼륨 안에서 옮길 때 복사로 세지 않는지, 앱 밖에서 옮긴 폴더를 찾아 이력을 고치는지, `which agy` 위치(`web/agy.js`를 고칠 때 씀).
10. 맥에서 정할 것((a)~(f))은 `docs/sheets-two-way-mac.md`에 있습니다.

## Claude Code에게

- 1장 2~4번, 2장의 명령, 결과 정리는 해도 됩니다. 1장 1번(지금 AvDict 끄기)과 4장은 사용자에게 먼저 확인합니다.
- 확장 프로그램 설치, 사람 확인 누르기, 로그인은 사용자가 합니다. 무엇을 누르면 되는지 안내합니다.
- 실제 자료 폴더에 쓰지 않습니다. `AVDICT_DATA`, `AVDICT_ENV`를 빼고 서버를 켜지 않습니다. 단, 2장 2절은 새로 받은 폴더의 빈 `data/`를 쓰므로 `start-web.command`로 켜도 됩니다.
- 2장 2절의 더블클릭, 권한 허용, 폴더 고르기는 사용자가 합니다.

## 시험 결과 (2026-12-16, 맥북 Air, Node v25.8.2, `main` `65f705d`)

| # | 결과 | 메모 |
|---|---|---|
| 1 | 통과 | 10초 |
| 2 | 통과 | SSIS-001, 제목·배우·스크린샷 나옴 |
| 3 | 못 함 | 사람 확인이 뜨지 않음. 다음에 뜰 때 확인 |
| 4 | 통과 | 6초, 로그인 없이 결과 나옴 |
| 5 | 통과 | JAVDB, avdbs 모두 `{"ok":true}` |
| 6 | 통과 | 46초, 5곳 모두 값, `failed` 없음 |
| 7 | 못 함 | 조회가 8초 만에 끝나 탭을 닫을 틈이 없음. 서버는 멈추지 않음 |
| 8 | 통과 | 40초 뒤 "확장 프로그램이 연결되지 않았습니다" |
| 9 | 통과 | Chrome을 켜 둔 채 5분 뒤 3.6초에 HTML 나옴 |
| 10 | 통과 | ECB-165, STARS-593, BLK-570: 지금 맥 AvDict(AppleScript)와 제목·배우·발매일 같음 |
| 11~14 | 통과 | 바탕화면 시험 폴더(한글 이름 폴더 포함)로 확인 |
| 15 | 해당 없음 | 13번에서 폴더 선택 창이 정상으로 뜸 |
| 16 | 통과 | Finder로 폴더가 열림 |

- 남은 것: 3번(사람 확인이 뜰 때), 7번(조회가 느릴 때). 둘 다 평소 쓰면서 확인한다.
- 3번 결과가 나오기 전까지 AppleScript(`lib/chrome.js`의 맥 부분)를 빼지 않는다.
