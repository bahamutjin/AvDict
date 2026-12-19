// 안드로이드 앱(android/)과 /javer가 같이 쓰는 화면(web/javer/)의 순수 함수. 자료는 모두 지어낸 것이다.
import { describe, expect, it } from 'vitest';
import { SCORE_PARTS } from '../web/oppai.js';
import { ACTOR_HEADER, IMAGE_HEADER, POST_HEADER, TRENDING_HEADER, WORK_HEADER } from '../web/portal-sheet.js';
import { TABS, actorPhotos, castOf, changedTabs, choicesOf, diffKeyed, digestsOf, feedUrl, filterPosts, groupPosts, imageUrl, indexImages, indexPosts, indexSearch, noteOf, parsePortal, partAt, placeAt,
    postPhotos, SCORE_NOTE, relatedPhotos, rowsOf, scoresOf, search, snsOf, sortActors, sortPosts, topShown, trendingOf, turnedAt, watchPhoto, workPhotos } from '../web/javer/logic.js';

const tab = (header, ...items) => ({ header, rows: items.map(item => header.map(name => item[name] ?? '')) });
const portal = (more = {}) => ({ format: 1, guideVersion: 'v1.2', changedAt: Object.fromEntries(TABS.map(name => [name, '2026-01-01 09:00'])),
    tabs: Object.fromEntries(TABS.map(name => [name, { header: ['키'], rows: [] }])), ...more });

describe('자료 읽기', () => {
    it('열을 이름으로 찾고, 짧은 줄은 빈칸으로 채우고, 같은 키는 한 줄로 둔다', () => {
        const rows = rowsOf({ header: ['값', '키', '새 열'], rows: [['1', 'a'], ['2', 'a', 'x'], ['3', '']] });
        expect([...rows.values()]).toEqual([{ 값: '2', 키: 'a', '새 열': 'x' }]);
    });
    it('깨졌거나 형식이 다르거나 탭이 없으면 오류', () => {
        expect(() => parsePortal('{"format":1,')).toThrow(SyntaxError);
        expect(() => parsePortal(JSON.stringify(portal({ format: 2 })))).toThrow('형식');
        expect(() => parsePortal(JSON.stringify(portal({ tabs: {} })))).toThrow('포털-글');
        expect(parsePortal(JSON.stringify(portal())).guideVersion).toBe('v1.2');
    });
    it('바뀐 시각이 다른 탭만, 지침 버전이 다르면 전부', () => {
        const before = portal();
        expect(changedTabs(null, before)).toEqual(TABS);
        expect(changedTabs(before, portal())).toEqual([]);
        expect(changedTabs(before, portal({ changedAt: { ...before.changedAt, '포털-작품': '2026-01-02 09:00' } }))).toEqual(['포털-작품']);
        expect(changedTabs(before, portal({ changedAt: { ...before.changedAt, '포털-요즘': undefined } }))).toEqual(['포털-요즘']);
        expect(changedTabs(before, portal({ guideVersion: 'v1.3' }))).toEqual(TABS);
    });
    it('지난 파일을 내보낸 분에 바뀐 탭은 바뀐 시각이 같아도 줄을 비교한다', () => {
        const posts = (...rows) => ({ tabs: { ...portal().tabs, '포털-글': { header: ['키', '글 제목'], rows } } });
        const before = portal({ exportedAt: '2026-01-01 09:00', ...posts(['a', '하나']) });
        const rows = Object.fromEntries(TABS.map(name => [name, rowsOf(before.tabs[name])]));
        expect(changedTabs(before, portal({ exportedAt: '2026-01-01 09:00', ...posts(['a', '둘']) }), rows)).toEqual(['포털-글']);
        expect(changedTabs(before, portal({ exportedAt: '2026-01-01 15:00', ...posts(['a', '둘']) }), rows)).toEqual(['포털-글']);
        expect(changedTabs(before, portal({ exportedAt: '2026-01-01 15:00', ...posts(['a', '하나']) }), rows)).toEqual([]);
    });
    it('키별로 그대로·바뀜·새로·사라짐을 나눈다', () => {
        expect(diffKeyed([{ key: 'a', sig: '1' }, { key: 'b', sig: '1' }, { key: 'c', sig: '1' }], [{ key: 'n', sig: '1' }, { key: 'a', sig: '1' }, { key: 'b', sig: '2' }]))
            .toEqual({ list: [{ key: 'n', state: 'added' }, { key: 'a', state: 'same' }, { key: 'b', state: 'changed' }], removed: ['c'] });
    });
});

