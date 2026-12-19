// 화면. 글과 이름은 외부 사이트에서 온 자료라서 textContent로만 넣고 HTML로 해석하지 않는다.
// 안드로이드 앱(android/)과 AvDict 페이지의 /javer(web/server.js)가 이 파일을 같이 쓴다. 다른 점은 자료·사진 주소와 phone을 보는 곳뿐이다.
// window.Phone: 앱(MainActivity.kt)이 주는 함수 base, setBase, hasAccess, askAccess, dataStamp. 컴퓨터에는 없다.
import { HOLD_MS, SCORE_NOTE, TABS, TICK_MS, actorPhotos, castOf, changedTabs, choicesOf, diffKeyed, digestsOf, feedUrl, filterPosts, groupPosts, imageUrl, indexImages, indexPosts, indexSearch, isClip,
    isWebUrl, linesOf, listOf, noteOf, parsePortal, partAt, placeAt, postPhotos, relatedPhotos, rowsOf, scoresOf, search, snsOf, sortActors, sortPosts, sortWorks, topShown, trendingOf, turnedAt, watchPhoto,
    workPhotos } from './logic.js';

const PAGE = 30;        // 한 번에 그리는 카드 수
const POSTS = 10;       // 상세와 요즘에서 처음 보이는 글 수
const PHOTOS = 13;      // 상세에서 처음 보이는 사진 수(큰 사진 1장 + 3장씩 4줄)
const TAGS = 6;         // 목록 카드에 보이는 배우·품번 수(나머지는 본문에)
const phone = window.Phone;
const DATA_URL = phone ? '/data/portal.json' : '/javer/portal.json';
const photoUrl = phone ? imageUrl : feedUrl;
const $ = (id) => document.getElementById(id);
const make = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
};
const button = (textContent, onclick, props, ...children) => make('button', { type: 'button', textContent, onclick, ...props }, ...children);
const badge = (textContent, className = '') => make('span', { className: `badge ${className}`.trim(), textContent });
const number = (value) => Number(value).toLocaleString('ko');
// 머리줄 높이(style.css의 --head). 화면 크기에 따라 다르고, 창 크기가 바뀌면 다시 읽는다.
const headHeight = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--head'));
const joined = (...parts) => parts.filter(Boolean).join(' · ');

// ---- 자료 ----

let portal = null;      // 마지막으로 읽은 portal.json(탭 줄은 rows에 바꿔 둠)
let stamp = '';         // 읽은 파일의 수정 시각·크기
let rows = {};          // 탭 이름 → Map(키 → 줄)
let full = false;       // 전체 버전인지. 저장하지 않아 열 때마다 라이트 버전이다.
const memo = new Map(); // 만드는 데 오래 걸리는 색인. 자료가 바뀌면 비운다.
const once = (key, build) => {
    if (!memo.has(key)) memo.set(key, build());
    return memo.get(key);
};
const images = () => once('images', () => indexImages(rows['포털-이미지']));
const actorOf = (ja) => rows['포털-배우'].get(ja);
const workOf = (code) => rows['포털-작품'].get(code);
const posts = () => once('posts', () => sortPosts(rows['포털-글'].values()));
const actors = () => once('actors', () => sortActors(rows['포털-배우'].values()));
const works = () => once('works', () => sortWorks(rows['포털-작품'].values()));
const postsOf = (kind, key) => once('postsOf', () => indexPosts(posts())).of(kind, key);

// ---- 사진 ----

// 움짤은 화면 가까이 올 때만 읽고 벗어나면 내린다(휴대폰이 한꺼번에 틀 수 있는 동영상 수가 적다).
const clips = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
        if (isIntersecting) {
            if (!target.hasAttribute('src')) target.src = target.dataset.src;
        } else unloadVideo(target);
    }
}, { rootMargin: '200px' });
function unloadVideo(video) {
    if (!video.hasAttribute('src')) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
}
function media(path, onerror) {
    if (!isClip(path)) return make('img', { loading: 'lazy', decoding: 'async', alt: '', onerror, src: photoUrl(path) });
    const video = make('video', { muted: true, defaultMuted: true, loop: true, playsInline: true, autoplay: true, preload: 'metadata', onerror });
    video.dataset.src = photoUrl(path);
    return video;
}
// 화면에서 뺄 노드의 사진을 내린다.
function unload(node) {
    for (const video of node.querySelectorAll('video')) {
        clips.unobserve(video);
        unloadVideo(video);
    }
    for (const img of node.querySelectorAll('img')) img.removeAttribute('src');
    for (const row of node.querySelectorAll('.preview')) {
        previews.unobserve(row);
        rolling.delete(row);
    }
    arm();
}
function shot(paths, i, label = `사진 ${i + 1} / ${paths.length} 크게 보기`) {
    return button('', () => openViewer(paths, i), { className: 'shot', ariaLabel: label }, picture(paths[i]));
}
function picture(path) {
    const node = media(path, () => node.replaceWith(make('span', { className: 'lost', textContent: '아직 받지 못한 사진' })));
    if (isClip(path)) clips.observe(node);
    return node;
}
// 한 장씩 보이는 줄. 두 장부터 좌우 버튼과 번호를 줄 위에 겹친다(줄 밖에 두어야 스크롤돼도 제자리에 있다).
function roller(paths, className) {
    const row = make('div', { className }, ...paths.map((_, i) => shot(paths, i)));
    if (paths.length < 2) return row;
    previews.observe(row);
    return make('div', { className: 'roll' }, row,
        button('‹', () => slide(row, -1), { className: 'side back', ariaLabel: '이전 사진' }),
        button('›', () => slide(row, 1), { className: 'side next', ariaLabel: '다음 사진' }),
        make('span', { className: 'place', ariaHidden: 'true', textContent: `1 / ${paths.length}` }));
}

// auto: 자동 넘김, touched: 손가락을 대고 있는지, watch: 지금 장을 본 기록, ahead: 미리 받는 다음 사진
const viewer = { paths: [], at: 0, auto: false, touched: false, watch: null, ahead: null };
function openViewer(paths, at) {
    Object.assign(viewer, { paths, at, touched: false });
    $('viewer').hidden = false;
    showPhoto();
    setAuto(paths.length > 1);
    $('close').focus();
}
// 크게 볼 사진 한 장 { path, node }. 미리 받다가 실패해도 node가 안내 글로 바뀌어 있다.
function bigPhoto(path) {
    const photo = { path };
    photo.node = media(path, () => {
        const lost = make('p', { textContent: '아직 받지 못한 사진입니다.' });
        photo.node.replaceWith(lost);
        photo.node = lost;
    });
    return photo;
}
function showPhoto() {
    const stage = $('viewer').querySelector('.stage');
    unload(stage);
    const path = viewer.paths[viewer.at];
    const { node } = viewer.ahead?.path === path ? viewer.ahead : bigPhoto(path);
    stage.replaceChildren(node);
    if (node.dataset.src) node.src = node.dataset.src;
    $('place').textContent = `${viewer.at + 1} / ${viewer.paths.length}`;
    $('prev').hidden = $('next').hidden = $('auto').hidden = viewer.paths.length < 2;
    viewer.watch = look(null, node, performance.now());
    const next = viewer.paths[turnedAt(viewer.at, 1, viewer.paths.length)];
    viewer.ahead = viewer.paths.length > 1 && !isClip(next) ? bigPhoto(next) : null;
    if (viewer.ahead) viewer.ahead.node.loading = 'eager';
}
function turn(step) {
    viewer.at = turnedAt(viewer.at, step, viewer.paths.length);
    showPhoto();
}
function setAuto(on) {
    viewer.auto = on;
    $('auto').textContent = on ? '멈춤' : '자동 넘김';
    arm();
}
// 직접 넘기면 자동 넘김을 멈춘다.
function turnByHand(step) {
    setAuto(false);
    turn(step);
}
function closeViewer() {
    const stage = $('viewer').querySelector('.stage');
    unload(stage);
    stage.replaceChildren();
    viewer.ahead = null;
    $('viewer').hidden = true;
    arm();
}

