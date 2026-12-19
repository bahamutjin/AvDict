// 홈과 수집 현황은 같은 집계를 쓴다. 보기 전용 PC에서도 관리 자료를 요청하지 않고 그릴 수 있다.
import { button, make } from './feed-ui.js';

const count = n => n.toLocaleString('ko');
const number = (label, n) => [make('span', { textContent: label }), make('strong', { textContent: count(n) })];

export function drawHome(section, { totals, checked, attention, read, fresh }, go) {
    const items = [
        ['읽은 글', read, 'posts'], ['배우 정보', totals.actors, 'actors'], ['작품 정보', totals.works, 'works'],
        ['가슴 자료', totals.oppai, 'oppai'], ['X 게시물', totals.tweets, 'admin'], ['24시간 새 글', fresh, 'posts', { fresh: true }],
    ];
    const tiles = items.map(([label, n, pane, filter]) => button('', () => go({ pane, filter }),
        { title: pane === 'admin' ? '수집 현황에서 번역 수 보기' : label }, ...number(label, n)));
    section.replaceChildren(make('div', { className: 'numbers' }, ...tiles),
        button(`마지막 수집 기록 ${checked || '없음'} · 확인 필요 ${count(attention)}건 →`, () => go({ pane: 'admin' }),
            { className: 'status-link', title: '이름 확인, 값 차이, 태그 없는 글, 정리 실패 합계' }),
        make('small', { textContent: '24시간 새 글은 처음 찾은 시각 기준입니다. 시각이 없으면 오늘 찾은 글만 셉니다.' }));
}

export async function recentPosts(section, { api, postCard }) {
    const cards = make('div', { className: 'post-list', textContent: '최근 글을 읽는 중입니다.' });
    section.replaceChildren(cards);
    try {
        const { posts } = await api('feed-posts', { limit: 3 });
        cards.replaceChildren(...posts.map(post => postCard(post)));
        if (!posts.length) cards.textContent = '최근 글이 없습니다.';
    } catch (err) { cards.textContent = `최근 글을 읽지 못했습니다. ${err.message}`; }
}

function figures(title, items) {
    return make('section', {}, make('h3', { textContent: title }),
        make('div', { className: 'numbers' }, ...items.map(([label, n]) => make('div', {}, ...number(label, n)))));
}

export function drawStatus(section, { sites, totals, waiting }, go) {
    const labels = ['사이트', '읽은 글', '7일 새 글', '최근 글 날짜', '마지막 읽은 날', '안 읽음', '건너뜀', '정리 실패'];
    const rows = sites.map(({ domain, site, read, week, latest, lastRead, unread, skipped, failed }) => {
        const open = () => go({ pane: 'posts', filter: { site: domain } });
        const cells = [count(read), count(week), latest.slice(0, 10) || '—', lastRead || '—', count(unread), count(skipped), count(failed)];
        return make('tr', { onclick: open },
            make('th', { scope: 'row' }, button(site, null, { className: 'hash', title: `${domain} 글 보기` })),
            ...cells.map(textContent => make('td', { textContent })));
    });
    const head = make('tr', {}, ...labels.map(textContent => make('th', { textContent, scope: 'col' })));
    const table = make('table', { ariaLabel: '사이트별 수집 현황' }, make('thead', {}, head), make('tbody', {}, ...rows));
    section.replaceChildren(make('div', { className: 'scroll' }, table),
        make('small', { textContent: '새 글은 읽은 글 중 처음 찾은 날 기준입니다. 마지막 읽은 날에는 건너뛴 글도 포함합니다.' }),
        figures('대기 건수', [['작품 정보', waiting.works], ['작품 요약', waiting.summaries], ['이름 확인', waiting.names],
            ['값 차이', waiting.conflicts], ['태그 없는 글', waiting.untagged]]),
        figures('자료별 줄 수', [['전체 글', totals.posts], ['배우 정보', totals.actors], ['작품 정보', totals.works], ['이미지', totals.images],
            ['X 게시물', totals.tweets], ['X 번역', totals.translated], ['가슴 자료', totals.oppai], ['작품 요약', totals.summaries]]));
}
