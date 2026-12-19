// 작품 목록과 상세. 화면 이동은 ctx에 맡기고, 상세를 보는 동안 목록과 검색 조건을 그대로 둔다.
import { button, enlarge, imageUrl, make } from './feed-ui.js';
import { castKind, searchKey } from './feed-tab.js';
import { rankHistory, sortWorks } from './feed-people.js';

const SORTS = [['recent', '최근 언급 많은 순'], ['date', '발매일 새로운 순'], ['mentions', '글 많은 순'], ['rating', '평점 높은 순']];
const PAGE = 40;

// 기본 순서는 서버가 준 최근 언급 순이다. 발매일 순은 배우 프로필의 출연작과 같다.
export function pickWorks(works, { query = '', sort = 'recent', ltx, summary, cover } = {}) {
    const key = searchKey(query);
    const list = works.filter(w => (!ltx || w.ltx) && (!summary || w.hasSummary) && (!cover || w.cover)
        && (!key || [w.code, w.ko, w.ja].some(text => searchKey(text || '').includes(key))));
    if (sort === 'date') return sortWorks(list);
    if (sort === 'mentions') return list.sort((a, b) => b.mentions - a.mentions);
    if (sort === 'rating') return list.sort((a, b) => (b.score?.rating ?? 0) - (a.score?.rating ?? 0)
        || (b.score?.reviews ?? 0) - (a.score?.reviews ?? 0));
    return list;
}

const STYLE = `
#feedWorks{overflow-wrap:anywhere}
#feed .fw-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
#feed .fw-tools{margin:0 0 16px;gap:10px 16px}
#feed .fw-tools label{display:flex;align-items:center;gap:5px;cursor:pointer}
#feed .fw-tools input[type=checkbox]{flex:none;width:17px;min-height:17px;accent-color:var(--main);margin:0}
#feed .fw-tools select{padding:0 10px;min-height:44px;background:var(--field);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);font:inherit}
#feed .fw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(204px*var(--grid-scale))),1fr));gap:16px}
#feed .fw-card{display:flex;flex-direction:column;align-items:stretch;padding:0 0 12px;gap:6px;text-align:left;overflow:hidden;background:var(--bg);font-size:calc(15px*var(--card-scale))}
#feed .fw-card:hover{border-color:var(--main)}
#feed .fw-card>span:not(.fw-cover),#feed .fw-card>small{padding:0 12px}
#feed .fw-cover{display:grid;place-items:center;width:100%;aspect-ratio:3/2;background:var(--field);overflow:hidden;color:var(--soft);margin-bottom:4px}
#feed .fw-cover img,#feed .fw-shot img{display:block;width:100%;height:100%;object-fit:contain}
#feed .fw-card .fw-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#feed .fw-card .fw-cast{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#feed .fw-meta{color:var(--soft);margin-top:auto}
#feed .fw-score{color:var(--main);font-weight:600}
#feed .fw-more{display:block;margin:16px auto}
#feed .fw-nav{gap:8px;margin-bottom:16px}
#feed .fw-info{display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start}
#feed .fw-info>div{flex:1 1 280px;display:grid;gap:8px}
#feed .fw-info h2{font-size:21px}
#feed .fw-info strong{color:var(--main);font-size:18px}
#feed .fw-info dl{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:baseline;gap:5px 14px;margin:4px 0}
#feed .fw-info dt{color:var(--soft)}#feed .fw-info dd{margin:0}
#feed .fw-info .fw-shot{flex:1 1 260px;max-width:440px}
#feed .fw-shot{display:block;width:100%;min-height:0;padding:0;aspect-ratio:3/2;overflow:hidden;cursor:zoom-in}
#feed .fw-shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,165px),1fr));gap:8px}
#feed .fw-part{margin-top:22px;scroll-margin-top:16px}
#feed .fw-part>h3{margin:0 0 8px;font-size:17px}
#feed .fw-text{margin:0;white-space:pre-line;line-height:1.7;max-width:75ch}
#feed .fw-posts{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));align-items:start;gap:16px}
#feed .fw-posts .post>p.note{display:block}
#feed[data-columns="1"] .fw-posts{max-width:900px;margin:auto}
@media(max-width:720px){#feed .fw-posts{grid-template-columns:minmax(0,1fr)}}
`;

