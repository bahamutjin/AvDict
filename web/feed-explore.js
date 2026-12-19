// 피드 '탐색' 칸: 검색(배우·품번·제목), 오늘 인기 3열 격자(무한 스크롤), 거르기, 글 상세(겹침 화면).
// 글과 이름은 외부 사이트 자료라서 textContent로만 넣는다. 색은 #feed의 CSS 변수만 써서 모든 테마에 맞춘다.
import { castKind, createPager, mainPhoto, noteLines, timeAgo } from './feed-tab.js';
import { button, imageUrl, isWebUrl, make } from './feed-ui.js';

// ── 순수 함수(DOM 없이 시험한다) ──

export const PERIODS = [['', '전체'], ['7', '7일'], ['30', '30일']];
const count = (number) => number.toLocaleString('ko');

// days일 전 날짜('YYYY-MM-DD'). today도 'YYYY-MM-DD'. days가 없으면 ''(거르지 않음)
export function periodStart(days, today) {
    if (!Number(days)) return '';
    return new Date(Date.parse(today) - Number(days) * 86400000).toISOString().slice(0, 10);
}

// 글에 나온 사이트 이름(가나다순, 중복 없이)
export const siteNames = (posts) => [...new Set(posts.map(post => post.site).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));

// 품번 하나라도 LTX면 LTX 글로 본다. workBy: 품번 → 작품
const isLtx = (post, workBy) => post.ltx || post.codes.some(code => workBy?.get(code)?.ltx);

// 격자에 보일 글: 이미지가 있고(못 읽은 사진 broken은 빼고), 사이트·기간·LTX 거르기에 맞는 것
export function filterTiles(posts, { site = '', days = '', ltx = false, today = '', workBy, broken } = {}) {
    const start = periodStart(days, today);
    return posts.filter(post => post.image && !broken?.has(post.image)
        && (!site || post.site === site)
        && (!start || (post.date ?? '').slice(0, 10) >= start)
        && (!ltx || isLtx(post, workBy)));
}

// 기간으로 거를 때, 가장 오래된 글이 시작일보다 앞이면 더 읽을 필요가 없다(글은 새로운 순).
export function pastPeriod(posts, days, today) {
    const start = periodStart(days, today);
    const last = posts.at(-1);
    return Boolean(start && last && (last.date ?? '').slice(0, 10) < start);
}

// 한 묶음 안에서 조회 많은 순(모르는 것은 뒤로). 묶음끼리는 읽은 순서대로 붙인다.
export const byViews = (posts) => [...posts].sort((a, b) => (b.views ?? -1) - (a.views ?? -1));

// 타일 아래 띠: 첫 배우 이름(한국어명 먼저), 품번, LTX 여부, 사이트 · 조회 N. actorBy: ja → 배우, workBy: 품번 → 작품
// 품번은 LTX 작품이 있으면 그것을, 없으면 첫 품번. 이름 자리에 이미 품번이 나오면 code는 ''.
export function tileCaption(post, actorBy = new Map(), workBy) {
    const ja = post.actors[0];
    const name = ja ? actorBy.get(ja)?.ko || ja : post.codes[0] ?? '';
    const shown = post.codes.find(code => workBy?.get(code)?.ltx) ?? post.codes[0] ?? '';
    const code = shown === name ? '' : shown;
    const ltx = isLtx(post, workBy);
    const meta = [post.site, post.views === null || post.views === undefined ? '' : `조회 ${count(post.views)}`].filter(Boolean).join(' · ');
    return { name, code, ltx, meta, label: [name, code, ltx && 'LTX', post.title, meta].filter(Boolean).join(' · ') };
}

// 태그별 정리: 배우 먼저, 그다음 품번. 종류마다 [{ kind, items }]
export function groupDigests(digests = []) {
    const kinds = ['배우', '품번', ...new Set(digests.map(item => item.kind).filter(kind => kind !== '배우' && kind !== '품번'))];
    return kinds.map(kind => ({ kind, items: digests.filter(item => item.kind === kind) })).filter(group => group.items.length);
}

// 검색어: 앞뒤 공백을 지우고, 글자가 없으면 ''(검색하지 않음)
export const searchText = (text) => String(text ?? '').trim();

