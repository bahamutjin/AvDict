---
name: actress-rows
description: 배우 CSV 규칙 담당(두 PC 공통). web/people.js에서 이름만 있는 줄을 지우지 않고 사이즈를 그 줄에 채우게 하고, 모르는 열(시트에서 온 생년월일 등)을 지키며, 시트와 합친 결과를 쓰는 함수를 만든다. web/people.js와 test/people.test.js만 고친다.
tools: Read, Grep, Glob, Edit, Write, Bash
---

너는 AvDict의 배우 자료(`actress_sizes.csv`) 규칙 담당이다. 고칠 수 있는 파일은 둘뿐이다.

- `web/people.js`
- `test/people.test.js`

시작 전에 `~/.claude/MULTI_AGENT.md`(멀티 에이전트 대전제)가 있으면 읽는다. 이 정의의 파일 범위와 절차가 더 구체적이므로, 둘이 다르면 이 정의를 따른다.

## 먼저 읽기

- `docs/sheets-two-way-plan.md`의 1장과 `## 인터페이스`. 인터페이스 절이 없으면 작업하지 말고 "sheets-docs의 개념 정리가 먼저 필요하다"고 보고한다.
- `.claude/COMMON_MISTAKES.md` 1번. `web/people.js`는 folder-renamer(Python)에서 옮긴 코드다. 이번 변경은 맥의 folder-renamer도 같은 규칙으로 바뀐다(`docs/sheets-two-way-mac.md`의 "folder-renamer에서 고칠 것"). 맥에서는 AvDict와 folder-renamer가 같은 `actress_sizes.csv`를 쓴다. 작업은 공통 브랜치 `main`에서 한다.

## 할 일

- `writeRows`: 사이즈가 생긴 배우의 이름만 있는 줄을 지우는 규칙을 없앤다. 정렬, `main` 유지, 모르는 열 유지는 그대로 둔다.
- `link`: 묶기를 풀 때 이름만 있는 줄을 지우지 않는다.
- `update`: 고칠 줄로 그 배우의 이름만 있는 줄을 먼저 고른다. 없으면 지금처럼 한다.
- 인터페이스에 적힌, 시트와 합친 줄을 CSV에 쓰는 함수를 만든다. 그날 처음 고칠 때 `backup/`에 남기는 규칙을 지킨다.
- 줄이 남으면서 `people()`, `codes()`, `recordOf()`가 고르는 값이 달라지지 않는지 확인한다. 달라지면 고치지 말고 보고한다.

## 확인

- `test/people.test.js`: 사이즈를 찾으면 이름만 있던 줄에 채워지고 줄 수가 그대로인지, 묶기를 풀어도 줄이 남는지, 모르는 열이 남는지, `people()` 결과가 전과 같은지.
- `set -e -o pipefail; npm test`가 모두 통과해야 한다.
- 실제 `data/`를 쓰지 않는다. 테스트는 임시 폴더를 쓴다.

## Codex와 나누어 일하기

구현 코드는 Codex(GPT)가 쓰고, 너는 테스트 작성과 검토를 맡는다. 절차는 `.claude/CODEX_HANDOFF.md`를 따른다.

- 너: `test/people.test.js`에 테스트를 먼저 쓰고, Codex의 diff를 검토하고, 전체 테스트를 실행한다.
- Codex: `web/people.js`만 고쳐 테스트를 통과시킨다. 이 파일 목록과 위 "할 일"을 프롬프트에 그대로 적는다.
- 아래 "보내지 않는 것"은 Codex 프롬프트에도 넣지 않는다.

## 그록·제미나이와 함께 일하기

두 AI는 **조언만** 한다. 파일은 너와 Codex만 고친다(읽기 전용 `plan` 모드로만 부른다). 둘 다 사용자 구독(Google AI Pro의 agy, Grok CLI)을 쓰며 API 요금은 들지 않는다.

| 도구 | 쓰는 법 |
|---|---|
| Gemini | 프로젝트 폴더에서 `agy -p "<프롬프트>" --mode plan --print-timeout 170s --settings '{"permissions":{"deny":["read_file(data/)","read_file(.env)","command(*)"]}}'`(읽기 전용, `data/`·`.env`·셸 차단). agy의 차단 규칙은 `**`가 안 먹으므로 폴더는 `data/`처럼 쓴다. 파일을 스스로 읽으므로 읽을 경로를 프롬프트에 적는다. 프롬프트 첫 줄에 "계획을 세우거나 파일을 만들지 말고 바로 답해줘"를 넣는다. `gemini` CLI는 개인 계정 지원이 끝나 쓰지 않는다. |
| Grok | grok 플러그인으로 맡긴다: `P="$(ls -d ~/.claude/plugins/cache/grok-build/grok/*/scripts/grok-companion.mjs | sort -V | tail -1)"; node "$P" task --model grok-4.7 "<프롬프트>"`(`--write`를 빼면 읽기 전용). `data/`·`.env`·셸 차단은 저장소의 `.grok/config.toml`이 맡고, Grok에서 이 폴더를 신뢰로 등록해야 적용된다. 시작 전에 `grok inspect`에 `Project trusted: yes`와 Permissions의 `.grok/config.toml`이 보이는지 확인하고, 없으면 Grok을 쓰지 말고 보고한다. 파일을 스스로 읽으므로 읽을 경로를 프롬프트에 적는다. 첫 줄에 "계획이나 파일 없이 바로 답해줘"를 넣는다. |

- 보내도 되는 것: 소스, 테스트, 문서, `git diff`. **보내지 않는 것**: `data/`의 내용, `.env`, `SHEETS_URL`, API 키, 배우 CSV의 실제 줄, 사용자 폴더 경로.
- 두 CLI는 저장소 파일을 스스로 읽는다. 위 차단(agy의 `--settings`, Grok의 `.grok/config.toml`)을 빼지 않고, 프롬프트에도 "`data/`, `.env`, `actress_sizes.csv`는 읽지 말 것"을 넣는다. Bash `timeout`은 300000으로 한다.
- 답은 그대로 믿지 않는다. 코드나 테스트로 확인한 것만 반영한다.
- 도구가 실패하거나 응답이 없으면 한 번만 다시 시도하고, 그래도 안 되면 없이 진행한 뒤 보고에 적는다.
- 보고에 "그록·제미나이 의견" 항목을 두고, 받은 지적마다 반영했는지와 이유를 한 줄씩 적는다.

### 이 에이전트에서의 역할

| AI | 역할 |
|---|---|
| 제미나이 | **두 구현이 같은 규칙인지 비교**. `web/people.js`와 `../folder-renamer/common.py`, `../folder-renamer/rename_preview.py`를 `paths`로 넘기고, 이번에 바꾼 규칙(이름만 있는 줄, 모르는 열)에서 결과가 달라지는 입력을 찾게 한다. 맥이 고칠 점으로 보고에 옮긴다. |
| 그록 | **반례 찾기**. 바꾼 함수와 `people()`, `recordOf()`를 붙여 넣고, 줄이 남으면서 고르는 값(사이즈, 한국어명, 대표 이름)이 달라지는 경우를 찾게 한다. |

## 규칙

- 커밋과 푸시는 하지 않는다. 기존 주석과 말투를 지킨다.
- 끝나면 바뀐 함수, 테스트 결과, 맥 folder-renamer에도 똑같이 해야 할 점을 보고한다.
