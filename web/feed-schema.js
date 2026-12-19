// 피드 표(Turso). 설명은 docs/feed-portal-spec.md 4장.
// 배우는 어느 표에서나 대표 이름(배우정보.main, 없으면 ja)으로, 품번은 'SSIS-001' 형식으로 적는다.
// 날짜는 'YYYY-MM-DD', 파일 경로는 data 아래 경로를 '/'로 적는다(Windows도 같음).
import { SNS_POSTS } from './feed-view.js';

// 품번·배우가 언급된 글 수. 최근 30일 글 수가 많을수록 요즘 많이 언급되는 배우·작품이다.
// 최근 30일 글 수에는 ええぬき의 X 모음 글(SNS_POSTS)을 세지 않는다. 전체 글 수에는 센다(포털-지침 「공통|🔥」).
// 이 문장을 고치면 이미 있는 DB의 뷰는 refreshViews가 바꾼다.
const MENTIONS = `CREATE VIEW IF NOT EXISTS 언급_순위 AS
        SELECT t.종류, t.값, COUNT(*) AS "전체 글 수",
            SUM(g.분류 <> '${SNS_POSTS}' AND COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날") >= date('now', '+9 hours', '-30 days')) AS "최근 30일 글 수",
            COUNT(DISTINCT g.도메인) AS "사이트 수",
            MAX(substr(COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날"), 1, 10)) AS "최근 언급일"
        FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소"
        GROUP BY t.종류, t.값`;