// ---- 자동 넘김 ----
// 화면에 보이는 미리보기 줄(크게 보기가 열려 있으면 그 사진만)을 타이머 하나로 넘긴다. 넘길 것이 없거나 화면이 뒤로 가면 타이머를 끈다.

const rolling = new Map();  // 보이는 줄 → { at: 몇 번째 장, watch: 본 기록, movedAt: 코드가 넘긴 때, until: 이때까지 쉼 }
let held = null;            // 손이나 마우스로 누르고 있는 줄
let timer = 0;
// 위아래 막대에 가린 줄은 보이지 않는 것으로 본다.
let head = headHeight();
let previews = watchPreviews();
function watchPreviews() {
    return new IntersectionObserver(seePreviews, { rootMargin: `-${head}px 0px -68px` });
}
function seePreviews(entries) {
    for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) rolling.delete(target);
        else if (!rolling.has(target)) rolling.set(target, { at: -1, watch: null, movedAt: -Infinity, until: 0 });
    }
    arm();
}
const still = matchMedia('(prefers-reduced-motion: reduce)');

function arm() {
    const run = !document.hidden && ($('viewer').hidden ? rolling.size > 0 : viewer.auto);
    if (run === Boolean(timer)) return;
    clearInterval(timer);
    timer = run ? setInterval(tick, TICK_MS) : 0;
}
// 지금 장(img, video, 받지 못했다는 글)을 본 기록. 한동안 멈췄다 이어가면 처음부터 다시 센다.
function look(watch, node, now) {
    const past = watch && now - watch.now < 500 ? watch : null;
    if (!node.matches('video')) return watchPhoto(past, now, { ready: !node.matches('img') || (node.complete && node.naturalWidth > 0) });
    if (!past && node.currentTime > 0) node.currentTime = 0;
    return watchPhoto(past, now, { clip: true, time: node.currentTime, length: node.duration });
}
function tick() {
    const now = performance.now();
    if (!$('viewer').hidden) {
        if (viewer.touched) return;
        viewer.watch = look(viewer.watch, $('viewer').querySelector('.stage').firstElementChild, now);
        if (viewer.watch.done) turn(1);
        return;
    }
    for (const [row, state] of rolling) if (row !== held) roll(row, state, now);
}
const photoIn = (row, at) => row.children[at].firstElementChild;
const widthOf = (row) => row.children[1].offsetLeft - row.children[0].offsetLeft;   // 숨긴 줄은 0
const moving = (state, now) => now - state.movedAt < 900;   // 코드가 부드럽게 옮기는 중
const atOf = (row, state, now) => (moving(state, now) ? state.at : placeAt(row.scrollLeft, widthOf(row), row.children.length));
const showPlace = (row, at) => { row.parentElement.querySelector('.place').textContent = `${at + 1} / ${row.children.length}`; };
function roll(row, state, now) {
    if (!widthOf(row)) return;
    const at = atOf(row, state, now);
    if (at !== state.at) return settle(row, state, at, now);
    state.watch = look(state.watch, photoIn(row, at), now);
    if (state.watch.done && now >= state.until) move(row, state, 1, now);
}
function settle(row, state, at, now) {
    Object.assign(state, { at, watch: look(null, photoIn(row, at), now) });
    showPlace(row, at);
    const next = photoIn(row, turnedAt(at, 1, row.children.length));
    if (next.matches('img')) next.loading = 'eager';    // 옆으로 벗어난 사진은 lazy면 넘긴 뒤에야 받는다.
}
function move(row, state, step, now) {
    const at = atOf(row, state, now);
    const next = turnedAt(at, step, row.children.length);
    state.movedAt = now;
    // 처음과 끝을 오갈 때는 모든 장을 훑지 않게 바로 옮긴다.
    row.scrollTo({ left: next * widthOf(row), behavior: still.matches || Math.abs(next - at) > 1 ? 'instant' : 'smooth' });
    settle(row, state, next, now);
}
// 좌우 버튼
function slide(row, step) {
    const state = rolling.get(row);
    if (!state) return;
    const now = performance.now();
    state.until = now + HOLD_MS;
    move(row, state, step, now);
}

// 손으로 만진 줄은 쉰다. 자동으로 옮기는 중에 만졌으면 그 뒤의 스크롤은 손으로 한 것이다.
const rest = (row) => {
    const state = rolling.get(row);
    if (state) Object.assign(state, { movedAt: -Infinity, until: performance.now() + HOLD_MS });
};
const hold = ({ target }) => {
    held = target.closest('.preview');
    rest(held);
};
const release = () => {
    rest(held);
    held = null;
};
const passive = { passive: true };
for (const name of ['touchstart', 'mousedown']) document.addEventListener(name, hold, passive);
for (const name of ['touchend', 'touchcancel', 'mouseup', 'dragend']) document.addEventListener(name, release, passive);
document.addEventListener('wheel', ({ target, deltaX }) => { if (deltaX) rest(target.closest('.preview')); }, passive);
document.addEventListener('scroll', ({ target }) => {
    const state = rolling.get(target);
    if (!state || moving(state, performance.now()) || !widthOf(target)) return;
    rest(target);
    showPlace(target, placeAt(target.scrollLeft, widthOf(target), target.children.length));
}, { passive: true, capture: true });
document.addEventListener('visibilitychange', arm);

// ---- 카드와 본문 ----

const hotBadge = (row) => row['🔥'] === 'O' && badge('🔥');
const ltxBadge = (row) => row.LTX === 'O' && badge('LTX', 'ltx');
const castBadge = (row) => row['작품 구분'] && badge(row['작품 구분']);
const tagsOf = (value) => make('div', { className: 'tags' }, ...listOf(value).map(name => badge(name)));
const counts = (row) => joined(`최근 30일 글 ${number(row['최근 30일 글 수'])}개`, `전체 ${number(row['전체 글 수'])}개`);
// 배우·품번 태그: 누르면 그 배우·작품의 상세 화면
const actorTag = ({ ja, ko, guess }) => button(`#${ko || ja}${guess ? ' (추정)' : ''}`, () => openDetail('배우', ja), { className: 'tag' });
const codeTag = (code) => button(`#${code}`, () => openDetail('작품', code), { className: 'tag' });
const tagRow = (cast, codes) => make('div', { className: 'tags' }, ...cast.map(actorTag), ...codes.map(codeTag));
const castNames = (row) => castOf(row, rows['포털-배우']).map(({ ja, ko, guess }) => (ko ? `${ko}${guess ? '(추정)' : ''}` : ja)).join(', ');
const title = (text, props) => make('button', { type: 'button', className: 'title', textContent: text, ...props });
const table = (pairs) => {
    const list = pairs.filter(([, value]) => value);
    return list.length > 0 && make('dl', {}, ...list.flatMap(([label, value]) => [make('dt', { textContent: label }), make('dd', { textContent: value })]));
};
const block = (label, ...nodes) => (nodes.some(Boolean) ? [make('h3', { textContent: label }), ...nodes] : []);
const small = (label, text) => (text ? [make('h4', { textContent: label }), make('p', { textContent: text })] : []);
// 본문의 한 구역. 본문에는 nodes가 차례대로 이어지고, 이름이 있고 비지 않은 구역만 아래 막대의 버튼이 된다.
const part = (name, ...nodes) => ({ name, nodes: nodes.filter(Boolean) });
const preview = (paths, className = '') => full && paths.length > 0 && roller(paths, `preview ${className}`.trim());
const link = (text, url) => isWebUrl(url) && make('a', { className: 'link', textContent: text, href: url, rel: 'noreferrer', target: phone ? '' : '_blank' });

