// 글 사진 격자, 전체 검색 결과, 글 상세 겹침 창.
// 글과 이름은 외부 사이트 자료라서 textContent로만 넣는다. 색은 #feed의 CSS 변수만 써서 모든 테마에 맞춘다.
import { castKind, mainPhoto, noteLines, timeAgo } from './feed-tab.js';
import { button, imageUrl, isWebUrl, make } from './feed-ui.js';

// ── 순수 함수(DOM 없이 시험한다) ──

export const PERIODS = [['', '전체'], ['7', '7일'], ['30', '30일']];
const count = (number) => number.toLocaleString('ko');

// 품번 하나라도 LTX면 LTX 글로 본다. workBy: 품번 → 작품
const isLtx = (post, workBy) => post.ltx || post.codes.some(code => workBy?.get(code)?.ltx);

// 사이트·분류·기간·LTX는 카드와 같은 서버 조회에서 거른다.
export const filterTiles = (posts, broken) => posts.filter(post => post.image && !broken?.has(post.image));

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

const STYLE = `
#feedSearch .matches{display:grid;gap:6px}
#feedSearch .match{display:flex;align-items:center;text-align:left;gap:12px;padding:10px;overflow-wrap:anywhere}
#feedSearch .match img{width:64px;height:52px;object-fit:cover;border-radius:var(--radius)}
#feedSearch .match small{display:block;color:var(--soft)}
#feedSearch .more{margin:10px 0}
:is(#feedPosts,#feedSearch) h3{margin:16px 0 8px;font-size:16px}
:is(#feedPosts,#feedSearch) .status{margin:8px 0;color:var(--soft)}
:is(#feedPosts,#feedSearch) .grid{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr));gap:4px}
:is(#feedPosts,#feedSearch) .tile{position:relative;display:block;width:100%;min-height:0;aspect-ratio:1/1;padding:0;overflow:hidden;background:var(--field);border:0;border-radius:var(--radius);cursor:pointer}
:is(#feedPosts,#feedSearch) .tile img{display:block;width:100%;height:100%;object-fit:cover}
:is(#feedPosts,#feedSearch) .band{--shade:color-mix(in srgb,#000 82%,var(--main));position:absolute;inset:auto 0 0 0;display:flex;flex-direction:column;gap:2px;padding:calc(18px*var(--card-scale,1)) 8px 5px;text-align:left;color:#fff;background:linear-gradient(to top,color-mix(in srgb,var(--shade) 92%,transparent),color-mix(in srgb,var(--shade) 70%,transparent) 60%,transparent);text-shadow:0 1px 2px rgb(0 0 0/.6);font-size:calc(13px*var(--card-scale,1));line-height:1.3}
:is(#feedPosts,#feedSearch) .band strong,:is(#feedPosts,#feedSearch) .band small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}:is(#feedPosts,#feedSearch) .band small{min-width:0;color:rgb(255 255 255/.82);font-size:calc(12px*var(--card-scale,1))}
:is(#feedPosts,#feedSearch) .band .line{display:flex;align-items:center;gap:5px;min-width:0}
:is(#feedPosts,#feedSearch) .band .code{flex:none;font-weight:600;letter-spacing:.02em}
:is(#feedPosts,#feedSearch) .band .tag-ltx{flex:none;padding:0 6px;color:var(--on);background:var(--main);border:1px solid color-mix(in srgb,#fff 70%,var(--main));border-radius:var(--pill);font-size:calc(11px*var(--card-scale,1));font-weight:700;line-height:1.45;text-shadow:none}
:is(#feedPosts,#feedSearch) .tile:focus-visible{outline:3px solid var(--main);outline-offset:-3px}
:is(#feedPosts,#feedSearch) .people{display:flex;flex-wrap:wrap;gap:12px;margin:0;padding:0;list-style:none}
:is(#feedPosts,#feedSearch) .person{display:flex;flex-direction:column;align-items:center;gap:4px;width:84px;min-height:0;padding:4px;color:var(--ink);background:none;border:0;font-size:13px;overflow-wrap:anywhere}
:is(#feedPosts,#feedSearch) .person img,:is(#feedPosts,#feedSearch) .person .blank{width:64px;height:64px;border-radius:var(--pill);object-fit:cover;background:var(--field)}
:is(#feedPosts,#feedSearch) .blank{display:grid;place-items:center;color:var(--soft)}
:is(#feedPosts,#feedSearch) .works{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(140px*var(--grid-scale,1))),1fr));gap:10px}
:is(#feedPosts,#feedSearch) .work{display:flex;flex-direction:column;gap:4px;min-height:0;padding:6px;text-align:left;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:var(--radius);font-size:calc(13px*var(--card-scale,1));overflow-wrap:anywhere}
:is(#feedPosts,#feedSearch) .work img,:is(#feedPosts,#feedSearch) .work .blank{width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:var(--radius);background:var(--field)}
:is(#feedPosts,#feedSearch) .work small{color:var(--soft)}
:is(#feedPosts,#feedSearch) dialog.post{width:min(900px,94vw);max-height:92vh;padding:16px;overflow:auto;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:var(--radius)}
:is(#feedPosts,#feedSearch) dialog.post::backdrop{background:rgb(0 0 0/.7)}
:is(#feedPosts,#feedSearch) dialog.post .top{display:flex;justify-content:flex-end;position:sticky;top:-16px;margin:-16px -16px 8px;padding:8px;background:var(--bg)}
:is(#feedPosts,#feedSearch) dialog.post .top button{min-height:32px;padding:0 14px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--pill)}
:is(#feedPosts,#feedSearch) dialog.post .big{display:block;width:100%;max-height:70vh;object-fit:contain;border-radius:var(--radius);background:var(--field)}
:is(#feedPosts,#feedSearch) dialog.post h2{margin:12px 0 4px;font-size:19px;line-height:1.35;overflow-wrap:anywhere}
:is(#feedPosts,#feedSearch) dialog.post .meta{margin:0 0 8px;color:var(--soft);font-size:14px}
:is(#feedPosts,#feedSearch) dialog.post p{white-space:pre-line;overflow-wrap:anywhere}
:is(#feedPosts,#feedSearch) dialog.post a{color:var(--main)}
:is(#feedPosts,#feedSearch) .chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
:is(#feedPosts,#feedSearch) .chip{display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:2px 10px;font-size:14px;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:var(--pill)}
:is(#feedPosts,#feedSearch) .chip img{width:22px;height:22px;border-radius:var(--pill);object-fit:cover}
:is(#feedPosts dialog,#feedSearch) .badge{display:inline-block;padding:1px 8px;font-size:12px;color:var(--soft);background:var(--field);border:1px solid var(--line);border-radius:var(--pill)}
:is(#feedPosts dialog,#feedSearch) .badge.ltx{color:var(--main);border-color:var(--main);font-weight:600}
:is(#feedPosts,#feedSearch) .digest{margin:0;padding:0;list-style:none}:is(#feedPosts,#feedSearch) .digest li{padding:8px 0;border-top:1px solid var(--line)}
:is(#feedPosts,#feedSearch) .digest p{margin:4px 0 0}:is(#feedPosts,#feedSearch) .digest .memo{font-weight:600}
:is(#feedPosts,#feedSearch) .related .grid{grid-template-columns:repeat(4,minmax(0,1fr))}
@media(max-width:720px){:is(#feedPosts,#feedSearch) .related .grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;

const photo = (path, onerror) => make('img', { loading: 'lazy', alt: '', src: imageUrl(path), onerror });
const blank = () => make('span', { className: 'blank', textContent: '?', ariaHidden: 'true' });

function addStyle() {
    if (document.getElementById('feed-explore-style')) return;
    document.head.append(make('style', { id: 'feed-explore-style', textContent: STYLE }));
}

// 이 PC에서 읽지 못한 사진 경로. 격자를 다시 그릴 때 뺀다.
const broken = new Set();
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

export function appendTiles(section, grid, ctx, posts, pager, recount) {
    addStyle();
    const open = url => openPost(section, ctx, url);
    grid.append(...filterTiles(posts, broken).map(post => tile(post, pager.actorBy, pager.workBy, open, recount)));
}

export async function showResults(section, ctx, q) {
    addStyle();
    const results = make('div', { textContent: q ? '찾는 중입니다.' : '검색어를 입력하세요.' });
    section.replaceChildren(make('h2', { textContent: q ? `“${q}” 검색 결과` : '전체 검색' }), results);
    if (!q) return;
    const preview = path => path ? photo(path, ({ target }) => target.replaceWith(blank())) : blank();
    const groups = [
        ['actors', '배우', 'people', actor => button('', () => ctx.openActor(actor.ja), { className: 'person', title: actor.ja },
            preview(mainPhoto(actor.images)), make('span', { textContent: actor.ko || actor.ja }))],
        ['works', '작품', 'works', work => button('', () => ctx.openWork(work.code), { className: 'work', title: work.ja || work.ko || work.code },
            preview(work.cover), make('strong', { textContent: work.code }), make('small', { textContent: work.ko || work.ja }),
            work.ltx && make('span', { className: 'badge ltx', textContent: 'LTX' }),
            castKind(work) && make('span', { className: 'badge', textContent: castKind(work) }))],
        ['posts', '글', 'matches', post => button('', () => openPost(section, ctx, post.url), { className: 'match' },
            post.image && photo(post.image, ({ target }) => target.remove()),
            make('span', {}, post.title || post.url, make('small', { textContent: postMeta(post) })))],
    ];
    let first;
    try { first = await ctx.api('feed-search', { q }); }
    catch (err) { results.textContent = `찾지 못했습니다. ${err.message}`; return; }
    if (!results.isConnected) return;
    if (!groups.some(([kind]) => first[kind].length)) {
        results.textContent = '찾은 것이 없습니다.';
        return;
    }
    results.replaceChildren();
    for (const [kind, label, className, render] of groups) {
        const title = make('h3', {});
        const list = make('div', { className });
        const error = make('small', { role: 'status' });
        let offset;
        function append(page) {
            list.append(...page[kind].map(render));
            offset = page.next[kind];
            more.hidden = !offset;
            title.textContent = `${label} ${count(list.childElementCount)}${offset ? '+' : ''}`;
        }
        const more = button(`${label} 더 보기`, async () => {
            more.disabled = true;
            error.textContent = '';
            try { append(await ctx.api('feed-search', { q, kind, offset })); }
            catch (err) { error.textContent = err.message; }
            finally { more.disabled = false; }
        }, { className: 'more' });
        append(first);
        results.append(title, list, more, error);
    }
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
        return button('', leave(() => ctx.openWork(code)), { className: 'chip', title: work?.ko || work?.ja || code },
            make('span', { textContent: code }), work?.ltx && make('span', { className: 'badge ltx', textContent: 'LTX' }));
    };
    const digestItem = ({ kind, value, memo, summary, marks = [] }) => make('li', {},
        make('div', { className: 'chips' }, kind === '배우' ? actorChip(value) : kind === '품번' ? codeChip(value) : make('span', { className: 'chip', textContent: value }),
            ...marks.map(mark => make('span', { className: 'badge', textContent: mark }))),
        memo && make('p', { className: 'memo', textContent: memo }),
        summary && make('p', { textContent: summary }));
    const pictured = filterTiles(related, broken).filter(other => other.url !== post.url);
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