describe('사진', () => {
    it('경로를 조각마다 한 번만 바꿔, 한 번 풀면 디스크 이름이 된다', () => {
        const path = 'x/100% 사진%20#1?.jpg';
        expect(imageUrl(path)).toBe('/img/x/100%25%20%EC%82%AC%EC%A7%84%2520%231%3F.jpg');
        expect(decodeURIComponent(new URL(imageUrl(path), 'https://a.test').pathname)).toBe(`/img/${path}`);
    });
    it('컴퓨터 주소도 폴더 이름의 %를 %25로 바꿔, 서버가 한 번 풀면 디스크 이름이 된다', () => {
        const path = 'x.test/%EC%95%84-1/사진 花#?.jpg';
        expect(feedUrl(path)).toBe('/feed/x.test/%25EC%2595%2584-1/%EC%82%AC%EC%A7%84%20%E8%8A%B1%23%3F.jpg?saved');
        expect(decodeURIComponent(new URL(feedUrl(path), 'http://a.test').pathname)).toBe(`/feed/${path}`);
    });
    it('포털-이미지에 없는 경로는 건너뛰고 대상의 사진을 순서대로 더한다', () => {
        const image = (키, 종류, target, 순서) => ({ 키, 종류, '대상 키': target, 순서 });
        const index = indexImages(rowsOf(tab(IMAGE_HEADER, image('b.jpg', '글', 'u', '10'), image('a.jpg', '글', 'u', '2'), image('c.jpg', '작품', 'AAA-001', '1'), image('p.jpg', '배우', '花', '1'), image('o.jpg', '가슴', '花', '1'))));
        expect(postPhotos({ 키: 'u', 갤러리: 'c.jpg\nnone.jpg' }, index)).toEqual(['c.jpg', 'a.jpg', 'b.jpg']);
        expect(workPhotos({ 키: 'AAA-001', '커버 이미지': 'c.jpg' }, index)).toEqual(['c.jpg']);
        expect(actorPhotos({ 키: '花', '프로필 이미지': '', '가슴 사진': 'none.jpg' }, index)).toEqual({ profile: ['p.jpg'], breast: ['o.jpg'] });
    });
});

describe('배우·작품의 글', () => {
    const post = (키, more) => ({ 키, ...more });
    const rows = [...rowsOf(tab(POST_HEADER, post('u1', { 사이트: '코네', '배우(원문)': '花, 月', 품번: 'AAA-001' }), post('u2', { 사이트: '바쿠사이', '배우(원문)': '花' }),
        post('u3', { 사이트: 'jkforum.net', 품번: 'AAA-001, BBB-002' }), post('u4', { 사이트: '새 사이트', 품번: 'AAA-001' }), post('u5', { 사이트: 'ええぬき' }))).values()];
    const keys = (list) => list.map(row => row['키']);

    it('배우와 품번마다 글을 차례대로 모은다', () => {
        const index = indexPosts(rows);
        expect([keys(index.of('배우', '花')), keys(index.of('작품', 'AAA-001')), index.of('배우', 'AAA-001')]).toEqual([['u1', 'u2'], ['u1', 'u3', 'u4'], []]);
    });
    it('성격별로 나누고, 모르는 사이트는 자료, 빈 성격은 뺀다', () => {
        expect(groupPosts(rows).map(([name, list]) => [name, keys(list)])).toEqual([['분석·기사', ['u3']], ['소식', ['u5']], ['반응', ['u2']], ['자료', ['u1', 'u4']]]);
        expect(groupPosts([])).toEqual([]);
    });
    it('그 배우·작품의 정리를 쓰고, 없으면 글 전체의 요약', () => {
        const row = { 요약: '전체', '정리(JSON)': JSON.stringify([{ 종류: '배우', 값: '花', 메모: '꽃', 요약: '' }, { 종류: '품번', 값: 'AAA-001', 메모: '', 요약: '작품' }]) };
        expect(noteOf(row, '배우', '花')).toEqual({ memo: '꽃', summary: '' });
        expect(noteOf(row, '작품', 'AAA-001')).toEqual({ memo: '', summary: '작품' });
        expect(noteOf(row, '배우', '月')).toEqual({ memo: '', summary: '전체' });
    });
    it('관련 사진은 작품 사진 뒤에 그 작품만 다룬 글의 사진을 겹치지 않게 더한다', () => {
        const image = (키, 종류, target) => ({ 키, 종류, '대상 키': target, 순서: '1' });
        const index = indexImages(rowsOf(tab(IMAGE_HEADER, image('c.jpg', '작품', 'AAA-001'), image('1.jpg', '글', 'u1'), image('3.jpg', '글', 'u3'))));
        const posts = [{ ...rows[0], 갤러리: 'c.jpg\n1.jpg' }, rows[2]];
        expect(relatedPhotos({ 키: 'AAA-001', '커버 이미지': 'c.jpg' }, posts, index)).toEqual(['c.jpg', '1.jpg']);
    });
});

