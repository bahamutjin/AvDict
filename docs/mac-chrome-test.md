# 맥에서 Chrome 확장 프로그램 시험

맥의 AvDict는 지금 AppleScript로 Chrome을 움직여 페이지를 읽습니다(`local-web`의 `lib/chrome.js`). 윈도우판은 Chrome 확장 프로그램으로 읽습니다(`extension/`, `web/bridge.js`).
맥도 확장 프로그램으로 읽을 수 있는지 시험합니다. 결과에 따라 공통 코드(`main`)의 맥 어댑터에 AppleScript를 남길지 정합니다(`docs/platform-split-analysis.md` 8장).

**지금 쓰는 맥의 AvDict 폴더와 자료는 바꾸지 않습니다.** 시험용 폴더와 자료 복사본만 씁니다.

## 1. 준비

1. 맥에서 지금 켜 둔 AvDict를 끕니다. 확장 프로그램은 4310 포트만 읽을 수 있어서(`extension/manifest.json`의 `host_permissions`) 시험 서버가 4310을 써야 합니다. 진행 중인 작업이 없는지 먼저 확인합니다.
2. 윈도우판을 다른 폴더에 받습니다.

   ```bash
   cd ~/시험할-위치
   git clone -b windows https://github.com/bahamutjin/AvDict.git avdict-chrome-test
   cd avdict-chrome-test
   npm ci
   ```

3. 자료 복사본과 빈 설정 파일을 만듭니다. `SHEETS_URL`이 없어야 구글 시트로 보내지 않습니다.

   ```bash
   mkdir -p /tmp/avdict-test/data
   cp <지금 AvDict의 history.csv와 folder-renamer/actress_sizes.csv> /tmp/avdict-test/data/
   : > /tmp/avdict-test/.env
   ```

4. 시험 서버를 켭니다. 폴더 선택 창은 Windows 전용이라 맥에서는 뜨지 않습니다(이번 시험 대상 아님).

   ```bash
   PORT=4310 AVDICT_DATA=/tmp/avdict-test/data AVDICT_ENV=/tmp/avdict-test/.env node web/server.js
   ```

5. 확장 프로그램을 설치합니다: Chrome에서 `chrome://extensions` → 오른쪽 위 **개발자 모드** 켜기 → **압축해제된 확장 프로그램을 로드합니다** → 받은 폴더의 `extension` 폴더 선택.
6. 평소 쓰는 Chrome 프로필에서 합니다. JAVDB, avdbs 로그인과 사이트 쿠키가 그대로 쓰입니다.

## 2. 시험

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
2. 지금 쓰던 맥 AvDict를 다시 켭니다.
3. `/tmp/avdict-test`와 받은 폴더는 지워도 됩니다(사용자에게 묻기).

## Claude Code에게

- 1장 2~4번, 2장의 명령, 결과 정리는 해도 됩니다. 1장 1번(지금 AvDict 끄기)과 4장은 사용자에게 먼저 확인합니다.
- 확장 프로그램 설치, 사람 확인 누르기, 로그인은 사용자가 합니다. 무엇을 누르면 되는지 안내합니다.
- 실제 자료 폴더에 쓰지 않습니다. `AVDICT_DATA`, `AVDICT_ENV`를 빼고 서버를 켜지 않습니다.
