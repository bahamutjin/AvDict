import { expect, it } from 'vitest';
import { activeLabel, filterFeed, imageUrl, indexFeed, isWebUrl, latestRanks, mainPhoto, rankLabel, sumPosts } from '../web/feed-tab.js';

const actor = (ja, props) => ({ ja, ko: '', roman: '', codes: [], ranks: [], images: [], hot: false, ...props });
const index = indexFeed({
    posts: [
        { url: 'p1', title: '첫 글', site: '코네', codes: ['ABC-001'], actors: ['新人'], ltx: true, views: 10, likes: null },
        { url: 'p2', title: '둘째 글', site: '메모리레인', codes: ['ABC-001'], actors: ['없는 사람'], ltx: false, views: null, likes: null },
    ],
    actors: [actor('新人', { ko: '카와키타 사이카', roman: 'Saika', codes: ['ABC-001'], hot: true }), actor('別人', { ko: '사이카', ranks: [{}] })],
    works: [{ code: 'ABC-001', ko: '제목', ja: '題', actors: ['新人'], ltx: true, hot: false }],
});
const found = (view, options) => filterFeed(index, view, options).map(item => item.url ?? item.code ?? item.ja);

it('띄어쓰기·대소문자·한글 조합·품번의 -를 무시하고 찾는다', () => {
    expect(found('actors', { query: '카와키타사이카' })).toEqual(['新人']);
    expect(found('actors', { query: '카와키타 사이카'.normalize('NFD') })).toEqual(['新人']);
    expect(found('actors', { query: 'SAIKA' })).toEqual(['新人']);
    expect(found('works', { query: 'abc001' })).toEqual(['ABC-001']);
    expect(found('posts', { query: '카와키타' })).toEqual(['p1']);
    expect(found('actors', { query: '別人' })[0]).toBe('別人');
    expect(found('posts', { query: '없는말' })).toEqual([]);
});

it('사이트, LTX, 🔥, 순위로 거른다', () => {
    expect(found('posts', { site: '메모리레인' })).toEqual(['p2']);
    expect(found('posts', { ltx: true })).toEqual(['p1']);
    expect(found('actors', { ltx: true })).toEqual(['新人']);
    expect(found('posts', { hot: true })).toEqual(['p1']);
    expect(found('actors', { ranked: true })).toEqual(['別人']);
});

it('순위 배지는 출처마다 가장 최근 하나씩 고른다', () => {
    const ranks = [['FANZA DVD', '2026-상반기', 1], ['FANZA DVD', '2026-11', 3], ['BOOKMATE', '2026-10', 2], ['종합', '2025-연간', 9], ['작품 수', '', 4]]
        .map(([source, period, rank]) => ({ source, period, rank }));
    expect(latestRanks(ranks).map(rankLabel)).toEqual(['2026-11 FANZA DVD 3위', '2026-10 BOOKMATE 2위', '2025-연간 종합 9위', '작품 수 4위']);
    expect(latestRanks(ranks, 1)).toHaveLength(1);
});

it('이미지 주소, 대표 사진, 조회 합, 링크 검사', () => {
    expect(imageUrl('feed/a/2026%EB 1.jpg')).toBe('/feed/a/2026%25EB%201.jpg');
    expect(mainPhoto([{ kind: '글', path: 'x' }, { kind: '순위', path: 'r' }, { kind: '갤러리', path: 'g' }])).toBe('g');
    expect(mainPhoto([])).toBe('');
    expect(sumPosts(index.posts)).toEqual({ count: 2, views: 10, likes: null });
    expect(['https://a.kr', 'javascript:alert(1)', ''].map(isWebUrl)).toEqual([true, false, false]);
});

it('활동 기간 글자', () => {
    expect(activeLabel({ from: '2013', to: '2022', back: '', text: '', retired: true })).toBe('활동 2013 – 2022 · 은퇴');
    expect(activeLabel({ from: '2015', to: '2020', back: '2026-02-03', text: '', retired: false })).toBe('활동 2015 – 2020 · 복귀 2026-02-03');
    expect(activeLabel({ from: '2013', to: '', back: '', text: '', retired: false })).toBe('활동 2013 –');
    expect(activeLabel({ from: '', to: '', back: '', text: '2010년대', retired: false })).toBe('활동 2010년대');
});

it('conflicts가 없으면 빈 목록으로 둔다', () => {
    expect(index.conflicts).toEqual({ births: [], dates: [] });
    const conflicts = { births: [{ ja: 'a' }], dates: [] };
    expect(indexFeed({ posts: [], actors: [], works: [], conflicts }).conflicts).toBe(conflicts);
});