describe('사진 넘기기', () => {
    // 100ms마다 본다고 치고 넘기는 때(ms)를 구한다. photoAt(now): 그때의 사진 상태
    const turnsAt = (photoAt, limit = 20000) => {
        let watch = null;
        for (let now = 0; now <= limit; now += 100) {
            watch = watchPhoto(watch, now, photoAt(now));
            if (watch.done) return now;
        }
        return null;
    };
    const clip = (length, timeAt) => (now) => ({ clip: true, length, time: timeAt(now / 1000) });

    it('마지막 다음은 첫 장, 첫 장 앞은 마지막 장. 스크롤 위치에서 가장 가까운 장을 고른다', () => {
        expect([turnedAt(0, 1, 3), turnedAt(2, 1, 3), turnedAt(0, -1, 3)]).toEqual([1, 0, 2]);
        expect([placeAt(0, 106, 3), placeAt(60, 106, 3), placeAt(206, 106, 3), placeAt(999, 106, 3), placeAt(-60, 106, 3)]).toEqual([0, 1, 2, 2, 0]);
    });
    it('사진은 다 받은 뒤 2초, 안 받아지면 넘기지 않는다', () => {
        expect(turnsAt(() => ({ ready: true }))).toBe(2000);
        expect(turnsAt(now => ({ ready: now >= 2500 }))).toBe(4400);
        expect(turnsAt(() => ({ ready: false }))).toBe(null);
    });
    it('움짤은 한 번 다 재생한 뒤, 짧아도 2초는 보인다', () => {
        expect(turnsAt(clip(2.5, s => s % 2.5))).toBe(2500);
        expect(turnsAt(clip(9, s => s % 9))).toBe(9000);
        expect(turnsAt(clip(0.5, s => s % 0.5))).toBe(2000);
    });
    it('길이를 모르거나 재생이 멈춘 움짤은 6초 뒤 넘긴다', () => {
        expect(turnsAt(clip(NaN, () => 0))).toBe(6000);
        expect(turnsAt(clip(Infinity, s => s))).toBe(6000);
        expect(turnsAt(clip(9, s => Math.min(s, 2)))).toBe(8000);
    });
});

describe('아래 막대', () => {
    it('화면 절반쯤 내리면 「맨 위」, 맨 위로 돌아와야 탭 이름', () => {
        expect([topShown(false, 400, 800), topShown(false, 401, 800), topShown(true, 10, 800), topShown(true, 0, 800)]).toEqual([false, true, true, false]);
    });
    it('선에 닿은 마지막 구역, 아직 없으면 첫 구역, 끝까지 내렸으면 마지막 구역', () => {
        expect(partAt([300, 600, 900], 72, false)).toBe(0);
        expect(partAt([-500, 64, 400], 72, false)).toBe(1);
        expect(partAt([-900, -500, 72], 72, false)).toBe(2);
        expect(partAt([-500, 64, 400], 72, true)).toBe(2);
    });
});

