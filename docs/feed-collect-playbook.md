# 피드 수집기 맡기기 지침

새 사이트의 수집기를 다른 에이전트(PM 계정 하위 에이전트, `claude-coder`, Codex, Gemini, Grok)에 맡길 때 쓴다. 규칙 전체는 `docs/feed-portal-spec.md`, 나누는 원칙은 `~/.claude/MULTI_AGENT.md`.

## 1. 메인(PM)이 하는 일

1. 사이트를 `사이트_주소`에서 고른다(`수집기`가 빈 주소). 로그인이 필요한 사이트는 Chrome 확장(`bridge.read`)으로 읽어야 하므로 메인이 직접 하거나 지시에 적는다.
2. 목록 1쪽과 글 2~3개를 `.feed-samples/<사이트>/`에 저장한다(git에 올리지 않음). 구조만 확인한다(제목, 배우·품번 위치, 이미지, 쪽 번호).
3. 아래 2장의 틀로 파서를 맡긴다. 저장 연결(`web/feed.js`)은 표·중복 규칙이 얽혀 있어 메인이 한다.
4. 결과를 받으면 테스트를 직접 돌리고, 샘플 전체로 개수·빈칸을 세어 본 뒤 커밋한다.

## 2. 파서 맡기기 틀

```
목표: web/<사이트>.js에 parse<사이트>List(html, listUrl), parse<사이트>Post(html)를 만든다.
입력: .feed-samples/<사이트>/의 파일(목록 list*.html, 글 post-*.html)
출력:
- 목록: { urls: [글 주소], lastPage }
- 글: { title, date(YYYY-MM-DD), image, codes: [품번], actors: [{ ko, ja, roman, birth, height, sizes, debut, agency, sns: [...] }], text }
  sizes는 'B88(E컵)-W58-H86' 형식(web/ksk.js parseSizes와 같게), 날짜는 YYYY-MM-DD
참고: web/ksk.js, web/memorylane-rank.js (같은 모양의 파서)
테스트: test/<사이트>.test.js에 샘플을 줄인 작은 HTML로 목록·글·빈값 경우를 시험하고 npx vitest run test/<사이트>.test.js 통과
금지: data/, .env 읽기, 다른 파일 수정, 커밋. 파일 공유 링크·BASE64·비밀번호는 읽지도 저장하지도 않는다.
```

## 3. 저장 연결 때 지킬 것 (메인)

- 글: `게시글`(같은 주소·같은 제목은 다시 넣지 않음), 품번·배우는 `게시글_태그`(배우는 `배우정보`의 대표 이름).
- 배우: `배우정보_프로필`, `배우정보`(마스터)는 빈 칸만 채운다. SNS는 `배우정보_SNS`.
- 순위: `순위_기록`(출처 주소, 배우/품번, 순위, 출처, 기간, 코멘트).
- 이미지: 모두 `storeImage`로 받는다(원본 주소·해시로 중복 확인, `이미지` 표). 배우 사진은 `배우_이미지`(글마다 대표 한 장, 갤러리는 여러 장).
- 오래 걸리는 수집은 백그라운드로 돌리고, 시험은 복사본 DB(turso dev)로 한다.
