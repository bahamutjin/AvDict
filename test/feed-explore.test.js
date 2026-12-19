import { expect, it } from 'vitest';
import { filterTiles, groupDigests, PERIODS, postMeta, searchText, tileCaption } from '../web/feed-explore.js';

const post = (url, props) => ({ url, site: '코네', date: '2026-12-17 09:00', title: '', image: `img/${url}.jpg`, views: null, likes: null, comments: null, ltx: false, actors: [], codes: [], ...props });
const posts = [
    post('a', { site: '코네', views: 10, codes: ['ABC-001'] }),
    post('b', { site: '메모리레인', date: '2026-12-05', ltx: true }),
    post('c', { site: '코네', date: '2026-11-01', image: '' }),
    post('d', { site: '에누키', date: '2026-11-20 10:00' }),
];
const urls = list => list.map(item => item.url);

it('사진 격자는 서버 순서 그대로, 사진이 없거나 깨진 글은 뺀다', () => {
    expect(PERIODS.map(([value]) => value)).toEqual(['', '7', '30']);
    expect(urls(filterTiles(posts))).toEqual(['a', 'b', 'd']);
    expect(urls(filterTiles(posts, new Set(['img/a.jpg', 'img/d.jpg'])))).toEqual(['b']);
});

it('타일 띠는 첫 배우의 한국어명, 사이트, 조회 수', () => {
    const actorBy = new Map([['新人', { ja: '新人', ko: '신인' }]]);
    expect(tileCaption(post('a', { actors: ['新人', '別人'], views: 1234, title: '글' }), actorBy)).toEqual({ name: '신인', code: '', ltx: false, meta: '코네 · 조회 1,234', label: '신인 · 글 · 코네 · 조회 1,234' });
    expect(tileCaption(post('a', { actors: ['別人'] }), actorBy).name).toBe('別人');
    expect(tileCaption(post('a', { codes: ['ABC-001'], views: 0 })).meta).toBe('코네 · 조회 0');
    expect(tileCaption(post('a', { codes: ['ABC-001'] })).name).toBe('ABC-001');
    expect(tileCaption(post('a')).name).toBe('');
});

it('타일 띠: 품번과 LTX 태그(글 LTX 또는 LTX 작품)', () => {
    const actorBy = new Map([['新人', { ja: '新人', ko: '신인' }]]);
    const workBy = new Map([['LTX-002', { ltx: true }], ['ABC-001', { ltx: false }]]);
    // 배우 이름이 나오면 품번은 따로, LTX 작품을 먼저 보인다
    expect(tileCaption(post('a', { actors: ['新人'], codes: ['ABC-001', 'LTX-002'] }), actorBy, workBy)).toMatchObject({ name: '신인', code: 'LTX-002', ltx: true, label: '신인 · LTX-002 · LTX · 코네' });
    expect(tileCaption(post('a', { actors: ['新人'], codes: ['ABC-001'] }), actorBy, workBy)).toMatchObject({ code: 'ABC-001', ltx: false });
    // 이름 자리에 품번이 나오면 code는 비운다
    expect(tileCaption(post('a', { codes: ['ABC-001'] }), actorBy, workBy)).toMatchObject({ name: 'ABC-001', code: '', ltx: false });
    // 글 자체가 LTX(품번·작품 자료 없음)
    expect(tileCaption(post('a', { ltx: true }))).toMatchObject({ code: '', ltx: true });
});

it('정리는 배우, 품번 순으로 묶는다', () => {
    const digests = [{ kind: '품번', value: 'A' }, { kind: '배우', value: 'B' }, { kind: '품번', value: 'C' }];
    expect(groupDigests(digests).map(({ kind, items }) => [kind, items.map(item => item.value)])).toEqual([['배우', ['B']], ['품번', ['A', 'C']]]);
    expect(groupDigests()).toEqual([]);
});

it('검색어와 글 머리 줄', () => {
    expect(searchText('  사이카 ')).toBe('사이카');
    expect(searchText('   ')).toBe('');
    expect(searchText(undefined)).toBe('');
    expect(postMeta(post('a', { views: 1000, likes: 0 }))).toBe('코네 · 2026-12-17 09:00 · 조회 1,000 · 추천 0');
    expect(postMeta(post('a', { site: '', date: '' }))).toBe('');
});