// 펼친 정도 { more: 이름 → 그린 개수, opened: 펼친 글의 키 → 그 글의 펼친 정도 }. 다시 그려도 같은 높이가 되게 화면마다 따로 둔다.
const newSpread = () => ({ more: {}, opened: new Map() });
// 긴 목록을 나눠 그린다. draw(i): 한 항목의 노드. 반환: [목록, 더 보기 버튼]
function pieces(spread, name, list, total, first, draw) {
    let shown = 0;
    const more = button('', () => {
        spread.more[name] = shown + PAGE;
        fill();
    }, { className: 'more' });
    const fill = () => {
        const until = Math.min(total, spread.more[name] ?? first);
        for (; shown < until; shown += 1) list.append(draw(shown));
        more.textContent = `더 보기 (${number(total - shown)})`;
        more.hidden = shown === total;
        dockSoon();
    };
    fill();
    return total > first ? [list, more] : total > 0 ? [list] : [];
}
const photoPart = (spread, name, label, paths, className = '') => part(`${name} ${paths.length}`, ...block(`${label} ${paths.length}장`,
    ...pieces(spread, name, make('div', { className: `photos ${className}`.trim() }), paths.length, PHOTOS, i => shot(paths, i))));

// 글 본문의 구역. allTags: 태그가 적어도 보인다(카드에는 이미 있음)
function postParts(row, spread, allTags) {
    const cast = castOf(row, rows['포털-배우']);
    const codes = listOf(row['품번']);
    const digests = digestsOf(row['정리(JSON)']);
    const info = table([['작성자', row['작성자']], ['첨부 만료', row['만료일']]]);
    return [
        part('요약', row['요약'] && make('p', { textContent: row['요약'] })),
        photoPart(spread, '사진', '사진', postPhotos(row, images())),
        part('', cast.length + codes.length > (allTags ? 0 : TAGS) && tagRow(cast, codes)),
        part(`정리 ${digests.length}`, ...block('정리', digests.length > 0 && make('ul', {}, ...digests.map(item => make('li', {},
            make('strong', { textContent: joined(item['값'], item['메모']) }),
            item['요약'] && make('p', { textContent: item['요약'] }),
            item['평가 태그']?.length > 0 && tagsOf(item['평가 태그'].join(', '))))))),
        part(info ? '정보·원문' : '원문', info, link('원문 열기', row['키'])),
    ];
}

// 종류마다 카드. cardUses: 카드(펼친 글은 본문까지)가 다른 탭에서 가져다 쓰는 값(바뀌었는지 비교할 때 줄과 함께 본다)
const KINDS = {
    글: {
        cardUses: (row) => [castOf(row, rows['포털-배우']), postPhotos(row, images())],
        card(row) {
            const photos = postPhotos(row, images());
            const tags = [...castOf(row, rows['포털-배우']).map(actor => () => actorTag(actor)), ...listOf(row['품번']).map(code => () => codeTag(code))];
            return [
                make('header', {}, make('strong', { textContent: row['사이트'] }), make('small', { textContent: joined(row['분류'], row['글 날짜'].slice(0, 16)) }),
                    hotBadge(row), ltxBadge(row), castBadge(row), row['요청 글'] === 'O' && badge('요청')),
                row['메모'] && make('p', { className: 'lead', textContent: row['메모'] }),
                title(row['글 제목'] || row['키'], { ariaExpanded: 'false' }),
                preview(photos),
                tags.length > 0 && make('div', { className: 'tags' }, ...tags.slice(0, TAGS).map(build => build()), tags.length > TAGS && make('small', { textContent: `외 ${tags.length - TAGS}` })),
                make('footer', {}, make('small', { textContent: joined(...['조회', '추천', '댓글'].map(name => row[name] && `${name} ${number(row[name])}`), photos.length > 0 && `사진 ${photos.length}장`) })),
            ];
        },
    },
    배우: {
        cardUses: (row) => [actorPhotos(row, images()).profile[0]],
        card: (row) => [
            make('header', {}, title(row['배우(한국어)'] || row['배우(원문)']), row['한국어명 추정'] === 'O' && badge('추정'), hotBadge(row), row['은퇴'] === 'O' && badge('은퇴')),
            make('small', { textContent: joined(row['배우(한국어)'] && row['배우(원문)'], row['로마자']) }),
            preview(actorPhotos(row, images()).profile.slice(0, 1), 'face'),
            row['쓰리사이즈'] && make('p', { textContent: row['쓰리사이즈'] }),
            row['몸매 태그'] && tagsOf(row['몸매 태그']),
            make('footer', {}, make('small', { textContent: counts(row) })),
        ],
    },
    작품: {
        cardUses: (row) => [castNames(row), workPhotos(row, images())[0]],
        card: (row) => [
            make('header', {}, make('strong', { textContent: row['품번'] }), make('small', { textContent: row['발매일'] }), hotBadge(row), ltxBadge(row), castBadge(row)),
            title(row['제목(한국어)'] || row['제목(일본어)'] || row['품번']),
            preview(workPhotos(row, images()).slice(0, 1)),
            row['배우(원문)'] && make('p', { textContent: castNames(row) }),
        ],
    },
};

// ---- 목록 ----

let open = null;        // 펼친 글 카드 { view, entry }

function fillBody(entry) {
    const parts = postParts(entry.row, entry.spread ??= newSpread());
    entry.body = make('div', { className: 'body' }, ...parts.flatMap(({ nodes }) => nodes));
    entry.parts = parts.filter(({ name, nodes }) => name && nodes.length).map(({ name, nodes }) => ({ name, node: nodes[0] }));
    entry.node.append(entry.body);
    entry.node.classList.add('open');
    entry.node.querySelector('.title').ariaExpanded = 'true';
    dockSoon();
}
function closeCard() {
    if (!open) return;
    const { entry } = open;
    unload(entry.body);
    entry.body.remove();
    entry.node.classList.remove('open');
    entry.node.querySelector('.title').ariaExpanded = 'false';
    open = null;
    dockSoon();
}
// 누른 카드가 제자리에 있도록 스크롤을 맞춘다(위쪽 카드가 접히면 밀려난다). 긴 본문을 읽다 접으면 카드 머리가 보이게 한다.
function toggleCard(view, entry) {
    const top = Math.max(headLine(), entry.node.getBoundingClientRect().top);
    const opening = open?.entry !== entry;
    closeCard();
    if (opening) {
        open = { view, entry };
        fillBody(entry);
    }
    scrollBy(0, entry.node.getBoundingClientRect().top - top);
}

