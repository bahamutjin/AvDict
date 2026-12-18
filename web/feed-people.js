// 피드의 배우 목록·배우 프로필·저장·팔로우 화면. 글과 이름은 외부 사이트 자료라서 textContent로만 넣는다.
// ctx = { api(path, body) → Promise(json), postCard(post, index) → HTMLElement, showHome(filter), openOppai(ja), cache?: { read(key), write(key, data) } }
import { activeLabel, bodyTags, castKind, imageUrl, isWebUrl, latestRanks, mainPhoto, patchList, postFor, rankLabel } from './feed-tab.js';
import { parseSizes, sizesLabel } from './body-tags.js';

// ---- 순수 함수(DOM 없이 시험한다) ----

export const SORTS = [['recent', '최근 언급 순'], ['followed', '팔로우한 배우'], ['missing', '부족한 순']];
export const SAVED_TABS = [['saved', '저장한 글'], ['followed', '팔로우 피드']];
export const ACTOR_LIMIT = 40;
export const POST_LIMIT = 20;

// 고른 탭의 /api/feed-posts 거르기. 모르는 탭이면 저장한 글
export const savedFilter = (tab) => (tab === 'followed' ? { followed: true } : { saved: true });
// 고른 몸매 태그 목록에서 tag를 넣거나 뺀다(여러 개를 고르면 모두 붙는 배우만).
export const toggleTag = (tags, tag) => (tags.includes(tag) ? tags.filter(item => item !== tag) : [...tags, tag]);
// 모르는 정렬이면 최근 언급 순
export const sortOf = (value) => (SORTS.some(([key]) => key === value) ? value : SORTS[0][0]);

// 부족한 정보 종류 [키, 이름]. 카드 배지는 '한국어명 없음'처럼 쓴다.
export const GAPS = [['ko', '한국어명'], ['cup', '컵'], ['photo', '사진']];
const GAP_NAMES = new Map(GAPS);
export const gapLabel = (key) => `${GAP_NAMES.get(key)} 없음`;
// 배우에게 없는 정보의 키 목록. 추정 한국어명(isGuessedKo)도 있는 것으로 친다. 컵은 쓰리사이즈에 컵이 없으면 없음.
export const gapsOf = (actor) => [
    !String(actor.ko ?? '').trim() && 'ko',
    !parseSizes(actor.sizes ?? '')?.cup && 'cup',
    !mainPhoto(actor.images ?? []) && 'photo',
].filter(Boolean);
// 부족한 배우만, 빠진 개수 많은 순. 같으면 받은 순서(최근 언급 순) 그대로. gap을 주면 그 정보가 없는 배우만
export function missingList(actors, gap = '') {
    return actors.map((actor, i) => ({ actor, i, gaps: gapsOf(actor) }))
        .filter(({ gaps }) => gaps.length && (!gap || gaps.includes(gap)))
        .sort((a, b) => b.gaps.length - a.gaps.length || a.i - b.i)
        .map(({ actor }) => actor);
}
// 종류별 부족한 배우 수 { all, ko, cup, photo }
export function gapCounts(actors) {
    const counts = { all: 0, ...Object.fromEntries(GAPS.map(([key]) => [key, 0])) };
    for (const actor of actors) {
        const gaps = gapsOf(actor);
        if (gaps.length) counts.all++;
        for (const key of gaps) counts[key]++;
    }
    return counts;
}
// 배우 프로필로 바로 가는 주소의 # 부분. 예: #actor=%E7%9B%B8...
export const actorHash = (ja) => `#actor=${encodeURIComponent(ja)}`;
export function actorFromHash(hash = '') {
    const m = String(hash).match(/^#actor=(.+)$/);
    if (!m) return '';
    try {
        return decodeURIComponent(m[1]).trim();
    } catch {
        return '';
    }
}

// 프로필 표 줄 [이름, 값]. 빈 값은 뺀다. 키가 숫자만이면 cm를 붙인다.
export function profileRows(actor) {
    const height = String(actor.height ?? '').trim();
    const active = actor.active ? activeLabel(actor.active).replace(/^활동 /, '') : '';
    return [
        ['쓰리사이즈', actor.sizes], ['생년월일', actor.birth], ['키', /^\d+(\.\d+)?$/.test(height) ? `${height}cm` : height],
        ['데뷔일', actor.debut], ['레이블', actor.label], ['소속사', actor.agency], ['출신', actor.home], ['활동 기간', active],
    ].map(([label, value]) => [label, String(value ?? '').trim()]).filter(([, value]) => value);
}

// 예전 활동명과 다른 표기를 한 줄씩. 예: 예전 활동명: 사이카(彩花), 別名
export function nameLines(actor) {
    const kinds = [['예전 활동명', '예전 활동명'], ['표기 차이', '다른 표기']];
    return kinds.map(([kind, label]) => [label, (actor.names ?? []).filter(name => name.kind === kind)])
        .filter(([, names]) => names.length)
        .map(([label, names]) => `${label}: ${names.map(({ ja, ko }) => (label === '예전 활동명' && ko ? `${ko}(${ja})` : ja)).join(', ')}`);
}

// 웹 주소인 SNS만. 이름은 종류와 역할(예: X 서브)
export const snsLinks = (actor) => (actor.sns ?? []).filter(({ url }) => isWebUrl(url ?? ''))
    .map(({ kind, account, url, role }) => ({ label: [kind, role].filter(Boolean).join(' ') || url, url, title: account ?? '' }));

// 한국어명을 가나 읽기 규칙이나 AI로 추정해 채웠으면(배우정보 source) 이름 옆에 '추정'을 붙인다.
export const GUESS_SOURCES = ['(읽기 변환)', '(AI 발음)'];
export const isGuessedKo = (actor) => Boolean(actor?.ko) && GUESS_SOURCES.includes(actor.koSource);

// 배우 프로필의 가슴 요약 줄 [이름, 값]. 빈 값은 뺀다. 가슴 정보가 없으면 빈 목록
export function oppaiLines(oppai) {
    if (!oppai) return [];
    const ratio = oppai.naturalRatio === null || oppai.naturalRatio === undefined ? '' : `${Math.round(oppai.naturalRatio * 100)}% (${oppai.natural}:${oppai.fake})`;
    return [['크기', oppai.size], ['모양', oppai.shape], ['천연 비율', ratio], ['종합 평점', Number.isFinite(oppai.score) ? `${oppai.score.toFixed(1)} / 5` : '']]
        .filter(([, value]) => value);
}

// 이름 아래 작은 줄: 일본어명(한국어명이 있을 때), 로마자
export const subName = (actor) => [actor.ko && actor.ja, actor.roman].filter(Boolean).join(' · ');
export const recentLabel = (actor) => `최근 30일 글 ${(actor.recent ?? 0).toLocaleString('ko')}개`;

// 출연작: 발매일 새로운 순, 날짜가 없으면 뒤로, 같으면 품번 순
export const sortWorks = (works) => [...works].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || (a.code ?? '').localeCompare(b.code ?? ''));

