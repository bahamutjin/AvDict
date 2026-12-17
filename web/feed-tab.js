// '피드' 탭: 모은 글과 순위를 배우·품번·글로 보여 준다. 글과 이름은 외부 사이트 자료라서 textContent로만 넣는다.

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

const PAGE = 24;
const TAGS = 12;
const MARKS = 5;   // 정리 한 줄에 보이는 평가 태그 수   // 글 하나에 배우가 수십 명인 순위 글이 있어 처음에는 이만큼만 보인다.
const $ = (id) => document.getElementById(id);
const make = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child || child === 0));
    return node;
};
const button = (textContent, onclick, props) => make('button', { type: 'button', textContent, onclick, ...props });
const link = (textContent, url, props) => (isWebUrl(url) ? make('a', { textContent, href: url, target: '_blank', rel: 'noopener', ...props }) : make('span', { textContent, ...props }));
const count = (number) => number.toLocaleString('ko');
const stats = ({ views, likes, comments = null }) => [[views, '조회'], [likes, '추천'], [comments, '댓글']].filter(([value]) => value !== null).map(([value, label]) => `${label} ${count(value)}`).join(' · ');
const photo = (path, alt, onerror) => make('img', { loading: 'lazy', alt, onerror, src: imageUrl(path) });

export function createFeedTab({ api, say, job }) {
    let index = indexFeed({ posts: [], actors: [], works: [] });
    let loaded = false;
    let view = 'actors';
    let list = [];
    let shown = PAGE;
    let photos = [];   // 크게 보는 사진 목록
    let at = 0;
    const VIEWS = { actors: ['feedActors', actorCard, '명'], works: ['feedWorks', workCard, '개'], posts: ['feedPosts', postCard, '개'] };

    // 4줄을 넘는 요약에만 펼치기를 보인다. 화면 폭이 바뀌어도 맞춘다.
    const summaries = new ResizeObserver((entries) => {
        for (const { target } of entries) if (target.classList.contains('clamp')) target.nextElementSibling.hidden = target.scrollHeight <= target.clientHeight + 1;
    });

    async function load() {
        $('feedCount').textContent = '피드를 읽는 중입니다.';
        try {
            index = indexFeed(await api('feed'));
        } catch (err) {
            $('feedCount').textContent = '피드를 읽지 못했습니다. 새로고침을 누르세요.';
            throw err;
        }
        loaded = true;
        const site = $('feedSite').value;
        const sites = [...new Set(index.posts.map(post => post.site))].sort((a, b) => a.localeCompare(b, 'ko'));
        $('feedSite').replaceChildren(new Option('사이트 전체', ''), ...sites.map(name => new Option(name, name)));
        $('feedSite').value = sites.includes(site) ? site : '';
        draw();
    }

    function draw() {
        list = filterFeed(index, view, {
            query: $('feedSearch').value, site: $('feedSite').value, ltx: $('feedLtx').checked, hot: $('feedHot').checked, ranked: $('feedRanked').checked,
        });
        for (const [name, [id]] of Object.entries(VIEWS)) $(id).ariaPressed = String(name === view);
        $('feedSite').hidden = view !== 'posts';
        $('feedRanked').parentElement.hidden = view !== 'actors';
        const total = index[view].length;
        $('feedCount').textContent = list.length ? `${count(list.length)}${VIEWS[view][2]}${list.length < total ? ` / 전체 ${count(total)}${VIEWS[view][2]}` : ''}`
            : total ? '조건에 맞는 것이 없습니다. 검색어나 거르기를 바꿔 보세요.' : '모은 자료가 없습니다. 새 글 가져오기를 누르세요.';
        drawPending();
        drawConflicts();
        summaries.disconnect();
        $('feedCards').replaceChildren();
        shown = 0;
        more();
    }

    function more() {
        $('feedCards').append(...list.slice(shown, shown + PAGE).map(VIEWS[view][1]));
        shown += PAGE;
        $('feedMore').hidden = shown >= list.length;
        $('feedMore').textContent = `더 보기 (${count(Math.max(list.length - shown, 0))}${VIEWS[view][2]} 남음)`;
    }

    // 배우나 품번을 누르면 거르기를 풀고 그 카드를 맨 앞에 보여 준다.
    function open(next, key) {
        view = next;
        $('feedSearch').value = key;
        for (const id of ['feedLtx', 'feedHot', 'feedRanked']) $(id).checked = false;
        draw();
        $('feed').scrollIntoView();
        $(VIEWS[view][0]).focus({ preventScroll: true });
    }

    const nameOf = (ja) => index.actorBy.get(ja)?.ko || ja;
    const ltxBadge = () => make('span', { className: 'badge ltx', textContent: 'LTX' });
    const hotMark = () => make('span', { title: '최근 30일에 여러 번 언급됨', textContent: ' 🔥' });
    const actorTag = (ja) => (index.actorBy.has(ja) ? button(nameOf(ja), () => open('actors', ja), { className: 'tag', title: ja }) : make('span', { className: 'tag', textContent: ja }));
    function codeTag(code) {
        const work = index.workBy.get(code);
        if (!work) return make('span', { className: 'tag', textContent: code });
        return make('span', { className: 'pair' }, button(code, () => open('works', code), { className: 'tag', title: work.ko || work.ja }), work.ltx && ltxBadge());
    }
    function tags(items, toTag, label) {
        if (!items.length) return null;
        const row = make('div', { className: 'tags', role: 'group', ariaLabel: label }, ...items.slice(0, TAGS).map(toTag));
        if (items.length > TAGS) {
            const rest = button(`+${items.length - TAGS}`, () => {
                const added = items.slice(TAGS).map(toTag);
                rest.replaceWith(...added);
                (added[0].matches('button') ? added[0] : added[0].querySelector('button'))?.focus();
            }, { className: 'tag', ariaLabel: `${label} ${items.length - TAGS}개 더 보기` });
            row.append(rest);
        }
        return row;
    }
    const rankBadges = (ranks) => ranks.length > 0 && make('div', { className: 'tags' }, ...latestRanks(ranks).map(rank => make('span', { className: 'badge', textContent: rankLabel(rank) })));

    // 펼칠 때 내용을 만든다.
    function fold(label, items, toItem) {
        if (!items.length) return null;
        const box = make('details', {}, make('summary', { textContent: label }));
        box.addEventListener('toggle', () => box.append(make('ul', {}, ...items.map(toItem))), { once: true });
        return box;
    }
    const rankItem = (rank) => make('li', {}, link(rankLabel(rank), rank.url), rank.comment && make('p', { textContent: rank.comment }));
    const postLink = (post) => [link(post.title || post.url, post.url), make('small', { textContent: [post.site, post.date.slice(0, 10)].filter(Boolean).join(' · ') })];
    const noteItem = ({ text, url }) => {
        const post = index.postBy.get(url);
        return make('li', {}, make('p', { textContent: text }), ...(post ? postLink(post) : [link('출처', url)]));
    };
    const postItem = (post) => make('li', {}, ...postLink(post), make('small', { textContent: stats(post) }));

    // 큰 사진과 사진 줄. 불러오지 못한 사진은 빼고 크게 본다.
    function pictures(main, others, name, empty) {
        const paths = [...new Set([main, ...others])].filter(Boolean);
        const picture = (path, className, failed) => {
            const node = button('', () => enlarge(paths, path, name), { className, ariaLabel: `${name} 사진 크게 보기` });
            node.append(photo(path, '', () => {
                paths.splice(paths.indexOf(path), 1);
                failed(node);
            }));
            return node;
        };
        const blank = () => make('div', { className: 'photo blank', textContent: empty });
        const strip = paths.filter(path => path !== main).map(path => picture(path, 'thumb', node => node.remove()));
        return [main ? picture(main, 'photo', node => node.replaceWith(blank())) : blank(), strip.length > 0 && make('div', { className: 'strip' }, ...strip)];
    }

    function enlarge(paths, path, name) {
        photos = paths.map(src => ({ src, name }));
        at = paths.indexOf(path);
        turn(0);
        $('feedViewer').showModal();
    }
    function turn(step) {
        at = (at + step + photos.length) % photos.length;
        $('feedPhoto').src = imageUrl(photos[at].src);
        $('feedPhoto').alt = `${photos[at].name} 사진`;
        $('feedPhotoCount').textContent = `${photos[at].name} ${at + 1}/${photos.length}`;
        $('feedPrev').hidden = $('feedNext').hidden = photos.length < 2;
    }

    const snsItem = ({ name, account, date, original, text, url, own }) => make('li', {},
        own && make('span', { className: 'badge', textContent: '본인' }), make('p', { textContent: text, title: original }),
        make('small', {}, link(`${name} @${account}`, `https://x.com/${account}`), ` · ${date} · `, link('모음 글', url)));
    function reactionBox(reaction) {
        const lines = [['소식', reaction?.news], ['팬 반응', reaction?.mood]].filter(([, text]) => text);
        if (!lines.length && !reaction?.posts.length) return null;
        return make('section', { className: 'reaction', ariaLabel: 'SNS 요약' },
            ...lines.flatMap(([label, text]) => [make('h3', { textContent: label }), make('p', { textContent: text })]),
            make('small', { textContent: `X 게시물 ${count(reaction.total)}개 요약 · ${reaction.date}` }),
            fold(`대표 SNS 글 ${reaction.posts.length}개`, reaction.posts, snsItem));
    }

    function actorCard(actor) {
        const name = actor.ko || actor.ja;
        const [main, strip] = pictures(mainPhoto(actor.images), actor.images.map(({ path }) => path), name, '사진 없음');
        const facts = [['데뷔', actor.debut], ['소속사', actor.agency], ['레이블', actor.label], ['생년월일', actor.birth], ['키', actor.height], ['출신', actor.home]].filter(([, value]) => value);
        return make('article', { className: 'card' },
            make('div', { className: 'person' }, main, make('div', {},
                make('h2', {}, name, actor.hot && hotMark()),
                make('small', { textContent: [actor.ko && actor.ja, actor.roman].filter(Boolean).join(' · ') }),
                ...['예전 활동명', '표기 차이'].map(kind => [kind, actor.names.filter(name => name.kind === kind)]).filter(([, names]) => names.length).map(([kind, names]) => make('p', {
                    className: 'names', textContent: `${kind === '예전 활동명' ? kind : '다른 표기'}: ${names.map(({ ja, ko }) => (kind === '예전 활동명' && ko ? `${ko}(${ja})` : ja)).join(', ')}`,
                })),
                actor.sizes && make('p', { textContent: actor.sizes }),
                actor.active && make('p', {}, activeLabel(actor.active), ' · ', link('출처', actor.active.url)),
                facts.length > 0 && make('dl', {}, ...facts.flatMap(([label, value]) => [make('dt', { textContent: label }), make('dd', { textContent: value })])))),
            rankBadges(actor.ranks),
            actor.sns.length > 0 && make('div', { className: 'tags' }, ...actor.sns.map(({ kind, account, url, role }) => {
                const node = link([kind, role].filter(Boolean).join(' '), url, { className: 'tag sns', title: account });
                node.dataset.kind = kind;
                return node;
            })),
            tags(actor.codes, codeTag, '출연 품번'),
            strip,
            reactionBox(actor.reaction),
            fold(`순위 기록 ${actor.ranks.length}건`, sortRanks(actor.ranks), rankItem),
            fold(`소식·소개 ${actor.notes.length}건`, actor.notes, noteItem));
    }

    function workCard(work) {
        const [cover, strip] = pictures(work.cover, work.shots, work.code, '표지 없음');
        const posts = index.postsOf.get(work.code);
        return make('article', { className: 'card' }, cover, strip,
            make('h2', {}, work.code, work.hot && hotMark(), work.ltx && ltxBadge()),
            work.ko && make('p', { textContent: work.ko }),
            work.ja && make(work.ko ? 'small' : 'p', { textContent: work.ja }),
            tags(work.actors, actorTag, '배우'),
            (work.makers.length > 0 || work.date) && make('small', { textContent: [work.makers.length > 0 && `제작사 ${work.makers.join(' / ')}`, work.date && `발매일 ${work.date}`].filter(Boolean).join(' · ') }),
            rankBadges(work.ranks),
            posts.length > 0 && make('small', { textContent: [`언급 글 ${count(posts.length)}개`, stats(sumPosts(posts))].filter(Boolean).join(' · ') }),
            fold(`소개 ${work.notes.length}건`, work.notes, noteItem),
            fold(`언급된 글 ${posts.length}개`, posts, postItem));
    }

    function postCard(post) {
        const card = make('article', { className: 'card' },
            post.image && make('div', { className: 'photo' }, photo(post.image, '', ({ target }) => target.parentElement.remove())),
            make('h2', {}, link(post.title || post.url, post.url), post.ltx && ltxBadge()),
            make('small', { textContent: [post.site, post.category, post.date].filter(Boolean).join(' · ') }),
            make('small', { textContent: stats(post) }));
        const expiry = expiryOf(post.expires, localDay());
        const seen = seenLabel(post.seen);
        if (expiry || seen) card.append(make('small', {},
            expiry && make('span', { className: `badge expiry ${expiry.state}`, textContent: expiry.label, title: `첨부 만료일 ${post.expires}` }), expiry && seen && ' ', seen));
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
        // 정리가 있는 배우·품번은 메모·평가 태그·요약과 함께 따로 보이고, 나머지는 지금처럼 태그로 보인다.
        const digestOf = (kind, value) => post.digests?.find(item => item.kind === kind && item.value === value);
        const digested = [...post.actors.map(ja => ['배우', ja]), ...post.codes.map(code => ['품번', code])].map(([kind, value]) => digestOf(kind, value)).filter(Boolean);
        card.append(...[
            digested.length > 0 && make('ul', { className: 'digests', ariaLabel: '배우·품번 정리' }, ...digested.slice(0, TAGS).map(digestItem)),
            fold(`정리 ${digested.length - TAGS}건 더 보기`, digested.slice(TAGS), digestItem),
            tags(post.actors.filter(ja => !digestOf('배우', ja)), actorTag, '배우'),
            tags(post.codes.filter(code => !digestOf('품번', code)), codeTag, '품번'),
        ].filter(Boolean));
        return card;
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
        $('feedNames').hidden = !index.pending.length;
        $('feedNames').firstElementChild.textContent = `같은 배우인지 확인할 이름 ${index.pending.length}개`;
        $('feedNames').lastElementChild.replaceChildren(...index.pending.map(({ ja, ko, other, otherKo, why }) => {
            const label = (name, korean) => (korean ? `${korean}(${name})` : name);
            const typed = make('input', { type: 'text', placeholder: '같은 배우의 다른 일본어명', hidden: Boolean(other), value: other });
            const answer = (mainOf) => () => job(async () => {
                const main = mainOf();
                await api('feed-name', { ja, other: typed.value, main });
                await load();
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
        const { births, dates } = index.conflicts;
        const rows = [...births.map(({ ja, ko, master, post, url }) => [ko ? `${ko}(${ja})` : ja, master, post, url]), ...dates.map(({ code, saved, post, url }) => [code, saved, post, url])];
        $('feedConflicts').hidden = !rows.length;
        $('feedConflicts').firstElementChild.textContent = `값이 서로 다른 항목 ${rows.length}개`;
        $('feedConflicts').querySelector('tbody').replaceChildren(...rows.map(([name, saved, post, url]) => make('tr', {},
            make('td', { textContent: name }), make('td', { textContent: saved }), make('td', { textContent: post }), make('td', {}, link('출처', url)))));
    }

    // 배우·품번을 하나도 찾지 못한 글 주소
    function drawEmpty(urls) {
        $('feedEmpty').hidden = !urls.length;
        $('feedEmpty').firstElementChild.textContent = `배우·품번을 찾지 못한 글 ${urls.length}개`;
        $('feedEmpty').lastElementChild.replaceChildren(...urls.map(url => make('li', {}, link(url, url))));
    }

    const collect = () => job(async (each) => {
        if (!loaded) await load();
        const sources = index.sources.filter(({ collector }) => collector !== 'kone');
        const errors = [];
        const empty = [];
        let read = 0;
        let failed = 0;
        await each(sources, async ({ url, name }, label) => {
            say(`${name} 새 글을 가져오는 중 (${label}). 목록 하나에 몇 분 걸릴 수 있습니다.`);
            try {
                const result = await api('feed-collect', { url, pages: 1 });
                read += result.read ?? 0;
                failed += result.failed.length;
                empty.push(...(result.empty ?? []));
            } catch (err) {
                errors.push(`${name}: ${err.message}`);
            }
        });
        await load();
        drawEmpty(empty);
        say(sources.length ? `새 글 ${read}개를 가져왔습니다. 실패 ${failed + errors.length}건${errors.length ? ` (읽지 못한 목록 ${errors.join(' / ')})` : ''}.${empty.length ? ` 배우·품번을 찾지 못한 글 ${empty.length}개.` : ''}` : '가져올 목록이 없습니다.', failed + errors.length > 0);
    });

    // 작업 중에도 카드를 보고 찾을 수 있게, 새로 읽는 버튼만 막는다.
    function refresh(busy = false) {
        for (const el of $('feed').querySelectorAll('button, input, select')) el.disabled = false;
        $('feedCollect').disabled = $('feedReload').disabled = busy;
        for (const el of $('feedNames').querySelectorAll('button')) el.disabled = busy;
        $('feedStop').disabled = !busy;
    }

    for (const [name, [id]] of Object.entries(VIEWS)) $(id).onclick = () => { view = name; draw(); };
    for (const id of ['feedSite', 'feedLtx', 'feedHot', 'feedRanked']) $(id).onchange = draw;
    $('feedSearch').oninput = draw;
    $('feedMore').onclick = more;
    $('feedCollect').onclick = collect;
    $('feedReload').onclick = () => job(async () => { await load(); say('피드를 새로 읽었습니다.'); });
    $('feedPrev').onclick = () => turn(-1);
    $('feedNext').onclick = () => turn(1);
    $('feedViewerClose').onclick = () => $('feedViewer').close();
    $('feedViewer').onkeydown = ({ key }) => { if (key === 'ArrowLeft') turn(-1); else if (key === 'ArrowRight') turn(1); };
    return { show: () => { if (!loaded) load().catch(err => say(err.message, true)); }, refresh };
}