// view: { kind: KINDS의 이름, items(), label(줄 수) }. 글 카드는 제자리에서 펼치고 배우·작품 카드는 상세 화면을 연다. 목록 줄을 30개씩 그리고, 자료가 바뀌면 달라진 카드만 고친다.
function createList(section, view) {
    const count = make('small', { className: 'count' });
    const cards = make('div', { className: 'cards' });
    const end = make('div', { className: 'end' });
    section.append(count, cards, end);
    let items = [];
    let shown = [];     // 그린 카드 [{ key, sig, row, node }], 화면 순서
    const entryOf = (row) => ({ key: row['키'], row, sig: JSON.stringify([portal.guideVersion, full, row, KINDS[view.kind].cardUses(row)]) });
    const draw = (entry) => {
        entry.node = make('article', { className: 'card' }, ...KINDS[view.kind].card(entry.row));
        entry.node.dataset.key = entry.key;
        entry.node.onclick = ({ target }) => {
            if (!target.closest('.title') && target.closest('button,a,.body')) return;
            if (view.kind === '글') toggleCard(view, entry);
            else openDetail(view.kind, entry.key);
        };
        return entry;
    };
    const more = () => {
        const next = items.slice(shown.length, shown.length + PAGE).map(row => draw(entryOf(row)));
        cards.append(...next.map(({ node }) => node));
        shown.push(...next);
        watcher.unobserve(end);
        if (shown.length < items.length) watcher.observe(end);   // 다시 지켜봐야 아직 화면에 있을 때 또 불린다.
    };
    const watcher = new IntersectionObserver((entries) => { if (entries.some(entry => entry.isIntersecting)) more(); }, { rootMargin: '800px' });
    // 화면 맨 위에 걸친 카드부터 [키, 위치]. 맨 위를 보고 있으면 빈 목록(새 글이 보이게 그대로 둔다)
    const places = () => (scrollY === 0 ? [] : shown.map(({ key, node }) => [key, node.getBoundingClientRect()]).filter(([, box]) => box.bottom > head).map(([key, box]) => [key, box.top]));

    Object.assign(view, {
        reset() {
            if (open?.view === view) closeCard();
            for (const { node } of shown) unload(node);
            cards.replaceChildren();
            shown = [];
            items = view.items();
            count.textContent = view.label(items.length);
            more();
        },
        patch() {
            const before = places();
            items = view.items();
            count.textContent = view.label(items.length);
            const old = new Map(shown.map(entry => [entry.key, entry]));
            // 이미 그린 카드는 새 줄이 끼어들어도 목록에 남게 한다.
            const last = items.findLastIndex(row => old.has(row['키']));
            const { list, removed } = diffKeyed(shown, items.slice(0, Math.max(PAGE, shown.length, last + 1)).map(entryOf));
            for (const key of removed) {
                if (open?.entry === old.get(key)) closeCard();
                unload(old.get(key).node);
                old.get(key).node.remove();
            }
            shown = list.map(({ key, state }, i) => {
                const entry = old.get(key);
                if (state === 'same') return Object.assign(entry, { row: items[i] });
                if (state === 'added') return draw(entryOf(items[i]));
                const past = entry.node;
                unload(past);
                draw(Object.assign(entry, entryOf(items[i])));
                past.replaceWith(entry.node);
                if (open?.entry === entry) fillBody(entry);
                return entry;
            });
            // 제자리인 노드는 옮기지 않는다(옮기면 움짤이 멈춘다).
            let ref = cards.firstChild;
            for (const { node } of shown) {
                if (node === ref) ref = node.nextSibling;
                else cards.insertBefore(node, ref);
            }
            watcher.unobserve(end);
            if (shown.length < items.length) watcher.observe(end);
            const now = new Map(shown.map(({ key, node }) => [key, node]));
            const spot = before.find(([key]) => now.has(key));
            if (spot) scrollBy(0, now.get(spot[0]).getBoundingClientRect().top - spot[1]);
        },
    });
    return view;
}

// ---- 상세 화면과 요즘 ----

// 다시 그려도 보던 자리를 지킨다. 화면에서 머리줄에 가장 가까운 data-spot 항목을 같은 자리에 맞춘다.
function keepPlace(root, draw) {
    const line = headLine();
    const spots = () => [...root.querySelectorAll('[data-spot]')].map(node => [node.dataset.spot, node.getBoundingClientRect()]);
    const before = scrollY === 0 ? [] : spots().filter(([, box]) => box.bottom > line).sort(([, a], [, b]) => Math.abs(a.top - line) - Math.abs(b.top - line));
    draw();
    const now = new Map(spots());
    const spot = before.find(([name]) => now.has(name));
    if (spot) scrollBy(0, now.get(spot[0]).top - spot[1].top);
}
const spotted = (node, name) => {
    node.dataset.spot = name;
    return node;
};

// 상세와 요즘의 글 한 줄. 누르면 그 자리에서 본문을 펼친다. kind·key: 어느 배우·작품에 대한 글로 볼지
function postItem(row, kind, key, spread) {
    const { memo, summary } = noteOf(row, kind, key);
    const line = (className, textContent) => textContent && make('span', { className, textContent });
    const head = button('', () => {
        if (!spread.opened.delete(row['키'])) spread.opened.set(row['키'], newSpread());
        show();
    }, { className: 'row' }, line('soft', joined(row['사이트'], row['분류'], row['글 날짜'].slice(0, 10))), line('name', row['글 제목'] || row['키']), line('lead', memo), line('note', summary));
    const item = spotted(make('li', {}, head), `글 ${row['키']}`);
    let body = null;
    const show = () => {
        const opened = spread.opened.get(row['키']);
        head.ariaExpanded = String(Boolean(opened));
        if (opened) item.append(body = make('div', { className: 'body' }, ...postParts(row, opened, true).flatMap(({ nodes }) => nodes)));
        else if (body) {
            unload(body);
            body.remove();
            // 긴 본문을 읽다 접으면 그 글의 제목이 보이게 한다.
            scrollBy(0, Math.min(0, item.getBoundingClientRect().top - headLine()));
        }
        dockSoon();
    };
    show();
    return item;
}
const postList = (list, kind, key, spread, name) => pieces(spread, name, make('ul', { className: 'rows' }), list.length, POSTS, i => postItem(list[i], kind, key, spread));
// 작은 사진. 없으면 빈 칸
const thumb = (path, className) => make('span', { className: `thumb ${className}` }, path && picture(path));

// 상세 화면 위에 붙는 이름 두 줄
const who = (name, sub, ...badges) => make('div', { className: 'who' }, make('h2', { textContent: name }), make('div', {}, sub && make('small', { textContent: sub }), ...badges));

// 가슴 평점. 종합은 크게, 항목은 작게
const bar = (score) => make('meter', { min: 0, max: 5, value: score, ariaHidden: 'true' });
const scoreBox = ([total, ...items]) => total && make('div', { className: 'score' },
    make('p', { className: 'total' }, make('span', { textContent: '가슴 평점' }), make('strong', { textContent: total.score.toFixed(1) }), make('small', { textContent: '/ 5' }), bar(total.score)),
    items.length > 0 && make('dl', {}, ...items.flatMap(({ name, score }) => [make('dt', { textContent: name }), make('dd', {}, bar(score), make('span', { textContent: score.toFixed(1) }))])),
    make('small', { textContent: `${SCORE_NOTE}. 자료가 없는 항목은 기본값으로 계산하고 보이지 않습니다.` }));