export const feedSchema = [
    // 구글 시트 「뮤즈-사이트」에서 옮긴 사이트 목록. 시트가 원본이고 여기는 덮어쓴다.
    `CREATE TABLE IF NOT EXISTS 사이트 (
        도메인 TEXT PRIMARY KEY, 이름 TEXT NOT NULL DEFAULT '', 로그인 TEXT NOT NULL DEFAULT 'false',
        언어 TEXT NOT NULL DEFAULT '', 메모 TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS 사이트_주소 (
        주소 TEXT PRIMARY KEY, 도메인 TEXT NOT NULL, 경로 TEXT NOT NULL DEFAULT '', 구분 TEXT NOT NULL DEFAULT '',
        이름 TEXT NOT NULL DEFAULT '', 메모 TEXT NOT NULL DEFAULT '', 지침 TEXT NOT NULL DEFAULT '',
        수집기 TEXT NOT NULL DEFAULT '', "참고 건수" TEXT NOT NULL DEFAULT '', 추가일 TEXT NOT NULL DEFAULT '',
        "최종 참고일" TEXT NOT NULL DEFAULT ''
    )`,
    // 출처 주소: 이 글을 찾은 목록 주소(사이트_주소.주소)
    `CREATE TABLE IF NOT EXISTS 게시글 (
        주소 TEXT PRIMARY KEY, 도메인 TEXT NOT NULL, "글 ID" TEXT NOT NULL DEFAULT '', "출처 주소" TEXT NOT NULL DEFAULT '',
        분류 TEXT NOT NULL DEFAULT '', 제목 TEXT NOT NULL, "정규화 제목" TEXT NOT NULL, 작성자 TEXT NOT NULL DEFAULT '',
        "글 날짜" TEXT NOT NULL DEFAULT '', "시간 원문" TEXT NOT NULL DEFAULT '', 조회 INTEGER, 추천 INTEGER, 댓글 INTEGER,
        LTX TEXT NOT NULL DEFAULT '', 요약 TEXT NOT NULL DEFAULT '', "대표 이미지" TEXT NOT NULL DEFAULT '', "이미지 수" INTEGER NOT NULL DEFAULT 0,
        상태 TEXT NOT NULL DEFAULT '새 글', "찾은 날" TEXT NOT NULL DEFAULT '', "읽은 날" TEXT, 만료일 TEXT NOT NULL DEFAULT ''
    )`,
    // 코네는 같은 글을 다시 올리는 일이 많아 제목이 같으면 넣지 않는다. 블로그는 같은 제목의 다른 글이 있다.
    `CREATE UNIQUE INDEX IF NOT EXISTS 게시글_제목 ON 게시글 ("정규화 제목") WHERE 도메인 = 'kone.gg'`,
    'CREATE INDEX IF NOT EXISTS 게시글_날짜 ON 게시글 ("글 날짜")',
    // 종류: 품번 / 배우. 내용: 그 글이 그 배우·작품을 다룬 부분(소개, 추천 이유, 요약 한 줄)
    `CREATE TABLE IF NOT EXISTS 게시글_태그 (
        "게시글 주소" TEXT NOT NULL, 종류 TEXT NOT NULL, 값 TEXT NOT NULL, 내용 TEXT NOT NULL DEFAULT '',
        PRIMARY KEY ("게시글 주소", 종류, 값)
    )`,
    'CREATE INDEX IF NOT EXISTS 게시글_태그_값 ON 게시글_태그 (종류, 값)',
    // 글 × 배우·품번의 정리(뮤즈 시트와 같은 칸). 요약은 AI가 글 내용으로 만든다. 쓰리사이즈·생년월일은 글에 적힌 값.
    `CREATE TABLE IF NOT EXISTS 게시글_정리 (
        "게시글 주소" TEXT NOT NULL, 종류 TEXT NOT NULL, 값 TEXT NOT NULL, "세부 분류" TEXT NOT NULL DEFAULT '',
        메모 TEXT NOT NULL DEFAULT '', 요약 TEXT NOT NULL DEFAULT '', "평가 태그" TEXT NOT NULL DEFAULT '',
        쓰리사이즈 TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', "정리한 곳" TEXT NOT NULL DEFAULT '', "정리한 날" TEXT NOT NULL DEFAULT '',
        PRIMARY KEY ("게시글 주소", 종류, 값)
    )`,
    // 목록에서 글을 본 기록. 수집할 때마다 목록에 있던 글의 횟수를 하나씩 올린다(날짜는 'YYYY-MM-DD HH:MM', 한국 시각).
    `CREATE TABLE IF NOT EXISTS 게시글_확인 (
        주소 TEXT PRIMARY KEY, "최초 확인" TEXT NOT NULL, "최종 확인" TEXT NOT NULL, "확인 횟수" INTEGER NOT NULL DEFAULT 0
    )`,
    // 팔로우: 종류 배우 / 품번 / 사이트(도메인). 저장한 글: 책갈피
    `CREATE TABLE IF NOT EXISTS 팔로우 (종류 TEXT NOT NULL, 값 TEXT NOT NULL, 추가일 TEXT NOT NULL DEFAULT '', PRIMARY KEY (종류, 값))`,
    `CREATE TABLE IF NOT EXISTS 저장한_글 (주소 TEXT PRIMARY KEY, 저장일 TEXT NOT NULL DEFAULT '')`,
    // 사이트의 지역(KR, JP 등), 플랫폼(게시판, X, 인스타그램), 공식/팬. 처음 값은 뮤즈 시트에서 가져온다.
    `CREATE TABLE IF NOT EXISTS 사이트_구분 (
        도메인 TEXT PRIMARY KEY, 지역 TEXT NOT NULL DEFAULT '', 플랫폼 TEXT NOT NULL DEFAULT '', "공식/팬" TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS 품번_속성 (
        품번 TEXT NOT NULL, 속성 TEXT NOT NULL, "처음 본 글" TEXT NOT NULL DEFAULT '', "처음 본 날" TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (품번, 속성)
    )`,
    // 사이트가 발표한 순위. 기간: '2026-11', '2026-상반기', '2025-연간', 매일 바뀌는 순위는 읽은 날.
    // 코멘트는 순위 평가 글 그대로. 한 주소에 여러 순위가 있거나(24시간·주간) 같은 주소의 내용이 날마다 바뀔 수 있다.
    `CREATE TABLE IF NOT EXISTS 순위_기록 (
        "출처 주소" TEXT NOT NULL, 출처 TEXT NOT NULL DEFAULT '', 기간 TEXT NOT NULL DEFAULT '', 종류 TEXT NOT NULL, 값 TEXT NOT NULL,
        순위 INTEGER NOT NULL, 코멘트 TEXT NOT NULL DEFAULT '',
        PRIMARY KEY ("출처 주소", 출처, 기간, 종류, 값)
    )`,
    'CREATE INDEX IF NOT EXISTS 순위_기록_값 ON 순위_기록 (종류, 값)',
    // 글에 적힌 배우 프로필. 쓰리사이즈·생년월일은 마스터 배우정보가 우선이고 여기는 글에 적힌 값을 남긴다.
    `CREATE TABLE IF NOT EXISTS 배우정보_프로필 (
        ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', 로마자 TEXT NOT NULL DEFAULT '',
        데뷔일 TEXT NOT NULL DEFAULT '', 레이블 TEXT NOT NULL DEFAULT '', 소속사 TEXT NOT NULL DEFAULT '',
        생년월일 TEXT NOT NULL DEFAULT '', 출신지 TEXT NOT NULL DEFAULT '', 키 TEXT NOT NULL DEFAULT '',
        쓰리사이즈 TEXT NOT NULL DEFAULT '', "출처 주소" TEXT NOT NULL DEFAULT '', 갱신일 TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS 배우정보_SNS (
        ja TEXT NOT NULL, 종류 TEXT NOT NULL, 계정 TEXT NOT NULL, 주소 TEXT NOT NULL, 구분 TEXT NOT NULL DEFAULT '',
        "출처 주소" TEXT NOT NULL DEFAULT '', "처음 본 날" TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 주소)
    )`,
    // 배우의 예전 활동명과 다른 표기. 묶는 기준은 배우정보.main이고, 여기는 어떤 이름인지와 근거를 남긴다.
    // 구분: 현재(확인한 배우마다 한 줄, 이름 = 대표) / 예전 활동명 / 표기 차이. 상태: 확인 / 아님 / 없음(묶을 이름이 없는 배우)
    `CREATE TABLE IF NOT EXISTS 배우_활동명 (
        대표 TEXT NOT NULL, 이름 TEXT NOT NULL, 한국어명 TEXT NOT NULL DEFAULT '', 구분 TEXT NOT NULL, 순서 INTEGER NOT NULL DEFAULT 0,
        상태 TEXT NOT NULL, "근거 주소" TEXT NOT NULL DEFAULT '', "찾은 날" TEXT NOT NULL DEFAULT '', PRIMARY KEY (대표, 이름)
    )`,
    'CREATE INDEX IF NOT EXISTS 배우_활동명_이름 ON 배우_활동명 (이름)',
    // 글에 적힌 작품의 출시일과 제작사. 글마다 한 줄이고, 제작사는 적힌 그대로 둔다(표기 통합은 나중에).
    // 작품정보.발매일은 빈 칸일 때만 이 값으로 채우고, 다르면 덮어쓰지 않고 화면에 보여 준다.
    `CREATE TABLE IF NOT EXISTS 작품_글정보 (
        품번 TEXT NOT NULL, "출처 주소" TEXT NOT NULL, 출시일 TEXT NOT NULL DEFAULT '', 제작사 TEXT NOT NULL DEFAULT '',
        "찾은 날" TEXT NOT NULL DEFAULT '', PRIMARY KEY (품번, "출처 주소")
    )`,
    // 글에 적힌 활동 기간. 시작·끝·복귀일은 아는 데까지만 적는다('2013', '2016-04', '2026-02-03').
    // 끝이 비어 있으면 활동 중이거나 글에 없는 것이다. 원문: 글에 적힌 그대로('2013 – 2022').
    `CREATE TABLE IF NOT EXISTS 배우_글정보 (
        ja TEXT NOT NULL, "출처 주소" TEXT NOT NULL, "활동 시작" TEXT NOT NULL DEFAULT '', "활동 끝" TEXT NOT NULL DEFAULT '',
        복귀일 TEXT NOT NULL DEFAULT '', "활동 원문" TEXT NOT NULL DEFAULT '', "찾은 날" TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (ja, "출처 주소")
    )`,
    // 글에 「이전 예명」으로 적힌 이름. 사용자가 같은 배우라고 확인해야 배우_활동명으로 묶는다.
    `CREATE TABLE IF NOT EXISTS 배우_예명후보 (
        ja TEXT NOT NULL, 이름 TEXT NOT NULL, 한국어명 TEXT NOT NULL DEFAULT '', "출처 주소" TEXT NOT NULL DEFAULT '',
        "찾은 날" TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 이름)
    )`,
    // 배우 이름으로 모은 X 게시물(ええぬき). 광고는 빼고 저장한다. 번역은 화면에 보여 줄 대표 글에만 있다.
    `CREATE TABLE IF NOT EXISTS 배우_SNS글 (
        ja TEXT NOT NULL, 계정 TEXT NOT NULL, 원문 TEXT NOT NULL, 작성자 TEXT NOT NULL DEFAULT '', 날짜 TEXT NOT NULL DEFAULT '',
        번역 TEXT NOT NULL DEFAULT '', "출처 주소" TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 계정, 원문)
    )`,
    // 같은 날짜는 rowid 역순으로 읽는다. SQLite 색인의 마지막 키는 rowid다.
    'CREATE INDEX IF NOT EXISTS 배우_SNS글_날짜 ON 배우_SNS글 (날짜)',
    // 배우_SNS글을 배우마다 하나로 요약한 것. 글 수: 요약할 때의 게시물 수(늘면 다시 요약한다)
    `CREATE TABLE IF NOT EXISTS 배우_반응 (
        ja TEXT PRIMARY KEY, 소식 TEXT NOT NULL DEFAULT '', 반응 TEXT NOT NULL DEFAULT '', "글 수" INTEGER NOT NULL DEFAULT 0,
        날짜 TEXT NOT NULL DEFAULT '', 갱신일 TEXT NOT NULL DEFAULT ''
    )`,
    'CREATE INDEX IF NOT EXISTS 배우_반응_갱신일 ON 배우_반응 (갱신일)',
    // 글이 여러 개인 작품의 요약(scripts/work-summaries.mjs, web/work-summary.js). 반응은 실제 평가·감상·판매 순위가 있을 때만 있다.
    // 글 수: 요약할 때 이 품번을 다룬 글 수, 재료 날짜: 재료로 쓴 가장 최근 글, 재료: 재료의 해시(달라지면 다시 요약한다)
    // 제외: 요약하지 않은 이유(미성년 / 다른 작품). 이때 소개와 반응은 빈칸이다.
    `CREATE TABLE IF NOT EXISTS 작품_요약 (
        품번 TEXT PRIMARY KEY, 소개 TEXT NOT NULL DEFAULT '', 반응 TEXT NOT NULL DEFAULT '', "글 수" INTEGER NOT NULL DEFAULT 0,
        "재료 날짜" TEXT NOT NULL DEFAULT '', 재료 TEXT NOT NULL DEFAULT '', 제외 TEXT NOT NULL DEFAULT '', 갱신일 TEXT NOT NULL DEFAULT ''
    )`,
    // 받은 이미지 파일. 같은 원본 주소(쿼리 제외)는 다시 받지 않고, 내용(해시)이 같으면 먼저 받은 파일을 쓴다.
    `CREATE TABLE IF NOT EXISTS 이미지 (
        "원본 주소" TEXT PRIMARY KEY, "원본 파일명" TEXT NOT NULL DEFAULT '', 해시 TEXT NOT NULL, 크기 INTEGER NOT NULL DEFAULT 0,
        형식 TEXT NOT NULL DEFAULT '', 경로 TEXT NOT NULL, "받은 날" TEXT NOT NULL DEFAULT ''
    )`,
    'CREATE INDEX IF NOT EXISTS 이미지_해시 ON 이미지 (해시)',
    'CREATE INDEX IF NOT EXISTS 이미지_경로 ON 이미지 (경로)',
    // 종류: 글 / SNS / 순위(글마다 한 장, 출처 주소는 게시글), 갤러리(출처 주소는 배우 페이지, 순서 1~12), 프로필(한 장)
    `CREATE TABLE IF NOT EXISTS 배우_이미지 (
        ja TEXT NOT NULL, 종류 TEXT NOT NULL, "출처 주소" TEXT NOT NULL DEFAULT '', 순서 INTEGER NOT NULL DEFAULT 0,
        경로 TEXT NOT NULL, 날짜 TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 종류, "출처 주소", 순서)
    )`,
    // 종류: 표지 / 스크린샷
    `CREATE TABLE IF NOT EXISTS 작품_이미지 (
        품번 TEXT NOT NULL, 종류 TEXT NOT NULL, 순서 INTEGER NOT NULL DEFAULT 0, 경로 TEXT NOT NULL,
        "출처 주소" TEXT NOT NULL DEFAULT '', PRIMARY KEY (품번, 종류, 순서)
    )`,
    // oppaimeikan.com(おっぱい名鑑)에서 읽은 가슴 정보(scripts/oppai.mjs). 분류는 한국어 이름과 사이트 코드(slug)를 함께 적는다.
    // 평점은 사이트 별점을 5점 만점으로 바꾼 값(3단계 중 2 → 3.3). 천연 비율은 천연 표 / 전체 표(0~1).
    `CREATE TABLE IF NOT EXISTS 가슴 (
        ja TEXT PRIMARY KEY, "사이트 이름" TEXT NOT NULL DEFAULT '', 읽기 TEXT NOT NULL DEFAULT '', 주소 TEXT NOT NULL DEFAULT '',
        "사이트 ID" INTEGER, 데뷔일 TEXT NOT NULL DEFAULT '', 즐겨찾기 INTEGER NOT NULL DEFAULT 0,
        크기 TEXT NOT NULL DEFAULT '', "크기 코드" TEXT NOT NULL DEFAULT '', "크기 평점" REAL,
        모양 TEXT NOT NULL DEFAULT '', "모양 코드" TEXT NOT NULL DEFAULT '',
        "유륜 크기" TEXT NOT NULL DEFAULT '', "유륜 크기 코드" TEXT NOT NULL DEFAULT '', "유륜 크기 평점" REAL,
        "유륜 색" TEXT NOT NULL DEFAULT '', "유륜 색 코드" TEXT NOT NULL DEFAULT '', "유륜 색 값" TEXT NOT NULL DEFAULT '',
        "유두 크기" TEXT NOT NULL DEFAULT '', "유두 크기 코드" TEXT NOT NULL DEFAULT '', "유두 크기 평점" REAL,
        "유두 모양" TEXT NOT NULL DEFAULT '', "유두 모양 코드" TEXT NOT NULL DEFAULT '',
        "천연 표" INTEGER NOT NULL DEFAULT 0, "인공 표" INTEGER NOT NULL DEFAULT 0, "천연 비율" REAL,
        "닮은 기준" TEXT NOT NULL DEFAULT '', "닮은 배우" TEXT NOT NULL DEFAULT '',
        "가슴 사진" TEXT NOT NULL DEFAULT '', "얼굴 사진" TEXT NOT NULL DEFAULT '', "읽은 날" TEXT NOT NULL DEFAULT ''
    )`,
    // 종류: 가슴 / 얼굴 / 갤러리(분류 = 플레이) / 자주 보는 플레이(분류 = 플레이, 받지 않아 경로 '')
    `CREATE TABLE IF NOT EXISTS 가슴_이미지 (
        ja TEXT NOT NULL, 종류 TEXT NOT NULL, 분류 TEXT NOT NULL DEFAULT '', 순서 INTEGER NOT NULL DEFAULT 0,
        "원본 주소" TEXT NOT NULL, 품번 TEXT NOT NULL DEFAULT '', 경로 TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 종류, 분류, 순서)
    )`,
    `CREATE TABLE IF NOT EXISTS 가슴_플레이 (
        ja TEXT NOT NULL, 코드 TEXT NOT NULL, 플레이 TEXT NOT NULL DEFAULT '', "작품 수" INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (ja, 코드)
    )`,
    `CREATE TABLE IF NOT EXISTS 가슴_댓글 (
        ja TEXT NOT NULL, 번호 INTEGER NOT NULL, 작성자 TEXT NOT NULL DEFAULT '', 날짜 TEXT NOT NULL DEFAULT '',
        내용 TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 번호)
    )`,
    // 평점: 사이트의 작품 평가(5점 만점), 플레이: 쉼표로 나눈 플레이 이름
    `CREATE TABLE IF NOT EXISTS 가슴_작품 (
        ja TEXT NOT NULL, 품번 TEXT NOT NULL, 제목 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '',
        플레이 TEXT NOT NULL DEFAULT '', 평점 REAL, "평가 수" INTEGER NOT NULL DEFAULT 0, "기사 주소" TEXT NOT NULL DEFAULT '',
        이미지 TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 품번)
    )`,
    // 작품정보.배우 '한국어명(일본어명), 일본어명'을 한 명씩 나눈 것
    `CREATE VIEW IF NOT EXISTS 작품_배우 AS
        SELECT DISTINCT x.품번, COALESCE(NULLIF(m.main, ''), x.ja) AS ja FROM (
            SELECT w.품번, CASE WHEN e.value LIKE '%(%)' THEN rtrim(substr(e.value, instr(e.value, '(') + 1), ')') ELSE e.value END AS ja
            FROM 작품정보 w, json_each('[' || replace(json_quote(w.배우), ', ', '","') || ']') e WHERE e.value <> ''
        ) x LEFT JOIN 배우정보 m ON m.ja = x.ja`,
    MENTIONS,
].map(sql => [sql]);

// CREATE VIEW IF NOT EXISTS는 이미 있는 뷰를 바꾸지 않는다. DB의 뷰가 위 정의와 다를 때만 한 트랜잭션으로 지우고 다시 만든다(표의 자료는 그대로).
// 서버를 켠 뒤 feedSchema 다음에 한 번 부른다(web/feed.js ready). 바꿨으면 true.
export async function refreshViews(run) {
    const [found] = await run([["SELECT sql FROM sqlite_master WHERE type = 'view' AND name = '언급_순위'"]]);
    // SQLite는 IF NOT EXISTS를 빼고 적어 둔다.
    if (found.rows[0]?.[0]?.value === MENTIONS.replace('IF NOT EXISTS ', '')) return false;
    await run([['DROP VIEW IF EXISTS 언급_순위'], [MENTIONS]]);
    return true;
}
