[English](README.md) | [中文](README_zh.md) | [日本語](README_jp.md) | 한국어 | [Deutsch](README_de.md)

# AvDict 🎬

> 커맨드라인에서 AV 번호로 상세 정보를 검색하는 도구 — 출연진, 발매일, 제작사 등

[![npm version](https://img.shields.io/badge/version-1.2.2-blue.svg)](https://github.com/gdjdkid/AvDict)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-green.svg)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-lightgrey.svg)]()

번호를 입력하면 출연진, 발매일, 제작사, 재생 시간, 태그 등 상세 정보를 바로 확인할 수 있습니다. 기본값으로 여러 데이터 소스를 자동 폴백하며, 필요하면 단일 소스를 직접 지정할 수 있습니다.

![JavDict-Demo-kr](https://raw.githubusercontent.com/gdjdkid/AvDict/master/assets/Javdict-Demo-kr.gif)

---

## 주요 기능

- 🔍 **다중 소스 자동 폴백** — 기본값으로 JAVBUS → JAVDB → NJAV → JavLibrary 순서로 검색해 첫 결과를 반환하며, 필요하면 단일 소스를 직접 지정할 수 있습니다
- 📋 **풍부한 정보** — 여배우, 남배우, 발매일, 재생 시간, 제작사, 레이블, 감독, 시리즈, 태그, 커버 이미지, 평점
- 💾 **로컬 캐시** — 검색 결과를 7일간 캐시하여 중복 요청 감소
- 🖥️ **크로스 플랫폼** — Linux, Windows, macOS 지원
- 🎨 **컬러 출력** — 터미널에서 필드별 색상으로 가독성 향상
- ⚡ **빠른 검색** — 번호로 직접 URL 생성, 로그인 불필요

---

## 시스템 요구 사항

- Node.js >= 18.0.0
- npm >= 6.0.0
- curl（Linux/macOS 기본 탑재, Windows는 Git Bash 환경에서 사용 가능해야 함）

---

## 플랫폼 지원

| 플랫폼 | JAVBUS | NJAV | JavLibrary | JAVDB |
|--------|--------|------|------------|-------|
| Linux / macOS | ✅ | ✅ | ✅ | ✅ |
| Windows | ✅ | ✅ | ✅ | ❌ |

> JAVDB는 Cloudflare TLS 핑거프린트 제한으로 인해 Windows에서 사용 불가. 나머지 3개 소스는 Windows에서도 정상 동작합니다.

---

## 설치 방법

**방법 1：npm으로 설치（권장）**

```bash
npm install -g javdict
```

**방법 2：GitHub에서 클론（개발자용）**

```bash
git clone https://github.com/gdjdkid/AvDict.git
cd AvDict
npm install
npm install -g .
```

**설치 확인：**

```bash
jav -v
```

## 업데이트 방법

**방법 1：npm으로 업데이트（권장）**
```bash
sudo npm install -g javdict@latest
```

**방법 2：GitHub에서 업데이트（개발자용）**
```bash
cd AvDict
git pull
sudo npm install -g .
```

---

## 사용 방법

**번호 검색：**

```bash
jav SSIS-001
jav ABF-331
jav JUR-067
```

**언어를 지정하여 출력：**
```bash
jav --lang kr SSIS-001   # 한국어
jav --lang zh SSIS-001   # 中文
jav --lang en SSIS-001   # English
jav --lang jp SSIS-001   # 日本語
jav --lang de SSIS-001   # Deutsch
jav -l ko SSIS-001       # 축약형
```

**원시 JSON 출력：**

```bash
jav -r SSIS-001
```

**데이터 소스 직접 지정：**

```bash
jav --source javbus SSIS-001
jav -s njav SSIS-001
```

**로컬 캐시 삭제：**

```bash
jav --clear-cache
```

**JAVDB Cookie 설정（선택）：**

```bash
jav --setup
```

**웹 페이지로 폴더 조회：**

```bash
npm run web   # http://localhost:4310. Windows에서는 start-web.cmd, macOS에서는 start-web.command를 더블클릭
```

macOS에서 `start-web.command`를 처음 열 때 확인되지 않은 개발자라는 경고가 뜨면 Finder에서 Control-클릭 → **열기**를 누릅니다. 폴더 선택 창과 폴더 열기는 Finder 창으로, 화면은 Google Chrome(없으면 기본 브라우저)으로 엽니다.

폴더를 선택하면 하위 폴더 이름에서 품번을 찾아 조회합니다. 하위에 품번 폴더가 없으면 선택한 폴더의 품번 1건을 조회합니다. **이미지 저장**을 누르면 커버(`품번_cover.jpg`)와 JavLibrary(없으면 JAVDB) 페이지의 스크린샷을 해당 품번 폴더에 저장하며, 커버나 스크린샷을 한 장도 받지 못하면 ggjav.com에서 품번이 같은 작품의 이미지를 받습니다. 이미 있는 파일은 덮어쓰지 않습니다. **이미지 전체 저장**은 이력에 저장 완료로 남은 폴더를 건너뛰며, 체크박스로 끌 수 있습니다. JAVDB 로그인이 필요하면 Chrome에 로그인 창이 뜨고, 로그인이 끝나면 이어서 저장합니다. 배우는 한국어명과 함께 표시하며, 모르는 이름은 조회가 끝난 뒤 자동으로(또는 **배우명·사이즈 찾기**로) avdbs(로그인 필요)에서 찾습니다. 그래도 못 찾은 품번은 **못 찾은 배우명 다시 찾기 (av-wiki)**로 av-wiki.net에서 배우명을 다시 찾고, 이어서 쓰리사이즈가 없는 배우의 사이즈도 찾습니다. 여기서 찾은 배우는 저장되어, 이후 다시 조회하거나 배우를 다시 찾아도 avdbs 결과로 바뀌지 않습니다. 이력, 배우, 번역 같은 자료는 모두 `data` 폴더에 저장합니다. 배우명과 쓰리사이즈는 `actress_sizes.csv`에 있고, 새로 찾은 배우는 여기에 이름만(사이즈 빈칸) 추가합니다. 나중에 쓰리사이즈를 찾으면 그 이름만 있는 줄에 채우며, 이름만 있는 줄도 지우지 않습니다. 그날 처음 고치기 전 파일은 `backup` 폴더에 남깁니다. `actress_names.json`에는 품번별로 찾은 배우만 저장합니다. 이어서 쓰리사이즈 사이트 5곳을 읽어 값을 찾고, 등록합니다. 사이트마다 값이 다르면 3곳 이상 일치한 값을, 없으면 `web/sizes.js`의 `PRIORITY` 순서로 저장하며, 배우 칸에서 다른 사이트 값으로 바꿀 수 있습니다. 조회가 끝나면 일본어 제목을 로그인한 공식 Antigravity CLI(`agy`, Google AI Pro 사용량)로 번역하고(없거나 실패하면 `.env`의 `GEMINI_API_KEY`로 Gemini API, 그다음 `grok login`으로 로그인한 공식 Grok CLI나 `.env`의 `XAI_API_KEY`로 Grok 사용), 제목에서 사이트가 `レ●プ`처럼 가린 단어는 원래 단어로 바꿔 번역하며(이런 제목은 Grok이 있으면 Grok에 먼저 부탁), 단어는 `web/censored_words.txt`에 한 줄씩 추가할 수 있습니다. 이어서 정해진 형식(`품번 한국어제목 한국어배우명#일본어배우명(쓰리사이즈)`)의 새 폴더명을 보여줍니다. **폴더명 미리보기**에서 확인하거나 직접 고친 뒤 선택한 폴더만 실제 이름을 바꿉니다. 같은 이름의 폴더가 있으면 바꾸지 않으며, 이전 경로는 `history.csv`에 남습니다. Excel 등에서 `history.csv`를 열어 두면 되돌리기 기록을 남길 수 없으므로 폴더명을 바꾸지 않고, 파일을 닫으라고 안내합니다. 폴더 이름은 Windows가 허용하는 255자까지 쓰고, 넘을 때만 `agy`로 번역 제목을 줄이고(실패하면 끝을 자름) 전체 내용을 폴더 안 `품번_title.txt`에 저장합니다. `[삭제]`나 한글 제목이 있는 폴더는 번역과 새 폴더명에서 제외하며, 직접 선택하거나 줄 끝의 **다시 조회**를 누르면 새 이름을 만듭니다. 어느 쪽이든 `A`~`AAAAAA` 평가와 바로 뒤의 괄호 메모(예: `AAAA(젖꼭지B)`)는 품번 뒤에 그대로 남습니다. `영상을 무료 시청`처럼 의미 없는 한글 문구는 `web/ignore_phrases.txt`에 한 줄씩 추가하면 제목으로 보지 않습니다. 목록에서 항목을 선택하면 버튼이 선택한 항목에만 적용되고, 이미 끝난 조회·번역·배우 찾기도 저장된 결과를 쓰지 않고 다시 합니다(등록된 쓰리사이즈와 이미 있는 이미지 파일은 유지). 제외된 폴더도 직접 선택하면 번역하고 이름을 바꿀 수 있습니다. 두 탭의 **자막 검사**는 먼저 폴더와 품번이 없는 하위 폴더에 자막 파일(srt, smi, ass, ssa, vtt, sub, sup)이 있는지 보고, 없으면 subtitlecat.com에서 품번이 같은 자막을 찾아 목록에 개수와 검색 결과 링크를 표시합니다(영상 파일 안에 든 자막은 확인하지 않고, 자막을 내려받지는 않습니다). 사이트 검색 결과는 `subtitles.json`에 저장해 다시 검색하지 않으며, `자막 없음`은 7일이 지나면 다시 찾습니다. 폴더를 선택하고 누르면 저장된 결과가 있어도 다시 검색합니다. 폴더 안의 자막은 저장하지 않고 검사할 때마다 확인합니다. 점검 탭의 보기에서 **자막 없음·검사 전**을 고르면 빠진 정보가 없는 폴더까지 모두 보이고, 검사하면 폴더에 자막이 있는 것은 목록에서 빠집니다. 바꾼 폴더명은 두 탭 위의 **이름 변경 되돌리기**에서 골라 이전 이름으로 되돌릴 수 있습니다. `history.csv`의 기록을 쓰므로 서버를 다시 켜도 되돌릴 수 있고, 여러 번 바꾼 폴더는 마지막 변경부터 하나씩 되돌립니다. 이전 이름과 같은 폴더가 이미 있으면 되돌리지 않으며, 이름을 바꿀 때 만든 `품번_title.txt`는 그대로 둡니다. 배우가 이름을 바꿨거나 복귀하며 새 이름을 쓰면 **같은 배우 이름 관리**(또는 배우 칸의 **같은 배우 묶기**)에서 이름들을 대표 이름 하나로 묶습니다. 어느 이름으로 조회되어도 대표 이름과 그 쓰리사이즈를 쓰고, 묶은 정보는 `actress_sizes.csv`의 `main` 열에 저장합니다. **정리한 폴더 점검** 탭은 이미 정리한 폴더명에서 배우명이나 쓰리사이즈가 빠진 폴더와 사진이 없는 폴더, 대표가 아닌 이름이 쓰인 폴더를 찾습니다. 배우는 저장된 배우 자료에서 품번이나 폴더명 끝의 한국어명으로 먼저 찾고, 없을 때만 avdbs, av-wiki, JAVDB·JavLibrary(발매일이나 제목이 같은 작품만) 순서로 검색해서 찾은 배우명과 쓰리사이즈를 등록합니다. 일본어명만 찾으면 `agy`가 한국어 발음으로 적으며, 이때는 이름을 확인하라고 표시합니다. 빠진 정보는 기존 제목과 평가를 유지한 채 이름에 넣고(확인한 뒤 변경), 사진은 이름을 바꾸지 않고 따로 저장할 수 있습니다. 이미 작업한 폴더도 선택하고 **다시 조회**를 누르면 저장된 결과를 쓰지 않고 작품과 배우를 다시 찾으며, 빠진 것이 없는 폴더는 보기에서 **정리한 폴더 모두**를 고르면 보입니다. 제목은 **다시 조회할 때 제목도 새로 번역**을 켰을 때만 바꿉니다. 폴더 이름이나 조회했던 원제에 `●`로 가린 단어가 있으면 **검열된 제목**으로 표시하며, **검열된 제목 다시 번역**을 누르면 가린 단어를 되살려 번역한 새 이름을 제안합니다(확인한 뒤 변경). 미성년자를 가리키는 말이 있는 제목은 되살리지 않습니다. `中●し`는 中学이 아니라 `中出し`로 되살려 '나카다시'로 번역합니다. 앱 밖에서 폴더명을 바꾸거나 옮겼으면, 폴더를 불러올 때 품번으로 찾아 `history.csv`의 폴더명을 지금 이름으로 덮어씁니다(이미지 저장 기록과 되돌리기가 이어집니다). 옛 폴더가 정말 없고 같은 품번 폴더가 하나일 때만 바꾸며, 바꾸기 전 파일은 `history.backup-날짜시각.csv`로 남깁니다. 조회와 이미지 저장 이력은 `history.csv`에 쌓이고, 페이지를 열 때 함께 표시됩니다. 이력에 나온 작품은 `works.csv`에 품번별로 한 줄씩 `한국어 제목`, `일본어 제목`, `배우`, `발매일`, `쓰리사이즈`를 모아 둡니다. 한국어 제목은 저장된 번역을 쓰고, 없으면 정리한 폴더명에서 가져옵니다. 새 품번과 빈칸만 자동으로 채우므로 직접 고친 값이나 추가한 열은 바뀌지 않으며, 다시 채우려면 그 칸을 비웁니다. `배우`는 이력에 없으면 정리한 폴더명에 적힌 배우로 채우며, 앱이 채운 이름이면 나중에 찾은 이름으로 바뀝니다. `쓰리사이즈`는 항상 `actress_sizes.csv`의 값으로 맞추므로 여기서 고치지 말고 배우 자료에서 고칩니다. 엑셀에서는 `CSV UTF-8` 형식으로 저장해야 합니다. 두 탭 위의 **구글 시트 동기화**에서 안내대로 한 번 연결하면(`.env`의 `SHEETS_URL`), 내 구글 시트의 `작업 이력`, `작품 목록`, `배우 정보` 시트와 맞춥니다. `작업 이력`과 `작품 목록`은 `history.csv`, `works.csv`가 바뀔 때마다 약 1분 뒤 시트에 옮깁니다(한 방향). 첫 열(일시, 품번)이 같은 줄을 한 묶음으로 보고, 지난 동기화 뒤 CSV에서 바뀐 묶음의 줄만 시트에서 고치거나 추가합니다(보낸 기록은 `.sheets-sent.json`). 시트에만 있는 줄과 열은 지우지 않으며, 바뀐 묶음 안의 값은 CSV 값으로 맞춥니다. `배우 정보`는 배우 자료 CSV와 양방향으로 맞춥니다. 시트와 CSV를 마지막으로 맞춘 내용(`.env` 옆 `.sheets-base` 폴더, PC마다 따로 가짐)과 비교해, 다른 PC나 시트에서 고친 칸과 시트에만 있는 배우와 열(`생년월일` 등)은 CSV로 받고, 이 PC에서 고친 칸과 새 배우는 시트에 씁니다. 같은 칸을 양쪽에서 고쳤으면 CSV 값을 쓰며, 어느 쪽에서도 줄을 지우지 않습니다(CSV에서 지운 줄은 시트에 남고 CSV로 다시 받지 않음). 일본어명의 앞뒤 공백이나 한글 조합 방식(NFC)만 다른 줄은 같은 줄로 봅니다. 이 PC의 첫 동기화에서는 빈 칸 채우기와 새 줄 추가만 하고, 값이 다른 칸은 시트 값을 그대로 둔 채 동기화 창에 목록(일본어명, 열, CSV 값, 시트 값)으로 보여줍니다. 다음 동기화부터 그 칸에는 CSV 값이 시트에 쓰이므로, 시트 값이 맞으면 그 전에 CSV를 고칩니다. 목록은 서버를 끌 때까지 남습니다. 배우 정보는 서버를 켤 때, 폴더를 고를 때(조회, 정리한 폴더 점검, 배우별 모아보기), CSV가 바뀐 뒤 약 1분, **지금 동기화**를 누를 때 맞춥니다. 폴더를 고를 때는 15초까지 기다리고, 그 안에 받지 못하거나 실패하면 이 PC의 배우 자료로 폴더를 읽은 뒤 그렇다고 알립니다. 15초를 넘긴 받기는 뒤에서 계속하고, 실패했으면 5분 뒤 다시 시도합니다. `SHEETS_URL`을 바꾸면 처음부터 다시 맞춥니다.

`.env`에 `TURSO_URL`(`libsql://…turso.io`)과 `TURSO_TOKEN`을 넣으면 구글 시트 대신 Turso(클라우드 SQLite)와 같은 규칙으로 맞춥니다. `TURSO_TOKEN`에는 공백이나 줄바꿈 없이 토큰 하나만 넣습니다. 오류 메시지에는 토큰이 나오지 않습니다. 시트 하나가 같은 이름의 표 하나이고 머리글이 열이므로 Turso 웹 화면에서 표처럼 고칠 수 있으며, `TURSO_URL`을 지우면 다시 구글 시트를 씁니다. 처음 옮길 때는 `docs/turso-migration-plan.md`의 순서를 따릅니다.

옮기기 스크립트(`node scripts/sheets-to-turso.mjs [.env 경로]`)는 빈 표에만 자료를 넣습니다. 저장하기 전에 표를 다시 읽어 시트와 비교합니다. 하나라도 다르면 그 표에는 아무것도 저장하지 않습니다.

Turso에서는 동기화 트랜잭션을 5초 안에 끝내야 합니다. AvDict는 표 하나를 동기화할 때 요청을 최대 2번만 보내므로 보통 시간 안에 끝납니다(옮기기 스크립트는 3번). 시간 초과로 실패하면 **지금 동기화**를 다시 누릅니다.

무료 요금제에서는 DB를 오래 쓰지 않으면 그룹이 보관되어 동기화가 실패합니다. 도쿄(`aws-ap-northeast-1`)의 `avdict` DB는 터미널에서 `turso group unarchive tokyo`를 실행해 `tokyo` 그룹의 보관을 해제합니다.

배우 정보를 맞출 때는 배우명이 있는 값이 빈 값보다, 컵이 있는 쓰리사이즈가 컵이 없는 것보다, 쓰리사이즈가 빈 값보다 먼저입니다. 그래서 컵 있는 값을 컵 없는 값으로 고치면 다음 동기화가 되돌립니다. 이럴 때는 CSV와 DB를 함께 고칩니다.

Turso에는 일본어명별 `배우정보`, 품번별 `작품정보` 표와 각각의 변경 이력 표가 있습니다. 동기화할 때 자동으로 채워지며, 이미 있던 배우명·쓰리사이즈, 작품의 한국어 제목·일본어 제목·배우가 다른 값으로 바뀌면 이전 값과 새 값을 이력에 남깁니다. 처음 설치하거나 다시 설치할 때는 `node scripts/turso-master.mjs`를 실행합니다.

배우 자료는 기본으로 `data/actress_sizes.csv`를 쓰고, `.env`의 `ACTRESS_CSV`(또는 환경 변수 `AVDICT_ACTRESS_CSV`)로 위치를 바꿉니다. 맥에서는 folder-renamer의 `actress_sizes.csv`를 지정합니다. 서버가 켜져 있을 때만 동작하고, 꺼져 있던 동안의 변경은 켤 때 옮깁니다. 비밀번호는 저장하지 않으며 로그인 URL은 `web/sites.json`에 있습니다.

**배우별 모아보기** 탭은 폴더 이름에서 품번, 제목, 배우를 읽어 배우마다 작품이 어느 드라이브의 어느 폴더에 있는지 보여줍니다. **모든 드라이브 읽기**를 누르거나(Windows가 설치된 드라이브 제외) 폴더를 골라 읽으면 되고, 읽은 목록은 `library.json`에 저장해 드라이브를 뽑아 두어도 위치를 찾을 수 있습니다. 배우 이름을 누르면 작품별 위치, 용량, 평가, 중복 품번, 영상·자막 유무, 함께 나온 배우가 나옵니다. 품번이 같은 폴더가 여럿이면 최신 폴더 한 줄로 합쳐 세고 나머지 위치를 함께 보여주며, 다시 읽으면 옮기거나 지운 폴더는 목록에서 빠집니다(실제 폴더는 지우지 않습니다). 작품을 선택하고 **모으기**를 누르면 고른 배우 폴더로 폴더째 옮깁니다. 다른 드라이브로 옮길 때는 모두 복사해 원본과 비교한 뒤에만 원본을 지우며, 공간이 부족하거나 같은 이름의 폴더가 있으면 옮기지 않습니다. 옮기기 전 위치는 `history.csv`에 남지만 **이름 변경 되돌리기**로는 되돌릴 수 없습니다.

Windows에서는 평소 쓰는 Chrome에 확장 프로그램을 추가해야 JavLibrary, JAVDB, avdbs, 쓰리사이즈 사이트를 조회할 수 있습니다. `chrome://extensions`에서 **개발자 모드**를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 눌러 `extension` 폴더를 고릅니다. 서버와 Chrome이 모두 켜져 있어야 하며, 사람 확인이나 로그인 탭이 뜨면 직접 완료합니다. JAVDB와 erodougazo는 한국에서 접속이 차단될 수 있고, 그때는 화면에 알립니다.

**도움말 표시：**

```bash
jav -h
```

---

## 명령어 옵션

```
Usage: jav [options] [번호]

Arguments:
  번호                   검색할 번호, 예: SSIS-001

Options:
  -v, --version         버전 출력
  -l, --lang <언어>     출력 언어: zh/en/jp/kr/de (기본값: zh)
  -s, --source <source> 데이터 소스 지정: auto/javbus/njav/javlibrary/javdb/avjb (기본값: auto)
  -r, --raw             원시 JSON 형식으로 출력
  -j, --json            결과를 JSON으로 stdout에 출력 (종료 코드: 0 성공, 1 미검색, 2 조회 실패)
  -a, --actress         주연 여배우의 일본어명만 출력 (예: jav -a SSIS-001)
  --setup               JAVDB Cookie 설정（선택, 커버리지 향상）
  --clear-cache         로컬 캐시 삭제
  -h, --help            도움말 표시
```

---

## 설정

### JAVDB Cookie（선택）

설정하지 않아도 정상적으로 사용할 수 있습니다. 설정하면 일부 마이너 번호의 검색 커버리지가 향상됩니다（Linux/macOS에서만 적용）.

**획득 방법：**

1. Chrome에서 [https://javdb.com](https://javdb.com) 열고 로그인
2. Chrome 확장 프로그램 [Get cookies.txt LOCALLY](https://chrome.google.com/webstore/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc) 설치
3. JAVDB 페이지에서 확장 프로그램 아이콘 클릭 후 Cookie 내보내기
4. `_jdb_session` 행을 찾아 마지막 열의 값 복사
5. 다음 명령어 실행 후 붙여넣기：

```bash
jav --setup
```

Cookie는 `~/.config/javinfo/config.json`에 로컬 저장되며 외부로 전송되지 않습니다.

**Cookie 유효기간은 약 2주**입니다. 마이너 번호가 갑자기 검색되지 않으면 `jav --setup`을 다시 실행하여 갱신하세요.

---

## 캐시 설명

검색 결과는 `~/.config/javinfo/cache.json`에 자동으로 캐시되며 유효기간은 7일입니다.

강제로 새 데이터를 가져오려면：

```bash
jav --clear-cache
```

---

## 자주 묻는 질문

**Q: "번호를 찾을 수 없습니다"가 표시되면？**

A: 가능한 원인：
1. 모든 데이터 소스에 등록되지 않은 번호（매우 마이너한 콘텐츠）
2. JAVDB Cookie 만료 — `jav --setup`으로 갱신
3. 데이터 소스 접근 불가 — 프록시 설정 확인

**Q: Windows에서 일부 번호가 검색되지 않나요？**

A: Windows에서는 Cloudflare 제한으로 JAVDB를 사용할 수 없습니다. JAVDB에만 등록된 일부 번호는 Windows에서 검색할 수 없습니다. 완전한 검색 결과를 위해서는 Linux 환경（예: Raspberry Pi）사용을 권장합니다.

**Q: `Permission denied` 가 표시되면？**

A: 전역 설치에는 관리자 권한이 필요합니다：
```bash
sudo npm install -g .
```

**Q: Cookie는 얼마나 자주 업데이트해야 하나요？**

A: 보통 약 2주마다입니다. 이전에 검색되던 마이너 번호가 갑자기 검색되지 않으면 Cookie가 만료된 것입니다 — `jav --setup`을 실행하여 갱신하세요.

**Q: FC2 소인 번호도 지원하나요？**

A: 지원합니다. `031926-100`과 같은 하이픈 형식으로 입력하세요. 도구가 자동으로 형식을 변환하여 검색합니다. `FC2-PPV-4409072` 형식은 AVJB에서 한국어 제목과 재생 시간만 가져옵니다.

**Q: 중국 본토에서도 사용할 수 있나요？**

A: 모든 데이터 소스는 중국 본토에서 접근할 수 없는 해외 사이트입니다. 중국 본토에서는 프록시（VPN）가 필요합니다. 검색이 계속 실패한다면 아래 명령어로 네트워크 연결을 확인하세요：
```bash
curl -sL --connect-timeout 5 "https://www.javbus.com" -o /dev/null -w "JAVBUS: %{http_code}\n"
curl -sL --connect-timeout 5 "https://www.njav.com" -o /dev/null -w "NJAV: %{http_code}\n"
curl -sL --connect-timeout 5 "https://www.google.com" -o /dev/null -w "Google: %{http_code}\n"
```

`200` 이 반환되면 접속 가능, `000` 이 반환되면 접속 불가입니다. 프록시 설정을 확인하세요.

---

## 데이터 소스

| 소스 | 사이트 | 특징 |
|------|--------|------|
| JAVBUS | [javbus.com](https://www.javbus.com) | 빠른 속도, 풍부한 데이터 |
| NJAV | [njav.com](https://www.njav.com) | 높은 커버리지, Cookie 불필요 |
| AVJB | [avjb.com](https://avjb.com) | FC2-PPV 전용, 한국어 제목과 재생 시간 |
| JavLibrary | [javlibrary.com](https://www.javlibrary.com) | 상세한 메타데이터, 평점 정보. macOS에서는 Google Chrome 탭을 열어 조회 (보기 → 개발자 → Apple Events의 자바스크립트 허용 필요, 사람 확인 창이 뜨면 직접 완료. 완료할 때까지 최대 30분 기다리며, 탭을 닫으면 건너뜀) |
| JAVDB | [javdb.com](https://javdb.com) | 가장 포괄적, Cookie 권장 (비로그인 조회 제한 있음) |

---

## 라이선스

이 프로젝트는 [MIT License](LICENSE) 하에 오픈소스로 공개됩니다.

---

## 기여하기

PR과 Issue를 환영합니다！

1. 이 저장소를 Fork
2. 브랜치 생성：`git checkout -b feat/your-feature`
3. 변경 사항 커밋：`git commit -m "feat: 변경 내용 설명"`
4. 브랜치 푸시：`git push origin feat/your-feature`
5. Pull Request 생성

**커밋 메시지 규칙：**
- `feat:` — 새 기능
- `fix:` — 버그 수정
- `docs:` — 문서 업데이트
- `chore:` — 유지보수

---

## 작성자에게 커피 한 잔 ☕

이 도구가 도움이 됐다면 후원을 고려해 주세요：

| WeChat Pay | Alipay | PayPal |
|------------|--------|--------|
| ![WeChat](assets/WeChatPay.JPG) | ![Alipay](assets/AliPay.JPG) | ![PayPal](assets/PayPal.jpg) |

---

## 변경 이력

- **v1.2.2** — README 다국어 지원, npm 공개
- **v1.2.0** — NJAV를 4번째 데이터 소스로 추가, 우선순위 조정
- **v1.1.x** — 3소스 폴백, JAVDB Cookie 선택 사항으로 변경, 크로스 플랫폼 호환성
- **v1.0.0** — 최초 릴리스