let detail = null;      // 상세 화면 { kind: '배우' | '작품', key, spread, parts: [{ name, node }] }
const DETAILS = {
    배우: {
        // 자료에서 사라진 키면 이름과 글만 보인다.
        row: (key) => actorOf(key) ?? { 키: key, '배우(원문)': key },
        pin(row) {
            const { profile } = actorPhotos(row, images());
            const name = row['배우(한국어)'] || row['배우(원문)'];
            return [profile.length > 0 && shot(profile, 0, '프로필 사진 크게 보기'),
                who(name, row['배우(한국어)'] && row['배우(원문)'], row['한국어명 추정'] === 'O' && badge('추정'), hotBadge(row), row['은퇴'] === 'O' && badge('은퇴'))];
        },
        parts(row, spread) {
            const { profile, breast } = actorPhotos(row, images());
            const height = row['신장'];
            const sns = snsOf(row.SNS);
            const scores = scoresOf(row['가슴 평점']);
            const breastLines = linesOf(row['가슴']).filter(line => !scores.length || !line.startsWith('종합 평점 '));   // 종합은 평점 칸에 보인다.
            const found = postsOf('배우', row['키']);
            const cast = listOf(row['출연작 품번']);
            const covers = cast.map(code => workOf(code) && workPhotos(workOf(code), images())[0]);
            const workItem = (i) => {
                const work = workOf(cast[i]);
                return spotted(make('li', {}, button('', () => openDetail('작품', cast[i]), { className: 'row wide' }, covers.some(Boolean) && thumb(covers[i], 'cover'),
                    make('span', {}, make('strong', { textContent: cast[i] }), make('span', { textContent: work?.['제목(한국어)'] || work?.['제목(일본어)'] || '' }),
                        make('small', { textContent: joined(work?.['발매일'], work?.['작품 구분']) })))), `작품 ${cast[i]}`);
            };
            return [
                part('정보', ...block('배우 정보', table([['다른 이름', row['다른 이름']], ['로마자', row['로마자']], ['생년월일', row['생년월일']], ['데뷔일', row['데뷔일']], ['레이블', row['레이블']],
                    ['소속사', row['소속사']], ['출신', row['출신']], ['활동 기간', row['활동 기간']], ['순위', row['순위']]]),
                sns.length > 0 && make('div', { className: 'links' }, ...sns.map(({ label, url }) => link(label, url))))),
                part('신체', ...block('신체 정보', table([['쓰리사이즈', row['쓰리사이즈']], ['키', /^\d+(\.\d+)?$/.test(height) ? `${height}cm` : height], ['가슴', breastLines.join('\n')]]), scoreBox(scores),
                    row['몸매 태그'] && tagsOf(row['몸매 태그']))),
                photoPart(spread, '사진', '프로필 사진', profile),
                photoPart(spread, '가슴', '가슴 사진', breast),
                part('반응', ...block('최근 반응', ...small('팬 반응 소식', row['팬 반응 소식']), ...small('팬 반응', row['팬 반응']))),
                part(`글 ${found.length}`, ...block(`최근 글 ${number(found.length)}개`, ...postList(found, '배우', row['키'], spread, '글'))),
                part(`작품 ${cast.length}`, ...block(`출연작 ${cast.length}편`, ...pieces(spread, '작품', make('ul', { className: 'rows films' }), cast.length, PAGE, workItem))),
            ];
        },
    },
    작품: {
        row: (key) => workOf(key) ?? { 키: key, 품번: key },
        pin(row) {
            const photos = relatedPhotos(row, postsOf('작품', row['키']), images());
            const cover = workPhotos(row, images())[0];
            return [cover && shot(photos, photos.indexOf(cover), '표지 크게 보기'), who(row['품번'], castNamesOf(row), hotBadge(row), ltxBadge(row))];
        },
        parts(row, spread) {
            const cast = castOfWork(row);
            const found = postsOf('작품', row['키']);
            const name = row['제목(한국어)'] || row['제목(일본어)'];
            const actorCard = ({ ja, ko, guess }) => {
                const actor = actorOf(ja);
                const label = make('span', {}, make('strong', { textContent: `${ko || ja}${guess ? ' (추정)' : ''}` }), make('small', { textContent: actor?.['쓰리사이즈'] || (ko && ja) }));
                return actor ? button('', () => openDetail('배우', ja), { className: 'row wide' }, thumb(actorPhotos(actor, images()).profile[0], 'face'), label) : make('div', { className: 'row wide' }, label);
            };
            return [
                part('제목', name && make('h2', { textContent: name }), row['제목(한국어)'] && row['제목(일본어)'] && make('p', { className: 'soft', lang: 'ja', textContent: row['제목(일본어)'] })),
                part(`배우 ${cast.length}`, ...block('주연 배우', cast.length > 0 && make('div', { className: 'cast' }, ...cast.map(actorCard)))),
                part('정보', ...block('작품 정보', table([['발매일', row['발매일']], ['제작사', row['제작사']], ['순위', row['순위']], ['LTX', row.LTX === 'O' && '예'], ['구분', row['작품 구분']],
                    ['글', row['전체 글 수'] && counts(row)]]))),
                photoPart(spread, '사진', '관련 사진', relatedPhotos(row, found, images()), 'scenes'),
                part('반응', ...block('반응', ...small('소개 요약', row['소개 요약']), ...small('반응 요약', row['반응 요약']),
                    (row['소개 요약'] || row['반응 요약']) && row['요약 날짜'] && make('small', { textContent: `${row['요약 날짜']} 요약` }))),
                part(`글 ${found.length}`, ...block(`이 작품을 다룬 글 ${number(found.length)}개`, ...groupPosts(found).flatMap(([group, list]) => [
                    make('h4', { textContent: `${group} ${number(list.length)}` }), ...postList(list, '작품', row['키'], spread, `글 ${group}`)]))),
            ];
        },
    },
};
const castOfWork = (row) => (row['배우(원문)'] ? castOf(row, rows['포털-배우']) : []);
const castNamesOf = (row) => (row['배우(원문)'] ? castNames(row) : '');

function drawDetail() {
    const { row, pin, parts } = DETAILS[detail.kind];
    const item = row(detail.key);
    const shown = parts(item, detail.spread).filter(({ nodes }) => nodes.length);
    const nodes = shown.map(({ name, nodes: inside }) => spotted(make('section', { className: 'part' }, ...inside), name.replace(/ \d+$/, '')));
    unload($('detail'));
    $('detail').replaceChildren(make('div', { className: 'pin' }, button('‹', goBack, { className: 'back', ariaLabel: '뒤로' }), ...pin(item)), ...nodes,
        ...(nodes.length ? [] : [make('p', { className: 'soft', textContent: '자세한 정보가 없습니다.' })]));
    detail.parts = shown.map(({ name }, i) => ({ name, node: nodes[i] }));
}
function openDetail(kind, key) {
    trail.push(here());
    showDetail({ kind, key, spread: newSpread(), parts: [] }, 0);
    $('detail').querySelector('.back')?.focus({ preventScroll: true });
}
function showDetail(next, scroll) {
    detail = next;
    stale.set('detail', 'reset');
    showTab('detail', scroll);
}