const count = n => n.toLocaleString('ko');
const stats = w => `글 ${count(w.mentions)}개 · 최근 30일 ${count(w.recent)}개`;
const rating = score => score && make('small', { className: 'fw-score',
    textContent: `★ ${score.rating.toFixed(1)} · 평가 ${count(score.reviews)}건${score.codeOnly ? ' · 품번 기준' : ''}` });
function badges(work) {
    const kind = castKind({ code: work.code, actors: work.cast.map(a => a.ja) });
    return make('span', { className: 'fw-row' }, make('strong', { textContent: work.code }),
        work.ltx && make('span', { className: 'badge ltx', textContent: 'LTX' }),
        kind && make('span', { className: 'badge', textContent: kind }));
}
function card(ctx, work) {
    const title = work.ko || work.ja;
    const cover = make('span', { className: 'fw-cover', textContent: work.cover ? '' : '표지 없음' });
    if (work.cover) cover.append(make('img', { src: imageUrl(work.cover), loading: 'lazy', alt: '', onerror: () => { cover.textContent = '표지 없음'; } }));
    const cast = work.cast.map(a => a.ko || a.ja).join(', ');
    return button('', () => ctx.openWork(work.code), { className: 'fw-card', title: title || work.code },
        cover, badges(work), title && make('span', { className: 'fw-title', textContent: title }),
        cast && make('small', { className: 'fw-cast', title: cast, textContent: cast }),
        make('small', { className: 'fw-meta', textContent: [work.date, stats(work)].filter(Boolean).join(' · ') }), rating(work.score));
}

function buildList(list, ctx) {
    const query = make('input', { type: 'search', placeholder: '품번 또는 제목 검색', ariaLabel: '품번 또는 제목 검색' });
    const sort = make('select', { ariaLabel: '작품 정렬' }, ...SORTS.map(([value, textContent]) => make('option', { value, textContent })));
    const options = {};
    const check = (key, label) => make('label', {}, make('input', { type: 'checkbox', onchange: e => {
        options[key] = e.target.checked;
        draw();
    } }), label);
    const status = make('small', { role: 'status', textContent: '작품을 읽고 있습니다.' });
    const grid = make('div', { className: 'fw-grid' });
    const more = button('작품 더 보기', append, { className: 'fw-more', hidden: true });
    list.append(make('h2', { textContent: '작품' }), make('div', { className: 'fw-tools fw-row' }, query, sort,
        make('div', { className: 'fw-row' }, check('ltx', 'LTX'), check('summary', '요약 있음'), check('cover', '표지 있음')), status), grid, more);
    let works, found, shown;
    function append() {
        const page = found.slice(shown, shown + PAGE);
        grid.append(...page.map(work => card(ctx, work)));
        shown += page.length;
        more.hidden = shown === found.length;
        status.textContent = found.length ? `${count(found.length)}편 중 ${count(shown)}편` : '조건에 맞는 작품이 없습니다.';
    }
    function draw() {
        if (!works) return;
        found = pickWorks(works, { ...options, query: query.value, sort: sort.value });
        shown = 0;
        grid.replaceChildren();
        append();
    }
    query.oninput = sort.onchange = draw;
    async function load() {
        try {
            works = (await ctx.api('feed-works', {})).works;
            draw();
        } catch (err) {
            status.replaceChildren(`작품을 읽지 못했습니다. (${err.message})`, button('다시 시도', load));
        }
    }
    load();
}

function photo(paths, index, name) {
    return button('', () => enlarge(paths, index, name), { className: 'fw-shot', ariaLabel: `${name} 크게 보기` },
        make('img', { loading: 'lazy', alt: name, src: imageUrl(paths[index]), onerror: e => e.target.parentNode.remove() }));
}

