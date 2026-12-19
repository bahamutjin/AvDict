// 피드의 가슴 화면: おっぱい名鑑(oppaimeikan.com)에서 읽은 배우 목록과 상세. 외부 자료라서 textContent로만 넣는다.
// ctx = { api(path, body) → Promise(json), openActor(ja), openWork(code), go(route): 화면 이동(주소 기록을 남김), backLabel(), back(): 상세에서 돌아가기 }
import { button, imageUrl, link, make } from './feed-ui.js';
import { bustLabel } from './body-tags.js';
import { isGuessedKo } from './feed-people.js';

export const SIZES = [['', '전체'], ['huge', '폭유'], ['big', '거유'], ['middle', '보통'], ['not-small', '미유'], ['small', '빈유']];
export const OPPAI_SORTS = [['score', '종합 평점'], ['favorites', '즐겨찾기'], ['natural', '천연 비율'], ['size', '크기'], ['debut', '데뷔 최근']];
const SORT_KEY = {
    score: a => a.score, favorites: a => a.favorites, natural: a => a.naturalRatio ?? -1, size: a => a.sizeRating ?? 0, debut: a => a.debut,
};
// 천연 비율 거르기. 투표가 없는 배우(naturalRatio가 null)는 '전체'에서만 보인다.
export const NATURALS = [['', '전체'], ['70', '천연 70% 이상'], ['50', '천연 50% 이상'], ['low', '천연 50% 미만']];
const naturalOk = (ratio, natural) => !natural || (ratio !== null && ratio !== undefined && (natural === 'low' ? ratio < 0.5 : ratio * 100 >= Number(natural)));
// 모양 이름 목록(여러 개면 쉼표로 적혀 있다)
const shapesOf = (a) => String(a.shape ?? '').split(/,\s*/).filter(Boolean);
// 모양 거르기에 보일 값 [[모양, 배우 수]], 많은 순
export function shapeChoices(actors) {
    const counts = new Map();
    for (const a of actors) for (const shape of shapesOf(a)) counts.set(shape, (counts.get(shape) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
}
// 크기 코드(여러 개면 쉼표)·모양·천연 비율로 거르고 정렬한다.
export function pickOppai(actors, { size = '', sort = 'score', shape = '', natural = '' } = {}) {
    const key = SORT_KEY[sort] ?? SORT_KEY.score;
    return actors.filter(a => (!size || a.sizeCode.split(',').includes(size)) && (!shape || shapesOf(a).includes(shape)) && naturalOk(a.naturalRatio, natural))
        .sort((a, b) => (key(b) > key(a) ? 1 : key(b) < key(a) ? -1 : b.score - a.score));
}
export const stars = (rating) => (rating === null || rating === undefined ? '' : `${'★'.repeat(Math.round(rating))}${'☆'.repeat(5 - Math.round(rating))} ${rating.toFixed(1)}`);
// 받아 둔 파일이 있으면 그것을, 아직이면 원본 주소를 쓴다.
export const picture = ({ path, url }) => (path ? imageUrl(path) : url);
// 상세 화면의 사진 묶음과 차례: 가슴 사진, 자주 보는 플레이(plays 차례), 플레이별 갤러리(처음 나온 분류 차례, 그 안은 저장 순서).
// images: readOppaiImages(web/feed-view.js)의 한 배우 목록. 포털 내보내기(web/portal-sheet.js)도 쓴다.
export function oppaiSections(images, plays = []) {
    const kind = (k) => images.filter(i => i.kind === k);
    const gallery = kind('갤러리');
    return {
        chest: kind('가슴'),
        plays: plays.map(p => ({ ...p, images: kind('자주 보는 플레이').filter(i => i.group === p.name) })),
        gallery: [...new Set(gallery.map(i => i.group))].map(group => ({ group, images: gallery.filter(i => i.group === group) })),
    };
}
// 수집 진행 표시(/api/feed-oppai-progress). 전체를 모르면 받은 수만, 다 받으면 전체만 보인다.
export const progressLabel = ({ done, total }) => (!total ? `${done}명` : done >= total ? `${total}명` : `${done}/${total}명`);

const STYLE = `
#feed .op-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 12px}
#feed .op-bar button[aria-pressed=true]{background:var(--main);border-color:var(--main);color:var(--on)}
#feed .op-label{min-width:2.5em;color:var(--soft)}
#feed .op-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(180px*var(--grid-scale,1))),1fr));gap:12px}
#feed .op-card{height:auto;align-items:stretch;display:flex;flex-direction:column;gap:4px;min-height:0;padding:0 0 8px;text-align:left;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;font-size:calc(16px*var(--card-scale,1))}
#feed .op-card .op-chest{width:100%;aspect-ratio:2/1;object-fit:cover;background:var(--field)}
#feed .op-card .op-who{display:flex;gap:8px;align-items:center;padding:0 8px}
#feed .op-face{width:calc(40px*var(--card-scale,1));height:calc(40px*var(--card-scale,1));border-radius:50%;object-fit:cover;background:var(--field);flex:none}
#feed .op-face.big{width:96px;height:96px}
#feed .op-card small,#feed .op-card .op-score{padding:0 8px}
#feed .op-bust{color:var(--soft);font-weight:400;white-space:nowrap}#feed .op-card .op-bust{padding:0 0 0 4px;flex:none}
#feed .op-card .op-who > span{min-width:0}
#feed .op-card .op-line{display:flex;align-items:baseline;min-width:0}
#feed .op-card .op-line strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#feed .op-progress{color:var(--soft);font-weight:400;font-size:14px}
#feed .op-score{color:var(--main);font-weight:600}
#feed .op-tags{display:flex;flex-wrap:wrap;gap:4px;padding:0 8px}
#feed .op-tags span{padding:1px 8px;font-size:calc(13px*var(--card-scale,1));border:1px solid var(--line);border-radius:999px}
#feed .op-dot{display:inline-block;width:10px;height:10px;margin-right:4px;border-radius:50%;vertical-align:-1px}
#feed .op-head{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}
#feed .op-head > img{width:100%;border-radius:var(--radius);background:var(--field)}
#feed .op-block{margin:20px 0 0}#feed .op-block h3{margin:0 0 8px;font-size:16px}
#feed .op-spec{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0}#feed .op-spec dt{color:var(--soft)}#feed .op-spec dd{margin:0}
#feed .op-parts{display:grid;grid-template-columns:auto 1fr auto;gap:4px 8px;align-items:center;margin:0;font-size:14px}
#feed .op-parts meter{width:100%}
#feed .op-vote{display:flex;height:22px;border-radius:var(--radius);overflow:hidden;font-size:13px;color:#fff}
#feed .op-vote span{display:grid;place-items:center;min-width:2em}
#feed .op-pics{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px}
#feed .op-pics a{display:block;aspect-ratio:4/3;border-radius:var(--radius);overflow:hidden;background:var(--field)}
#feed .op-pics img{width:100%;height:100%;object-fit:cover}
#feed .op-pics figure{margin:0}#feed .op-pics figcaption{font-size:12px;color:var(--soft)}
#feed .op-block h4{margin:12px 0 4px;font-size:14px}
#feed .op-list{margin:0;padding:0;list-style:none}#feed .op-list li{padding:6px 0;border-top:1px solid var(--line)}
#feed .op-list small{color:var(--soft)}
#feed .op-works{width:100%;min-width:600px;border-collapse:collapse;font-size:14px}#feed .op-works td,#feed .op-works th{padding:4px 6px;border-top:1px solid var(--line);text-align:left;vertical-align:top}
#feed .op-works td:nth-child(4),#feed .op-works td:last-child{white-space:nowrap;width:1%}
#feed .op-works img{width:84px;height:auto;border-radius:4px}
@media(max-width:720px){#feed .op-head{grid-template-columns:minmax(0,1fr)}}
`;
function addStyle() {
    if (document.getElementById('feed-oppai-style')) return;
    document.head.append(Object.assign(document.createElement('style'), { id: 'feed-oppai-style', textContent: STYLE }));
}
const img = (src, className = '') => (src ? make('img', { src, className, loading: 'lazy', alt: '', onerror: ({ target }) => { target.style.visibility = 'hidden'; } }) : make('span', { className }));
const block = (title, ...children) => make('section', { className: 'op-block' }, make('h3', { textContent: title }), ...children);
const tags = (a) => make('span', { className: 'op-tags' }, ...[a.size, a.shape && `${a.shape} 모양`, a.areolaColor && `유륜 ${a.areolaColor}`, a.nippleType && a.nippleType !== '보통' && `${a.nippleType} 유두`]
    .filter(Boolean).map(textContent => make('span', { textContent })));
const nameOf = (a) => a.ko || a.ja;
// 이름 옆 마스터 배우정보의 가슴 크기('88cm E컵'). 값이 없으면 그리지 않는다.
const bust = (a) => bustLabel(a.sizes) && make('small', { className: 'op-bust', textContent: ` ${bustLabel(a.sizes)}` });
// 한국어명을 읽기 규칙이나 AI로 추정했으면 작은 회색 '추정'
const guess = (a) => isGuessedKo(a) && make('small', { className: 'op-bust', textContent: ' 추정', title: '읽기나 AI로 추정한 한국어명' });

const mounted = new WeakMap();   // section → { showList: 목록으로 돌아가기, open(ja): 상세 }
// 가슴 화면을 열고 그 배우의 상세를 보인다(배우 프로필의 "가슴 상세 보기", 주소의 #oppai=).
export function openOppai(section, ctx, ja) {
    if (!mounted.has(section)) mountOppai(section, ctx);
    return mounted.get(section).open(ja);
}
export function mountOppai(section, ctx) {
    addStyle();
    if (mounted.has(section)) return mounted.get(section).showList();
    const state = { size: '', shape: '', natural: '', sort: 'score', actors: [], parts: [] };
    const sizeBar = make('div', { className: 'op-bar', ariaLabel: '크기' });
    const shapeBar = make('div', { className: 'op-bar', ariaLabel: '모양' });
    const naturalBar = make('div', { className: 'op-bar', ariaLabel: '천연 비율' });
    const sortBar = make('div', { className: 'op-bar', ariaLabel: '정렬' });
    const note = make('p', { role: 'status' });
    const grid = make('div', { className: 'op-grid' });
    const list = make('div', {}, make('h2', {}, '가슴 名鑑 ', make('small', { className: 'op-progress' })), sizeBar, shapeBar, naturalBar, sortBar, note, grid);
    const detail = make('div', { hidden: true });
    section.replaceChildren(list, detail);

    // 줄 앞에 이름(크기·모양·천연·정렬)을 붙여 무엇을 고르는지 보인다.
    function bar(node, items, key, title) {
        node.replaceChildren(make('small', { className: 'op-label', textContent: title }),
            ...items.map(([value, label]) => button(label, () => { state[key] = value; draw(); }, { ariaPressed: String(state[key] === value) })));
    }
    function draw() {
        const shapes = shapeChoices(state.actors);
        bar(sizeBar, SIZES, 'size', '크기');
        bar(shapeBar, [['', '전체'], ...shapes.map(([shape, count]) => [shape, `${shape} ${count}`])], 'shape', '모양');
        shapeBar.hidden = !shapes.length;
        bar(naturalBar, NATURALS, 'natural', '천연');
        bar(sortBar, OPPAI_SORTS, 'sort', '정렬');
        const shown = pickOppai(state.actors, state);
        note.textContent = `${shown.length}명 · 종합 평점 = ${state.parts.map(([, label, weight]) => `${label} ${Math.round(weight * 100)}%`).join(' + ')}`;
        grid.replaceChildren(...shown.map(card));
    }
    function card(a) {
        return button('', () => ctx.go({ pane: 'oppai', oppai: a.ja }), { className: 'op-card', title: `${nameOf(a)} 자세히 보기` },
            img(a.chest && imageUrl(a.chest), 'op-chest'),
            make('span', { className: 'op-who' }, img(a.face && imageUrl(a.face), 'op-face'),
                make('span', {}, make('span', { className: 'op-line' }, make('strong', { textContent: nameOf(a), title: nameOf(a) }), guess(a), bust(a)),
                    make('small', { textContent: a.ko ? a.ja : a.kana }))),
            make('span', { className: 'op-score', textContent: `종합 ${stars(a.score)}` }),
            tags(a),
            make('small', { textContent: `즐겨찾기 ${a.favorites} · 천연 ${a.naturalRatio === null ? '-' : `${Math.round(a.naturalRatio * 100)}%`}` }));
    }
    function showList() {
        detail.hidden = true;
        list.hidden = false;
    }
    mounted.set(section, { showList, open: (ja) => open(ja) });
    async function open(ja) {
        try {
            const data = await ctx.api('/api/feed-oppai-detail', { ja });
            detail.replaceChildren(...detailView(data));
            list.hidden = true;
            detail.hidden = false;
            section.scrollIntoView({ block: 'start' });
        } catch (err) { note.textContent = `불러오지 못했습니다. (${err.message})`; }
    }
    function detailView({ actor: a, parts, images, plays, comments, works }) {
        const shown = oppaiSections(images, plays);
        const galleryCount = shown.gallery.reduce((sum, { images: list }) => sum + list.length, 0);
        const pics = (items) => make('div', { className: 'op-pics' }, ...items.map(i => make('figure', {},
            make('a', { href: i.url, target: '_blank', rel: 'noreferrer' }, img(picture(i))), i.code && make('figcaption', { textContent: i.code }))));
        const total = a.natural + a.fake;
        const spec = [
            ['크기', `${a.size} ${stars(a.sizeRating)}`], ['모양', a.shape], ['유륜 크기', `${a.areolaSize} ${stars(a.areolaSizeRating)}`],
            ['유륜 색', a.areolaColor, a.areolaColorValue], ['유두 크기', `${a.nippleSize} ${stars(a.nippleSizeRating)}`], ['유두 모양', a.nippleType],
        ];
        return [
            make('div', { className: 'op-bar' }, button(ctx.backLabel(), () => ctx.back()), a.ja && button('배우 프로필', () => ctx.openActor(a.ja)), link('おっぱい名鑑에서 보기', a.url)),
            make('div', { className: 'op-head' },
                img(a.chest && imageUrl(a.chest)),
                make('div', {},
                    make('div', { className: 'op-who' }, img(a.face && imageUrl(a.face), 'op-face big'),
                        make('div', {}, make('h2', {}, nameOf(a), guess(a), bust(a)), make('small', { textContent: [a.ko && a.ja, a.kana, a.debut && `${a.debut} 데뷔`].filter(Boolean).join(' · ') }))),
                    make('p', { className: 'op-score', textContent: `종합 평점 ${stars(a.score)}` }),
                    make('dl', { className: 'op-parts' }, ...parts.flatMap(([key, label, weight]) => [
                        make('dt', { textContent: `${label}(${Math.round(weight * 100)}%)` }),
                        make('dd', {}, make('meter', { min: 0, max: 5, value: a.parts[key] })),
                        make('dd', { textContent: a.parts[key].toFixed(1) })])),
                    make('p', { textContent: `즐겨찾기 ${a.favorites} · 읽은 날 ${a.readAt}` }))),
            shown.chest.length > 1 && block(`가슴 사진 (${shown.chest.length}장)`, pics(shown.chest)),
            block('가슴 특징', make('dl', { className: 'op-spec' }, ...spec.flatMap(([label, value, color]) => [
                make('dt', { textContent: label }),
                make('dd', {}, color && make('span', { className: 'op-dot', style: `background:${color}` }), value || '-')]))),
            block(`천연도 (투표 ${total}표)`, total ? make('div', { className: 'op-vote' },
                make('span', { style: `flex:${a.natural};background:#3a9d5d`, textContent: `천연 ${a.natural}` }),
                make('span', { style: `flex:${a.fake};background:#c2547a`, textContent: `인공 ${a.fake}` })) : make('p', { textContent: '아직 표가 없습니다.' })),
            shown.plays.length > 0 && block('자주 보는 플레이', ...shown.plays.flatMap(p => [
                make('h4', { textContent: `${p.name} · ${p.works}편` }), pics(p.images)])),
            galleryCount > 0 && block(`플레이별 갤러리 (${galleryCount}장)`, ...shown.gallery.flatMap(({ group, images: list }) => [
                make('h4', { textContent: `${group} · ${list.length}장` }), pics(list)])),
            block(`댓글 (${comments.length})`, comments.length ? make('ul', { className: 'op-list' }, ...comments.map(c =>
                make('li', {}, make('small', { textContent: `${c.who} · ${c.date}` }), make('br'), c.text))) : make('p', { textContent: '댓글이 없습니다.' })),
            works.length > 0 && block(`출연작 (${works.length})`, make('div', { className: 'scroll' }, make('table', { className: 'op-works' },
                make('thead', {}, make('tr', {}, ...['', '품번', '제목', '발매일', '플레이', '평점'].map(textContent => make('th', { textContent })))),
                make('tbody', {}, ...works.map(w => make('tr', {},
                    make('td', {}, img(w.image)), make('td', {}, button(w.code, () => ctx.openWork(w.code), { className: 'hash' }),
                        w.article && make('small', {}, link('원문', w.article))), make('td', { textContent: w.title }),
                    make('td', { textContent: w.date }), make('td', { textContent: w.plays.join(', ') }),
                    make('td', { textContent: w.rating === null ? '' : `${stars(w.rating)} (${w.reviews})` }))))))),
            a.similar.length > 0 && block(`닮은 가슴 (${a.similarKey})`, make('div', { className: 'op-bar' }, ...a.similar.map(s =>
                (s.ja ? button(s.name, () => ctx.go({ pane: 'oppai', oppai: s.ja })) : make('span', { textContent: s.name }))))),
        ].filter(Boolean);
    }

    ctx.api('/api/feed-oppai', {}).then(({ actors, parts }) => {
        state.actors = actors;
        state.parts = parts;
        draw();
    }).catch(err => { note.textContent = `불러오지 못했습니다. (${err.message})`; });
}