// 요즘: 종류마다 가로로 미는 줄과, 누른 항목의 정보가 열리는 칸. key: 연 항목, left: 옆으로 민 자리
const RAILS = [
    { name: '배우', kind: '배우', label: '요즘 뜨는 배우', key: '', spread: null, left: 0 },
    { name: '품번', kind: '작품', label: '요즘 뜨는 작품', key: '', spread: null, left: 0 },
];
function drawTrend() {
    const built = RAILS.map(drawRail).filter(Boolean);
    unload($('trend'));
    $('trend').replaceChildren(...(built.length ? built.map(({ node }) => node) : [make('p', { className: 'soft', textContent: '요즘 뜨는 배우와 작품이 아직 없습니다.' })]));
    for (const { fit } of built) fit();
}
function drawRail(rail) {
    const list = trendingOf(rows['포털-요즘'].values(), rail.name);
    if (!list.some(row => row['값'] === rail.key)) rail.key = '';
    if (!list.length) return null;
    const panel = make('div', { className: 'panel' });
    const line = make('div', { className: `line ${rail.kind === '배우' ? 'faces' : 'covers'}` }, ...list.map(row => button('', () => choose(row['값']), { value: row['값'], className: 'tile' },
        thumb([row['이미지']].find(images().has), rail.kind === '배우' ? 'face' : 'cover'), make('span', { className: 'rank', textContent: row['순위'], ariaLabel: `${row['순위']}위` }),
        rail.kind === '작품' && make('strong', { textContent: row['값'] }), row['이름'] !== row['값'] || rail.kind === '배우' ? make('span', { className: 'name', textContent: row['이름'] }) : null)));
    const draw = () => {
        for (const tile of line.children) tile.ariaExpanded = String(tile.value === rail.key);
        unload(panel);
        panel.replaceChildren(...(rail.key ? panelOf(rail) : []));
        panel.hidden = !rail.key;
        dockSoon();
    };
    const choose = (key) => {
        Object.assign(rail, { key: rail.key === key ? '' : key, spread: newSpread() });
        draw();
        // 열린 칸이 화면 아래에 가리면 줄을 위로 올린다.
        if (rail.key && panel.getBoundingClientRect().top > innerHeight * 0.6) scrollBy({ top: node.getBoundingClientRect().top - headLine(), behavior: motion() });
    };
    const go = (way) => line.scrollBy({ left: way * line.clientWidth * 0.8, behavior: motion() });
    const back = button('‹', () => go(-1), { className: 'side back', ariaLabel: `${rail.label} 앞으로` });
    const next = button('›', () => go(1), { className: 'side next', ariaLabel: `${rail.label} 뒤로` });
    const ends = () => {
        rail.left = line.scrollLeft;
        back.hidden = line.scrollLeft <= 1;
        next.hidden = line.scrollLeft + line.clientWidth >= line.scrollWidth - 1;
    };
    line.addEventListener('scroll', () => { if (line.clientWidth) ends(); }, passive);   // 숨긴 줄은 0
    line.addEventListener('wheel', event => wheelSide(line, event, true), { passive: false });
    const node = spotted(make('section', { className: 'rail' }, make('h2', { textContent: rail.label }), make('div', { className: 'frame' }, line, back, next), panel), rail.name);
    draw();
    return { node, fit() {
        line.scrollLeft = rail.left;
        ends();
    } };
}
function panelOf({ kind, key, spread }) {
    const row = DETAILS[kind].row(key);
    const found = postsOf(kind, key).slice(0, POSTS);
    const notes = kind === '배우' ? ['팬 반응 소식', '팬 반응'] : ['소개 요약', '반응 요약'];
    return [
        make('h3', { textContent: joined(kind === '배우' ? row['배우(한국어)'] || key : key, '최근 언급된 글') }),
        ...(found.length ? postList(found, kind, key, spread, '글') : [make('p', { className: 'soft', textContent: '글이 없습니다.' })]),
        ...notes.flatMap(name => small(name, row[name])),
        button('자세히', () => openDetail(kind, key), { className: 'main' }),
    ];
}
// 세로 휠로 옆으로 민다. pass: 끝에 닿으면 화면 스크롤로 넘긴다.
function wheelSide(line, event, pass) {
    const { scrollLeft, clientWidth, scrollWidth } = line;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || scrollWidth <= clientWidth) return;
    if (pass && (event.deltaY < 0 ? scrollLeft <= 0 : scrollLeft + clientWidth >= scrollWidth - 1)) return;
    event.preventDefault();
    line.scrollLeft += event.deltaY;
}

// ---- 아래 막대 ----
// 평소에는 탭 버튼(#nav), 펼친 글 카드가 화면에 있거나 상세 화면이면 그 구역 버튼(#parts)을 보인다.

const NAV = [['home', '글'], ['actors', '배우'], ['works', '작품'], ['trend', '요즘']];
// 머리줄 아래로 조금 띄운 자리. 누른 구역이 여기에 온다.
// 상세 화면은 머리줄 아래에 붙은 줄(.pin)의 높이를 더한다.
const headLine = () => head + 8 + (tab === 'detail' ? $('detail').firstElementChild.offsetHeight : 0);
const motion = () => (still.matches ? 'instant' : 'smooth');
// entry·names: 버튼을 만든 카드(또는 상세)와 구역 이름, at: 강조한 구역, topped: 「맨 위」로 바꿨는지
// anchor: 머리줄 바로 아래에 보이는 카드·항목 { node, top }(창 크기가 바뀔 때 씀)
// aim: 누른 구역 { at, y, reached }. 옮겨 가는 동안과 도착한 뒤 다시 스크롤할 때까지 그 구역을 강조한다.
const dock = { entry: null, names: '', at: -1, aim: null, topped: false, frame: 0, anchor: null };
const dockSoon = () => { dock.frame ||= requestAnimationFrame(drawDock); };
function drawDock() {
    dock.frame = 0;
    const seen = document.elementFromPoint(innerWidth / 2 - 40, headLine() + 12)?.closest('.card,[data-spot]');
    dock.anchor = seen ? { node: seen, top: seen.getBoundingClientRect().top } : null;
    dock.topped = topShown(dock.topped, scrollY, innerHeight);
    for (const node of $('nav').children) {
        const text = dock.topped && node.value === tab ? '↑ 맨 위' : node.dataset.label;
        if (node.textContent !== text) node.textContent = text;
    }
    const entry = tab === 'detail' ? detail : open && open.view === views[tab] ? open.entry : null;
    const box = entry?.node?.getBoundingClientRect();
    const shown = tab === 'detail' || (Boolean(entry) && box.bottom > head && box.top < innerHeight);
    $('nav').hidden = shown;
    $('parts').hidden = !shown;
    $('fold').textContent = tab === 'detail' ? '뒤로' : '목록';
    if (shown) drawParts(entry);
    else Object.assign(dock, { at: -1, aim: null });
}
function drawParts(entry) {
    const strip = $('strip');
    const names = entry.parts.map(({ name }) => name).join('\n');
    if (dock.entry !== entry || dock.names !== names) {
        Object.assign(dock, { entry, names, at: -1, aim: null });
        strip.replaceChildren(...entry.parts.map(({ name }, i) => button(name, () => goPart(i))));
        strip.scrollLeft = 0;
    }
    if (dock.aim) {
        if (Math.abs(scrollY - dock.aim.y) < 2) dock.aim.reached = true;
        else if (dock.aim.reached) dock.aim = null;
    }
    const atEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const at = dock.aim?.at ?? partAt(entry.parts.map(({ node }) => node.getBoundingClientRect().top), headLine() + 8, atEnd);
    if (at !== dock.at && strip.children[at]) {
        strip.children[dock.at]?.removeAttribute('aria-current');
        const node = strip.children[at];
        node.ariaCurrent = 'true';
        strip.scrollTo({ left: node.offsetLeft - (strip.clientWidth - node.offsetWidth) / 2, behavior: still.matches || dock.at < 0 ? 'instant' : 'smooth' });
        dock.at = at;
    }
    fadeStrip();
}
// 옆으로 더 있는 쪽 끝을 흐리게 한다.
function fadeStrip() {
    const { scrollLeft, clientWidth, scrollWidth } = $('strip');
    $('strip').classList.toggle('before', scrollLeft > 1);
    $('strip').classList.toggle('after', scrollLeft + clientWidth < scrollWidth - 1);
}
function goPart(at) {
    const top = scrollY + dock.entry.parts[at].node.getBoundingClientRect().top - headLine();
    const y = Math.round(Math.max(0, Math.min(top, document.documentElement.scrollHeight - innerHeight)));
    dock.aim = { at, y, reached: false };
    scrollTo({ top: y, behavior: motion() });
    dockSoon();
}