// 팬 반응의 X 게시물: 본인 글을 앞에
export const sortReactionPosts = (posts) => [...posts].sort((a, b) => Number(Boolean(b.own)) - Number(Boolean(a.own)));

// 묶음을 차례로 읽는다. load(before) → { items, next }. key로 겹친 것은 뺀다.
// reset하면 처음부터 다시 읽고, 늦게 온 옛 응답은 버린다.
export function createListPager(load, key = (item) => item) {
    let round = 0;
    const seen = new Set();
    const pager = {
        items: [], next: undefined, loading: false,
        done: () => pager.next === null,
        get round() { return round; },
        reset() {
            round++;
            seen.clear();
            Object.assign(pager, { items: [], next: undefined, loading: false });
        },
        // 받은 것을 이것으로 바꾼다(화면 보관본이나 새로 받은 첫 쪽). 이어 읽기는 next부터
        seed(items, next) {
            seen.clear();
            for (const item of items) seen.add(key(item));
            Object.assign(pager, { items: [...items], next: next ?? null });
        },
        // 새로 받은 것. 더 읽을 것이 없거나 읽는 중이거나 reset됐으면 null
        async more() {
            if (pager.loading || pager.done()) return null;
            const mine = round;
            pager.loading = true;
            try {
                const { items = [], next } = await load(pager.next ?? null);
                if (mine !== round) return null;
                const fresh = items.filter(item => !seen.has(key(item)) && seen.add(key(item)));
                pager.items.push(...fresh);
                // 같은 커서가 다시 오면 끝으로 본다(무한 반복 막기).
                pager.next = next && next !== pager.next ? next : null;
                return fresh;
            } finally {
                if (mine === round) pager.loading = false;
            }
        },
    };
    return pager;
}

// ---- 화면 ----

