# CLAUDE.md

## Project Overview

품번으로 작품 정보를 조회하는 CLI(`index.js`, `lib/`)와, 폴더를 정리하는 로컬 웹 UI(`web/`)입니다.
웹 UI는 조회, 배우명·쓰리사이즈 찾기, 제목 번역, 폴더명 변경, 이미지 저장을 합니다.

**Tech Stack**: Node.js ESM(프레임워크·빌드 없음), Vitest, Windows·macOS 공통(브랜치 `main` 하나), Chrome 확장 프로그램(`extension/`)

## Session Start Protocol

시작할 때 자동으로 읽는 문서:

- @.claude/COMMON_MISTAKES.md
- @.claude/QUICK_START.md
- @.claude/ARCHITECTURE_MAP.md

필요할 때만 읽는 문서: `docs/INDEX.md`, `docs/learnings/`, `README_kr.md`(기능 설명 전체)

자동으로 읽지 않는 곳: `.claude/completions/`, `.claude/sessions/`, `docs/archive/`.
작업 완료 문서는 사용자가 요청할 때만 `.claude/completions/YYYY-MM-DD-작업명.md`에 만듭니다.

## 진행 중인 작업

- 맥과 윈도우가 서로 넘긴 일은 `docs/HANDOFF.md`에 있습니다. 파일이 있으면 시작할 때 자기 PC 몫을 확인합니다.
- 구글 시트 동기화를 Turso로 옮겼습니다(맥·윈도우 2026-12-17). `SHEETS_URL`을 지울지는 아직 정하지 않았습니다. 동기화를 고칠 때 `docs/turso-migration-plan.md` 6장(진행 상황과 다음 할 일)을 읽습니다.
- **윈도우 PC는 보기 전용**(2026-12-17 결정): 수집하지 않고 폴더 정리와 피드 보기만 합니다. 윈도우에서 세션을 시작하면 `docs/windows-viewer.md`를 읽고, 아직 안 했으면 그대로 설정합니다(`.env`의 `AVDICT_ROLE=viewer`).
- 피드 탭(화면 이름 "JAV 포털"): 사이트를 추가하거나 수집을 고칠 때 `docs/feed-portal-spec.md`와 `docs/feed-collect-playbook.md`를 읽습니다. AVDBS는 자동으로 읽지 않습니다(2026-12-17 결정).

## Rules

- 웹 UI에 추가하는 기능은 조회 탭과 **정리한 폴더 점검** 탭이 함께 쓰는 공통 함수로 만듭니다. 탭 코드에는 화면 표시만 둡니다.
- 사용자에게 보이는 기능이 바뀌면 `README_kr.md`도 고칩니다.

---

**Last Updated**: 2026-12-17
**Optimized with**: [Claude Token Optimizer](https://github.com/nadimtuhin/claude-token-optimizer)
