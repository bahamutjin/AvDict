# Documentation Index

## 지금 쓰는 문서

| 문서 | 언제 읽나 |
|---|---|
| `docs/HANDOFF.md` | 시작할 때. 맥과 윈도우가 서로 넘기는 할 일(모두 끝나면 지움) |
| `docs/windows-viewer.md` | 윈도우에서 작업할 때(보기 전용 설정) |
| `docs/turso-migration-plan.md` | 동기화를 고칠 때. Turso 설계와 진행 상황(6장) |
| `docs/db-sharing-design.md` | 맥 수집 전용 + DB 공유를 구현할 때. 마스터 → 배우 정보 역방향 채우기, 번역·조회 캐시 공유, 단계(4장) |
| `docs/sheets-two-way-plan.md` | 배우 정보 합치기 규칙(2장)과 인터페이스를 볼 때 |
| `docs/feed-portal-spec.md` | 피드 자료(표)와 규칙을 볼 때 |
| `docs/feed-collect-playbook.md` | 피드에 사이트를 추가하거나 수집기를 맡길 때 |
| `docs/feed-portal-redesign.md` | 피드 화면과 자료 읽기 방식을 고칠 때 |
| `docs/feature-spec.md` | 화면 동작을 바꿀 때. `npm run test:features`가 이 번호를 따름 |
| `README_kr.md` | 웹 UI 기능 설명 전체 |
| `.claude/CODEX_HANDOFF.md` | Codex에 일을 맡길 때 |

## 보관 (`docs/archive/`)

끝난 일의 기록입니다. 결정 이유를 찾을 때만 읽습니다. 보관 문서 안의 `docs/…` 경로는 옮기기 전 위치일 수 있습니다.

| 문서 | 내용 |
|---|---|
| `platform-split-analysis.md` | 맥·윈도우를 `main` 하나로 합친 분석과 결정(8장) |
| `windows-port-spec.md` | AvDict와 folder-renamer를 합친 윈도우판 스펙 |
| `mac-chrome-test.md` | 맥에서 Chrome 확장 프로그램을 시험한 결과 |
| `sheets-two-way-mac.md` | 맥 folder-renamer를 배우 CSV 규칙에 맞춘 일 |
| `sheets-redeploy.md` | Apps Script 재배포 순서(구글 시트로 되돌릴 때 참고) |
| `agents/` | 끝난 작업의 에이전트 정의 5개. 다시 쓰려면 `.claude/agents/`로 옮기고, "둘이 다르면 이 정의를 따른다"와 Codex 부분을 `~/.claude/MULTI_AGENT.md`에 맞게 고칩니다(Codex는 PM이 부름) |

보관 문서에 남은 일(급하지 않음):

- 배우 관리 탭과 폴더명 배우 등록을 만들지 정하기(`platform-split-analysis.md` 8장 7단계)
- AvDict와 folder-renamer의 배우 대표값·사이즈 해석 차이를 맞출지 정하기(`sheets-two-way-mac.md` "맥에서 정할 것" a~e)