const STYLE = `
#feed .fp-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px}
#feed .fp-bar button{min-height:34px;padding:0 14px;border-radius:var(--pill);background:var(--field);color:var(--ink);border:1px solid var(--line)}
#feed .fp-bar button[aria-pressed=true]{background:var(--main);border-color:var(--main);color:var(--on);font-weight:600}
#feed .fp-note{margin:0 0 12px;color:var(--soft)}
#feed .fp-guess{color:var(--soft);font-size:12px;font-weight:400}
#feed .fp-end{height:1px}
#feed .fp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(170px*var(--grid-scale,1))),1fr));gap:14px}
#feed .fp-user{display:flex;flex-direction:column;align-items:center;gap:6px;padding:16px 10px;text-align:center;background:var(--bg);border:1px solid var(--line);border-radius:var(--radius);overflow-wrap:anywhere}
#feed .fp-user>button.fp-open{display:flex;flex-direction:column;align-items:center;gap:4px;width:100%;min-height:0;padding:0;background:none;border:0;color:var(--ink)}
#feed .fp-face{display:grid;place-items:center;flex:none;width:calc(96px*var(--card-scale,1));height:calc(96px*var(--card-scale,1));border-radius:var(--pill);object-fit:cover;background:var(--field);color:var(--soft);overflow:hidden}
#feed .fp-face.big{width:150px;height:150px;font-size:40px}
#feed .fp-user strong{font-size:calc(16px*var(--card-scale,1))}#feed .fp-user small{display:block;color:var(--soft);font-size:calc(13px*var(--card-scale,1))}
#feed .fp-follow{min-height:32px;padding:0 16px;font-size:14px;border-radius:var(--pill);background:var(--main);border:1px solid var(--main);color:var(--on);font-weight:600}
#feed .fp-follow[aria-pressed=true]{background:var(--bg);color:var(--main)}
#feed .fp-back{min-height:32px;margin-bottom:12px;background:none;border-color:transparent;color:var(--main)}
#feed .fp-head{display:flex;flex-wrap:wrap;gap:20px;align-items:center;margin-bottom:16px}
#feed .fp-head h2{margin:0;font-size:24px}#feed .fp-head p{margin:2px 0;color:var(--soft)}
#feed .fp-head .fp-who{display:flex;flex-direction:column;gap:6px;flex:1 1 240px;min-width:0;overflow-wrap:anywhere}
#feed .fp-links{display:flex;flex-wrap:wrap;gap:6px}
#feed .fp-links a,#feed .fp-badge{display:inline-block;padding:2px 10px;font-size:13px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--pill);text-decoration:none}
#feed .fp-block{margin:0 0 20px}#feed .fp-block>h3{margin:0 0 8px;font-size:16px}
#feed .fp-table{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 16px;margin:0;padding:12px 14px;background:var(--field);border-radius:var(--radius)}
#feed .fp-table dt{color:var(--soft)}#feed .fp-table dd{margin:0;overflow-wrap:anywhere}
#feed .fp-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:6px}
#feed .fp-gallery button{display:block;min-height:0;padding:0;aspect-ratio:3/4;border:0;border-radius:var(--radius);background:var(--field);overflow:hidden}
#feed .fp-gallery img{display:block;width:100%;height:100%;object-fit:cover}
#feed .fp-reaction p{margin:0 0 8px;white-space:pre-line}#feed .fp-reaction h4{margin:8px 0 4px;font-size:14px;color:var(--soft)}
#feed .fp-reaction ul{margin:8px 0 0;padding:0;list-style:none}#feed .fp-reaction li{padding:8px 0;border-top:1px solid var(--line)}
#feed .fp-reaction small,#feed .fp-work small{display:block;color:var(--soft);font-size:13px}#feed .fp-reaction a{color:inherit}
#feed .fp-works{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(150px*var(--grid-scale,1))),1fr));gap:12px}
#feed .fp-work{display:flex;flex-direction:column;gap:4px;min-height:0;padding:0 0 8px;text-align:left;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;overflow-wrap:anywhere}
#feed .fp-work .fp-cover{display:grid;place-items:center;width:100%;aspect-ratio:3/2;background:var(--field);color:var(--soft)}
#feed .fp-work img{width:100%;height:100%;object-fit:cover}
#feed .fp-work strong,#feed .fp-work span,#feed .fp-work small{padding:0 8px}
#feed .fp-work span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:14px}
#feed .fp-gaps{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}
#feed .fp-gaps .fp-badge{font-size:calc(12px*var(--card-scale,1));color:var(--soft)}
#feed .fp-copy{min-height:28px;padding:0 10px;font-size:calc(13px*var(--card-scale,1));border-radius:var(--pill);background:var(--field);color:var(--ink);border:1px solid var(--line)}
#feed .fp-oppai{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start;padding:12px 14px;background:var(--field);border-radius:var(--radius);font-size:calc(15px*var(--card-scale,1))}
#feed .fp-oppai img{width:calc(220px*var(--card-scale,1));max-width:100%;aspect-ratio:2/1;object-fit:cover;border-radius:var(--radius);background:var(--bg)}
#feed .fp-oppai .fp-table{padding:0;background:none;flex:1 1 180px}
#feed .fp-oppai .fp-back{margin:0}
#feed .fp-posts{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;max-width:640px}
#feed .fp-cards{display:grid;grid-template-columns:repeat(var(--cols,2),minmax(0,1fr));gap:16px;align-items:start}
#feed[data-columns="1"] .fp-cards{max-width:900px;margin:0 auto}
#feed .fp-viewer{width:min(1100px,94vw);padding:16px;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:var(--radius)}
#feed .fp-viewer::backdrop{background:rgb(0 0 0/.7)}
#feed .fp-viewer img{display:block;width:100%;height:min(76vh,900px);object-fit:contain}
#feed .fp-viewer .fp-bar{justify-content:center;margin:12px 0 0}
@media(max-width:720px){#feed .fp-grid{grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}#feed .fp-cards{grid-template-columns:minmax(0,1fr)}#feed .fp-face.big{width:110px;height:110px}}
`;

function addStyle() {
    if (document.getElementById('feed-people-style')) return;
    document.head.append(Object.assign(document.createElement('style'), { id: 'feed-people-style', textContent: STYLE }));
}

