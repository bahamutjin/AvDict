// '피드' 탭: 소셜 피드처럼 왼쪽 메뉴, 가운데 홈 피드(무한 스크롤), 오른쪽 요즘 뜨는 배우. 글과 이름은 외부 사이트 자료라서 textContent로만 넣는다.

import { mountExplore } from './feed-explore.js';
import { bodyTags } from './body-tags.js';

export { bodyTags };
import { actorFromHash, mountPeople, mountSaved, openActor, showBodyTag } from './feed-people.js';
import { mountOppai, openOppai, progressLabel } from './feed-oppai.js';

// 띄어쓰기, 대소문자, 품번의 -는 무시하고 찾는다.
export const searchKey = (text) => text.normalize('NFC').toLowerCase().replace(/[\s-]+/g, '');
const keyOf = (item) => item.url ?? item.code ?? item.ja;
export const imageUrl = (path) => `/${path.split('/').map(encodeURIComponent).join('/')}`;
export const isWebUrl = (url) => /^https?:\/\//i.test(url);

// 기간을 끝나는 달로 바꿔 비교한다. 예: 2026-상반기 → 2026-06
const PERIOD_END = { 상반기: '06', 하반기: '12', 연간: '12', '1분기': '03', '2분기': '06', '3분기': '09', '4분기': '12' };
const periodEnd = (period) => period.replace(/[^-]+$/, (part) => PERIOD_END[part] ?? part);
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
// 움짤(본문 동영상의 앞 6초 mp4, web/media.js). 사진 대신 소리 없이 반복 재생한다.
export const isClip = (path) => /\.mp4$/i.test(path);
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

// 보기 전용 PC(.env AVDICT_ROLE=viewer)와 수집용 PC의 표시 문구. 보기 전용에는 수집 관리 안내를 넣지 않는다.
export function roleTexts(viewer) {
    return {
        role: viewer ? 'viewer' : 'collector',
        label: viewer ? '보기 전용' : '수집용',
        title: `AvDict 폴더 조회 · ${viewer ? '보기 전용' : '수집용'}`,
        hint: `모은 글을 최근 순으로 보여 줍니다. #배우명이나 #품번을 누르면 그 글만 봅니다.${viewer ? '' : ' 새 글 가져오기는 수집 관리에 있습니다.'}`,
        empty: `보여 줄 글이 없습니다.${viewer ? '' : ' 수집 관리에서 새 글을 가져오세요.'}`,
    };
}

// 홈 피드 묶음을 차례로 읽는다(/api/feed-posts). 거르기를 바꾸면 처음부터 다시 읽고, 늦게 온 옛 응답은 버린다.
export function createPager(api, limit = 20) {
    let round = 0;
    const pager = {
        posts: [], actorBy: new Map(), workBy: new Map(), filter: {}, next: undefined, loading: false,
        done: () => pager.next === null,
        reset(filter = {}) {
            round++;
            Object.assign(pager, { posts: [], filter, next: undefined, loading: false });
        },
        // 새로 받은 글. 더 읽을 것이 없거나 읽는 중이거나 거르기가 바뀌었으면 null
        async more() {
            if (pager.loading || pager.done()) return null;
            const mine = round;
            pager.loading = true;
            try {
                const { posts, actors = [], works = [], next } = await api('feed-posts', { before: pager.next ?? null, limit, filter: pager.filter });
                if (mine !== round) return null;
                for (const actor of actors) pager.actorBy.set(actor.ja, actor);
                for (const work of works) pager.workBy.set(work.code, work);
                pager.posts.push(...posts);
                pager.next = next ?? null;
                return posts;
            } finally {
                if (mine === round) pager.loading = false;
            }
        },
    };
    return pager;
}