describe('칸 값', () => {
    it('한국어명을 같은 차례로 맞추고 추정을 표시한다', () => {
        const actors = rowsOf(tab(ACTOR_HEADER, { 키: 'う', '한국어명 추정': 'O' }));
        expect(castOf({ '배우(원문)': 'あ, い, う', '배우(한국어)': '아, , 우' }, actors))
            .toEqual([{ ja: 'あ', ko: '아', guess: false }, { ja: 'い', ko: '', guess: false }, { ja: 'う', ko: '우', guess: true }]);
        expect(castOf({ '배우(원문)': '', '배우(한국어)': '' }, actors)).toEqual([]);
    });
    it('가슴 평점을 줄마다 나누고, 비중 설명은 계산식과 같다', () => {
        expect(scoresOf('종합 4.2\n크기 5.0')).toEqual([{ name: '종합', score: 4.2 }, { name: '크기', score: 5 }]);
        expect(scoresOf(undefined)).toEqual([]);
        expect(SCORE_NOTE).toBe(`종합 = ${SCORE_PARTS.map(([, label, weight]) => `${label} ${Math.round(weight * 100)}%`).join(' + ')}`);
    });
    it('SNS는 웹 주소만, 잘린 정리(JSON)는 빈 목록', () => {
        expect(snsOf('X 서브 https://x.test/a\nX javascript:alert(1)')).toEqual([{ label: 'X 서브', url: 'https://x.test/a' }]);
        expect(digestsOf('[{"종류":"배우","값":"あ"}]')).toHaveLength(1);
        expect(digestsOf('[{"종류":"배우","값…')).toEqual([]);
        expect(digestsOf('')).toEqual([]);
    });
});

describe('차례·거르기·찾기', () => {
    const post = (키, date, more) => ({ 키, '글 날짜': date, ...more });
    const posts = rowsOf(tab(POST_HEADER, post('u1', '2026-01-01'), post('u2', '2026-01-03', { 사이트: '가', 분류: 'x', LTX: 'O', '글 제목': '새 글', 품번: 'AAA-001' }),
        post('u3', '2026-01-01', { 사이트: '가', '🔥': 'O', '배우(원문)': '花' })));
    const actors = rowsOf(tab(ACTOR_HEADER, { 키: '花', '배우(원문)': '花', '배우(한국어)': '하나', 로마자: 'Hana', '다른 이름': '예전 활동명: 사쿠라(桜)', '최근 30일 글 수': '9', '전체 글 수': '9' },
        { 키: '花子', '배우(원문)': '花子', '최근 30일 글 수': '10', '전체 글 수': '10' }, { 키: '月', '배우(원문)': '月', '최근 30일 글 수': '9', '전체 글 수': '20' }));
    const works = rowsOf(tab(WORK_HEADER, { 키: 'AAA-001', 품번: 'AAA-001', '제목(한국어)': '여름 바다', '배우(원문)': '花' }));
    const keys = (rows) => rows.map(row => row['키']);
    const run = (kind, rows, query) => keys(search(indexSearch(kind, [...rows.values()], { actors, works }), query));

    it('글은 날짜 새로운 순, 같으면 키 역순. 배우는 숫자로 비교한다', () => {
        expect(keys(sortPosts(posts.values()))).toEqual(['u2', 'u3', 'u1']);
        expect(keys(sortActors(actors.values()))).toEqual(['花子', '月', '花']);
    });
    it('요즘은 종류 안의 순위 차례', () => {
        const rows = rowsOf(tab(TRENDING_HEADER, { 키: 'b', 종류: '배우', 순위: '10' }, { 키: 'a', 종류: '배우', 순위: '2' }, { 키: 'c', 종류: '품번', 순위: '1' }));
        expect(keys(trendingOf(rows.values(), '배우'))).toEqual(['a', 'b']);
    });
    it('사이트·분류·LTX·🔥로 거른다', () => {
        const rows = [...posts.values()];
        expect(keys(filterPosts(rows, { site: '가' }))).toEqual(['u2', 'u3']);
        expect(keys(filterPosts(rows, { site: '가', ltx: true, category: 'x' }))).toEqual(['u2']);
        expect(keys(filterPosts(rows, { hot: true }))).toEqual(['u3']);
        expect(choicesOf(rows, '사이트')).toEqual([['가', 2]]);
    });
    it('배우의 다른 이름·로마자, 품번의 작품 제목으로 찾고 똑같은 이름을 앞에 둔다', () => {
        expect(run('배우', actors, '花')).toEqual(['花', '花子']);
        expect(run('배우', actors, 'hana')).toEqual(['花']);
        expect(run('글', posts, '桜')).toEqual(['u3']);
        expect(run('글', posts, '여름 aaa001')).toEqual(['u2']);
        expect(run('작품', works, '하나')).toEqual(['AAA-001']);
        expect(run('작품', works, '없는말')).toEqual([]);
    });
});