function info(ctx, w) {
    const cast = w.cast.map(({ ja, ko }) => button(ko || ja, () => ctx.openActor(ja), { className: 'hash', title: ja }));
    const rows = [
        ['주연', cast.length && make('span', { className: 'fw-row' }, ...cast)],
        ['발매일', w.date], ['제작사', w.makers.join(', ')], ['레이블', w.labels.join(', ')],
        ['출연작 평점', rating(w.score)], ['글', w.mentions && stats(w)],
    ].filter(([, value]) => value);
    return make('div', { className: 'fw-info' }, w.cover && photo([w.cover], 0, `${w.code} 표지`),
        make('div', {}, badges(w), (w.ko || w.ja) && make('h2', { textContent: w.ko || w.ja }),
            w.ko && w.ja && w.ko !== w.ja && make('span', { className: 'fw-meta', textContent: w.ja }),
            rows.length > 0 && make('dl', {}, ...rows.flatMap(([label, value]) => [make('dt', { textContent: label }), make('dd', {}, value)])),
            make('div', {}, button('이 품번 글만 보기', () => ctx.showHome({ code: w.code }), { className: 'main' }))));
}

function parts(ctx, { work: w, posts, next }) {
    const blocks = [];
    const nav = make('nav', { className: 'fw-row fw-nav', ariaLabel: '작품 구역으로 건너뛰기' });
    function add(label, content, heading = label) {
        const section = make('section', { className: 'fw-part' }, heading && make('h3', { textContent: heading }), content);
        nav.append(button(label, () => section.scrollIntoView({ block: 'start' }), { className: 'tag' }));
        blocks.push(section);
    }
    add('작품 정보', info(ctx, w), '');
    if (w.summary?.intro) add('소개 요약', make('p', { className: 'fw-text', textContent: w.summary.intro }));
    if (w.summary?.reaction) add('반응 요약', make('p', { className: 'fw-text', textContent: w.summary.reaction }));
    if (w.ranks.length) {
        const history = rankHistory(w.ranks);
        history.open = true;
        add('순위 이력', history, '');
    }
    if (w.shots.length) add('스크린샷', make('div', { className: 'fw-shots' }, ...w.shots.map((_, i) => photo(w.shots, i, `${w.code} 스크린샷`))));
    if (posts.length) {
        // 글별 소개는 그 글 카드의 제목 위에 둔다. 다음 묶음도 똑같이 그린다.
        const cards = make('div', { className: 'fw-posts' });
        const append = page => cards.append(...page.map(post => ctx.postCard(post, { kind: '품번', value: w.code })));
        append(posts);
        const error = make('span', { role: 'status' });
        const more = button('글 더 보기', async () => {
            more.disabled = true;
            try {
                const page = await ctx.api('feed-posts', { before: next, filter: { code: w.code } });
                append(page.posts);
                next = page.next;
                more.hidden = !next;
                error.textContent = '';
            } catch (err) { error.textContent = err.message; }
            finally { more.disabled = false; }
        }, { className: 'fw-more', hidden: !next });
        add('관련 글', make('div', {}, cards, more, error), '이 품번의 글');
    }
    return [blocks.length > 1 && nav, ...blocks].filter(Boolean);
}

const mounted = new WeakMap();
function setup(section) {
    if (mounted.has(section)) return mounted.get(section);
    document.head.append(make('style', { textContent: STYLE }));
    const state = { list: make('div', {}), detail: make('div', {}) };
    section.replaceChildren(state.list, state.detail);
    mounted.set(section, state);
    return state;
}
export function mountWorks(section, ctx) {
    const { list, detail } = setup(section);
    detail.hidden = true;
    list.hidden = false;
    if (!list.childElementCount) buildList(list, ctx);
}
export async function openWork(section, ctx, code) {
    const { list, detail } = setup(section);
    list.hidden = true;
    detail.hidden = false;
    const status = make('p', { role: 'status', textContent: `${code} 작품 정보를 읽고 있습니다.` });
    detail.replaceChildren(button('← 작품 목록', () => ctx.go({ pane: 'works' }), { className: 'hash' }), status);
    section.scrollIntoView({ block: 'start' });
    try {
        const data = await ctx.api('feed-work-detail', { code });
        if (status.isConnected && !detail.hidden) status.replaceWith(...parts(ctx, data));
    } catch (err) { status.textContent = `작품을 읽지 못했습니다. (${err.message})`; }
}
