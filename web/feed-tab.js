// '피드' 탭(화면 이름 "JAV 포털"): 왼쪽 메뉴, 가운데 글 목록(무한 스크롤)과 거르기, 오른쪽 요즘 뜨는 배우·작품. 글과 이름은 외부 사이트 자료라서 textContent로만 넣는다.
// 화면 이동(메뉴, 배우 프로필, 작품 상세, 가슴 상세, 거른 글 목록)은 주소의 # 부분에 적어 브라우저 뒤로 가기로 되돌아간다(routeHash).

import { drawHome, drawStatus, recentPosts } from './feed-home.js';
import { appendTiles, PERIODS, searchText, showResults } from './feed-explore.js';
import { bodyTags } from './body-tags.js';
import { button, enlarge, imageUrl, isClip, isWebUrl, link as plainLink, make } from './feed-ui.js';

export { bodyTags, imageUrl, isClip, isWebUrl };
import { actorFromHash, actorHash, mountPeople, mountSaved, openActor, showBodyTag } from './feed-people.js';
import { periodEnd, showRanks } from './feed-ranks.js';
import { showSns } from './feed-sns.js';
import { mountWorks, openWork } from './feed-works.js';
import { mountOppai, openOppai, progressLabel } from './feed-oppai.js';

// 띄어쓰기, 대소문자, 품번의 -는 무시하고 찾는다.
export const searchKey = (text) => text.normalize('NFC').toLowerCase().replace(/[\s-]+/g, '');
const keyOf = (item) => item.url ?? item.code ?? item.ja;

export const sortRanks = (ranks) => [...ranks].sort((a, b) => periodEnd(b.period).localeCompare(periodEnd(a.period)) || a.rank - b.rank);
// 출처마다 가장 최근 순위 하나씩, 최근 기간부터
export function latestRanks(ranks, max = 4) {
    const sources = new Set();
    return sortRanks(ranks).filter(({ source }) => !sources.has(source) && sources.add(source)).slice(0, max);
}
export const rankLabel = ({ period, source, rank }) => [period, source, `${rank}위`].filter(Boolean).join(' ');

// 조회나 추천을 알 수 없는 글만 있으면 null
export function sumPosts(posts) {
    const total = (key) => posts.reduce((sum, post) => (post[key] === null ? sum : (sum ?? 0) + post[key]), null);
    return { count: posts.length, views: total('views'), likes: total('likes') };
}

// 예: 활동 2013 – 2022 · 은퇴 · 복귀 2026-02-03. 기간을 모르면 글에 적힌 원문
export function activeLabel({ from, to, back, text, retired }) {
    const range = from || to ? [from, to].join(' – ').trim() : text;
    return [range && `활동 ${range}`, retired && '은퇴', back && `복귀 ${back}`].filter(Boolean).join(' · ');
}

// 목록에서 두 번 이상 본 글만. 예: 확인 3회 · 최근 12-17 09:30
export const seenLabel = (seen) => (seen?.count >= 2 ? `확인 ${seen.count}회 · 최근 ${seen.last.slice(5, 16)}` : '');

// 첨부 만료일. today는 'YYYY-MM-DD'. 지났으면 past, 오늘부터 3일 안이면 soon
// 카드 갤러리 사진: 글 사진, 없으면 다룬 작품의 표지까지(겹치는 것 빼고 최대 max장, 카드는 10장).
// 움짤은 대표 사진 바로 뒤에 둔다(사진이 많아도 카드에 보이게). 크게 보기는 max 없이 전체를 넘겨 본다.
export function galleryOf(post, workBy = new Map(), max = 10) {
    const covers = post.codes.map(code => workBy.get(code)?.cover).filter(Boolean);
    const own = post.images?.length ? post.images : post.image ? [post.image] : [];
    const ordered = [...own.slice(0, 1), ...own.slice(1).filter(isClip), ...own.slice(1).filter(path => !isClip(path))];
    return [...new Set([...ordered, ...(own.length > 1 ? [] : covers)])].slice(0, max);
}
// 틀(3:2)과 비율이 가까우면 꽉 채우고, 세로로 길거나 아주 넓으면 잘리지 않게 전체를 보인다.
// 글의 품번 중 다른 글이 가장 많은 품번과 그 글 수(이 글 빼고). 없으면 null. mentions는 전체 글 기준이다.
export function samePosts(post, workBy = new Map()) {
    const [code, total] = post.codes.map(code => [code, workBy.get(code)?.mentions ?? 0]).sort((a, b) => b[1] - a[1])[0] ?? [];
    return total > 1 ? { code, count: total - 1 } : null;
}

// 배우가 여러 명인 글·작품의 표시(화면과 시트가 함께 쓴다. DB에는 저장하지 않음). 배우는 대표 이름으로 묶은 목록이어야 한다.
// 배우가 2명 이상인 작품(code)과 품번이 하나인 글만 '단체작'. 품번이 없거나 여럿인 글(순위·목록·소식)과 바쿠사이 글은 ''
export function castKind({ code, url = '', actors = [], codes = [] }) {
    if (new Set(actors).size < 2) return '';
    return code || (codes.length === 1 && !url.startsWith('https://bakusai.com/')) ? '단체작' : '';
}
// 배우 하나의 글만 볼 때 카드에 보일 글. 바쿠사이 글은 전체 요약 대신 그 배우의 평가를 보인다(reviews: web/feed-view.js).
export const postFor = (post, ja) => (post.reviews?.[ja] ? { ...post, summary: post.reviews[ja] } : post);

// 글이 배우·품번을 소개한 문장(post.notes: 게시글_태그 내용, web/feed-view.js). 요약과 똑같은 문장은 뺀다.
// focus({ kind: '배우'|'품번', value })를 주면 그 배우·품번의 문장을 맨 앞에 둔다.
export function noteLines(post, focus = null) {
    const notes = (post.notes ?? []).filter(note => note.text && note.text !== post.summary);
    const first = (note) => Boolean(focus) && note.kind === focus.kind && note.value === focus.value;
    return [...notes.filter(first), ...notes.filter(note => !first(note))];
}

// ---- 글 거르기와 화면 주소 ----

// 글 거르기에서 빈 값을 뺀 것: { site(도메인), category(분류), days(최근 N일), ltx, actor(대표 ja), code(품번) }
const FILTER_KEYS = ['site', 'category', 'days', 'actor', 'code'];
export function cleanFilter(filter = {}) {
    const clean = Object.fromEntries(FILTER_KEYS.map(key => [key, String(filter?.[key] ?? '').trim()]).filter(([, value]) => value));
    if (filter?.ltx) clean.ltx = true;
    if (filter?.fresh) clean.fresh = true;
    return clean;
}
// 거르기의 사이트 목록 [[도메인, 이름, 글 수]]: 글 많은 순. facets: /api/feed-facets의 [{ domain, site, category, count }]
export function siteChoices(facets) {
    const by = new Map();
    for (const { domain, site, count } of facets) by.set(domain, [domain, site, (by.get(domain)?.[2] ?? 0) + count]);
    return [...by.values()].sort((a, b) => b[2] - a[2] || a[1].localeCompare(b[1], 'ko'));
}
// 거르기의 분류 목록 [[분류, 글 수]]: 글 많은 순. site(도메인)를 주면 그 사이트의 분류만. 분류가 빈 글은 세지 않는다.
export function categoryChoices(facets, site = '') {
    const by = new Map();
    for (const { domain, category, count } of facets) if (category && (!site || domain === site)) by.set(category, (by.get(category) ?? 0) + count);
    return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
}