const make = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child || child === 0));
    return node;
};
const button = (textContent, onclick, props, ...children) => make('button', { type: 'button', textContent, onclick, ...props }, ...children);
const link = (textContent, url, props) => (isWebUrl(url ?? '') ? make('a', { textContent, href: url, target: '_blank', rel: 'noreferrer', ...props }) : make('span', { textContent, ...props }));
const block = (title, ...children) => make('section', { className: 'fp-block' }, make('h3', { textContent: title }), ...children);
const guessTag = (actor) => isGuessedKo(actor) && make('span', { className: 'fp-guess', textContent: ' 추정', title: '읽기나 AI로 추정한 한국어명' });

// 원형 사진. 없거나 불러오지 못하면 ?
function face(images, big = false) {
    const className = `fp-face${big ? ' big' : ''}`;
    const blank = () => make('span', { className, textContent: '?', ariaHidden: 'true' });
    const path = mainPhoto(images ?? []);
    if (!path) return blank();
    return make('img', { className, loading: 'lazy', alt: '', src: imageUrl(path), onerror: ({ target }) => target.replaceWith(blank()) });
}

// 팔로우 버튼. 누르면 서버에 알리고 응답의 on으로 표시한다.
function followButton(ctx, actor, onError) {
    const node = button('', async () => {
        node.disabled = true;
        try {
            actor.followed = Boolean((await ctx.api('/api/feed-follow', { kind: '배우', value: actor.ja, on: !actor.followed })).on);
            show();
        } catch (err) {
            onError(err);
        } finally {
            node.disabled = false;
        }
    }, { className: 'fp-follow' });
    const show = () => {
        node.ariaPressed = String(Boolean(actor.followed));
        node.textContent = actor.followed ? '팔로잉' : '팔로우';
        node.title = actor.followed ? '팔로우를 취소합니다' : '이 배우의 새 글을 팔로우 피드에서 봅니다';
    };
    show();
    return node;
}

// 목록 끝이 보이면 more를 부른다. 다 읽으면 그만 지켜본다.
function watchEnd(end, more) {
    const observer = new IntersectionObserver((entries) => { if (entries.some(entry => entry.isIntersecting)) more(); }, { rootMargin: '600px' });
    return {
        again(done) {
            observer.unobserve(end);
            if (!done) observer.observe(end);
        },
    };
}

// 사진 크게 보기 창(section마다 하나)
function makeViewer(section) {
    let photos = [];
    let at = 0;
    const img = make('img', { alt: '' });
    const label = make('span');
    const prev = button('◀ 이전', () => turn(-1));
    const next = button('다음 ▶', () => turn(1));
    const dialog = make('dialog', { className: 'fp-viewer' }, img, make('div', { className: 'fp-bar' }, prev, label, next, button('닫기', () => dialog.close())));
    dialog.onkeydown = ({ key }) => { if (key === 'ArrowLeft') turn(-1); else if (key === 'ArrowRight') turn(1); };
    section.append(dialog);
    function turn(step) {
        at = (at + step + photos.length) % photos.length;
        img.src = imageUrl(photos[at].path);
        img.alt = `${photos[at].name} 사진`;
        label.textContent = `${photos[at].name} ${at + 1}/${photos.length}`;
        prev.hidden = next.hidden = photos.length < 2;
    }
    return (paths, index, name) => {
        photos = paths.map(path => ({ path, name }));
        at = index;
        turn(0);
        dialog.showModal();
    };
}

// ---- 배우 목록과 프로필 ----

const people = new WeakMap();   // section → 화면 상태

function setupPeople(section, ctx) {
    let state = people.get(section);
    if (state) {
        state.ctx = ctx;
        return state;
    }
    addStyle();
    const list = make('div', { className: 'fp-list' });
    const profile = make('div', { className: 'fp-profile', hidden: true });
    const sorts = make('div', { className: 'fp-bar', role: 'group', ariaLabel: '배우 정렬' });
    const gapBar = make('div', { className: 'fp-bar', role: 'group', ariaLabel: '부족한 정보 고르기', hidden: true });
    const note = make('p', { className: 'fp-note' });
    const grid = make('div', { className: 'fp-grid' });
    const end = make('div', { className: 'fp-end' });
    list.append(make('h2', { textContent: '배우' }), sorts, gapBar, note, grid, end);
    section.replaceChildren(list, profile);
    state = { ctx, list, profile, sorts, gapBar, note, grid, sort: 'recent', body: [], gap: '', gapsLoad: null, started: false, opening: 0, region: [] };
    state.enlarge = makeViewer(section);
    state.load = async (before) => {
        if (state.sort === 'missing') return missingPage(state, before);
        const cached = isPlain(state) && before === null;   // 최근 언급 순 첫 쪽(몸매 거르기 없음)만 화면 보관
        const result = await state.ctx.api('/api/feed-actors', { before, limit: ACTOR_LIMIT, sort: state.sort, body: state.body });
        if (cached) state.ctx.cache?.write('actors', result);
        return { items: result.actors ?? [], next: result.next };
    };
    state.pager = createListPager(state.load, actor => actor.ja);
    state.end = watchEnd(end, () => moreActors(state));
    sorts.append(...SORTS.map(([value, label]) => button(label, () => sortActors(state, value), { value })));
    gapBar.append(...[['', '전체'], ...GAPS].map(([value, label]) => button(label, () => chooseGap(state, value), { value })));
    people.set(section, state);
    return state;
}

