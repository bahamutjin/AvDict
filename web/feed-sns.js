// 새 조건을 고르면 목록을 통째로 교체한다. 늦게 온 응답은 이전 목록에만 붙는다.
import { button, isWebUrl, link, make } from './feed-ui.js';

function snsCard(row, summary, ctx) {
    const { ja, ko, date, author, translation, original, url } = row;
    const who = button(ko || ja, () => ctx.openActor(ja), { className: 'hash', title: ja });
    const when = make('small', { textContent: date ? (summary ? `갱신 ${date}` : date) : '날짜 미상' });
    const head = make('header', {}, who, when);
    const line = textContent => make('p', { textContent });
    if (summary) {
        return make('article', { className: 'card' }, head,
            row.news && make('strong', { textContent: '소식' }), row.news && line(row.news),
            row.mood && make('strong', { textContent: '팬 반응' }), row.mood && line(row.mood),
            button(`X 게시물 보기 · 요약 당시 ${row.total.toLocaleString('ko')}개`,
                () => ctx.go({ pane: 'sns', filter: { actor: ja } }), { className: 'hash' }));
    }
    const role = author === 'own' ? '본인 글' : author === 'fan' ? '팬 글' : '미확인';
    return make('article', { className: 'card' }, head,
        make('small', { textContent: [role, row.name, row.account && `@${row.account}`].filter(Boolean).join(' · ') }),
        line(translation || original),
        translation && make('details', {}, make('summary', { textContent: '원문 펼치기' }), line(original)),
        isWebUrl(url) && link('원문 모음 글 ↗', url));
}

export function showSns(section, ctx, filter = {}) {
    const summary = filter.view === 'summary';
    const go = options => ctx.go({ pane: 'sns', filter: options });
    const views = make('div', { className: 'bar' },
        button('X 게시물', () => go({}), { ariaPressed: String(!summary) }),
        button('소식·반응 요약', () => go({ view: 'summary' }), { ariaPressed: String(summary) }));
    const input = (placeholder, value = '') => make('input', { type: 'search', placeholder, ariaLabel: placeholder, value });
    const name = input('배우 이름', filter.name || filter.actor);
    const text = input('원문·번역 검색', filter.text);
    const translated = make('input', { type: 'checkbox', checked: filter.translated === '1' });
    const author = make('select', { ariaLabel: '작성자' }, ...[['', '작성자 전체'], ['own', '본인 글'], ['fan', '팬 글']]
        .map(([value, textContent]) => make('option', { textContent, value, selected: value === filter.author })));
    const search = () => go({
        ...(name.value === filter.actor ? { actor: filter.actor } : { name: name.value.trim() }),
        author: author.value, translated: translated.checked ? '1' : '', text: text.value.trim(),
    });
    author.onchange = translated.onchange = search;
    const form = make('form', { className: 'bar', onsubmit: event => { event.preventDefault(); search(); } },
        name, text, author, make('label', {}, translated, make('span', { textContent: '번역 있음' })),
        button('검색', null, { type: 'submit' }), button('초기화', () => go({})));
    const list = make('div', { className: 'sns-list' });
    const status = make('p', { role: 'status' });
    const more = button('더 보기', append, { className: 'more' });
    section.replaceChildren(views, ...(summary ? [] : [form]), list, status, more);
    let before;
    async function append() {
        status.textContent = '읽는 중입니다.';
        more.disabled = true;
        try {
            const { items, next } = await ctx.api('feed-sns', { ...filter, before });
            list.append(...items.map(row => snsCard(row, summary, ctx)));
            before = next;
            more.hidden = !next;
            status.textContent = list.childElementCount ? '' : '조건에 맞는 글이 없습니다.';
        } catch (err) { status.textContent = `글을 읽지 못했습니다. ${err.message}`; }
        finally { more.disabled = false; }
    }
    return append();
}