const TAGS = 12;
const MARKS = 5;   // 정리 한 줄에 보이는 평가 태그 수   // 글 하나에 배우가 수십 명인 순위 글이 있어 처음에는 이만큼만 보인다.
const TRENDING = 10;   // 오른쪽에 보이는 배우 수
const PANES = [['feedHome', '홈 피드'], ['feedExplore', '탐색'], ['feedActors', '배우'], ['feedOppai', '가슴'], ['feedSaved', '저장'], ['feedAdmin', '수집 관리']];
const $ = (id) => document.getElementById(id);
const make = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child || child === 0));
    return node;
};
const button = (textContent, onclick, props, ...children) => make('button', { type: 'button', textContent, onclick, ...props }, ...children);
const link = (textContent, url, props) => (isWebUrl(url) ? make('a', { textContent, href: url, target: '_blank', rel: 'noopener', ...props }) : make('span', { textContent, ...props }));
const count = (number) => number.toLocaleString('ko');
const stats = ({ views, likes, comments = null }) => [[views, '조회'], [likes, '추천'], [comments, '댓글']].filter(([value]) => value !== null).map(([value, label]) => `${label} ${count(value)}`).join(' · ');
const photo = (path, alt, onerror) => (isClip(path)
    ? make('video', { muted: true, defaultMuted: true, autoplay: true, loop: true, playsInline: true, preload: 'metadata', ariaLabel: alt, onerror, src: imageUrl(path) })
    : make('img', { loading: 'lazy', alt, onerror, src: imageUrl(path) }));

// viewer: 보기 전용 PC인지(Promise<boolean>). index.html이 페이지를 열 때 한 번 받아 넘긴다.
// 주소의 #actor=로 할 일. started: 배우 목록을 연 적이 있는지
// 'mount': 배우 목록을 처음 열며 그 배우 프로필로(mountPeople이 주소를 읽는다), 'open': 프로필만 연다, '': 주소에 배우가 없다
export const hashAction = (hash, started) => (!actorFromHash(hash) ? '' : started ? 'open' : 'mount');