function sortActors(state, value) {
    state.sort = sortOf(value);
    for (const node of state.sorts.querySelectorAll('button')) node.ariaPressed = String(node.value === state.sort);
    state.gapBar.hidden = state.sort !== 'missing';
    state.gapsLoad = null;   // 부족한 순을 다시 고르거나 태그를 바꾸면 새로 읽는다.
    for (const node of state.sorts.querySelectorAll('.fp-body')) node.remove();
    // 다른 화면(요즘 뜨는 배우)이 고른 태그를 표시하도록 알린다.
    state.list.parentElement.dispatchEvent(new CustomEvent('bodytags', { detail: state.body }));
    state.sorts.append(...state.body.map(tag => button(`${tag} ✕`, () => { state.body = toggleTag(state.body, tag); sortActors(state, state.sort); },
        { className: 'fp-body', ariaPressed: 'true', title: `${tag} 거르기를 끕니다` })));
    state.pager.reset();
    state.grid.replaceChildren();
    state.region = [];
    firstActors(state);
}

const isPlain = (state) => state.sort === 'recent' && !state.body.length;
const actorEntry = (state) => (actor) => ({ key: actor.ja, sig: JSON.stringify(actor), item: actor, node: actorCard(state, actor) });

// 최근 언급 순 첫 쪽은 지난 보관본을 바로 그리고, 뒤에서 새로 받아 바뀐 카드만 고친다.
// 그대로인 카드는 노드를 건드리지 않아 스크롤 위치가 남는다. 다음 쪽을 이미 읽었으면 밀려난 카드는 지우지 않는다.
async function firstActors(state) {
    const { pager, ctx } = state;
    const round = pager.round;
    const saved = isPlain(state) && ctx.cache ? await ctx.cache.read('actors') : null;
    if (round !== pager.round) return;
    if (!saved?.actors?.length) return moreActors(state);
    pager.seed(saved.actors, saved.next);
    state.region = saved.actors.map(actorEntry(state));
    state.grid.append(...state.region.map(({ node }) => node));
    drawNote(state);
    let fresh;
    try {
        fresh = await state.load(null);
    } catch (err) {
        if (round === pager.round) state.note.textContent = `배우 목록을 새로 읽지 못해 지난 화면을 보여 줍니다. (${err.message})`;
        return;
    }
    if (round !== pager.round) return;
    const tail = pager.items.slice(state.region.length);
    const extended = tail.length > 0;
    const tailKeys = new Set(tail.map(actor => actor.ja));
    state.region = patchList(state.grid, state.region, fresh.items.filter(actor => !tailKeys.has(actor.ja)).map(actor => ({ key: actor.ja, sig: JSON.stringify(actor), item: actor })),
        (actor) => actorCard(state, actor), { keep: extended });
    pager.seed([...state.region.map(({ item }) => item), ...tail], extended ? pager.next : fresh.next);
    drawNote(state);
}

// 부족한 순: 언급된 배우를 모두 읽어(최근 언급 순) 부족한 배우만 남기고, ACTOR_LIMIT명씩 보인다.
// 서버(/api/feed-actors)는 이 정렬을 모르므로 최근 언급 순 쪽을 끝까지 받는다. 고른 몸매 태그는 함께 건다.
async function missingPage(state, before) {
    const body = state.body;
    state.gapsLoad ??= (async () => {
        const all = [];
        let next = null;
        do {
            const page = await state.ctx.api('/api/feed-actors', { before: next, limit: 80, sort: 'recent', body });
            all.push(...(page.actors ?? []));
            next = page.next ?? null;
            state.note.textContent = `배우 ${all.length.toLocaleString('ko')}명을 확인했습니다. 계속 읽는 중입니다.`;
        } while (next !== null);
        return all;
    })().catch((err) => { state.gapsLoad = null; throw err; });
    const all = await state.gapsLoad;
    showGapCounts(state, all);
    const list = missingList(all, state.gap);
    state.gapTotal = { shown: list.length, checked: all.length };
    const start = Number(before) || 0;
    return { items: list.slice(start, start + ACTOR_LIMIT), next: start + ACTOR_LIMIT < list.length ? start + ACTOR_LIMIT : null };
}

// 부족한 정보 버튼에 인원수를 붙인다. 예: 한국어명 없음 12명
function showGapCounts(state, all) {
    const counts = gapCounts(all);
    for (const node of state.gapBar.querySelectorAll('button')) {
        const label = node.value ? gapLabel(node.value) : '전체';
        node.textContent = `${label} ${(counts[node.value || 'all'] ?? 0).toLocaleString('ko')}명`;
        node.ariaPressed = String(node.value === state.gap);
    }
}

// 부족한 정보 하나만 골라 본다(이미 읽은 목록에서 다시 거른다).
function chooseGap(state, gap) {
    state.gap = gap;
    for (const node of state.gapBar.querySelectorAll('button')) node.ariaPressed = String(node.value === gap);
    state.pager.reset();
    state.grid.replaceChildren();
    moreActors(state);
}