// 글 머리 줄: 사이트 · 날짜 · 조회·추천·댓글
export function postMeta(post) {
    const stats = [[post.views, '조회'], [post.likes, '추천'], [post.comments, '댓글']]
        .filter(([value]) => value !== null && value !== undefined).map(([value, label]) => `${label} ${count(value)}`);
    return [post.site, (post.date ?? '').slice(0, 16), ...stats].filter(Boolean).join(' · ');
}

// ── 화면 ──

const LIMIT = 30;   // 한 번에 읽는 글 수
const WAIT = 300;   // 입력이 멈추고 검색할 때까지(ms)
const STYLE = `
#feedExplore .search{width:100%;margin:0 0 12px;padding:10px 12px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--pill);font-size:15px}
#feedExplore .filters{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px;color:var(--soft);font-size:14px}
#feedExplore .filters select{width:auto;margin:0;padding:4px 8px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--radius)}
#feedExplore .filters button{min-height:30px;padding:0 12px;font-size:14px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--pill)}
#feedExplore .filters button[aria-pressed=true]{background:var(--main);border-color:var(--main);color:var(--on);font-weight:600}
#feedExplore .filters label{display:inline-flex;align-items:center;gap:4px;color:var(--ink)}
#feedExplore h3{margin:16px 0 8px;font-size:16px}
#feedExplore .status{margin:8px 0;color:var(--soft)}
#feedExplore .grid{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr));gap:4px}
#feed[data-columns="1"] #feedExplore :not(.related)>.grid{max-width:640px;margin:0 auto}
#feedExplore .tile{position:relative;display:block;width:100%;min-height:0;aspect-ratio:1/1;padding:0;overflow:hidden;background:var(--field);border:0;border-radius:var(--radius);cursor:pointer}
#feedExplore .tile img{display:block;width:100%;height:100%;object-fit:cover}
#feedExplore .band{--shade:color-mix(in srgb,#000 82%,var(--main));position:absolute;inset:auto 0 0 0;display:flex;flex-direction:column;gap:2px;padding:calc(18px*var(--card-scale,1)) 8px 5px;text-align:left;color:#fff;background:linear-gradient(to top,color-mix(in srgb,var(--shade) 92%,transparent),color-mix(in srgb,var(--shade) 70%,transparent) 60%,transparent);text-shadow:0 1px 2px rgb(0 0 0/.6);font-size:calc(13px*var(--card-scale,1));line-height:1.3}
#feedExplore .band strong,#feedExplore .band small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}#feedExplore .band small{min-width:0;color:rgb(255 255 255/.82);font-size:calc(12px*var(--card-scale,1))}
#feedExplore .band .line{display:flex;align-items:center;gap:5px;min-width:0}
#feedExplore .band .code{flex:none;font-weight:600;letter-spacing:.02em}
#feedExplore .band .tag-ltx{flex:none;padding:0 6px;color:var(--on);background:var(--main);border:1px solid color-mix(in srgb,#fff 70%,var(--main));border-radius:var(--pill);font-size:calc(11px*var(--card-scale,1));font-weight:700;line-height:1.45;text-shadow:none}
#feedExplore .tile:focus-visible{outline:3px solid var(--main);outline-offset:-3px}
#feedExplore .people{display:flex;flex-wrap:wrap;gap:12px;margin:0;padding:0;list-style:none}
#feedExplore .person{display:flex;flex-direction:column;align-items:center;gap:4px;width:84px;min-height:0;padding:4px;color:var(--ink);background:none;border:0;font-size:13px;overflow-wrap:anywhere}
#feedExplore .person img,#feedExplore .person .blank{width:64px;height:64px;border-radius:var(--pill);object-fit:cover;background:var(--field)}
#feedExplore .blank{display:grid;place-items:center;color:var(--soft)}
#feedExplore .works{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(140px*var(--grid-scale,1))),1fr));gap:10px}
#feedExplore .work{display:flex;flex-direction:column;gap:4px;min-height:0;padding:6px;text-align:left;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:var(--radius);font-size:calc(13px*var(--card-scale,1));overflow-wrap:anywhere}
#feedExplore .work img,#feedExplore .work .blank{width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:var(--radius);background:var(--field)}
#feedExplore .work small{color:var(--soft)}
#feedExplore .end{height:1px}
#feedExplore dialog.post{width:min(900px,94vw);max-height:92vh;padding:16px;overflow:auto;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:var(--radius)}
#feedExplore dialog.post::backdrop{background:rgb(0 0 0/.7)}
#feedExplore dialog.post .top{display:flex;justify-content:flex-end;position:sticky;top:-16px;margin:-16px -16px 8px;padding:8px;background:var(--bg)}
#feedExplore dialog.post .top button{min-height:32px;padding:0 14px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--pill)}
#feedExplore dialog.post .big{display:block;width:100%;max-height:70vh;object-fit:contain;border-radius:var(--radius);background:var(--field)}
#feedExplore dialog.post h2{margin:12px 0 4px;font-size:19px;line-height:1.35;overflow-wrap:anywhere}
#feedExplore dialog.post .meta{margin:0 0 8px;color:var(--soft);font-size:14px}
#feedExplore dialog.post p{white-space:pre-line;overflow-wrap:anywhere}
#feedExplore dialog.post a{color:var(--main)}
#feedExplore .chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
#feedExplore .chip{display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:2px 10px;font-size:14px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--pill)}
#feedExplore .chip img{width:22px;height:22px;border-radius:var(--pill);object-fit:cover}
#feedExplore .badge{display:inline-block;padding:1px 8px;font-size:12px;color:var(--soft);background:var(--field);border:1px solid var(--line);border-radius:var(--pill)}
#feedExplore .badge.ltx{color:var(--main);border-color:var(--main);font-weight:600}
#feedExplore .digest{margin:0;padding:0;list-style:none}#feedExplore .digest li{padding:8px 0;border-top:1px solid var(--line)}
#feedExplore .digest p{margin:4px 0 0}#feedExplore .digest .memo{font-weight:600}
#feedExplore .related .grid{grid-template-columns:repeat(4,minmax(0,1fr))}
@media(max-width:720px){#feedExplore .related .grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;

const photo = (path, onerror) => make('img', { loading: 'lazy', alt: '', src: imageUrl(path), onerror });
const blank = () => make('span', { className: 'blank', textContent: '?', ariaHidden: 'true' });
const localDay = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function addStyle() {
    if (document.getElementById('feed-explore-style')) return;
    document.head.append(make('style', { id: 'feed-explore-style', textContent: STYLE }));
}

// 못 읽은 사진 경로(이 PC에 없는 사진 등). 격자를 다시 그려도 그 타일을 다시 만들지 않는다.
const broken = new Set();
// 그리기 전에 사진을 미리 읽어 본다. 못 읽은 것은 broken에 넣어 타일이 생겼다 사라지지 않게 한다.
// 경로마다 한 번만 읽고, PROBE_WAIT보다 오래 걸리면 기다리지 않는다(그 타일은 위 onerror가 뺀다).
const PROBE_WAIT = 3000;
const probes = new Map();
function probe(path) {
    if (!probes.has(path)) probes.set(path, new Promise((resolve) => {
        const img = new Image();
        img.onload = resolve;
        img.onerror = () => { broken.add(path); resolve(); };
        img.src = imageUrl(path);
    }));
    return probes.get(path);
}
const probeAll = (posts) => Promise.race([
    Promise.all(posts.filter(post => post.image).map(post => probe(post.image))),
    new Promise(resolve => setTimeout(resolve, PROBE_WAIT)),
]);

// 정사각 타일: 사진 위 아래쪽에 반투명 띠(첫 배우 이름, 사이트 · 조회). 사진을 못 읽으면 타일을 빼고 onbroken을 부른다.
function tile(post, actorBy, workBy, onopen, onbroken) {
    const { name, code, ltx, meta, label } = tileCaption(post, actorBy, workBy);
    return button('', () => onopen(post.url), { className: 'tile', title: post.title || label, ariaLabel: `${label} 글 보기` },
        photo(post.image, ({ target }) => {
            broken.add(post.image);
            target.closest('.tile')?.remove();
            onbroken?.();
        }),
        make('span', { className: 'band', ariaHidden: 'true' }, name && make('strong', { textContent: name }),
            (code || ltx || meta) && make('span', { className: 'line' }, code && make('span', { className: 'code', textContent: code }),
                ltx && make('span', { className: 'tag-ltx', textContent: 'LTX' }), meta && make('small', { textContent: meta }))));
}

// section: <section id="feedExplore">. ctx = { api(name, body), postCard(post, index), openActor(ja), showHome(filter) }
export function mountExplore(section, ctx) {
    addStyle();
    const pager = createPager(ctx.api, LIMIT);
    const choice = { site: '', days: '', ltx: false };
    let loaded = [];   // 읽은 글(묶음마다 조회 순)
    let round = 0;     // 늦게 온 옛 검색 응답은 버린다.
    let timer = 0;

    const input = make('input', { type: 'search', className: 'search', placeholder: '배우명(한국어·일본어), 품번, 제목으로 찾기', ariaLabel: '탐색 검색' });
    const results = make('div', { hidden: true, ariaLive: 'polite' });
    const siteSelect = make('select', { ariaLabel: '사이트' }, make('option', { value: '', textContent: '모든 사이트' }));
    const periodButtons = PERIODS.map(([value, label]) => button(label, () => { choice.days = value; draw(); }, { value }));
    const ltxBox = make('input', { type: 'checkbox' });
    const filters = make('div', { className: 'filters', role: 'group', ariaLabel: '거르기' },
        siteSelect, make('span', { role: 'group', ariaLabel: '기간', className: 'filters' }, ...periodButtons), make('label', {}, ltxBox, 'LTX만'));
    const status = make('p', { className: 'status', role: 'status' });
    const grid = make('div', { className: 'grid' });
    const end = make('div', { className: 'end' });
    const popular = make('div', {}, make('h3', { textContent: '오늘 인기' }), filters, grid, status, end);
    section.replaceChildren(make('h2', { textContent: '탐색' }), input, results, popular);

    const open = (url) => openPost(section, ctx, url);
    // 끝이 보이면 다음 묶음. 다시 지켜보게 하면 끝이 아직 보일 때(거른 뒤 보이는 타일이 적을 때) 한 번 더 부른다.
    const ending = new IntersectionObserver((entries) => { if (entries.some(entry => entry.isIntersecting)) more(); }, { rootMargin: '600px' });
    const needMore = () => !pager.done() && !pastPeriod(pager.posts, choice.days, localDay());

    function draw() {
        siteSelect.value = choice.site;
        for (const node of periodButtons) node.ariaPressed = String(node.value === choice.days);
        const tiles = filterTiles(loaded, { ...choice, today: localDay(), workBy: pager.workBy, broken });
        grid.replaceChildren(...tiles.map(post => tile(post, pager.actorBy, pager.workBy, open, recount)));
        showStatus();
    }

    // 안내의 글 수는 보이는 타일 수. 끝이 보이면 다음 묶음을 읽게 다시 지켜본다.
    function showStatus() {
        const shown = grid.childElementCount;
        const left = needMore();
        status.textContent = !loaded.length && left ? '글을 읽는 중입니다.'
            : shown ? `글 ${count(shown)}개${left ? '' : ' · 끝까지 봤습니다'}`
                : left ? '맞는 글을 더 찾는 중입니다.' : '맞는 글이 없습니다.';
        ending.unobserve(end);
        if (left) ending.observe(end);
    }
    // 사진이 한꺼번에 여럿 실패해도 안내는 한 프레임에 한 번만 고친다(격자는 다시 그리지 않음).
    let counting = 0;
    function recount() {
        if (!counting) counting = requestAnimationFrame(() => { counting = 0; showStatus(); });
    }

    function fillSites() {
        const names = siteNames(loaded);
        if (choice.site && !names.includes(choice.site)) names.push(choice.site);
        siteSelect.replaceChildren(make('option', { value: '', textContent: '모든 사이트' }), ...names.map(name => make('option', { value: name, textContent: name })));
    }

    let probing = false;   // 사진을 미리 읽는 동안에는 다음 묶음을 읽지 않는다(묶음 순서 유지).
    async function more() {
        if (probing || !needMore()) return;
        let posts;
        try {
            posts = await pager.more();
        } catch (err) {
            status.textContent = `글을 읽지 못했습니다. ${err.message}`;
            ending.unobserve(end);
            return;
        }
        if (!posts) return;
        const list = loaded;
        probing = true;
        await probeAll(posts);
        probing = false;
        if (list !== loaded) return more();   // 기다리는 동안 처음부터 다시 읽었다.
        loaded.push(...byViews(posts));
        fillSites();
        draw();
    }

    // 검색: 입력이 멈추고 300ms 뒤. 검색어가 없으면 오늘 인기로 돌아간다.
    async function search(q) {
        const mine = ++round;
        if (!q) {
            results.hidden = true;
            popular.hidden = false;
            return;
        }
        popular.hidden = true;
        results.hidden = false;
        results.replaceChildren(make('p', { className: 'status', textContent: '찾는 중입니다.' }));
        let found;
        try {
            found = await ctx.api('feed-search', { q });
        } catch (err) {
            if (mine === round) results.replaceChildren(make('p', { className: 'status', textContent: `찾지 못했습니다. ${err.message}` }));
            return;
        }
        if (mine !== round) return;
        await probeAll(found.posts ?? []);
        if (mine !== round) return;
        drawResults(found);
    }

    function drawResults({ actors = [], works = [], posts = [] }) {
        const actorBy = new Map(actors.map(actor => [actor.ja, actor]));
        const workBy = new Map(works.map(work => [work.code, work]));
        const pictured = filterTiles(posts, { broken });
        const parts = [];
        if (actors.length) parts.push(make('h3', { textContent: `배우 ${count(actors.length)}` }), make('ul', { className: 'people' }, ...actors.map((actor) => {
            const path = mainPhoto(actor.images ?? []);
            return make('li', {}, button('', () => ctx.openActor(actor.ja), { className: 'person', title: actor.ja },
                path ? photo(path, ({ target }) => target.replaceWith(blank())) : blank(), make('span', { textContent: actor.ko || actor.ja })));
        })));
        if (works.length) parts.push(make('h3', { textContent: `작품 ${count(works.length)}` }), make('div', { className: 'works' }, ...works.map(work => button('', () => ctx.showHome({ code: work.code }), { className: 'work', title: work.ja || work.ko || work.code },
            work.cover ? photo(work.cover, ({ target }) => target.replaceWith(blank())) : blank(),
            make('strong', { textContent: work.code }), (work.ko || work.ja) && make('small', { textContent: work.ko || work.ja }),
            work.ltx && make('span', { className: 'badge ltx', textContent: 'LTX' }),
            castKind(work) && make('span', { className: 'badge', textContent: castKind(work) })))));
        if (pictured.length) parts.push(make('h3', { textContent: `글 ${count(pictured.length)}` }), make('div', { className: 'grid' }, ...pictured.map(post => tile(post, actorBy, workBy, open))));
        results.replaceChildren(...(parts.length ? parts : [make('p', { className: 'status', textContent: '찾은 것이 없습니다.' })]));
    }

    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => search(searchText(input.value)), WAIT);
    });
    siteSelect.onchange = () => { choice.site = siteSelect.value; draw(); };
    ltxBox.onchange = () => { choice.ltx = ltxBox.checked; draw(); };

    draw();
    more();
    return {
        // 처음부터 다시 읽는다(새 글을 가져온 뒤 등).
        reload() {
            pager.reset({});
            loaded = [];
            fillSites();
            draw();
            more();
        },
        open,
    };
}

// 글 상세 겹침 화면. container 안에 dialog를 하나 두고 다시 쓴다. Esc나 닫기 버튼, 바깥을 누르면 닫힌다.
// api('feed-post-detail', { url }) → { post, actors, works, related }
export async function openPost(container, ctx, url) {
    addStyle();
    let dialog = container.querySelector(':scope > dialog.post');
    if (!dialog) {
        dialog = make('dialog', { className: 'post', ariaLabel: '글 상세' });
        dialog.addEventListener('click', ({ target }) => { if (target === dialog) dialog.close(); });
        container.append(dialog);
    }
    const close = button('닫기', () => dialog.close(), { ariaLabel: '글 상세 닫기' });
    const top = make('div', { className: 'top' }, close);
    dialog.replaceChildren(top, make('p', { className: 'status', textContent: '글을 읽는 중입니다.' }));
    if (!dialog.open) dialog.showModal();
    close.focus();

    let detail;
    try {
        detail = await ctx.api('feed-post-detail', { url });
    } catch (err) {
        dialog.replaceChildren(top, make('p', { className: 'status', textContent: `글을 읽지 못했습니다. ${err.message}` }));
        return;
    }
    const { post, actors = [], works = [], related = [] } = detail;
    if (!post) {
        dialog.replaceChildren(top, make('p', { className: 'status', textContent: '글을 찾지 못했습니다.' }));
        return;
    }
    const actorBy = new Map(actors.map(actor => [actor.ja, actor]));
    const workBy = new Map(works.map(work => [work.code, work]));
    const nameOf = (ja) => actorBy.get(ja)?.ko || ja;
    // 다른 화면으로 갈 때는 겹침 화면을 닫는다.
    const leave = (go) => () => { dialog.close(); go(); };

    const actorChip = (ja) => {
        const path = mainPhoto(actorBy.get(ja)?.images ?? []);
        return button('', leave(() => ctx.openActor(ja)), { className: 'chip', title: ja },
            path && photo(path, ({ target }) => target.remove()), make('span', { textContent: nameOf(ja) }));
    };
    const codeChip = (code) => {
        const work = workBy.get(code);
        return button('', leave(() => ctx.showHome({ code })), { className: 'chip', title: work?.ko || work?.ja || code },
            make('span', { textContent: code }), work?.ltx && make('span', { className: 'badge ltx', textContent: 'LTX' }));
    };
    const digestItem = ({ kind, value, memo, summary, marks = [] }) => make('li', {},
        make('div', { className: 'chips' }, kind === '배우' ? actorChip(value) : kind === '품번' ? codeChip(value) : make('span', { className: 'chip', textContent: value }),
            ...marks.map(mark => make('span', { className: 'badge', textContent: mark }))),
        memo && make('p', { className: 'memo', textContent: memo }),
        summary && make('p', { textContent: summary }));
    const pictured = filterTiles(related, { broken }).filter(other => other.url !== post.url);
    // 이 글이 배우·품번을 소개한 문장(게시글_태그 내용)
    const notes = noteLines(post);

    dialog.replaceChildren(top, ...[
        post.image && make('img', { className: 'big', alt: '', src: imageUrl(post.image), onerror: ({ target }) => target.remove() }),
        make('h2', { textContent: post.title || post.url }),
        make('p', { className: 'meta', textContent: postMeta(post), title: post.date ? timeAgo(post.date) : '' }, post.ltx && ' ', post.ltx && make('span', { className: 'badge ltx', textContent: 'LTX' }),
            castKind(post) && ' ', castKind(post) && make('span', { className: 'badge', textContent: castKind(post) })),
        post.summary && make('p', { textContent: post.summary }),
        (post.actors.length > 0 || post.codes.length > 0) && make('div', { className: 'chips', role: 'group', ariaLabel: '배우·품번' }, ...post.actors.map(actorChip), ...post.codes.map(codeChip)),
        notes.length > 0 && make('h3', { textContent: '글의 소개' }),
        notes.length > 0 && make('ul', { className: 'digest' }, ...notes.map(({ kind, value, text }) => make('li', {},
            make('div', { className: 'chips' }, kind === '배우' ? actorChip(value) : codeChip(value)), make('p', { textContent: text })))),
        ...groupDigests(post.digests).flatMap(({ kind, items }) => [make('h3', { textContent: `${kind}별 정리` }), make('ul', { className: 'digest' }, ...items.map(digestItem))]),
        isWebUrl(post.url) && make('p', {}, make('a', { href: post.url, target: '_blank', rel: 'noreferrer', textContent: '원문 보기' })),
        pictured.length > 0 && make('div', { className: 'related' }, make('h3', { textContent: '같은 품번을 다룬 글' }),
            make('div', { className: 'grid' }, ...pictured.map(other => tile(other, actorBy, workBy, next => openPost(container, ctx, next))))),
    ].filter(Boolean));
    dialog.scrollTop = 0;
}