export function createFeedTab({ api, say, job, viewer = Promise.resolve(false) }) {
    const pager = createPager(api);
    let admin = null;   // /api/feed-admin 응답
    let started = false;
    let photos = [];   // 크게 보는 사진 목록
    let at = 0;

    // 4줄을 넘는 요약에만 펼치기를 보인다. 화면 폭이 바뀌어도 맞춘다.
    const summaries = new ResizeObserver((entries) => {
        for (const { target } of entries) if (target.classList.contains('clamp')) target.nextElementSibling.hidden = target.scrollHeight <= target.clientHeight + 1;
    });
    // 목록 끝이 보이면 다음 묶음. 다시 지켜보게 하면 끝이 아직 보일 때 한 번 더 부른다.
    const ending = new IntersectionObserver((entries) => { if (entries.some(entry => entry.isIntersecting)) more(); }, { rootMargin: '600px' });

    // 탐색·배우·저장 화면(feed-explore.js, feed-people.js). 받은 배우·작품은 홈 카드의 이름 표시에도 쓴다.
    async function known(name, body) {
        const result = await api(name, body);
        for (const actor of [...(result.actors ?? []), result.actor].filter(Boolean)) pager.actorBy.set(actor.ja, { ...pager.actorBy.get(actor.ja), ...actor });
        for (const work of result.works ?? []) if (!pager.workBy.has(work.code)) pager.workBy.set(work.code, work);
        return result;
    }
    const showHome = (filter) => home(filter);
    const oppaiCtx = { api: (path, body) => api(path.replace(/^\/api\//, ''), body), openActor: (ja) => openProfile(ja) };
    const showOppai = (ja) => { go('feedOppai'); openOppai($('feedOppai'), oppaiCtx, ja); };
    const people = { api: (path, body) => known(path.replace(/^\/api\//, ''), body), postCard: (post) => postCard(post), showHome, openOppai: showOppai };
    const openProfile = (ja) => { go('feedActors', false); openActor($('feedActors'), people, ja).catch(err => say(err.message, true)); };
    let peopleStarted = false;   // 배우 목록을 연 적이 있는지(처음 열 때만 mountPeople이 주소의 #actor=를 읽는다)
    // 주소의 #actor= 배우 프로필을 연다(배우 메뉴가 골라진다).
    function openHash() {
        const action = hashAction(location.hash, peopleStarted);
        if (action === 'open') openProfile(actorFromHash(location.hash));
        if (action === 'mount') go('feedActors');
    }
    let explored = false;

    // 메뉴: 고른 칸만 보인다. mount: 배우 칸을 목록으로 돌릴지(프로필로 갈 때는 false)
    function go(pane, mount = true) {
        for (const [id] of PANES) {
            $(id).hidden = id !== pane;
            const item = $('feedMenu').querySelector(`[data-pane=${id}]`);   // 보기 전용 PC는 수집 관리 메뉴가 없다
            if (item) item.ariaCurrent = id === pane ? 'page' : null;
        }
        if (pane === 'feedAdmin' && !admin) loadAdmin().catch(err => say(err.message, true));
        if (pane === 'feedExplore' && !explored) {
            explored = true;
            mountExplore($('feedExplore'), { api: known, openActor: openProfile, showHome });
        }
        if (pane === 'feedActors' && mount) {
            peopleStarted = true;
            mountPeople($('feedActors'), people);
        }
        if (pane === 'feedSaved') mountSaved($('feedSaved'), people);
        if (pane === 'feedOppai') {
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

    // 홈 피드를 처음부터. filter: { actor } 또는 { code }
    function home(filter = {}) {
        pager.reset(filter);
        summaries.disconnect();
        $('feedCards').replaceChildren();
        const tag = filter.actor ? `#${nameOf(filter.actor)}` : filter.code ? `#${filter.code}` : '';
        $('feedFilter').hidden = !tag;
        $('feedFilter').firstElementChild.textContent = `${tag} 글만 보는 중`;
        go('feedHome');
        more();
    }

    async function more() {
        const first = !pager.posts.length;
        if (first) $('feedCount').textContent = '피드를 읽는 중입니다.';
        let posts;
        try {
            posts = await pager.more();
        } catch (err) {
            $('feedCount').textContent = '피드를 읽지 못했습니다. 새로고침을 누르세요.';
            say(err.message, true);
            return;
        }
        if (!posts) return;
        $('feedCards').append(...posts.map(postCard));
        const { empty } = roleTexts(await viewer);
        // 배우·품번으로 걸렀는데 글이 없으면(마스터에만 있는 배우·품번) 그렇다고 알린다.
        const none = pager.filter?.code ? `${pager.filter.code} 품번의 글이 없습니다.` : pager.filter?.actor ? '이 배우의 글이 없습니다.' : empty;
        $('feedCount').textContent = !pager.posts.length ? none
            : `글 ${count(pager.posts.length)}개${pager.done() ? ' · 끝까지 봤습니다' : ''}`;
        ending.unobserve($('feedEnd'));
        if (!pager.done()) ending.observe($('feedEnd'));
    }

    // 몸매 태그(쓰리사이즈는 마우스를 올리면 보인다). 누르면 그 태그의 배우 목록. 태그가 없으면 null.
    function bodyBadges(sizes) {
        const tags = bodyTags(sizes);
        return tags.length ? make('span', { className: 'body' }, ...tags.map(tag => button(tag, () => {
            go('feedActors', false);
            peopleStarted = true;
            showBodyTag($('feedActors'), people, tag);
        }, { className: 'badge mark', title: `${sizes} · ${tag} 거르기 넣기/빼기`, ariaPressed: String(chosenTags.includes(tag)) }))) : null;
    }
    // 배우 목록에서 고른 몸매 태그(feed-people.js가 'bodytags'로 알림)를 요즘 뜨는 배우의 태그에도 눌린 모양으로 보인다.
    let chosenTags = [];
    $('feedActors').addEventListener('bodytags', ({ detail }) => {
        chosenTags = detail;
        for (const node of $('feedTrendingList').querySelectorAll('.body button')) node.ariaPressed = String(chosenTags.includes(node.textContent));
    });

    async function loadTrending() {
        const { actors } = await api('feed-trending', {});
        for (const actor of actors) pager.actorBy.set(actor.ja, actor);
        $('feedTrendingList').replaceChildren(...actors.slice(0, TRENDING).map((actor) => {
            const path = mainPhoto(actor.images ?? []);
            const pick = button('', () => openProfile(actor.ja), { className: 'who', title: actor.ja });
            pick.append(path ? photo(path, '', ({ target }) => target.remove()) : make('span', { className: 'blank', textContent: '?' }),
                make('span', {}, make('strong', { textContent: actor.ko || actor.ja }), make('small', { textContent: `최근 30일 글 ${count(actor.recent ?? 0)}개` })));
            return make('li', {}, pick, bodyBadges(actor.sizes));
        }));
        if (!actors.length) $('feedTrendingList').replaceChildren(make('li', { textContent: '아직 없습니다.' }));
    }

    async function loadAdmin() {
        admin = await api('feed-admin', {});
        $('feedSources').textContent = `수집할 목록 ${count(admin.sources.filter(({ collector }) => collector !== 'kone').length)}개 (코네 제외)`;
        drawPending();
        drawConflicts();
        drawEmpty();
    }

    const nameOf = (ja) => pager.actorBy.get(ja)?.ko || ja;
    const ltxBadge = () => make('span', { className: 'badge ltx', textContent: 'LTX' });
    // #배우명, #품번: 누르면 그것만 거른 홈 피드
    const actorTag = (ja) => button(`#${nameOf(ja)}`, () => home({ actor: ja }), { className: 'hash', title: ja });
    function codeTag(code) {
        const work = pager.workBy.get(code);
        const tag = button(`#${code}`, () => home({ code }), { className: 'hash', title: work?.ko || work?.ja || code });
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

    function enlarge(paths, path, name) {
        photos = paths.map(src => ({ src, name }));
        at = Math.max(0, paths.indexOf(path));
        turn(0);
        $('feedViewer').showModal();
    }
    function turn(step) {
        at = (at + step + photos.length) % photos.length;
        // 움짤은 video, 사진은 img에 보인다(갤러리 안에서도 자동 재생).
        const clip = isClip(photos[at].src);
        $('feedPhoto').hidden = clip;
        $('feedClip').hidden = !clip;
        if (clip) $('feedClip').src = imageUrl(photos[at].src);
        else {
            $('feedClip').removeAttribute('src');
            $('feedPhoto').src = imageUrl(photos[at].src);
        }
        $('feedPhoto').alt = `${photos[at].name} 사진`;
        $('feedPhotoCount').textContent = `${photos[at].name} ${at + 1}/${photos.length}`;
        $('feedPrev').hidden = $('feedNext').hidden = photos.length < 2;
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
        const open = button('', () => enlarge(all.filter(path => !broken.has(path)), live()[index], name), { className: 'open', ariaLabel: `${name} 사진 크게 보기` }, ...slides);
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

    // 머리(사이트 · N시간 전 · 분류), 본문(첫 메모, 제목, 요약, 해시태그), 큰 이미지, 정리, 아래 줄(반응, 확인, 만료, 저장)
    function postCard(post) {
        const digestOf = (kind, value) => post.digests?.find(item => item.kind === kind && item.value === value);
        const digested = [...post.actors.map(ja => ['배우', ja]), ...post.codes.map(code => ['품번', code])].map(([kind, value]) => digestOf(kind, value)).filter(Boolean);
        const memo = digested.find(item => item.memo)?.memo;
        const card = make('article', { className: 'card post' },
            make('header', {}, make('strong', { textContent: post.site }),
                make('small', { textContent: [timeAgo(post.date), post.category].filter(Boolean).join(' · '), title: post.date }), post.ltx && ltxBadge(),
                post.request && make('span', { className: 'badge', textContent: '요청', title: '복구·요청 글입니다. 같은 품번의 다른 글이 있으면 홈에서는 숨깁니다.' })),
            memo && make('p', { className: 'lead', textContent: memo }),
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
            same && pager.filter?.code !== same.code && button(`같은 품번(${same.code}) 글 ${same.count}개 더`, () => home({ code: same.code }), { className: 'tag' }),
            gallery(galleryOf(post, pager.workBy), name, galleryOf(post, pager.workBy, Infinity)),
            digested.length > 0 && make('ul', { className: 'digests', ariaLabel: '배우·품번 정리' }, ...digested.slice(0, TAGS).map(digestItem)),
            fold(`정리 ${digested.length - TAGS}건 더 보기`, digested.slice(TAGS), digestItem),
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
            save.title = post.saved ? '저장을 취소합니다' : '저장 메뉴에 모아 둡니다';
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
    function digestItem({ kind, value, memo, summary, marks }) {
        return make('li', {},
            make('div', { className: 'tags' }, kind === '배우' ? actorTag(value) : codeTag(value), memo && make('span', { className: 'memo', textContent: memo, title: memo })),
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
                await loadAdmin();
                home(pager.filter);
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
        $('feedEmpty').firstElementChild.textContent = `배우·품번을 찾지 못한 글 ${empty.length}개`;
        $('feedEmpty').lastElementChild.replaceChildren(...empty.map(({ url, title, site, date }) => make('li', {},
            link(title || url, url), make('small', { textContent: [site, date?.slice(0, 10)].filter(Boolean).join(' · ') }))));
    }

    const collect = () => job(async (each) => {
        if (!admin) await loadAdmin();
        const sources = admin.sources.filter(({ collector }) => collector !== 'kone');
        const errors = [];
        let empty = 0;
        let read = 0;
        let failed = 0;
        await each(sources, async ({ url, name }, label) => {
            say(`${name} 새 글을 가져오는 중 (${label}). 목록 하나에 몇 분 걸릴 수 있습니다.`);
            try {
                const result = await api('feed-collect', { url, pages: 1 });
                read += result.read ?? 0;
                failed += result.failed.length;
                empty += result.empty?.length ?? 0;
            } catch (err) {
                errors.push(`${name}: ${err.message}`);
            }
        });
        await loadAdmin();
        home(pager.filter);
        say(sources.length ? `새 글 ${read}개를 가져왔습니다. 실패 ${failed + errors.length}건${errors.length ? ` (읽지 못한 목록 ${errors.join(' / ')})` : ''}.${empty ? ` 배우·품번을 찾지 못한 글 ${empty}개.` : ''}` : '가져올 목록이 없습니다.', failed + errors.length > 0);
    });

    const reload = () => job(async () => {
        home(pager.filter);
        await Promise.all([loadTrending(), admin && loadAdmin()]);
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

    $('feedMenu').replaceChildren(...PANES.map(([id, label]) => {
        const node = button(label, () => (id === 'feedHome' ? home() : go(id)));
        node.dataset.pane = id;
        return node;
    }));
    $('feedFilterClear').onclick = () => home();
    $('feedCollect').onclick = collect;
    $('feedReload').onclick = reload;
    $('feedPrev').onclick = () => turn(-1);
    $('feedNext').onclick = () => turn(1);
    $('feedViewerClose').onclick = () => $('feedViewer').close();
    $('feedViewer').addEventListener('close', () => $('feedClip').removeAttribute('src'));
    $('feedViewer').onkeydown = ({ key }) => { if (key === 'ArrowLeft') turn(-1); else if (key === 'ArrowRight') turn(1); };
    return {
        show() {
            if (started) return;
            started = true;
            // 보기 전용 PC: 수집 관리 메뉴와 저장·팔로우 버튼을 숨긴다(서버도 막음).
            viewer.then((on) => {
                if (!on) return;
                $('feed').classList.add('viewer');
                $('feedMenu').querySelector('[data-pane=feedAdmin]')?.remove();
            });
            home();
            openHash();   // 주소가 #actor=이면 곧바로 그 배우 프로필
            loadTrending().catch(err => say(err.message, true));
            loadOppaiProgress().catch(() => {});   // 진행 표시는 못 받아도 알리지 않는다.
            setInterval(() => loadOppaiProgress().catch(() => {}), 30000);
        },
        refresh,
        openHash,
        get started() { return started; },
    };
}