async function moreActors(state) {
    const { pager, note, grid } = state;
    const first = !pager.items.length;
    if (first) note.textContent = '배우 목록을 읽는 중입니다.';
    let actors;
    try {
        actors = await pager.more();
    } catch (err) {
        note.textContent = `배우 목록을 읽지 못했습니다. (${err.message})`;
        return;
    }
    if (!actors) return;
    const entries = actors.map(actorEntry(state));
    if (first) state.region = entries;
    grid.append(...entries.map(({ node }) => node));
    drawNote(state);
}

// 배우 수와 끝 표시. 끝이 아니면 목록 끝을 다시 지켜본다.
function drawNote(state) {
    const { pager, note } = state;
    note.textContent = !pager.items.length
        ? (state.sort === 'followed' ? '팔로우한 배우가 없습니다. 배우 카드의 팔로우를 누르세요.'
            : state.sort === 'missing' ? '정보가 부족한 배우가 없습니다.' : '보여 줄 배우가 없습니다.')
        : state.sort === 'missing'
            ? `정보가 부족한 배우 ${state.gapTotal.shown.toLocaleString('ko')}명(언급된 배우 ${state.gapTotal.checked.toLocaleString('ko')}명 중) · ${pager.items.length.toLocaleString('ko')}명 보는 중${pager.done() ? ' · 끝까지 봤습니다' : ''}`
            : `배우 ${pager.items.length.toLocaleString('ko')}명${pager.done() ? ' · 끝까지 봤습니다' : ''}`;
    state.end.again(pager.done());
}

function actorCard(state, actor) {
    const name = actor.ko || actor.ja;
    const tags = bodyTags(actor.sizes);
    const gaps = state.sort === 'missing' ? gapsOf(actor) : [];
    // 태그는 눌러서 거르므로 프로필 버튼 밖에 둔다(버튼 안에 버튼을 넣을 수 없다).
    return make('article', { className: 'fp-user' },
        button('', () => openActor(state.list.parentElement, state.ctx, actor.ja), { className: 'fp-open', title: `${name} 프로필 보기` },
            face(actor.images), make('strong', { textContent: name }, guessTag(actor)), actor.ko && make('small', { textContent: actor.ja }),
            sizesLabel(actor.sizes) && make('small', { textContent: sizesLabel(actor.sizes) })),
        tags.length > 0 && make('span', { className: 'body' }, ...tags.map(tag => bodyButton(state, tag, actor.sizes))),
        gaps.length > 0 && make('span', { className: 'fp-gaps' }, ...gaps.map(key => make('span', { className: 'fp-badge', textContent: gapLabel(key) }))),
        make('small', { className: 'fp-recent', textContent: `${recentLabel(actor)}${actor.hot ? ' 🔥' : ''}` }),
        followButton(state.ctx, actor, (err) => { state.note.textContent = `팔로우를 바꾸지 못했습니다. (${err.message})`; }),
        gaps.length > 0 && copyButton(actor.ja, (text) => { state.note.textContent = text; }));
}

// 배우 프로필 주소(현재 페이지 + #actor=일본어명). Claude에게 넘겨 고쳐 달라고 할 때 쓴다.
const actorAddress = (ja) => `${location.origin}${location.pathname}${actorHash(ja)}`;
function copyButton(ja, say) {
    return button('주소 복사', async () => {
        const url = actorAddress(ja);
        try {
            await navigator.clipboard.writeText(url);
            say(`주소를 복사했습니다: ${url}`);
        } catch {
            say(`복사하지 못했습니다. 이 주소를 직접 복사하세요: ${url}`);
        }
    }, { className: 'fp-copy', title: `${ja} 프로필로 바로 가는 주소를 복사합니다` });
}
// 주소의 #actor=를 바꾼다(새 기록을 남기지 않음). ja가 비면 지운다.
function setHash(ja) {
    if (actorFromHash(location.hash) === ja || (!ja && !location.hash)) return;
    history.replaceState(null, '', ja ? actorHash(ja) : `${location.pathname}${location.search}`);
}

function showList(state) {
    setHash('');
    state.profile.hidden = true;
    state.list.hidden = false;
    if (!state.started) {
        state.started = true;
        sortActors(state, state.sort);
    }
}

// 배우 목록. 처음 부를 때 최근 언급 순으로 읽는다. 다시 부르면 목록으로 돌아온다.
// 처음 부를 때 주소에 #actor=가 있으면 그 배우 프로필을 연다.
export function mountPeople(section, ctx) {
    const state = setupPeople(section, ctx);
    const ja = !state.started && actorFromHash(location.hash);
    if (ja) {
        state.started = true;
        sortActors(state, state.sort);
        openActor(section, ctx, ja);
        return;
    }
    showList(state);
}

// 몸매 태그를 거르기에 넣거나 빼고 배우 목록을 보인다(카드·프로필·요즘 뜨는 배우의 태그를 눌렀을 때).
export function showBodyTag(section, ctx, tag) {
    const state = setupPeople(section, ctx);
    state.body = toggleTag(state.body, tag);
    state.started = true;
    showList(state);
    sortActors(state, state.sort);
}
const bodyButton = (state, tag, sizes) => button(tag, () => showBodyTag(state.list.parentElement, state.ctx, tag), {
    className: 'badge mark', ariaPressed: String(state.body.includes(tag)),
    title: `${sizes} · ${state.body.includes(tag) ? `${tag} 거르기 끄기` : `${tag} 배우만 보기(고른 태그와 함께)`}` });

