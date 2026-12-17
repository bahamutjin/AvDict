# Codex에 일 맡기기

이 프로젝트에서 PM이 Codex를 직접 부르는 절차입니다(worker가 다시 부르지 않습니다). 누구에게 맡길지, 사용량, 실패했을 때 누가 이어받는지는 `~/.claude/MULTI_AGENT.md`(대전제)를 따릅니다.

- **PM**: 테스트 기대값 결정, 프롬프트 작성, Codex 실행, diff 검토, 테스트 결과 확인, 커밋, 보고
- **worker**: 테스트 파일 작성, Codex가 끝난 뒤의 작은 수정
- **Codex**: 테스트를 통과시키는 구현 코드 작성(`--write`, 아래 "순서"), 또는 근거 조사와 검토("읽기만 맡길 때")

## 순서

1. PM이 기대값을 정하고, worker가 그대로 테스트를 먼저 써서 실패하는 것을 확인합니다.
2. 프롬프트를 저장소 밖 임시 파일에 씁니다(예: `${TEMP:-$TMPDIR}/codex-<할일>.md`, 윈도우는 `$TEMP`, 맥은 `$TMPDIR`). Codex는 이 대화를 모르므로 아래를 모두 적습니다.
   - 목표와 지켜야 할 규칙(계획 문서의 해당 절)
   - **고쳐도 되는 파일**(테스트 파일은 빼고 구현 파일만)과 "다른 파일은 고치지 말 것"
   - 통과시킬 테스트와 실행 명령: `set -e -o pipefail; npx vitest run <테스트 파일>`
   - "`data/`, `.env`를 읽거나 바꾸지 말 것. 커밋하지 말 것."
     Codex 플러그인은 sandbox 값을 넘겨 권한 프로필의 읽기 거부가 적용되지 않으므로(2026-12-17 시험), 이 문장이 유일한 차단입니다. 빼지 않습니다.
3. Codex를 백그라운드로 실행합니다. 출력에 나온 job id를 기억합니다.

   ```bash
   CODEX="$(ls -d ~/.claude/plugins/cache/openai-codex/codex/*/scripts/codex-companion.mjs | sort -V | tail -1)"
   node "$CODEX" task --background --write --prompt-file "${TEMP:-$TMPDIR}/codex-<할일>.md"
   ```

4. 아래를 Bash `run_in_background`로 실행하고 턴을 끝냅니다. Codex가 끝나거나 10분이 지나면 알림이 옵니다. `result`가 `still running` 오류를 내면 아직 도는 중이므로, 진행을 확인하고(대전제 4장) 다시 실행합니다. 셸 변수는 다음 Bash 호출에 남지 않으므로 `CODEX=` 줄을 매번 넣습니다.

   ```bash
   CODEX="$(ls -d ~/.claude/plugins/cache/openai-codex/codex/*/scripts/codex-companion.mjs | sort -V | tail -1)"
   node "$CODEX" status <job-id> --wait --timeout-ms 600000
   node "$CODEX" result <job-id>
   ```

5. `git status --short`와 `git diff`로 바뀐 내용을 읽습니다.
   - 고쳐도 되는 파일 밖이 바뀌었으면 되돌리지 말고 보고에 적습니다(사용자가 고치던 내용일 수 있음).
   - 규칙에 어긋나거나 빠진 곳은 **한 번만** Codex에 다시 맡기고 4번처럼 기다립니다: `node "$CODEX" task --background --resume-last --write "<고칠 점>"`(이 세션에서 가장 최근에 끝난 Codex 작업을 이어받습니다). 그다음은 대전제 4장을 따릅니다. 작은 오타는 worker에 맡깁니다.
6. `set -e -o pipefail; npm test`를 백그라운드로 돌려 전체 테스트를 확인합니다.

## 읽기만 맡길 때

Codex가 저장소를 읽고 근거를 모아 오면 PM이 확인하고, 문서에 쓰는 일은 worker에 맡깁니다.

1. 프롬프트에 찾을 것, 읽을 곳(ref, 경로), 돌려줄 형식(표, `ref:경로:줄` 근거)을 적습니다. "파일을 고치지 말 것. `git checkout`, `switch`, `stash`, `pull`, `reset`, `fetch`를 하지 말 것. `data/`, `.env`를 읽지 말 것."을 넣습니다.
2. 위 "순서" 3·4번과 같이 실행하되 `--write`를 빼고 실행합니다.
3. 받은 근거는 그대로 믿지 않습니다. 문서에 쓰기 전에 중요한 것은 PM이 `git show`나 파일을 직접 읽어 확인합니다. 확인하지 못한 것에는 **미확인**을 붙입니다.

## Codex를 쓸 수 없을 때

- PM이 대전제 4장대로 넘깁니다. 한도나 로그인 문제가 아닌 오류로 `task`가 실패하면 한 번만 다시 시도하고, 그래도 안 되면 worker에 맡깁니다.
- 보고에 "Codex 사용 못 함: <오류 한 줄>"을 적습니다.

## 보고에 넣을 것

"Codex" 항목에 job id, Codex가 고친 파일, 다시 맡긴 횟수, worker가 고친 곳을 적습니다.