// ---- 탭 ----

const filter = { site: '', category: '', ltx: false, hot: false };
const queries = { home: '', actors: '', works: '' };   // 탭마다의 검색어
const found = (name, kind, list) => (queries[name].trim()
    ? search(once(`찾기 ${kind}`, () => indexSearch(kind, list, { actors: rows['포털-배우'], works: rows['포털-작품'] })), queries[name])
    : list);

const views = {
    home: createList($('home'), {
        kind: '글',
        items() {
            fillChoices($('site'), '사이트 전체', choicesOf(posts(), '사이트'), 'site');
            fillChoices($('category'), '분류 전체', choicesOf(filterPosts(posts(), { site: filter.site }), '분류'), 'category');
            return filterPosts(found('home', '글', posts()), filter);
        },
        label: (total) => `글 ${number(total)}개`,
    }),
    actors: createList($('actors'), { kind: '배우', items: () => found('actors', '배우', actors()), label: (total) => `배우 ${number(total)}명` }),
    works: createList($('works'), { kind: '작품', items: () => found('works', '작품', works()), label: (total) => `작품 ${number(total)}개` }),
    trend: { reset: drawTrend, patch: () => keepPlace($('trend'), drawTrend) },
    detail: { reset: drawDetail, patch: () => keepPlace($('detail'), drawDetail) },
};

// 고른 값이 새 목록에 없으면 거르기를 끈다.
function fillChoices(select, all, choices, name) {
    if (!choices.some(([value]) => value === filter[name])) filter[name] = '';
    select.replaceChildren(...[['', 0], ...choices].map(([value, total]) => make('option', { value, textContent: value ? `${value} (${number(total)})` : all })));
    select.value = filter[name];
}

let tab = 'home';
const trail = [];               // 이전 화면 [{ tab, detail, scroll }]
const scrolls = new Map();      // 탭 → 보던 자리
const stale = new Map();        // 탭 → 'reset' | 'patch'. 안 보이는 탭은 열 때 고친다.

function press(group, value) {
    for (const node of group.children) node.ariaPressed = String(node.value === value);
}
// scroll: 열 자리(없으면 그 탭에서 보던 자리)
function showTab(next, scroll) {
    scrolls.set(tab, scrollY);
    if (scroll !== undefined) scrolls.set(next, scroll);
    tab = next;
    for (const name of [...Object.keys(views), 'settings']) $(name).hidden = name !== tab;
    dock.topped = false;
    for (const node of [...$('nav').children, $('gear')]) {
        if (node.value === tab) node.ariaCurrent = 'page';
        else node.removeAttribute('aria-current');
    }
    refreshView();
}
// 보이는 탭을 자료에 맞춘다.
function refreshView() {
    $('notice').hidden = Boolean(portal) || tab === 'settings';
    if (tab === 'settings') showSettings();
    else {
        $(tab).hidden = !portal;
        if (portal && stale.get(tab) === 'reset') views[tab].reset();
    }
    scrollTo(0, scrolls.get(tab) ?? 0);
    if (portal && stale.get(tab) === 'patch') views[tab].patch();
    stale.delete(tab);
    dockSoon();
}
const here = () => ({ tab, detail, scroll: scrollY });
// 아래 막대로 옮길 때는 같은 탭이 뒤로 가기에 여러 번 쌓이지 않게 한다. 상세는 설정을 보고 돌아올 때만 남긴다.
function moveTab(next) {
    if (next === tab) return scrollTo(0, 0);
    const kept = trail.filter(past => (past.tab === 'detail' ? next === 'settings' : past.tab !== next && past.tab !== tab));
    trail.splice(0, trail.length, ...kept, here());
    showTab(next);
}
function goBack() {
    if (!$('viewer').hidden) return closeViewer(), true;
    if (open && open.view === views[tab]) return toggleCard(open.view, open.entry), true;
    const past = trail.pop();
    if (!past) return false;
    if (past.tab === 'detail') showDetail(past.detail, past.scroll);
    else showTab(past.tab);
    return true;
}

function showSettings() {
    if (phone && document.activeElement !== $('base')) $('base').value = phone.base();
    const pairs = phone ? [['파일 접근', phone.hasAccess() ? '허락함' : '허락 안 함']] : [];
    if (portal) {
        pairs.push(['지침 버전', portal.guideVersion], ['내보낸 시각', portal.exportedAt],
            ...TABS.map(name => [name, joined(`${number(rows[name].size)}줄`, portal.changedAt?.[name])]));
    } else pairs.push(['자료', '읽지 못함']);
    $('status').replaceChildren(...pairs.flatMap(([label, value]) => [make('dt', { textContent: label }), make('dd', { textContent: value ?? '' })]));
}

// ---- 자료 읽기 ----

let toastTimer;
function toast(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}
function notice(text) {
    $('notice').firstElementChild.textContent = text;
    if (portal || tab === 'settings') toast(text);   // 안내 칸이 안 보일 때
}