// 배우 프로필을 목록 대신 보인다. "← 배우 목록"으로 돌아간다.
export async function openActor(section, ctx, ja) {
    const state = setupPeople(section, ctx);
    const mine = ++state.opening;
    const back = button('← 배우 목록', () => showList(state), { className: 'fp-back' });
    setHash(ja);
    state.list.hidden = true;
    state.profile.hidden = false;
    state.profile.replaceChildren(back, make('p', { className: 'fp-note', textContent: `${ja} 프로필을 읽는 중입니다.` }));
    let data;
    try {
        data = await ctx.api('/api/feed-actor', { ja });
    } catch (err) {
        if (mine === state.opening) state.profile.replaceChildren(back, make('p', { className: 'fp-note', textContent: `프로필을 읽지 못했습니다. (${err.message})` }));
        return;
    }
    if (mine !== state.opening) return;
    if (!data?.actor) {
        state.profile.replaceChildren(back, make('p', { className: 'fp-note', textContent: `${ja} 배우 자료가 없습니다.` }));
        return;
    }
    state.profile.replaceChildren(back, ...profileView(state, data));
    state.profile.scrollIntoView?.({ block: 'start' });
}

function profileView(state, { actor, works = [], posts = [] }) {
    const { ctx } = state;
    const name = actor.ko || actor.ja;
    const status = make('p', { className: 'fp-note', hidden: true });
    const fail = (err) => { status.hidden = false; status.textContent = `팔로우를 바꾸지 못했습니다. (${err.message})`; };
    const sns = snsLinks(actor);
    const rows = profileRows(actor);
    const paths = [...new Set((actor.images ?? []).map(({ path }) => path).filter(Boolean))];
    const ranks = latestRanks(actor.ranks ?? []);

    const head = make('header', { className: 'fp-head' }, face(actor.images, true), make('div', { className: 'fp-who' },
        make('h2', { textContent: `${name}${actor.hot ? ' 🔥' : ''}` }, guessTag(actor)),
        subName(actor) && make('p', { textContent: subName(actor) }),
        ...nameLines(actor).map(text => make('p', { textContent: text })),
        bodyTags(actor.sizes).length > 0 && make('span', { className: 'body' }, ...bodyTags(actor.sizes).map(tag => bodyButton(state, tag, actor.sizes))),
        make('div', { className: 'fp-links' }, followButton(ctx, actor, fail),
            copyButton(actor.ja, (text) => { status.hidden = false; status.textContent = text; })),
        sns.length > 0 && make('div', { className: 'fp-links', ariaLabel: 'SNS' }, ...sns.map(({ label, url, title }) => link(label, url, { title })))));

    const gallery = paths.length > 0 && block(`사진 ${paths.length}장`, make('div', { className: 'fp-gallery' }, ...paths.map((path) => {
        const node = button('', () => state.enlarge(paths, paths.indexOf(path), name), { ariaLabel: `${name} 사진 크게 보기` });
        // 불러오지 못한 사진은 빼고 크게 본다.
        node.append(make('img', { loading: 'lazy', alt: '', src: imageUrl(path), onerror: () => { paths.splice(paths.indexOf(path), 1); node.remove(); } }));
        return node;
    })));

    const list = sortWorks(works);
    const workGrid = list.length > 0 && block(`출연작 ${list.length}편`, make('div', { className: 'fp-works' }, ...list.map(work => workCard(ctx, work))));

    const more = button('이 배우의 글 더 보기', () => ctx.showHome({ actor: actor.ja }), { className: 'fp-back' });
    const postBlock = block('이 배우가 나온 글', posts.length
        ? make('div', { className: 'fp-posts' }, ...posts.map((post, index) => ctx.postCard(postFor(post, actor.ja), index)))
        : make('p', { className: 'fp-note', textContent: '아직 이 배우가 나온 글이 없습니다.' }), posts.length > 0 && more);

    return [head, status,
        rows.length > 0 && block('프로필', make('dl', { className: 'fp-table' }, ...rows.flatMap(([label, value]) => [make('dt', { textContent: label }), make('dd', { textContent: value })]))),
        oppaiBlock(ctx, actor.oppai),
        gallery,
        reactionBlock(actor.reaction),
        ranks.length > 0 && block('순위', make('div', { className: 'fp-links' }, ...ranks.map(rank => make('span', { className: 'fp-badge', textContent: rankLabel(rank) })))),
        workGrid,
        postBlock,
    ].filter(Boolean);
}

