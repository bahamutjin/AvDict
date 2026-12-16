# Codex에 일 맡기기

에이전트가 Codex에 일을 맡길 때 따르는 이 프로젝트의 절차입니다. 구조는 누가 잡는지, 남은 사용량에 따라 일을 어떻게 나누는지, Gemini·Grok이 실패하면 누가 받는지 같은 공통 원칙은 `~/.claude/MULTI_AGENT.md`(멀티 에이전트 대전제)를 따릅니다. 이 문서와 다르면 이 문서를 따릅니다.

- 코딩 에이전트(actress-rows, sheets-core, sheets-wiring), 문서 담당(sheets-docs): Codex가 파일을 고칩니다(`--write`). 아래 "순서"를 따릅니다.
- 분석 담당(platform-analyst), sheets-docs의 "개념 정리": Codex는 읽기만 합니다. 아래 "읽기만 맡길 때"를 따릅니다.

코딩 에이전트의 나눔:

- **에이전트(Claude)**: 읽기, 테스트 작성, Codex에 줄 프롬프트 작성, diff 검토, 테스트 실행, 보고
- **Codex(GPT)**: 테스트를 통과시키는 구현 코드 작성

## 순서

1. (코딩 에이전트만) 할 일에 맞는 테스트를 먼저 쓰고, 실패하는 것을 확인합니다.
2. 프롬프트를 저장소 밖 임시 파일에 씁니다(예: `${TEMP:-$TMPDIR}/codex-<에이전트>.md`, 윈도우는 `$TEMP`, 맥은 `$TMPDIR`). Codex는 이 대화를 모르므로 아래를 모두 적습니다.
   - 목표와 지켜야 할 규칙(에이전트 정의의 "할 일", 계획 문서의 해당 절)
   - **고쳐도 되는 파일**(테스트 파일은 빼고 구현 파일만)과 "다른 파일은 고치지 말 것"
   - 통과시킬 테스트와 실행 명령: `set -e -o pipefail; npx vitest run <테스트 파일>`
   - "`data/`, `.env`를 읽거나 바꾸지 말 것. 커밋하지 말 것."
     Codex 플러그인은 sandbox 값을 넘겨 권한 프로필의 읽기 거부가 적용되지 않으므로(2026-12-17 시험), 이 문장이 유일한 차단입니다. 빼지 않습니다.
3. Codex를 백그라운드로 실행합니다. 출력에 나온 job id를 기억합니다.

   ```bash
   CODEX="$(ls -d ~/.claude/plugins/cache/openai-codex/codex/*/scripts/codex-companion.mjs | sort -V | tail -1)"
   node "$CODEX" task --background --write --prompt-file "${TEMP:-$TMPDIR}/codex-<에이전트>.md"
   ```

4. 끝날 때까지 기다린 뒤 결과를 받습니다. `status`가 끝나지 않은 채 돌아오면 다시 실행합니다(Bash `timeout`은 600000).

   ```bash
   node "$CODEX" status <job-id> --wait --timeout-ms 540000
   node "$CODEX" result <job-id>
   ```

5. `git status --short`와 `git diff`로 바뀐 내용을 읽습니다.
   - 고쳐도 되는 파일 밖이 바뀌었으면 되돌리지 말고 보고에 적습니다(사용자가 고치던 내용일 수 있음).
   - 규칙에 어긋나거나 빠진 곳은 직접 고치지 말고, 같은 job을 이어서 Codex에 다시 맡깁니다: `node "$CODEX" task --resume-last --write "<고칠 점>"`. 작은 오타 정도만 직접 고칩니다.
6. `set -e -o pipefail; npm test`로 전체 테스트를 확인합니다.

## 읽기만 맡길 때

Codex가 저장소를 읽고 근거를 모아 오면, 에이전트가 확인해서 문서에 씁니다.

1. 프롬프트에 찾을 것, 읽을 곳(ref, 경로), 돌려줄 형식(표, `ref:경로:줄` 근거)을 적습니다. "파일을 고치지 말 것. `git checkout`, `switch`, `stash`, `pull`, `reset`, `fetch`를 하지 말 것. `data/`, `.env`를 읽지 말 것."을 넣습니다.
2. 위 "순서" 3·4번과 같이 실행하되 `--write`를 빼고 실행합니다.
3. 받은 근거는 그대로 믿지 않습니다. 보고서에 쓰기 전에 중요한 것은 `git show`나 파일을 직접 읽어 확인합니다. 확인하지 못한 것에는 **미확인**을 붙입니다.

## Codex를 쓸 수 없을 때

로그인이 풀렸거나 사용량 한도에 걸려 `task`가 실패하면 한 번만 다시 시도합니다. 그래도 안 되면 에이전트가 직접 구현하고, 보고에 "Codex 사용 못 함: <오류 한 줄>"을 적습니다. 사용량 한도라면 남은 일을 Codex에 더 맡기지 않도록 메인 Claude에도 알립니다(대전제 2).

## 보고에 넣을 것

"Codex" 항목에 job id, Codex가 고친 파일, 다시 맡긴 횟수, 에이전트가 직접 고친 곳을 적습니다.