let reading = null;
// 파일이 바뀌었을 때만 다시 읽는다. 실패하면 지난 화면을 그대로 두고 다음에 다시 읽는다.
function refresh(asked = false) {
    reading ??= read(asked).finally(() => { reading = null; });
    return reading;
}
async function read(asked) {
    const allowed = !phone || phone.hasAccess();
    $('gate').hidden = allowed;
    $('portal').hidden = !allowed;
    if (!allowed) return;
    const base = phone?.base();
    const found = phone?.dataStamp();   // 컴퓨터는 응답의 ETag로 본다.
    if (found === '') notice(`자료 파일이 없습니다. ${base}/_portal/portal.json을 찾지 못했습니다.`);
    else if (found && found === stamp) {
        if (asked) toast('새 자료가 없습니다.');
    } else {
        if (!portal) notice('자료를 읽는 중입니다.');
        try {
            const response = await fetch(DATA_URL, { cache: phone ? 'no-store' : 'no-cache' }).catch(() => { throw new Error(phone ? '자료 파일을 열지 못했습니다.' : 'AvDict가 켜져 있는지 확인해 주세요.'); });
            if (!phone && response.status === 404) throw new Error('AvDict에서 포털 내보내기를 한 번 돌려 주세요.');
            if (!response.ok) throw new Error(`자료 파일을 열지 못했습니다(${response.status}).`);
            const text = await response.text();
            const mark = found ?? response.headers.get('etag');
            if (mark === stamp) {
                if (asked) toast('새 자료가 없습니다.');
                return;
            }
            const next = parsePortal(text);
            if (base !== phone?.base()) return;   // 읽는 사이 기준 경로를 바꿨으면 버린다(바꾼 쪽이 다시 읽는다).
            apply(next);
            stamp = mark;
            $('toast').hidden = true;   // 지난번 읽기 실패 알림
            if (asked) toast('새로 고쳤습니다.');
        } catch (err) {
            notice(`자료를 읽지 못했습니다. ${err instanceof SyntaxError ? '파일이 아직 다 오지 않았거나 깨졌습니다.' : err.message}`);
        }
    }
    refreshHere();
}
function apply(next) {
    const first = !portal;
    const changed = changedTabs(portal, next, rows);
    const fresh = Object.fromEntries(changed.map(name => [name, rowsOf(next.tabs[name])]));
    rows = { ...rows, ...fresh };
    portal = { guideVersion: next.guideVersion, exportedAt: next.exportedAt, changedAt: next.changedAt };
    if (!changed.length) return;
    memo.clear();
    for (const name of Object.keys(views)) if (first || stale.get(name) !== 'reset') stale.set(name, first ? 'reset' : 'patch');
}
// 보던 자리를 잃지 않고 지금 탭을 고친다.
function refreshHere() {
    scrolls.set(tab, scrollY);
    refreshView();
}

// ---- 누르기 ----

$('ask').onclick = () => phone.askAccess();
$('refresh').onclick = () => refresh(true);
$('toSettings').onclick = () => moveTab('settings');
function setFull(value) {
    if (value === full) return;
    full = value;
    $('light').ariaPressed = String(!full);
    $('full').ariaPressed = String(full);
    if (!portal) return;
    // 상세와 요즘은 두 버전이 같다.
    for (const name of ['home', 'actors', 'works']) if (stale.get(name) !== 'reset') stale.set(name, 'patch');
    if (stale.has(tab)) refreshHere();
}
$('light').onclick = () => setFull(false);
$('full').onclick = () => setFull(true);

const refilter = () => { views.home.reset(); scrollTo(0, 0); };
$('site').onchange = () => { filter.site = $('site').value; refilter(); };
$('category').onchange = () => { filter.category = $('category').value; refilter(); };
for (const name of ['ltx', 'hot']) {
    $(name).onclick = () => {
        filter[name] = !filter[name];
        $(name).ariaPressed = String(filter[name]);
        refilter();
    };
}

for (const input of document.querySelectorAll('.query')) {
    let typing;
    input.oninput = () => {
        clearTimeout(typing);
        typing = setTimeout(() => {
            if (input.value === queries[input.name]) return;
            queries[input.name] = input.value;
            if (!portal) return;
            views[input.name].reset();
            if (tab === input.name) scrollTo(0, 0);
            else scrolls.delete(input.name);
        }, 200);
    };
    input.onkeydown = ({ key, isComposing }) => { if (key === 'Enter' && !isComposing && coarse.matches) input.blur(); };
}

$('saveBase').onclick = () => {
    if (!phone.setBase($('base').value)) return toast('/로 시작하는 폴더 경로를 적어 주세요.');
    $('base').blur();
    if (open) closeCard();
    portal = null;
    stamp = '';
    Promise.resolve(reading).then(() => refresh(true));
};

$('nav').append(...NAV.map(([value, label]) => {
    const node = button(label, () => moveTab(value), { value });
    node.dataset.label = label;
    return node;
}));
$('gear').onclick = () => moveTab('settings');
$('fold').onclick = () => {
    if (tab === 'detail') return goBack();
    const { view, entry } = open;
    toggleCard(view, entry);
    entry.node.querySelector('.title').focus({ preventScroll: true });   // 누른 버튼이 사라지므로
};
$('strip').addEventListener('scroll', fadeStrip, passive);
$('strip').addEventListener('wheel', event => wheelSide($('strip'), event), { passive: false });
window.addEventListener('scroll', dockSoon, passive);
// 창 크기나 방향이 바뀌면 줄 수가 달라지므로, 머리줄 아래에 보이던 카드·항목을 같은 자리에 둔다.
window.addEventListener('resize', () => {
    const next = headHeight();
    if (next !== head) {
        head = next;
        previews.disconnect();
        previews = watchPreviews();
        for (const row of document.querySelectorAll('.roll>.preview')) previews.observe(row);
    }
    const { node, top } = dock.anchor ?? {};
    if (scrollY > 0 && node?.isConnected && node.offsetParent) scrollBy(0, node.getBoundingClientRect().top - top);
    dockSoon();
});
// 옮겨 가는 중에 직접 스크롤하면 누른 구역을 놓는다.
for (const name of ['wheel', 'touchstart', 'keydown']) {
    document.addEventListener(name, ({ target }) => { if (!target.closest?.('#parts')) dock.aim = null; }, passive);
}

// 터치 기기는 검색칸을 쓰는 동안 아래 막대를 숨긴다(style.css). 키보드가 닫히면 입력을 마친 것으로 본다.
const coarse = matchMedia('(pointer: coarse)');
let lowest = visualViewport.height;
visualViewport.addEventListener('resize', () => {
    lowest = Math.min(lowest, visualViewport.height);
    if (visualViewport.height < lowest + 100) return;   // 주소 막대가 접힌 정도는 넘어간다.
    lowest = visualViewport.height;
    if (coarse.matches) document.querySelector('.query:focus')?.blur();
});
$('prev').onclick = () => turnByHand(-1);
$('next').onclick = () => turnByHand(1);
$('auto').onclick = () => setAuto(!viewer.auto);
$('close').onclick = closeViewer;
let touch = null;
const stage = $('viewer').querySelector('.stage');
stage.ontouchstart = ({ touches }) => {
    touch = touches.length === 1 ? touches[0].clientX : null;
    viewer.touched = true;
};
stage.ontouchend = ({ changedTouches, touches }) => {
    viewer.touched = touches.length > 0;
    const moved = touch === null ? 0 : changedTouches[0].clientX - touch;
    if (Math.abs(moved) > 50 && viewer.paths.length > 1) turnByHand(moved < 0 ? 1 : -1);
    touch = null;
};
stage.ontouchcancel = () => {
    touch = null;
    viewer.touched = false;
};

// 앱(MainActivity.kt)이 부른다: 앞으로 왔을 때, 뒤로 가기(닫을 것이 있었으면 true)
window.portalResume = () => { refresh(); };
window.portalBack = goBack;
if (!phone) {
    for (const node of document.querySelectorAll('.phone')) node.hidden = true;
    document.onvisibilitychange = () => { if (!document.hidden) refresh(); };
    onkeydown = ({ key, target }) => { if (key === 'Escape' && !target.matches('input,select')) goBack(); };   // 휴대폰의 뒤로 가기 대신
}

showTab('home');
refresh();
