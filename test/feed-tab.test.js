import { expect, it } from 'vitest';
import { pickWorks } from '../web/feed-works.js';
import { activeLabel, COLUMNS, createPager, filterFeed, imageUrl, indexFeed, isWebUrl, latestRanks, mainPhoto, rankLabel, readChoice, sumPosts, THEMES, timeAgo, galleryOf, isClip, fillsFrame, samePosts, bodyTags, roleTexts, cachedData, cleanFilter, siteChoices, categoryChoices, routeHash, routeFromHash, isFeedHash, noteLines, castKind, diffKeyed, patchList, postFor } from '../web/feed-tab.js';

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

it('글 날짜를 N분·N시간·N일 전으로', () => {
    const now = new Date(2026, 11, 17, 12, 0);
    const at = (...parts) => { const d = new Date(2026, ...parts); const pad = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    expect(timeAgo('2026-12-17 11:59:40', now)).toBe('방금');
    expect(timeAgo(at(11, 17, 11, 15), now)).toBe('45분 전');
    expect(timeAgo(at(11, 17, 9, 0), now)).toBe('3시간 전');
    expect(timeAgo(at(11, 15, 9, 0), now)).toBe('2일 전');
    expect(timeAgo('2026-10-01 09:00', now)).toBe('2026-10-01');
    expect(timeAgo('2026-12-17', now)).toBe('오늘');
    expect(timeAgo('2026-12-16', now)).toBe('어제');
    expect(timeAgo('2026-12-10', now)).toBe('7일 전');
    expect(timeAgo('2025-01-02', now)).toBe('2025-01-02');
    expect(timeAgo('', now)).toBe('');
});

it('테마와 열은 기억한 값, 없거나 모르는 값이면 기본값(테마는 첫 값, 열은 3열)', () => {
    const storage = (saved) => ({ getItem: (key) => saved[key] ?? null });
    expect(THEMES.map(([value]) => value)).toEqual(['default', 'dark', 'sexy', 'modern', 'cute']);
    expect(readChoice(storage({ feedTheme: 'cute' }), 'feedTheme', THEMES)).toBe('cute');
    expect(readChoice(storage({ feedTheme: 'neon' }), 'feedTheme', THEMES)).toBe('default');
    expect(readChoice(storage({}), 'feedColumns', COLUMNS, '3')).toBe('3');
    expect(readChoice(storage({ feedColumns: '5' }), 'feedColumns', COLUMNS, '3')).toBe('3');
    expect(COLUMNS.map(([value]) => value)).toEqual(['1', '2', '3']);
    expect(readChoice(storage({ feedColumns: '2' }), 'feedColumns', COLUMNS)).toBe('2');
    expect(readChoice(storage({ feedColumns: '3' }), 'feedColumns', COLUMNS)).toBe('3');
});

// 가짜 /api/feed-posts: before가 없으면 첫 묶음
const post = (url) => ({ url, site: '코네', actors: [], codes: [], saved: false });
function fakeApi(pages) {
    const calls = [];
    const api = async (name, body) => {
        calls.push([name, body]);
        return pages[body.before ?? 'first'];
    };
    return { api, calls };
}

it('홈 피드는 next를 before로 넘겨 끝(null)까지 읽는다', async () => {
    const { api, calls } = fakeApi({
        first: { posts: [post('p1'), post('p2')], actors: [{ ja: '新人', ko: '신인' }], works: [{ code: 'ABC-001', ltx: true }], next: 'c1' },
        c1: { posts: [post('p3')], actors: [], works: [], next: null },
    });
    const pager = createPager(api);
    pager.reset({ actor: '新人' });
    expect((await pager.more()).map(p => p.url)).toEqual(['p1', 'p2']);
    expect(pager.done()).toBe(false);
    expect((await pager.more()).map(p => p.url)).toEqual(['p3']);
    expect(pager.done()).toBe(true);
    expect(await pager.more()).toBeNull();
    expect(calls).toEqual([
        ['feed-posts', { before: null, limit: 20, filter: { actor: '新人' } }],
        ['feed-posts', { before: 'c1', limit: 20, filter: { actor: '新人' } }],
    ]);
    expect(pager.posts).toHaveLength(3);
    expect(pager.actorBy.get('新人').ko).toBe('신인');
    expect(pager.workBy.get('ABC-001').ltx).toBe(true);
});

it('읽는 중에는 다시 부르지 않고, 거르기를 바꾸면 늦게 온 옛 응답은 버린다', async () => {
    let release;
    const calls = [];
    const api = (name, body) => {
        calls.push(body.filter);
        return body.filter.code ? Promise.resolve({ posts: [post('new')], next: null }) : new Promise((resolve) => { release = () => resolve({ posts: [post('old')], next: 'x' }); });
    };
    const pager = createPager(api);
    pager.reset();
    const slow = pager.more();
    expect(await pager.more()).toBeNull();
    pager.reset({ code: 'ABC-001' });
    expect((await pager.more()).map(p => p.url)).toEqual(['new']);
    release();
    expect(await slow).toBeNull();
    expect(pager.posts.map(p => p.url)).toEqual(['new']);
    expect(pager.done()).toBe(true);
    expect(calls).toEqual([{}, { code: 'ABC-001' }]);
});

it('읽기에 실패하면 같은 자리에서 다시 읽을 수 있다', async () => {
    let fail = true;
    const pager = createPager(async () => { if (fail) throw new Error('꺼짐'); return { posts: [post('p1')], next: null }; });
    pager.reset();
    await expect(pager.more()).rejects.toThrow('꺼짐');
    fail = false;
    expect((await pager.more()).map(p => p.url)).toEqual(['p1']);
});

it('카드 갤러리 사진과 꽉 채울 비율', () => {
    const works = new Map([['A-1', { cover: 'feed/works/A-1/c.jpg' }]]);
    expect(galleryOf({ image: 'p/1.jpg', images: ['p/1.jpg', 'p/2.jpg'], codes: ['A-1'] }, works)).toEqual(['p/1.jpg', 'p/2.jpg']);
    expect(galleryOf({ image: 'p/1.jpg', codes: ['A-1'] }, works)).toEqual(['p/1.jpg', 'feed/works/A-1/c.jpg']);
    expect(galleryOf({ image: '', codes: ['B-2'] }, works)).toEqual([]);
    // 카드는 10장까지, 크게 보기는 전체(움짤 포함)
    const many = Array.from({ length: 14 }, (_, i) => `p/${i + 1}.${i === 13 ? 'mp4' : 'jpg'}`);
    expect(galleryOf({ image: 'p/1.jpg', images: many, codes: [] })).toHaveLength(10);
    expect(galleryOf({ image: 'p/1.jpg', images: many, codes: [] })[1]).toBe('p/14.mp4');
    expect(galleryOf({ image: 'p/1.jpg', images: many, codes: [] }, new Map(), Infinity)).toEqual([many[0], many[13], ...many.slice(1, 13)]);
    expect([isClip('p/14.mp4'), isClip('p/1.jpg')]).toEqual([true, false]);
    expect([fillsFrame(800, 538), fillsFrame(600, 900), fillsFrame(1200, 400), fillsFrame(1, 0)]).toEqual([true, false, false, false]);
});

it('같은 품번 글: 다른 글이 가장 많은 품번, 이 글은 빼고 센다', () => {
    const workBy = new Map([['A-1', { mentions: 1 }], ['B-2', { mentions: 4 }], ['C-3', { mentions: 2 }]]);
    expect(samePosts({ codes: ['A-1', 'B-2', 'C-3'] }, workBy)).toEqual({ code: 'B-2', count: 3 });
    expect(samePosts({ codes: ['A-1'] }, workBy)).toBe(null);
    expect(samePosts({ codes: [] }, workBy)).toBe(null);
    expect(samePosts({ codes: ['X-9'] })).toBe(null);
});

it('쓰리사이즈로 몸매 태그: 컵이 있으면 컵, 없으면 B로 가슴을 보고 허리·엉덩이를 본다', () => {
    expect(bodyTags('B83(A컵)-W50-H83')).toEqual(['슬렌더', '빈유']);
    expect(bodyTags('B82(B컵)-W57-H85')).toEqual(['슬렌더', '빈유']);   // 힙−허리 28부터
    expect(bodyTags('B82(B컵)-W57-H84')).toEqual(['빈유']);
    expect(bodyTags('B101(J컵)-W58-H89')).toEqual(['슬렌더', '폭유']);   // 허리 58까지
    expect(bodyTags('B88(F컵)-W58-H89')).toEqual(['슬렌더', '글래머']);
    expect(bodyTags('B88(F컵)-W59-H90')).toEqual(['글래머']);   // 허리 59는 슬렌더가 아니다
    expect(bodyTags('B88(F컵)-W54-H89')).toEqual(['슬렌더', '글래머', '엉덩이']);   // H−W 35
    expect(bodyTags('B90(F컵)-W57-H93')).toEqual(['슬렌더', '글래머', '엉덩이']);
    expect(bodyTags('B96-W60-H95')).toEqual(['폭유', '엉덩이']);   // 컵이 없으면 B
    expect(bodyTags('B87-W60-H88')).toEqual([]);
    expect(bodyTags('B98(H컵)-W70-H104')).toEqual(['폭유', '육덕', '엉덩이']);
    expect(bodyTags('B103-W67-H90')).toEqual(['폭유', '육덕']);
    expect(bodyTags('B95-W66-H88')).toEqual(['폭유', '육덕']);
    expect(bodyTags('B94-W66-H88')).toEqual(['글래머']);   // 가슴 95 미만
    expect(bodyTags('B110-W72-H90')).toEqual(['폭유']);   // 허리 70 초과   // 평균에 가까우면 붙이지 않는다
    expect(bodyTags('')).toEqual([]);
    expect(bodyTags('모름')).toEqual([]);
});

it('보기 전용 PC는 제목·표시가 다르고 수집 현황 안내를 넣지 않는다', () => {
    const viewer = roleTexts(true);
    expect(viewer).toMatchObject({ role: 'viewer', label: '보기 전용', title: 'AvDict 폴더 조회 · 보기 전용' });
    expect(viewer.hint + viewer.empty).not.toContain('수집 현황');
    const collector = roleTexts(false);
    expect(collector).toMatchObject({ role: 'collector', label: '수집용', title: 'AvDict 폴더 조회 · 수집용' });
    expect(collector.hint).toContain('새 글 가져오기는 수집 현황에 있습니다.');
    expect(collector.empty).toBe('보여 줄 글이 없습니다. 수집 현황에서 새 글을 가져오세요.');
});

it('화면 주소: 메뉴·배우 프로필·가슴 상세·거른 글 목록을 # 부분에 적고 되읽는다', () => {
    const ja = '相沢みなみ';
    // 예전부터 쓰던 #actor= 바로 가기는 그대로 배우 프로필
    expect(routeHash({ pane: 'actors', actor: ja })).toBe(`#actor=${encodeURIComponent(ja)}`);
    expect(routeFromHash(`#actor=${encodeURIComponent(ja)}`)).toEqual({ pane: 'actors', actor: ja });
    expect(routeFromHash(routeHash({ pane: 'oppai', oppai: ja }))).toEqual({ pane: 'oppai', oppai: ja });
    expect(routeHash({ pane: 'works', work: 'ABC-001' })).toBe('#work=ABC-001');
    expect(routeFromHash('#work=ABC-001')).toEqual({ pane: 'works', work: 'ABC-001' });
    expect(isFeedHash('#work=ABC-001')).toBe(true);
    for (const pane of ['home', 'actors', 'works', 'oppai', 'saved', 'admin']) expect(routeFromHash(routeHash({ pane }))).toEqual({ pane });
    const filter = { site: 'kone.gg', category: '후기 & 정보', days: '7', ltx: true, actor: ja, code: 'ABC-001' };
    expect(routeFromHash(routeHash({ pane: 'posts', filter }))).toEqual({ pane: 'posts', filter });
    for (const hash of ['', '#other', '#feed=nowhere']) expect(routeFromHash(hash)).toEqual({ pane: 'home' });
    expect(routeHash()).toBe('#feed=home');
    expect(routeHash(routeFromHash('#feed=explore'))).toBe('#feed=posts&view=grid');
    const grid = { pane: 'posts', grid: true, filter: { ...filter, fresh: true } };
    expect(routeFromHash(routeHash(grid))).toEqual(grid);
    const search = { pane: 'search', q: '옛 이름 + 日本 & ABC-001' };
    expect(routeFromHash(routeHash(search))).toEqual(search);
    // 글 화면이 아니면 거르기를 주소에 적지 않는다.
    expect(routeHash({ pane: 'saved', filter })).toBe('#feed=saved');
    expect(['#actor=a', '#oppai=a', '#feed=posts'].every(isFeedHash)).toBe(true);
    expect(['', '#actor=', '#other', '#x=1'].some(isFeedHash)).toBe(false);
});

it('글 거르기: 빈 값은 빼고, 사이트·분류 목록은 서버가 센 글 수로 만든다', () => {
    expect(cleanFilter({ site: 'a.kr', category: '', days: 7, ltx: false, actor: null, extra: 1 })).toEqual({ site: 'a.kr', days: '7' });
    expect(cleanFilter({ ltx: true })).toEqual({ ltx: true });
    expect(cleanFilter()).toEqual({});
    const facets = [
        { domain: 'a.kr', site: '가 사이트', category: '후기', count: 5 }, { domain: 'a.kr', site: '가 사이트', category: '', count: 2 },
        { domain: 'b.kr', site: '나 사이트', category: '후기', count: 9 }, { domain: 'b.kr', site: '나 사이트', category: '소식', count: 1 },
    ];
    expect(siteChoices(facets)).toEqual([['b.kr', '나 사이트', 10], ['a.kr', '가 사이트', 7]]);
    expect(categoryChoices(facets)).toEqual([['후기', 14], ['소식', 1]]);
    expect(categoryChoices(facets, 'a.kr')).toEqual([['후기', 5]]);
    expect(siteChoices([])).toEqual([]);
});

it('글의 소개 문장: 요약과 같은 문장은 빼고, 보는 배우·품번의 문장을 앞에', () => {
    const post = { summary: '요약', notes: [{ kind: '배우', value: '가', text: '가 소개' }, { kind: '품번', value: 'ABC-001', text: '작품 소개' }, { kind: '배우', value: '나', text: '요약' }] };
    expect(noteLines(post).map(note => note.text)).toEqual(['가 소개', '작품 소개']);
    expect(noteLines(post, { kind: '품번', value: 'ABC-001' }).map(note => note.text)).toEqual(['작품 소개', '가 소개']);
    expect(noteLines({ summary: '' })).toEqual([]);
});

it('화면 보관본은 코드 버전이 같을 때만 쓴다', () => {
    const record = { version: 'abc', data: { posts: [] } };
    expect(cachedData(record, 'abc')).toEqual({ posts: [] });
    expect(cachedData(record, 'def')).toBeNull();
    expect(cachedData(record, '')).toBeNull();
    expect(cachedData(undefined, 'abc')).toBeNull();
});

it('키별로 그대로·바뀜·새로·사라짐을 가른다', () => {
    const before = [{ key: 'a', sig: '1' }, { key: 'b', sig: '1' }, { key: 'c', sig: '1' }];
    const after = [{ key: 'n', sig: '1' }, { key: 'a', sig: '1' }, { key: 'c', sig: '2' }];
    expect(diffKeyed(before, after)).toEqual({
        list: [{ key: 'n', state: 'added' }, { key: 'a', state: 'same' }, { key: 'c', state: 'changed' }],
        removed: ['b'],
    });
});

// patchList가 쓰는 만큼만 흉내 낸 DOM
function fakeList(names) {
    const box = { kids: [] };
    const node = (name) => {
        const self = { name, moves: 0 };
        self.remove = () => { box.kids.splice(box.kids.indexOf(self), 1); };
        self.replaceWith = (other) => { box.kids[box.kids.indexOf(self)] = other; };
        Object.defineProperty(self, 'nextSibling', { get: () => box.kids[box.kids.indexOf(self) + 1] ?? null });
        return self;
    };
    Object.defineProperty(box, 'firstChild', { get: () => box.kids[0] ?? null });
    box.insertBefore = (child, ref) => {
        if (box.kids.includes(child)) { box.kids.splice(box.kids.indexOf(child), 1); child.moves++; }
        box.kids.splice(ref ? box.kids.indexOf(ref) : box.kids.length, 0, child);
    };
    box.node = node;
    box.kids = names.map(node);
    return box;
}

it('바뀐 카드만 다시 그리고, 그대로인 카드는 옮기지 않으며, 뒤에 이어 읽은 카드는 그대로 둔다', () => {
    const box = fakeList(['a', 'b', 'c', 'tail']);
    const shown = box.kids.slice(0, 3).map(node => ({ key: node.name, sig: '1', item: node.name, node }));
    const [a, , c, tail] = box.kids;
    const drawn = [];
    const render = (item) => { drawn.push(item); return box.node(`${item}*`); };
    const result = patchList(box, shown, [{ key: 'n', sig: '1', item: 'n' }, { key: 'a', sig: '1', item: 'a' }, { key: 'c', sig: '2', item: 'c' }], render);
    expect(drawn).toEqual(['n', 'c']);
    expect(box.kids.map(node => node.name)).toEqual(['n*', 'a', 'c*', 'tail']);
    expect(a.moves).toBe(0);
    expect(tail.moves).toBe(0);
    expect(box.kids).not.toContain(c);
    expect(result.map(({ key }) => key)).toEqual(['n', 'a', 'c']);
    expect(result[1].node).toBe(a);
});

it('keep이면 사라진 카드를 지우지 않고 새 목록 뒤에 남긴다', () => {
    const box = fakeList(['a', 'b', 'tail']);
    const shown = box.kids.slice(0, 2).map(node => ({ key: node.name, sig: '1', item: node.name, node }));
    const result = patchList(box, shown, [{ key: 'n', sig: '1', item: 'n' }, { key: 'b', sig: '1', item: 'b' }], item => box.node(item), { keep: true });
    expect(box.kids.map(node => node.name)).toEqual(['n', 'b', 'a', 'tail']);
    expect(result.map(({ key }) => key)).toEqual(['n', 'b', 'a']);
});

it('홈 첫 묶음: 보관본으로 채우고 이어 읽기는 보관본의 next부터, 새로 받은 첫 묶음은 onFirst로 알린다', async () => {
    const calls = [];
    const firsts = [];
    const api = (name, body) => { calls.push(body.before); return Promise.resolve({ posts: [{ url: body.before ?? 'top' }], actors: [{ ja: '新人', ko: '신인' }], next: 'n2' }); };
    const pager = createPager(api, 20, (data, filter) => firsts.push([data.posts[0].url, filter]));
    pager.reset({});
    pager.seed({ posts: [{ url: 'saved' }], actors: [], works: [], next: 'c1' });
    expect(pager.posts.map(p => p.url)).toEqual(['saved']);
    await pager.more();
    expect(calls).toEqual(['c1']);
    expect(firsts).toEqual([]);
    expect((await pager.fresh()).posts[0].url).toBe('top');
    expect(firsts).toEqual([['top', {}]]);
    expect(pager.actorBy.get('新人').ko).toBe('신인');
    const round = pager.round;
    const late = pager.fresh();
    pager.reset({ code: 'X' });
    expect(pager.round).toBe(round + 1);
    expect(await late).toBeNull();
});

it('여러 배우 표시: 작품과 품번이 하나인 글은 단체작, 품번이 없거나 여럿인 글과 바쿠사이 글은 표시 없음', () => {
    const post = (actors, codes, url = 'https://kone.gg/1') => castKind({ url, actors, codes });
    expect(post(['가'], ['A-1'])).toBe('');
    expect(post(['가', '가'], ['A-1'])).toBe('');
    expect(post(['가', '나'], ['A-1'])).toBe('단체작');
    expect(post(['가', '나'], [])).toBe('');
    expect(post(['가', '나'], ['A-1', 'A-2'])).toBe('');
    expect(post(['가', '나'], ['A-1'], 'https://bakusai.com/thr_res/tid=1/')).toBe('');
    expect(castKind({ code: 'A-1', actors: ['가', '나'] })).toBe('단체작');
    expect(castKind({ code: 'A-1', actors: ['가'] })).toBe('');
});

it('배우 하나의 글만 볼 때는 그 배우의 평가를 보인다', () => {
    const post = { url: 'p', summary: '전체', reviews: { 가: '가의 평가' } };
    expect(postFor(post, '가').summary).toBe('가의 평가');
    expect(postFor(post, '나')).toBe(post);
    expect(postFor({ summary: '전체' }, '가').summary).toBe('전체');
});

it('작품 검색과 거르기를 함께 쓰고, 정렬해도 원래의 최근 언급 순을 보존한다', () => {
    const works = [
        { code: 'ABC-001', ko: '첫 작품', ja: '一', mentions: 4, date: '2026-01', ltx: true, hasSummary: true, score: { rating: 4, reviews: 2 } },
        { code: 'ABC-002', ko: '', ja: '二', mentions: 9, date: '', cover: 'b', score: null },
        { code: 'ABC-003', ko: '세 번째', ja: '', mentions: 3, date: '2026-03', ltx: true, hasSummary: true, cover: 'c', score: { rating: 5, reviews: 1 } },
    ];
    const codes = options => pickWorks(works, options).map(w => w.code);
    expect(codes({ query: 'abc001' })).toEqual(['ABC-001']);
    expect(codes({ query: '첫작품'.normalize('NFD') })).toEqual(['ABC-001']);
    expect(codes({ query: '二' })).toEqual(['ABC-002']);
    expect(codes({ query: 'abc', ltx: true, summary: true, cover: true })).toEqual(['ABC-003']);
    expect(codes({ sort: 'date' })).toEqual(['ABC-003', 'ABC-001', 'ABC-002']);
    expect(codes({ sort: 'mentions' })).toEqual(['ABC-002', 'ABC-001', 'ABC-003']);
    expect(codes({ sort: 'rating' })).toEqual(['ABC-003', 'ABC-001', 'ABC-002']);
    expect(codes()).toEqual(['ABC-001', 'ABC-002', 'ABC-003']);
});