// 메뉴 [칸 id, 이름, 주소에 쓰는 이름]. 검색 결과는 메뉴 없이 주소로만 연다.
export const PANES = [['feedHome', '홈', 'home'], ['feedPosts', '글', 'posts'], ['feedActors', '배우', 'actors'], ['feedWorks', '작품', 'works'],
    ['feedRanks', '순위', 'ranks'], ['feedSns', 'SNS', 'sns'], ['feedOppai', '가슴', 'oppai'], ['feedSaved', '보관', 'saved'], ['feedAdmin', '수집 현황', 'admin']];
const VIEW_KEYS = { ranks: ['kind', 'source', 'period'], sns: ['view', 'actor', 'name', 'author', 'translated', 'text'] };
export function routeHash({ pane = 'home', actor = '', work = '', oppai = '', filter = {}, grid = false, q = '' } = {}) {
    if (pane === 'actors' && actor) return actorHash(actor);
    if (pane === 'works' && work) return `#work=${encodeURIComponent(work)}`;
    if (pane === 'oppai' && oppai) return `#oppai=${encodeURIComponent(oppai)}`;
    const query = new URLSearchParams({ feed: pane });
    if (pane === 'search') query.set('q', searchText(q));
    if (pane === 'posts' && grid) query.set('view', 'grid');
    if (pane === 'posts') for (const [key, value] of Object.entries(cleanFilter(filter))) query.set(key, value === true ? '1' : value);
    if (Object.hasOwn(VIEW_KEYS, pane)) for (const key of VIEW_KEYS[pane]) if (filter[key]) query.set(key, filter[key]);
    return `#${query}`;
}
// 모르는 주소는 홈
export function routeFromHash(hash = '') {
    const actor = actorFromHash(hash);
    if (actor) return { pane: 'actors', actor };
    const query = new URLSearchParams(String(hash).replace(/^#/, ''));
    const work = (query.get('work') ?? '').trim();
    if (work) return { pane: 'works', work };
    const oppai = (query.get('oppai') ?? '').trim();
    if (oppai) return { pane: 'oppai', oppai };
    const name = query.get('feed');
    if (Object.hasOwn(VIEW_KEYS, name)) {
        const filter = Object.fromEntries(VIEW_KEYS[name].filter(key => query.get(key)).map(key => [key, query.get(key)]));
        return Object.keys(filter).length ? { pane: name, filter } : { pane: name };
    }
    if (name === 'search') return { pane: name, q: searchText(query.get('q')) };
    if (name === 'explore' || name === 'posts') {
        const filter = Object.fromEntries(FILTER_KEYS.map(key => [key, query.get(key)]));
        const grid = name === 'explore' || query.get('view') === 'grid';
        return { pane: 'posts', ...(grid && { grid }), filter: cleanFilter({ ...filter, ltx: query.get('ltx') === '1', fresh: query.get('fresh') === '1' }) };
    }
    return { pane: PANES.some(([, , pane]) => pane === name) ? name : 'home' };
}
// 포털 화면을 가리키는 주소인지(다른 탭에 있어도 이 주소면 포털을 연다)
export const isFeedHash = (hash = '') => /^#(actor|work|oppai|feed)=./.test(String(hash));

export const fillsFrame = (width, height) => height > 0 && width / height >= 1.25 && width / height <= 1.8;

export function expiryOf(expires, today) {
    if (!expires) return null;
    if (expires < today) return { label: '만료됨', state: 'past' };
    const days = (Date.parse(expires) - Date.parse(today)) / 86400000;
    return { label: `${expires.slice(5, 10)} 만료`, state: days <= 3 ? 'soon' : '' };
}
const localDay = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// 카드가 서로를 찾는 표와 검색할 글자를 미리 만든다.
export function indexFeed({ posts, actors, works, sources = [], pending = [], conflicts = { births: [], dates: [] } }) {
    const index = {
        posts, actors, works, sources, pending, conflicts,
        actorBy: new Map(actors.map(actor => [actor.ja, actor])),
        workBy: new Map(works.map(work => [work.code, work])),
        postBy: new Map(posts.map(post => [post.url, post])),
        postsOf: new Map(works.map(({ code }) => [code, []])),
        text: new Map(),
    };
    for (const post of posts) for (const code of post.codes) index.postsOf.get(code)?.push(post);
    const names = (list) => list.flatMap((ja) => { const actor = index.actorBy.get(ja); return actor ? [ja, actor.ko, actor.roman, ...(actor.names ?? []).flatMap(name => [name.ja, name.ko])] : [ja]; });
    const titles = (list) => list.flatMap((code) => { const work = index.workBy.get(code); return work ? [code, work.ko, work.ja] : [code]; });
    const save = (item, words) => index.text.set(item, words.map(searchKey).join('\n'));
    for (const actor of actors) save(actor, [...names([actor.ja]), ...titles(actor.codes)]);
    for (const work of works) save(work, [...titles([work.code]), ...names(work.actors)]);
    for (const post of posts) save(post, [post.title, ...post.codes, ...names(post.actors)]);
    return index;
}

// view: actors | works | posts. 이름이나 품번이 검색어와 똑같은 것을 맨 앞에 둔다.
export function filterFeed(index, view, { query = '', site = '', ltx = false, hot = false, ranked = false } = {}) {
    const words = query.split(/\s+/).map(searchKey).filter(Boolean);
    const exact = searchKey(query);
    const isLtx = (item) => (view === 'actors' ? item.codes.some(code => index.workBy.get(code)?.ltx) : item.ltx);
    // 글은 🔥 배우나 품번이 나오면 🔥로 본다.
    const isHot = (item) => (view === 'posts' ? item.actors.some(ja => index.actorBy.get(ja)?.hot) || item.codes.some(code => index.workBy.get(code)?.hot) : item.hot);
    const found = index[view].filter(item => (!ltx || isLtx(item)) && (!hot || isHot(item))
        && (view !== 'posts' || !site || item.site === site) && (view !== 'actors' || !ranked || item.ranks.length > 0)
        && words.every(word => index.text.get(item).includes(word)));
    const isExact = (item) => Boolean(exact) && searchKey(keyOf(item)) === exact;
    return [...found.filter(isExact), ...found.filter(item => !isExact(item))];
}

// 프로필 사진이 없으면 갤러리, 순위 사진
export const mainPhoto = (images) => ['프로필', '갤러리', '순위'].map(kind => images.find(image => image.kind === kind)).find(Boolean)?.path ?? '';

// 글 날짜를 "N시간 전"처럼. 시간이 없는 날짜는 날 단위로 센다. 30일이 넘으면 날짜 그대로
export function timeAgo(date, now = new Date()) {
    if (!date) return '';
    const day = date.slice(0, 10);
    if (date.length <= 10) {
        const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        const days = Math.round((Date.parse(today) - Date.parse(day)) / 86400000);
        return days <= 0 ? '오늘' : days === 1 ? '어제' : days < 30 ? `${days}일 전` : day;
    }
    const minutes = Math.floor((now - Date.parse(date.replace(' ', 'T'))) / 60000);
    if (Number.isNaN(minutes)) return day;
    return minutes < 1 ? '방금' : minutes < 60 ? `${minutes}분 전` : minutes < 1440 ? `${Math.floor(minutes / 60)}시간 전`
        : minutes < 43200 ? `${Math.floor(minutes / 1440)}일 전` : day;
}

// 테마와 목록 열(홈·저장 글 카드는 N열, 배우·가슴 격자는 카드 크기가 단계로 바뀐다). 값은 브라우저(localStorage)에 기억한다. 색은 index.html의 [data-feed-theme]에 있다.
export const THEMES = [['default', '기본'], ['dark', '다크'], ['sexy', '섹시'], ['modern', '모던'], ['cute', '큐트']];
export const COLUMNS = [['1', '1열'], ['2', '2열'], ['3', '3열']];
export const THEME_KEY = 'feedTheme';
export const COLUMNS_KEY = 'feedColumns';
// 기억한 값이 목록에 없으면 fallback(없으면 첫 값). 열 보기는 3열이 기본
export function readChoice(storage, key, choices, fallback = choices[0][0]) {
    const saved = storage.getItem(key);
    return choices.some(([value]) => value === saved) ? saved : fallback;
}

// 보기 전용 PC(.env AVDICT_ROLE=viewer)와 수집용 PC의 표시 문구. 보기 전용에는 수집 현황 안내를 넣지 않는다.
export function roleTexts(viewer) {
    return {
        role: viewer ? 'viewer' : 'collector',
        label: viewer ? '보기 전용' : '수집용',
        title: `AvDict 폴더 조회 · ${viewer ? '보기 전용' : '수집용'}`,
        hint: `전체 검색에서 글·배우·작품을 찾을 수 있습니다. #배우명은 그 배우의 글 목록을, #품번은 작품 상세를 엽니다.${viewer ? '' : ' 새 글 가져오기는 수집 현황에 있습니다.'}`,
        empty: `보여 줄 글이 없습니다.${viewer ? '' : ' 수집 현황에서 새 글을 가져오세요.'}`,
    };
}

// 글 목록 묶음을 차례로 읽는다(/api/feed-posts). 거르기를 바꾸면 처음부터 다시 읽고, 늦게 온 옛 응답은 버린다.
// onFirst(응답, 거르기): 첫 묶음을 받을 때마다 부른다(화면 보관용).
export function createPager(api, limit = 20, onFirst = () => {}) {
    let round = 0;
    const learn = ({ actors = [], works = [] }) => {
        for (const actor of actors) pager.actorBy.set(actor.ja, actor);
        for (const work of works) pager.workBy.set(work.code, work);
    };
    const pager = {
        posts: [], actorBy: new Map(), workBy: new Map(), filter: {}, next: undefined, loading: false,
        done: () => pager.next === null,
        get round() { return round; },
        reset(filter = {}) {
            round++;
            Object.assign(pager, { posts: [], filter, next: undefined, loading: false });
            return round;
        },
        // 보관본(지난번 첫 묶음)으로 채운다. 이어 읽기는 보관본의 next부터
        seed(data) {
            learn(data);
            Object.assign(pager, { posts: [...data.posts], next: data.next ?? null });
        },
        // 첫 묶음을 새로 받는다(보관본을 보인 뒤 비교용). 거르기가 바뀌었으면 null
        async fresh() {
            const mine = round;
            const data = await api('feed-posts', { before: null, limit, filter: pager.filter });
            if (mine !== round) return null;
            learn(data);
            onFirst(data, pager.filter);
            return data;
        },
        // 새로 받은 글. 더 읽을 것이 없거나 읽는 중이거나 거르기가 바뀌었으면 null
        async more() {
            if (pager.loading || pager.done()) return null;
            const mine = round;
            const before = pager.next ?? null;
            pager.loading = true;
            try {
                const data = await api('feed-posts', { before, limit, filter: pager.filter });
                if (mine !== round) return null;
                learn(data);
                if (before === null) onFirst(data, pager.filter);
                pager.posts.push(...data.posts);
                pager.next = data.next ?? null;
                return data.posts;
            } finally {
                if (mine === round) pager.loading = false;
            }
        },
    };
    return pager;
}

// ---- 화면 보관(처음 보이는 화면을 지난번 응답으로 바로 그리고, 뒤에서 새로 받아 바뀐 카드만 고친다) ----

// 보관한 기록이 지금 코드 버전의 것일 때만 자료를 돌려준다. 버전이 다르면 버린다(null).
export const cachedData = (record, version) => (record && version && record.version === version ? record.data : null);

// 응답을 브라우저(IndexedDB)에 키별로 보관한다. 화면용 사본일 뿐이라 서버 자료가 정본이다.
// version: 코드 버전(Promise<string>). 비었거나 IndexedDB를 못 쓰면 보관하지 않는다.
export function createScreenCache(version, idb = globalThis.indexedDB) {
    const db = new Promise((resolve) => {
        if (!idb) return resolve(null);
        const req = idb.open('avdict-screens', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('screens');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
    }).catch(() => null);
    async function run(mode, work) {
        const base = await db;
        if (!base) return undefined;
        return new Promise((resolve) => {
            try {
                const req = work(base.transaction('screens', mode).objectStore('screens'));
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(undefined);
            } catch {
                resolve(undefined);
            }
        });
    }
    return {
        async read(key) {
            const [record, now] = await Promise.all([run('readonly', store => store.get(key)), version]);
            return cachedData(record, now);
        },
        async write(key, data) {
            const now = await version;
            if (now) await run('readwrite', store => store.put({ version: now, at: Date.now(), data }, key));
        },
    };
}

// 키별 비교. before·after: [{ key, sig }]. list는 after 순서로 same(그대로)·changed(바뀜)·added(새로), removed는 사라진 키
export function diffKeyed(before, after) {
    const old = new Map(before.map(({ key, sig }) => [key, sig]));
    const keys = new Set(after.map(({ key }) => key));
    return {
        list: after.map(({ key, sig }) => ({ key, state: !old.has(key) ? 'added' : old.get(key) === sig ? 'same' : 'changed' })),
        removed: before.filter(({ key }) => !keys.has(key)).map(({ key }) => key),
    };
}

// 목록 맨 앞의 카드들(shown: [{ key, sig, item, node }], 화면 순서)을 새 목록(after: [{ key, sig, item }])에 맞춘다.
// 그대로인 카드는 노드를 건드리지 않아 펼친 상태가 남고, 바뀐 카드만 render로 다시 그린다.
// keep: 사라진 카드를 지우지 않고 뒤에 남긴다(다음 묶음을 이미 읽어 밀려난 것일 수 있을 때). 돌려주는 값이 새 shown이다.
export function patchList(container, shown, after, render, { keep = false } = {}) {
    const { list, removed } = diffKeyed(shown, after);
    const old = new Map(shown.map(entry => [entry.key, entry]));
    const kept = keep ? removed.map(key => old.get(key)) : [];
    if (!keep) for (const key of removed) old.get(key).node.remove();
    const next = list.map(({ key, state }, i) => {
        const { sig, item } = after[i];
        if (state === 'same') return { ...old.get(key), item };
        const node = render(item);
        if (state === 'changed') old.get(key).node.replaceWith(node);
        return { key, sig, item, node };
    });
    const ordered = [...next, ...kept];
    // 이미 제자리인 노드는 옮기지 않는다(옮기면 재생 중인 움짤이 멈춘다).
    let ref = container.firstChild;
    for (const { node } of ordered) {
        if (node === ref) ref = node.nextSibling;
        else container.insertBefore(node, ref);
    }
    return ordered;
}

const TAGS = 12;
const MARKS = 5;   // 정리 한 줄에 보이는 평가 태그 수   // 글 하나에 배우가 수십 명인 순위 글이 있어 처음에는 이만큼만 보인다.
const $ = (id) => document.getElementById(id);
// 글 원문·출처 링크는 전처럼 rel=noopener로 연다.
const link = (textContent, url, props) => plainLink(textContent, url, { rel: 'noopener', ...props });
const count = (number) => number.toLocaleString('ko');
const stats = ({ views, likes, comments = null }) => [[views, '조회'], [likes, '추천'], [comments, '댓글']].filter(([value]) => value !== null).map(([value, label]) => `${label} ${count(value)}`).join(' · ');
const photo = (path, alt, onerror) => (isClip(path)
    ? make('video', { muted: true, defaultMuted: true, autoplay: true, loop: true, playsInline: true, preload: 'metadata', ariaLabel: alt, onerror, src: imageUrl(path) })
    : make('img', { loading: 'lazy', alt, onerror, src: imageUrl(path) }));

// viewer: 보기 전용 PC인지(Promise<boolean>). index.html이 페이지를 열 때 한 번 받아 넘긴다.
// version: 코드 버전(Promise<string>). 화면 보관본은 이 값이 같을 때만 쓴다.
export function createFeedTab({ api, say, job, viewer = Promise.resolve(false), version = Promise.resolve('') }) {
    const cache = createScreenCache(version);
    const plain = (filter = {}) => !Object.keys(cleanFilter(filter)).length;
    // 거르지 않은 글 목록의 첫 묶음만 보관한다.
    const pager = createPager(api, 20, (data, filter) => { if (!filter.grid && plain(filter)) cache.write('posts', data); });
    let region = [];   // 글 목록 첫 묶음 카드 [{ key, sig, item, node }]. 새 응답과 비교할 때 쓴다.
    let admin = null;   // /api/feed-admin 응답
    let started = false;
    let facets = [];   // 글 거르기의 사이트·분류별 글 수(/api/feed-facets)

    // 4줄을 넘는 요약에만 펼치기를 보인다. 화면 폭이 바뀌어도 맞춘다.
    const summaries = new ResizeObserver((entries) => {
        for (const { target } of entries) if (target.classList.contains('clamp')) target.nextElementSibling.hidden = target.scrollHeight <= target.clientHeight + 1;
    });
    // 목록 끝이 보이면 다음 묶음. 다시 지켜보게 하면 끝이 아직 보일 때 한 번 더 부른다.
    const ending = new IntersectionObserver((entries) => { if (entries.some(entry => entry.isIntersecting)) more(); }, { rootMargin: '600px' });

    // 검색·배우·보관 화면(feed-explore.js, feed-people.js). 받은 배우·작품은 홈 카드의 이름 표시에도 쓴다.
    async function known(name, body) {
        const result = await api(name, body);
        for (const actor of [...(result.actors ?? []), result.actor].filter(Boolean)) pager.actorBy.set(actor.ja, { ...pager.actorBy.get(actor.ja), ...actor });
        for (const work of result.works ?? []) if (!pager.workBy.has(work.code)) pager.workBy.set(work.code, work);
        return result;
    }
    const showHome = (filter) => navigate({ pane: 'posts', filter });
    const openProfile = (ja) => navigate({ pane: 'actors', actor: ja });
    const showWork = (work) => navigate({ pane: 'works', work });
    const showOppai = (ja) => navigate({ pane: 'oppai', oppai: ja });
    // 몸매 태그를 누르면 배우 목록으로 가서 그 태그를 거르기에 넣거나 뺀다.
    const showTag = (tag) => navigate({ pane: 'actors' }, () => { show('feedActors', false); showBodyTag($('feedActors'), people, tag); });
    // 가슴 상세의 돌아가기: 배우 프로필에서 왔으면 프로필로(브라우저 뒤로 가기와 같다), 아니면 가슴 목록
    const fromActor = () => Boolean(actorFromHash(history.state?.feedFrom ?? ''));
    const oppaiCtx = {
        api: (path, body) => api(path.replace(/^\/api\//, ''), body), openActor: openProfile, openWork: showWork, go: (route) => navigate(route),
        backLabel: () => (fromActor() ? '← 배우 프로필' : '← 목록'), back: () => (fromActor() ? history.back() : navigate({ pane: 'oppai' })),
    };
    const people = { api: (path, body) => known(path.replace(/^\/api\//, ''), body), postCard: (post, focus) => postCard(post, focus), showHome, openWork: showWork, openOppai: showOppai, cache, go: (route) => navigate(route), showBodyTag: showTag };
    const works = { api: (name, body) => name === 'feed-works' ? api(name, body) : known(name, body),
        postCard: people.postCard, showHome, openActor: openProfile, openWork: showWork, go: people.go };
    const explore = { api: known, openActor: openProfile, openWork: showWork };
    const recent = () => recentPosts($('feedRecent'), { api: known, postCard });

    // ---- 화면 이동 ----
    let applied = '';   // 지금 보이는 화면의 주소(# 부분)
    // 사용자가 고른 화면으로 간다. 주소가 바뀌면 기록을 남겨 뒤로 가기로 돌아올 수 있다. feedFrom: 떠나온 화면의 주소
    function navigate(route, draw = () => apply(route)) {
        const hash = routeHash(route);
        if (hash !== routeHash(routeFromHash(location.hash))) history.pushState({ feedFrom: location.hash }, '', hash);
        applied = hash;
        if ($('feed').getBoundingClientRect().top < 0) $('feed').scrollIntoView({ block: 'start' });
        draw();
    }
    // 빈 주소와 옛 탐색 주소는 방문 기록을 늘리지 않고 현재 주소로 바꾼다.
    function apply(route) {
        applied = routeHash(route);
        if (location.hash.startsWith('#feed=explore') || !location.hash) history.replaceState(history.state, '', applied);
        $('feedQuery').value = route.q || '';
        if (route.pane === 'posts') return showPosts(route.filter, route.grid);
        if (route.pane === 'search') {
            show('feedSearch');
            return showResults($('feedSearch'), explore, route.q);
        }
        if (route.pane === 'ranks' || route.pane === 'sns') {
            const ranks = route.pane === 'ranks';
            const id = ranks ? 'feedRanks' : 'feedSns';
            show(id);
            return (ranks ? showRanks : showSns)($(id), { ...explore, go: people.go }, route.filter);
        }
        if (route.actor) {
            show('feedActors', false);
            return openActor($('feedActors'), people, route.actor).catch(err => say(err.message, true));
        }
        if (route.work) {
            show('feedWorks', false);
            return openWork($('feedWorks'), works, route.work);
        }
        if (route.oppai) {
            show('feedOppai', false);
            openOppai($('feedOppai'), oppaiCtx, route.oppai);
            return drawOppaiProgress();
        }
        show(PANES.find(([, , name]) => name === route.pane)[0]);
    }
    // 주소가 바뀌었으면(뒤로·앞으로 가기, 바로 가기 주소) 그 화면을 그린다.
    function sync() {
        const route = routeFromHash(location.hash);
        if (routeHash(route) !== applied || location.hash.startsWith('#feed=explore')) apply(route);
    }
    addEventListener('popstate', () => { if (started && !$('feed').hidden) sync(); });

    // 메뉴: 고른 칸만 보인다. mount: 배우·작품·가슴 칸을 목록으로 돌릴지(프로필·상세로 갈 때는 false)
    function show(pane, mount = true) {
        $('feed').querySelector('dialog.post[open]')?.close();
        $('feed').dataset.pane = pane;
        $('feedSearch').hidden = pane !== 'feedSearch';
        $('feedReload').hidden = !['feedAdmin', 'feedHome', 'feedPosts'].includes(pane);
        for (const [id] of PANES) {
            $(id).hidden = id !== pane;
            const item = $('feedMenu').querySelector(`[data-pane=${id}]`);
            item.ariaCurrent = id === pane ? 'page' : null;
            if (id === pane && matchMedia('(max-width:720px)').matches) item.scrollIntoView({ inline: 'nearest', block: 'nearest' });
        }
        // 홈에서는 오른쪽 칸을 그대로 옮겨 가로로 보여 준다.
        const slot = pane === 'feedHome' ? $('feedHomeTrends') : $('feed').querySelector('.portal');
        if ($('feedTrending').parentNode !== slot) slot.append($('feedTrending'));
        if (pane === 'feedHome') recent();
        if (pane === 'feedHome' || pane === 'feedAdmin') loadStatus().catch(err => say(err.message, true));
        if (pane === 'feedPosts' && !facets.length) loadFacets().catch(err => say(err.message, true));
        if (pane === 'feedActors' && mount) mountPeople($('feedActors'), people);
        if (pane === 'feedWorks' && mount) mountWorks($('feedWorks'), works);
        if (pane === 'feedSaved') mountSaved($('feedSaved'), people);
        if (pane === 'feedOppai' && mount) {
            mountOppai($('feedOppai'), oppaiCtx);
            drawOppaiProgress();
        }
    }

    // 가슴 수집 진행: 메뉴 이름과 가슴 화면 제목 옆. 피드 탭이 보이는 동안 30초마다 새로 받는다.
    let oppaiProgress = null;
    function drawOppaiProgress() {
        if (!oppaiProgress) return;
        const label = progressLabel(oppaiProgress);
        const item = $('feedMenu').querySelector('[data-pane=feedOppai]');
        if (item) item.textContent = `가슴 ${label}`;
        const note = $('feedOppai').querySelector('.op-progress');
        if (note) note.textContent = `수집 ${label}`;
    }
    async function loadOppaiProgress() {
        if (document.hidden || $('feed').hidden) return;
        oppaiProgress = await api('feed-oppai-progress');
        drawOppaiProgress();
    }

    // 글 목록을 처음부터. filter: cleanFilter 참고(사이트·분류·기간·LTX, #배우나 #품번)
    // 거르지 않은 목록은 지난 첫 묶음(보관본)을 바로 그리고, 뒤에서 새로 받아 바뀐 카드만 고친다.
    async function showPosts(given = {}, grid = false) {
        const filter = cleanFilter(given);
        const mine = pager.reset(grid ? { ...filter, grid } : filter);
        ending.disconnect();
        $('feedCards').className = grid ? 'grid' : 'post-list';
        $('feedCardView').ariaPressed = String(!grid);
        $('feedGridView').ariaPressed = String(grid);
        region = [];
        for (const summary of $('feedCards').querySelectorAll('.summary')) summaries.unobserve(summary);
        $('feedCards').replaceChildren();
        const tag = [filter.fresh && '24시간 새 글', filter.actor && `#${nameOf(filter.actor)}`, filter.code && `#${filter.code}`].filter(Boolean).join(' ');
        $('feedFilter').hidden = plain(filter);
        $('feedFilter').firstElementChild.textContent = tag ? `${tag} 글만 보는 중` : '거른 글만 보는 중';
        drawFilters();
        show('feedPosts');
        const saved = !grid && plain(filter) ? await cache.read('posts') : null;
        if (mine !== pager.round) return;
        if (!saved?.posts?.length) return more();
        pager.seed(saved);
        region = saved.posts.map(postEntry).map(entry => ({ ...entry, node: homeCard(entry.item) }));
        $('feedCards').append(...region.map(({ node }) => node));
        await drawCount();
        revalidate(mine);
    }
    // 배우나 품번으로 거른 목록에서는 그 배우·품번의 소개 문장을 카드 맨 앞에 보인다.
    const homeCard = (post) => postCard(post, pager.filter.actor ? { kind: '배우', value: pager.filter.actor } : pager.filter.code ? { kind: '품번', value: pager.filter.code } : null);
    const postEntry = (found) => { const post = postFor(found, pager.filter.actor); return { key: post.url, sig: postSig(post), item: post }; };
    // 카드 모양을 바꾸는 값: 글 자체, 태그에 보이는 배우 이름, 품번의 작품 정보(표지·LTX·언급 수)
    const postSig = (post) => JSON.stringify([post, post.actors.map(ja => pager.actorBy.get(ja)?.ko ?? ''), post.codes.map(code => pager.workBy.get(code) ?? null)]);

    // 보관본을 그린 뒤 첫 묶음을 새로 받아 비교한다. 다음 묶음을 이미 읽었으면 밀려난 카드는 지우지 않는다.
    async function revalidate(mine) {
        let data;
        try {
            data = await pager.fresh();
        } catch (err) {
            if (mine === pager.round) say(`피드를 새로 읽지 못해 지난 화면을 보여 줍니다. (${err.message})`, true);
            return;
        }
        if (!data || mine !== pager.round) return;
        const tail = pager.posts.slice(region.length);
        const extended = tail.length > 0;
        const tailKeys = new Set(tail.map(post => post.url));
        region = patchList($('feedCards'), region, data.posts.filter(post => !tailKeys.has(post.url)).map(postEntry), homeCard, { keep: extended });
        pager.posts = [...region.map(({ item }) => item), ...tail];
        if (!extended) pager.next = data.next ?? null;
        await drawCount();
    }

    async function more() {
        const mine = pager.round;
        const first = !pager.posts.length;
        if (first) $('feedCount').textContent = '피드를 읽는 중입니다.';
        let posts;
        try {
            posts = await pager.more();
        } catch (err) {
            if (mine !== pager.round) return;
            $('feedCount').textContent = '피드를 읽지 못했습니다. 새로고침을 누르세요.';
            say(err.message, true);
            return;
        }
        if (!posts || mine !== pager.round) return;
        if (pager.filter.grid) {
            appendTiles($('feedPosts'), $('feedCards'), explore, posts, pager, drawCount);
            return drawCount();
        }
        const entries = posts.map(postEntry).map(entry => ({ ...entry, node: homeCard(entry.item) }));
        if (first) region = entries;
        $('feedCards').append(...entries.map(({ node }) => node));
        await drawCount();
    }

    // 글 수와 끝 표시. 끝이 아니면 목록 끝을 다시 지켜본다.
    async function drawCount() {
        const { empty } = roleTexts(await viewer);
        // 배우·품번으로 걸렀는데 글이 없으면(마스터에만 있는 배우·품번) 그렇다고 알린다.
        const { site, category, days, ltx } = pager.filter ?? {};
        const none = site || category || days || ltx ? '거르기에 맞는 글이 없습니다.'
            : pager.filter?.code ? `${pager.filter.code} 품번의 글이 없습니다.` : pager.filter?.actor ? '이 배우의 글이 없습니다.' : empty;
        const shown = $('feedCards').childElementCount;
        $('feedCount').textContent = shown ? `글 ${count(shown)}개 · 글 날짜순${pager.done() ? ' · 끝까지 봤습니다' : ''}`
            : !pager.done() ? '글을 찾는 중입니다.' : pager.filter.grid ? '보여 줄 사진이 없습니다.' : none;
        ending.unobserve($('feedEnd'));
        if (!pager.done()) ending.observe($('feedEnd'));
    }

    // 글 거르기: 사이트(글 수)·분류(글 수)·기간·LTX. 목록과 글 수는 서버가 센 값이다(읽어 둔 글이 아니라 전체).
    function fillSelect(select, all, choices, value = '') {
        const list = value && !choices.some(([key]) => key === value) ? [...choices, [value, value]] : choices;
        select.replaceChildren(make('option', { value: '', textContent: all }), ...list.map(([key, textContent]) => make('option', { value: key, textContent })));
        select.value = value;
    }
    function drawFilters() {
        const { site, category, days = '', ltx } = pager.filter;
        fillSelect($('feedSite'), '모든 사이트', siteChoices(facets).map(([domain, name, total]) => [domain, `${name} (${count(total)})`]), site);
        fillSelect($('feedCategory'), '모든 분류', categoryChoices(facets, site).map(([name, total]) => [name, `${name} (${count(total)})`]), category);
        for (const node of $('feedPeriod').querySelectorAll('button')) node.ariaPressed = String(node.value === days);
        $('feedLtx').checked = Boolean(ltx);
    }
    const refilter = (change, grid = pager.filter.grid) => navigate({ pane: 'posts', grid, filter: cleanFilter({ ...pager.filter, ...change }) });
    let facetRequest;
    async function loadFacets() {
        if (facetRequest) return;
        const request = facetRequest = api('feed-facets', {});
        try {
            const result = await request;
            if (request !== facetRequest) return;
            facets = result.facets ?? [];
            drawFilters();
        } finally {
            if (request === facetRequest) facetRequest = null;
        }
    }

    // 몸매 태그(쓰리사이즈는 마우스를 올리면 보인다). 누르면 그 태그의 배우 목록. 태그가 없으면 null.
    function bodyBadges(sizes) {
        const tags = bodyTags(sizes);
        return tags.length ? make('span', { className: 'body' }, ...tags.map(tag => button(tag, () => showTag(tag), { className: 'badge mark', title: `${sizes} · ${tag} 거르기 넣기/빼기`, ariaPressed: String(chosenTags.includes(tag)) }))) : null;
    }
    // 배우 목록에서 고른 몸매 태그(feed-people.js가 'bodytags'로 알림)를 요즘 뜨는 배우의 태그에도 눌린 모양으로 보인다.
    let chosenTags = [];
    $('feedActors').addEventListener('bodytags', ({ detail }) => {
        chosenTags = detail;
        for (const node of $('feedTrendingList').querySelectorAll('.body button')) node.ariaPressed = String(chosenTags.includes(node.textContent));
    });

    // 요즘 뜨는 배우·작품(서버가 주는 수만큼): 보관본이 있으면 먼저 그리고, 새로 받으면 바뀐 줄만 고친다.
    const trends = { actors: [], works: [] };   // 종류별 [{ key, sig, item, node }]
    const blankThumb = () => make('span', { className: 'blank', textContent: '?' });
    function trendItem(actor) {
        const path = mainPhoto(actor.images ?? []);
        const pick = button('', () => openProfile(actor.ja), { className: 'who', title: actor.ja });
        pick.append(path ? photo(path, '', ({ target }) => target.remove()) : blankThumb(),
            make('span', {}, make('strong', { textContent: actor.ko || actor.ja }), make('small', { textContent: `최근 30일 글 ${count(actor.recent ?? 0)}개` })));
        return make('li', {}, pick, bodyBadges(actor.sizes));
    }
    // 작품: 표지, 품번(LTX), 제목, 최근 30일 글 수. 누르면 작품 상세
    function trendWork(work) {
        const title = work.ko || work.ja;
        const pick = button('', () => showWork(work.code), { className: 'who work', title: `${title || work.code} · ${work.code} 작품 상세` });
        pick.append(work.cover ? photo(work.cover, '', ({ target }) => target.replaceWith(blankThumb())) : blankThumb(),
            make('span', {}, make('strong', { textContent: work.code }, work.ltx && ' ', work.ltx && ltxBadge()),
                title && make('small', { className: 'title', textContent: title }), make('small', { textContent: `최근 30일 글 ${count(work.recent ?? 0)}개` })));
        return make('li', {}, pick);
    }
    function drawTrend(kind, items, id, keyOf, render) {
        if (!items.length) {
            trends[kind] = [];
            $(id).replaceChildren(make('li', { textContent: '아직 없습니다.' }));
            return;
        }
        if (!trends[kind].length) $(id).replaceChildren();
        trends[kind] = patchList($(id), trends[kind], items.map(item => ({ key: keyOf(item), sig: JSON.stringify(item), item })), render);
    }
    function drawTrending({ actors = [], works = [] }) {
        for (const actor of actors) pager.actorBy.set(actor.ja, actor);
        for (const work of works) if (!pager.workBy.has(work.code)) pager.workBy.set(work.code, work);
        drawTrend('actors', actors, 'feedTrendingList', actor => actor.ja, trendItem);
        drawTrend('works', works, 'feedTrendingWorks', work => work.code, trendWork);
    }
    async function loadTrending() {
        const drawn = trends.actors.length || trends.works.length;
        const saved = drawn ? null : await cache.read('trending');
        if (saved && (saved.actors?.length || saved.works?.length) && !trends.actors.length && !trends.works.length) drawTrending(saved);
        const data = await api('feed-trending', {});
        cache.write('trending', data);
        drawTrending(data);
    }

    let statusRound = 0;
    async function loadStatus(refresh = false) {
        const mine = ++statusRound;
        let data;
        try {
            data = await api('feed-status', { refresh });
        } catch (err) {
            if (mine !== statusRound) return;
            for (const id of ['feedOverview', 'feedStatus']) $(id).textContent = '수집 현황을 읽지 못했습니다. 새로고침을 누르세요.';
            throw err;
        }
        if (mine !== statusRound) return;
        drawHome($('feedOverview'), data, navigate);
        drawStatus($('feedStatus'), data, navigate);
        if (!$('feedAdmin').hidden && !(await viewer)) await loadAdmin(mine);
    }

    async function loadAdmin(round) {
        const data = await api('feed-admin', {});
        if (round !== statusRound) return;
        admin = data;
        $('feedManage').hidden = false;
        $('feedSources').textContent = `수집할 목록 ${count(admin.sources.filter(({ collector }) => collector !== 'kone').length)}개 (코네 제외)`;
        drawPending();
        drawConflicts();
        drawEmpty();
    }

    const castBadge = (item) => castKind(item) && make('span', { className: 'badge', textContent: castKind(item), title: '배우가 여러 명입니다' });
    const nameOf = (ja) => pager.actorBy.get(ja)?.ko || ja;
    const ltxBadge = () => make('span', { className: 'badge ltx', textContent: 'LTX' });
    // #배우명은 거른 글 목록, #품번은 작품 상세로 간다.
    const actorTag = (ja) => button(`#${nameOf(ja)}`, () => showHome({ actor: ja }), { className: 'hash', title: ja });
    function codeTag(code) {
        const work = pager.workBy.get(code);
        const tag = button(`#${code}`, () => showWork(code), { className: 'hash', title: work?.ko || work?.ja || code });
        return work?.ltx ? make('span', { className: 'pair' }, tag, ltxBadge()) : tag;
    }
    function tags(items, label) {
        if (!items.length) return null;
        const row = make('div', { className: 'tags', role: 'group', ariaLabel: label }, ...items.slice(0, TAGS));
        if (items.length > TAGS) {
            const rest = button(`+${items.length - TAGS}`, () => {
                const added = items.slice(TAGS);
                rest.replaceWith(...added);
                (added[0].matches('button') ? added[0] : added[0].querySelector('button'))?.focus();
            }, { className: 'tag', ariaLabel: `${label} ${items.length - TAGS}개 더 보기` });
            row.append(rest);
        }
        return row;
    }

    // 펼칠 때 내용을 만든다.
    function fold(label, items, toItem) {
        if (!items.length) return null;
        const box = make('details', {}, make('summary', { textContent: label }));
        box.addEventListener('toggle', () => box.append(make('ul', {}, ...items.map(toItem))), { once: true });
        return box;
    }

    // 카드 사진: 한 장씩 보이고, 화면에 보이는 동안 4초마다 넘긴다(마우스를 올리거나 움직임 줄이기 설정이면 멈춤).
    const turning = new Set();
    const watching = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) if (isIntersecting) turning.add(target); else turning.delete(target);
    }, { threshold: 0.6 });
    setInterval(() => {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return;
        for (const box of turning) if (!box.isConnected) turning.delete(box); else if (!box.matches(':hover, :focus-within')) box.step(1);
    }, 4000);
    // all: 크게 보기에서 넘겨 볼 전체 사진·움짤(카드에는 paths만 보인다)
    function gallery(paths, name, all = paths) {
        if (!paths.length) return null;
        let index = 0;
        const broken = new Set();
        const slides = paths.map((path) => {
            const clip = isClip(path);
            const back = !clip && make('img', { className: 'back', alt: '', loading: 'lazy', src: imageUrl(path) });
            const front = photo(path, '', () => { broken.add(path); slide.remove(); box.drop(slide); });
            if (clip) front.addEventListener('loadedmetadata', () => slide.classList.toggle('fill', fillsFrame(front.videoWidth, front.videoHeight)));
            else front.addEventListener('load', () => slide.classList.toggle('fill', fillsFrame(front.naturalWidth, front.naturalHeight)));
            const slide = make('div', { className: 'slide' }, back, front);
            return slide;
        });
        const dots = make('span', { className: 'dots' });
        const open = button('', () => {
            const list = all.filter(path => !broken.has(path));
            enlarge(list, list.indexOf(live()[index]), name);
        }, { className: 'open', ariaLabel: `${name} 사진 크게 보기` }, ...slides);
        const box = make('div', { className: 'photo' }, open);
        const live = () => slides.filter(slide => slide.isConnected).map(slide => paths[slides.indexOf(slide)]);
        const shown = () => slides.filter(slide => slide.isConnected);
        box.step = (by) => {
            const list = shown();
            if (!list.length) return box.remove();
            index = (index + by + list.length) % list.length;
            list.forEach((slide, i) => { slide.hidden = i !== index; });
            dots.textContent = list.length > 1 ? `${index + 1}/${list.length}` : '';
            for (const nav of box.querySelectorAll('.nav')) nav.hidden = list.length < 2;
        };
        box.drop = () => box.step(0);
        if (paths.length > 1) {
            box.append(button('‹', () => box.step(-1), { className: 'nav prev', ariaLabel: '이전 사진' }),
                button('›', () => box.step(1), { className: 'nav next', ariaLabel: '다음 사진' }), dots);
            watching.observe(box);
        }
        box.step(0);
        return box;
    }

    // 머리(사이트 · N시간 전 · 분류), 본문(첫 메모, 제목, 요약, 해시태그), 큰 이미지, 배우·품번별 소개와 정리, 아래 줄(반응, 확인, 만료, 저장)
    // focus({ kind, value }): 그 배우·품번의 글만 볼 때(거른 목록, 배우 프로필, 작품 상세). 그 배우·품번의 소개 문장을 제목 위에 보인다.
    function postCard(post, focus = null) {
        const digestOf = (kind, value) => post.digests?.find(item => item.kind === kind && item.value === value);
        const notes = noteLines(post, focus);
        const lead = focus && notes[0]?.kind === focus.kind && notes[0].value === focus.value ? notes[0] : null;
        const noteOf = (kind, value) => notes.find(note => note !== lead && note.kind === kind && note.value === value);
        // 배우·품번마다 한 줄: AI 정리(게시글_정리)와 글의 소개 문장(게시글_태그 내용) 중 있는 것
        const digested = [...post.actors.map(ja => ['배우', ja]), ...post.codes.map(code => ['품번', code])]
            .map(([kind, value]) => ({ kind, value, marks: [], ...digestOf(kind, value), note: noteOf(kind, value)?.text ?? '', digest: Boolean(digestOf(kind, value)) }))
            .filter(row => row.digest || row.note);
        const memo = digested.find(item => item.memo)?.memo;
        const card = make('article', { className: 'card post' },
            make('header', {}, make('strong', { textContent: post.site }),
                make('small', { textContent: [timeAgo(post.date), post.category].filter(Boolean).join(' · '), title: post.date }), post.ltx && ltxBadge(), castBadge(post),
                post.request && make('span', { className: 'badge', textContent: '요청', title: '복구·요청 글입니다. 같은 품번의 다른 글이 있으면 홈에서는 숨깁니다.' })),
            memo && make('p', { className: 'lead', textContent: memo }),
            lead && make('p', { className: 'note', textContent: lead.text, title: `이 글이 ${lead.kind === '배우' ? nameOf(lead.value) : lead.value}을(를) 소개한 문장` }),
            make('h2', {}, link(post.title || post.url, post.url)));
        if (post.summary) {
            const text = make('p', { className: 'summary clamp', textContent: post.summary });
            const toggle = button('펼치기', () => {
                const closed = text.classList.toggle('clamp');
                toggle.textContent = closed ? '펼치기' : '접기';
                toggle.ariaExpanded = String(!closed);
            }, { className: 'tag', hidden: true, ariaExpanded: 'false' });
            card.append(text, toggle);
            summaries.observe(text);
        }
        const name = post.title || post.site;
        const same = samePosts(post, pager.workBy);
        card.append(...[
            tags([...post.actors.map(actorTag), ...post.codes.map(codeTag)], '배우·품번'),
            same && pager.filter?.code !== same.code && button(`같은 품번(${same.code}) 글 ${same.count}개 더`, () => showHome({ code: same.code }), { className: 'tag' }),
            gallery(galleryOf(post, pager.workBy), name, galleryOf(post, pager.workBy, Infinity)),
            digested.length > 0 && make('ul', { className: 'digests', ariaLabel: '배우·품번 소개와 정리' }, ...digested.slice(0, TAGS).map(digestItem)),
            fold(`소개·정리 ${digested.length - TAGS}건 더 보기`, digested.slice(TAGS), digestItem),
            footer(post),
        ].filter(Boolean));
        return card;
    }
    function footer(post) {
        const expiry = expiryOf(post.expires, localDay());
        const save = button('', () => toggleSave(post, show), { className: 'save' });
        const show = () => {
            save.ariaPressed = String(Boolean(post.saved));
            save.textContent = post.saved ? '🔖 저장됨' : '🔖 저장';
            save.title = post.saved ? '저장을 취소합니다' : '보관 메뉴에 모아 둡니다';
        };
        show();
        return make('footer', {}, make('small', { textContent: [stats(post), seenLabel(post.seen)].filter(Boolean).join(' · ') }),
            expiry && make('span', { className: `badge expiry ${expiry.state}`, textContent: expiry.label, title: `첨부 만료일 ${post.expires}` }), save);
    }
    async function toggleSave(post, show) {
        try {
            post.saved = (await api('feed-save', { url: post.url, on: !post.saved })).on;
            show();
        } catch (err) {
            say(err.message, true);
        }
    }
    function digestItem({ kind, value, memo, summary, marks, note }) {
        return make('li', {},
            make('div', { className: 'tags' }, kind === '배우' ? actorTag(value) : codeTag(value), memo && make('span', { className: 'memo', textContent: memo, title: memo })),
            note && make('p', { className: 'note', textContent: note, title: note }),
            marks.length > 0 && make('div', { className: 'tags' }, ...marks.slice(0, MARKS).map(mark => make('span', { className: 'badge mark', textContent: mark }))),
            summary && make('details', {}, make('summary', { textContent: '요약' }), make('p', { textContent: summary })));
    }

    // 같은 배우인지 확실하지 않은 이름을 사용자가 정한다.
    const avdbs = (ja) => link(`${ja} AVDBS에서 보기`, `https://www.avdbs.com/menu/search.php?kwd=${encodeURIComponent(ja)}&seq=1&tab=1`);
    function drawPending() {
        $('feedNames').hidden = !admin.pending.length;
        $('feedNames').firstElementChild.textContent = `같은 배우인지 확인할 이름 ${admin.pending.length}개`;
        $('feedNames').lastElementChild.replaceChildren(...admin.pending.map(({ ja, ko, other, otherKo, why }) => {
            const label = (name, korean) => (korean ? `${korean}(${name})` : name);
            const typed = make('input', { type: 'text', placeholder: '같은 배우의 다른 일본어명', hidden: Boolean(other), value: other });
            const answer = (mainOf) => () => job(async () => {
                const main = mainOf();
                await api('feed-name', { ja, other: typed.value, main });
                await refreshData();
                say(main ? `${ja}와(과) ${typed.value}을(를) ${main} 한 명으로 묶었습니다.` : `${ja}은(는) 묶지 않았습니다. 다시 묻지 않습니다.`);
            });
            return make('li', {},
                make('p', { textContent: [label(ja, ko), other && label(other, otherKo)].filter(Boolean).join(' / ') }), make('small', { textContent: why }),
                make('p', {}, avdbs(ja), other && ' · ', other && avdbs(other)), typed, ' ',
                button(`같은 배우, 지금 이름은 ${ja}`, answer(() => ja), { className: 'tag' }), ' ',
                button(`같은 배우, 지금 이름은 ${other || '입력한 이름'}`, answer(() => typed.value.trim() || ja), { className: 'tag' }), ' ',
                button(other ? '다른 배우' : '묶을 이름 없음', answer(() => ''), { className: 'tag' }));
        }));
    }

    // 마스터와 글의 값이 다른 생년월일·발매일. 고치지 않고 보여 주기만 한다.
    function drawConflicts() {
        const { births, dates } = admin.conflicts;
        const rows = [...births.map(({ ja, ko, master, post, url }) => [ko ? `${ko}(${ja})` : ja, master, post, url]), ...dates.map(({ code, saved, post, url }) => [code, saved, post, url])];
        $('feedConflicts').hidden = !rows.length;
        $('feedConflicts').firstElementChild.textContent = `값이 서로 다른 항목 ${rows.length}개`;
        $('feedConflicts').querySelector('tbody').replaceChildren(...rows.map(([name, saved, post, url]) => make('tr', {},
            make('td', { textContent: name }), make('td', { textContent: saved }), make('td', { textContent: post }), make('td', {}, link('출처', url)))));
    }

    // 배우·품번을 하나도 찾지 못한 글
    function drawEmpty() {
        const { empty } = admin;
        $('feedEmpty').hidden = !empty.length;
        $('feedEmpty').firstElementChild.textContent = `배우·품번을 찾지 못한 글 최근 ${empty.length}개`;
        $('feedEmpty').lastElementChild.replaceChildren(...empty.map(({ url, title, site, date }) => make('li', {},
            link(title || url, url), make('small', { textContent: [site, date?.slice(0, 10)].filter(Boolean).join(' · ') }))));
    }

    const collect = () => job(async (each) => {
        const sources = admin.sources.filter(({ collector }) => collector !== 'kone');
        const errors = [];
        let empty = 0;
        let read = 0;
        let failed = 0;
        let filtered = 0;
        await each(sources, async ({ url, name }, label) => {
            say(`${name} 새 글을 가져오는 중 (${label}). 목록 하나에 몇 분 걸릴 수 있습니다.`);
            try {
                const result = await api('feed-collect', { url, pages: 1 });
                read += result.read ?? 0;
                failed += result.failed.length;
                empty += result.empty?.length ?? 0;
                filtered += result.filtered?.length ?? 0;
            } catch (err) {
                errors.push(`${name}: ${err.message}`);
            }
        });
        await refreshData();
        say(sources.length ? `새 글 ${read}개를 가져왔습니다. 실패 ${failed + errors.length}건${errors.length ? ` (읽지 못한 목록 ${errors.join(' / ')})` : ''}.${empty ? ` 배우·품번을 찾지 못한 글 ${empty}개.` : ''}${filtered ? ` 제목 등으로 걸러 저장하지 않은 글 ${filtered}개.` : ''}` : '가져올 목록이 없습니다.', failed + errors.length > 0);
    });

    async function refreshData() {
        await loadStatus(true);
        facetRequest = null;
        facets = [];
        await Promise.all([loadTrending(), !$('feedPosts').hidden && showPosts(pager.filter, pager.filter.grid), !$('feedHome').hidden && recent()]);
    }
    const reload = () => job(async () => {
        await refreshData();
        say('피드를 새로 읽었습니다.');
    });

    // 작업 중에도 카드를 보고 찾을 수 있게, 새로 읽는 버튼만 막는다.
    function refresh(busy = false) {
        for (const el of $('feed').querySelectorAll('button, input, select')) el.disabled = false;
        $('feedCollect').disabled = $('feedReload').disabled = busy;
        for (const el of $('feedNames').querySelectorAll('button')) el.disabled = busy;
        $('feedStop').disabled = !busy;
    }

    // 테마와 열: 고른 버튼을 눌린 상태로 두고 기억한다.
    function choose(key, value, attribute, group) {
        localStorage.setItem(key, value);
        $('feed').setAttribute(attribute, value);
        for (const node of $(group).querySelectorAll('button')) node.ariaPressed = String(node.value === value);
    }
    const chips = (n) => make('span', { className: 'chips', ariaHidden: 'true' }, ...Array.from({ length: n }, () => make('i')));
    $('feedThemes').replaceChildren(...THEMES.map(([value, label]) => {
        const node = button('', () => choose(THEME_KEY, value, 'data-feed-theme', 'feedThemes'), { className: 'swatch', value, title: `${label} 테마` }, chips(3), label);
        node.dataset.feedTheme = value;   // 견본은 자기 테마의 색으로 칠해진다.
        return node;
    }));
    $('feedColumns').replaceChildren(...COLUMNS.map(([value, label]) => button('', () => choose(COLUMNS_KEY, value, 'data-columns', 'feedColumns'), { className: 'swatch', value, title: `목록 ${label} 보기` }, chips(Number(value)), label)));
    choose(THEME_KEY, readChoice(localStorage, THEME_KEY, THEMES), 'data-feed-theme', 'feedThemes');
    choose(COLUMNS_KEY, readChoice(localStorage, COLUMNS_KEY, COLUMNS, '3'), 'data-columns', 'feedColumns');

    $('feedMenu').replaceChildren(...PANES.map(([id, label, name]) => {
        const node = button(label, () => navigate({ pane: name }));
        node.dataset.pane = id;
        return node;
    }));
    $('feedFind').onsubmit = event => {
        event.preventDefault();
        const q = searchText($('feedQuery').value);
        if (q) navigate({ pane: 'search', q });
    };
    $('feedCardView').onclick = () => refilter({}, false);
    $('feedGridView').onclick = () => refilter({}, true);
    $('feedFilterClear').onclick = () => navigate({ pane: 'posts', grid: pager.filter.grid });
    $('feedSite').onchange = () => refilter({ site: $('feedSite').value, category: '' });   // 분류는 사이트마다 다르다.
    $('feedCategory').onchange = () => refilter({ category: $('feedCategory').value });
    $('feedLtx').onchange = () => refilter({ ltx: $('feedLtx').checked });
    $('feedPeriod').replaceChildren(...PERIODS.map(([value, label]) => button(label, () => refilter({ days: value }), { value, className: 'tag' })));
    $('feedCollect').onclick = collect;
    $('feedReload').onclick = reload;
    return {
        show() {
            if (started) {
                // 다른 탭에 가 있는 동안 지워 둔 주소를 지금 화면의 것으로 돌려놓는다.
                if (!isFeedHash(location.hash)) history.replaceState(history.state, '', applied);
                return;
            }
            started = true;
            viewer.then(on => $('feed').classList.toggle('viewer', on));
            apply(routeFromHash(location.hash));
            loadTrending().catch(err => say(err.message, true));
            loadOppaiProgress().catch(() => {});   // 진행 표시는 못 받아도 알리지 않는다.
            setInterval(() => loadOppaiProgress().catch(() => {}), 30000);
        },
        // 다른 탭으로 갈 때: 포털 화면 주소를 지운다(새로고침하면 그 탭에 머물게).
        leave() {
            if (started && isFeedHash(location.hash)) history.replaceState(history.state, '', `${location.pathname}${location.search}`);
        },
        refresh,
        openHash: sync,
        get started() { return started; },
    };
}
