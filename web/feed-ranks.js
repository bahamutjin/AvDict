// 순위표의 기간 선택은 서버에서도 쓴다. 선택한 기간의 줄만 화면으로 보낸다.
import { button, imageUrl, link, make } from './feed-ui.js';

const PERIOD_END = { 상반기: '06', 하반기: '12', 연간: '12', '1분기': '03', '2분기': '06', '3분기': '09', '4분기': '12' };
export const periodEnd = period => period.replace(/[^-]+$/, part => PERIOD_END[part] ?? part);
function periodKind(period) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(period)) return '날짜';
    if (/^\d{4}-\d{2}$/.test(period)) return '월';
    if (/^\d{4}-[1-4]분기$/.test(period)) return '분기';
    if (/^\d{4}-[상하]반기$/.test(period)) return '반기';
    if (/^\d{4}-연간$/.test(period)) return '연간';
    return '';
}

export function rankPage(records, { kind, source, period } = {}) {
    kind = kind === '품번' ? '품번' : '배우';
    const all = records.filter(row => row.kind === kind);
    const sources = [...new Set(all.map(row => row.source).filter(name => name !== '언급 순위'))].sort((a, b) => a.localeCompare(b, 'ko'));
    sources.push('언급 순위');
    if (!sources.includes(source)) source = sources[0];
    const list = all.filter(row => row.source === source);
    const periods = [...new Set(list.map(row => row.period))].sort((a, b) =>
        Number(a === '기간 미상') - Number(b === '기간 미상') || periodEnd(b).localeCompare(periodEnd(a)) || b.localeCompare(a));
    if (!periods.includes(period)) period = periods[0] || '최근 30일';
    const unit = periodKind(period);
    const previous = unit && periods.slice(periods.indexOf(period) + 1).find(item => periodKind(item) === unit);
    const past = new Map();
    for (const row of list) if (row.period === previous && !past.has(row.value)) past.set(row.value, row.rank);
    const rows = list.filter(row => row.period === period).map(row => {
        const old = past.get(row.value);
        const change = !previous ? '' : !old ? '새로 들어옴' : old === row.rank ? '유지'
            : old > row.rank ? `▲ ${old - row.rank}` : `▼ ${row.rank - old}`;
        return { ...row, change };
    });
    return { kind, source, period, sources, periods, previous, rows };
}

function rankRow(row, ctx) {
    const { kind, rank, value, title, image, comment, change, url } = row;
    const actor = kind === '배우';
    const open = () => actor ? ctx.openActor(value) : ctx.openWork(value);
    const blank = () => make('span', { className: 'blank', textContent: '—' });
    const photo = image ? make('img', { loading: 'lazy', alt: '', src: imageUrl(image), onerror: e => e.target.replaceWith(blank()) }) : blank();
    const label = actor ? title || value : value;
    const sub = actor ? title && value : title;
    return make('tr', { onclick: e => { if (!e.target.closest('a')) open(); } },
        make('th', { scope: 'row', textContent: `${rank}위` }, change && make('small', { textContent: change })),
        make('td', { className: actor ? 'face' : 'cover' }, photo),
        make('td', {}, button(label, null, { className: 'hash' }), sub && make('small', { textContent: sub }),
            comment && make('p', { textContent: comment })),
        make('td', {}, url && link('출처', url)));
}

export async function showRanks(section, ctx, filter = {}) {
    const go = options => ctx.go({ pane: 'ranks', filter: options });
    const controls = make('div', { className: 'bar' });
    const body = make('div', { textContent: '순위를 읽는 중입니다.' });
    section.replaceChildren(controls, body);
    try {
        const { kind, source, period, sources, periods, previous, rows } = await ctx.api('feed-ranks', filter);
        const select = (id, ariaLabel, options, selected, change) => make('select', {
            id, ariaLabel, disabled: options.length < 2, onchange: e => change(e.target.value),
        }, ...options.map(value => make('option', { value, textContent: value, selected: value === selected })));
        controls.append(...['배우', '품번'].map(value => button(value === '배우' ? value : '작품',
            () => go({ kind: value }), { ariaPressed: String(value === kind) })),
            select('rankSource', '순위 출처', sources, source, source => go({ kind, source })),
            select('rankPeriod', '기간', periods.length ? periods : [period], period, period => go({ kind, source, period })));
        const note = source === '언급 순위' ? '최근 30일 동안 SNS 모음을 뺀 글 수입니다.' : previous ? `${previous} 순위와 비교합니다.` : '비교할 이전 기간이 없습니다.';
        body.replaceChildren(make('small', { textContent: note }));
        if (!rows.length) return body.append(make('p', { textContent: '순위 기록이 없습니다.' }));
        const list = make('tbody', {});
        const more = button('순위 더 보기', append);
        let at = 0;
        function append() {
            list.append(...rows.slice(at, at + 50).map(row => rankRow(row, ctx)));
            at += 50;
            more.hidden = at >= rows.length;
        }
        body.append(make('table', { ariaLabel: `${source} ${period} 순위` }, list), more);
        append();
    } catch (err) { body.textContent = `순위를 읽지 못했습니다. ${err.message}`; }
}