// 가슴 요약: 사진 1장, 크기·모양·천연 비율·종합 평점, 가슴 화면 상세로 가는 버튼. 가슴 정보가 없으면 그리지 않는다.
function oppaiBlock(ctx, oppai) {
    const lines = oppaiLines(oppai);
    if (!oppai || (!lines.length && !oppai.chest)) return null;
    return block('가슴', make('div', { className: 'fp-oppai' },
        oppai.chest && make('img', { loading: 'lazy', alt: '', src: imageUrl(oppai.chest), onerror: ({ target }) => target.remove() }),
        make('div', {},
            make('dl', { className: 'fp-table' }, ...lines.flatMap(([label, value]) => [make('dt', { textContent: label }), make('dd', { textContent: value })])),
            ctx.openOppai && button('가슴 상세 보기', () => ctx.openOppai(oppai.ja), { className: 'fp-back' }))));
}

function workCard(ctx, work) {
    const cover = make('div', { className: 'fp-cover', textContent: work.cover ? '' : '표지 없음' });
    if (work.cover) cover.append(make('img', { loading: 'lazy', alt: '', src: imageUrl(work.cover), onerror: ({ target }) => { cover.textContent = '표지 없음'; target.remove(); } }));
    return button('', () => ctx.showHome({ code: work.code }), { className: 'fp-work', title: `${work.code} 글만 보기` },
        cover, make('strong', { textContent: `${work.code}${work.ltx ? ' · LTX' : ''}` }, castKind(work) && ' ', castKind(work) && make('span', { className: 'badge', textContent: castKind(work) })),
        (work.ko || work.ja) && make('span', { textContent: work.ko || work.ja, title: work.ja ?? '' }),
        work.date && make('small', { textContent: work.date }));
}

// 소식·팬 반응 요약과 X 게시물(본인 글은 앞에, 표시를 붙여)
function reactionBlock(reaction) {
    if (!reaction) return null;
    const lines = [['소식', reaction.news], ['팬 반응', reaction.mood]].filter(([, text]) => text);
    const posts = sortReactionPosts(reaction.posts ?? []);
    if (!lines.length && !posts.length) return null;
    return block('팬 반응', make('div', { className: 'fp-reaction' },
        ...lines.flatMap(([label, text]) => [make('h4', { textContent: label }), make('p', { textContent: text })]),
        make('small', { textContent: [reaction.total ? `X 게시물 ${Number(reaction.total).toLocaleString('ko')}개 요약` : '', reaction.date].filter(Boolean).join(' · ') }),
        posts.length > 0 && make('ul', {}, ...posts.map(({ name, account, date, original, text, url, own }) => make('li', {},
            own && make('span', { className: 'fp-badge', textContent: '본인' }), ' ',
            make('span', { textContent: text, title: original ?? '' }),
            make('small', {}, link(`${name ?? ''} @${account}`, `https://x.com/${encodeURIComponent(account ?? '')}`), date ? ` · ${date}` : '', url ? ' · ' : '', url && link('원문', url)))))));
}

// ---- 저장 / 팔로우 피드 ----

const savedStates = new WeakMap();

// 저장한 글과 팔로우 피드. 처음 부를 때 저장한 글을 읽고, 다시 부르면 고른 탭을 새로 읽는다(그 사이 저장한 글 반영).
export function mountSaved(section, ctx) {
    let state = savedStates.get(section);
    if (state) {
        state.ctx = ctx;
        state.choose(state.tab);
        return;
    }
    addStyle();
    const tabs = make('div', { className: 'fp-bar', role: 'group', ariaLabel: '저장·팔로우' });
    const note = make('p', { className: 'fp-note' });
    const cards = make('div', { className: 'fp-cards' });
    const end = make('div', { className: 'fp-end' });
    section.replaceChildren(make('h2', { textContent: '저장' }), tabs, note, cards, end);
    state = { ctx, tab: 'saved' };
    const pager = createListPager(async (before) => {
        const { posts = [], next } = await state.ctx.api('/api/feed-posts', { before, limit: POST_LIMIT, filter: savedFilter(state.tab) });
        return { items: posts, next };
    }, post => post.url);
    const watch = watchEnd(end, () => more());
    async function more() {
        if (!pager.items.length) note.textContent = '글을 읽는 중입니다.';
        let posts;
        try {
            posts = await pager.more();
        } catch (err) {
            note.textContent = `글을 읽지 못했습니다. (${err.message})`;
            return;
        }
        if (!posts) return;
        const start = pager.items.length - posts.length;
        cards.append(...posts.map((post, i) => state.ctx.postCard(post, start + i)));
        note.textContent = !pager.items.length
            ? (state.tab === 'followed' ? '팔로우한 배우·품번·사이트의 글이 없습니다.' : '저장한 글이 없습니다. 홈 카드의 🔖 저장을 누르세요.')
            : `글 ${pager.items.length.toLocaleString('ko')}개${pager.done() ? ' · 끝까지 봤습니다' : ''}`;
        watch.again(pager.done());
    }
    function choose(tab) {
        state.tab = tab;
        for (const node of tabs.querySelectorAll('button')) node.ariaPressed = String(node.value === tab);
        pager.reset();
        cards.replaceChildren();
        more();
    }
    tabs.append(...SAVED_TABS.map(([value, label]) => button(label, () => choose(value), { value })));
    state.choose = choose;
    savedStates.set(section, state);
    choose('saved');
}
