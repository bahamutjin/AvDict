// 화면(app.js)이 쓰는 순수 함수. DOM과 휴대폰 기능을 쓰지 않아 test/android-portal.test.js로 시험한다.
// 자료는 맥 AvDict가 내보낸 portal.json(web/portal-sheet.js의 포털-* 탭과 같은 열)이다.

export const TABS = ['포털-글', '포털-배우', '포털-작품', '포털-요즘', '포털-이미지'];

// 탭 한 개 → 키별 줄(Map, 탭에 적힌 차례). 열은 위치가 아니라 이름으로 찾는다.
export function rowsOf({ header, rows }) {
    const byKey = new Map();
    for (const row of rows) {
        const item = {};
        header.forEach((name, i) => { item[name] = String(row[i] ?? ''); });
        if (item['키']) byKey.set(item['키'], item);
    }
    return byKey;
}

// 읽은 글자 → 자료. 깨졌거나 모양이 다르면 오류를 던진다(부르는 쪽이 지난 화면을 그대로 둔다).
export function parsePortal(text) {
    const data = JSON.parse(text);
    if (data?.format !== 1) throw new Error('자료 형식이 다릅니다. AvDict나 앱을 새 버전으로 바꿔야 할 수 있습니다.');
    for (const name of TABS) {
        const tab = data.tabs?.[name];
        if (!Array.isArray(tab?.header) || !Array.isArray(tab?.rows)) throw new Error(`자료에 ${name} 탭이 없습니다.`);
    }
    return data;
}

const sameRows = (a, b) => JSON.stringify([...a.values()]) === JSON.stringify([...b.values()]);

// 다시 그릴 탭. 처음이거나 지침 버전이 다르면 전부, 바뀐 시각을 모르면 바뀐 것으로 본다. rows: 지금 화면의 줄(탭 이름 → rowsOf 결과)
// 바뀐 시각은 분 단위라 한 분 안에 두 번 바뀌면 같다. 지난 파일을 내보낸 분에 바뀐 탭만 그럴 수 있어, 그 탭은 줄을 직접 비교한다.
export function changedTabs(before, after, rows) {
    if (!before || before.guideVersion !== after.guideVersion) return [...TABS];
    return TABS.filter(name => {
        const at = after.changedAt?.[name];
        if (!at || before.changedAt?.[name] !== at) return true;
        return before.exportedAt === at && !sameRows(rows[name], rowsOf(after.tabs[name]));
    });
}

// 키별 비교. before·after: [{ key, sig }]. list는 after 순서로 same·changed·added, removed는 사라진 키(web/feed-tab.js diffKeyed와 같음)
export function diffKeyed(before, after) {
    const old = new Map(before.map(({ key, sig }) => [key, sig]));
    const keys = new Set(after.map(({ key }) => key));
    return {
        list: after.map(({ key, sig }) => ({ key, state: !old.has(key) ? 'added' : old.get(key) === sig ? 'same' : 'changed' })),
        removed: before.filter(({ key }) => !keys.has(key)).map(({ key }) => key),
    };
}

// ---- 칸 값 ----

export const listOf = (value) => (value ? value.split(', ') : []);
export const linesOf = (value) => (value ? value.split('\n').filter(Boolean) : []);
export const isWebUrl = (url) => /^https?:\/\//i.test(url);
export const isClip = (path) => /\.mp4$/i.test(path);
// 상대 경로 → 앱이 사진을 내주는 주소. 앱이 한 번만 풀어 %가 든 이름도 디스크 이름 그대로 찾는다.
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
export const imageUrl = (path) => `/img/${encodePath(path)}`;
// 컴퓨터(AvDict 페이지의 /javer)가 쓰는 주소. ?saved: 파일이 없어도 원본 사이트에서 받아 저장하지 않는다(web/server.js).
export const feedUrl = (path) => `/feed/${encodePath(path)}?saved`;

// 글의 배우 [{ ja, ko, guess }]. 한국어명은 같은 차례로 적혀 있다.
export function castOf(row, actors) {
    const ko = row['배우(한국어)'].split(', ');
    return listOf(row['배우(원문)']).map((ja, i) => ({ ja, ko: ko[i] || '', guess: Boolean(ko[i]) && actors.get(ja)?.['한국어명 추정'] === 'O' }));
}

// SNS 줄 「이름 주소」 → [{ label, url }]. 웹 주소만
export const snsOf = (value) => linesOf(value).map((line) => {
    const at = line.lastIndexOf(' ');
    return { label: line.slice(0, at), url: line.slice(at + 1) };
}).filter(({ url }) => isWebUrl(url));

// 「가슴 평점」 줄 「이름 점수」 → [{ name, score }]. 첫 줄이 종합, 5점 만점
export const scoresOf = (value) => linesOf(value).map((line) => {
    const at = line.lastIndexOf(' ');
    return { name: line.slice(0, at), score: Number(line.slice(at + 1)) };
});
// 비중은 web/oppai.js SCORE_PARTS와 같다(test/android-portal.test.js에서 비교).
export const SCORE_NOTE = '종합 = 크기 25% + 천연 25% + 모양 20% + 인기 15% + 작품 15%';

// 정리(JSON) 칸. 너무 길어 잘린 값이면 빈 목록
export function digestsOf(value) {
    try {
        const list = JSON.parse(value || '[]');
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

// ---- 배우·작품이 나온 글 ----

// 글(차례대로) → 배우·작품마다의 글. of('배우', 대표 일본어명) 또는 of('작품', 품번)
export function indexPosts(posts) {
    const groups = new Map();
    const add = (key, row) => {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
    };
    for (const row of posts) {
        for (const ja of new Set(listOf(row['배우(원문)']))) add(`배우|${ja}`, row);
        for (const code of new Set(listOf(row['품번']))) add(`작품|${code}`, row);
    }
    return { of: (kind, key) => groups.get(`${kind}|${key}`) ?? [] };
}

// 글에서 그 배우·작품을 다룬 부분 { memo, summary }. 따로 정리한 것이 없으면 글 전체의 요약
export function noteOf(row, kind, key) {
    const item = digestsOf(row['정리(JSON)']).find(digest => digest['종류'] === (kind === '작품' ? '품번' : kind) && digest['값'] === key);
    return item?.['메모'] || item?.['요약'] ? { memo: item['메모'] ?? '', summary: item['요약'] ?? '' } : { memo: '', summary: row['요약'] };
}

// 작품 상세에서 글을 나누는 성격. 값은 포털-글의 「사이트」이고, 여기 없는 사이트는 「자료」다.
const POST_GROUPS = {
    '분석·기사': ['jkforum.net', '메모리레인', 'KSK재팬', 'PLAYNO1', '마요나카빈', 'AV연구회', 'AV러브코'],
    소식: ['ええぬき'],
    반응: ['바쿠사이'],
    자료: [],
};
// [[성격, 글 목록]]. 빈 성격은 뺀다.
export function groupPosts(posts) {
    const groups = Object.fromEntries(Object.keys(POST_GROUPS).map(name => [name, []]));
    for (const row of posts) groups[Object.keys(POST_GROUPS).find(name => POST_GROUPS[name].includes(row['사이트'])) ?? '자료'].push(row);
    return Object.entries(groups).filter(([, list]) => list.length);
}

// ---- 사진 ----

// 포털-이미지 → 대상별 경로(순서대로). has: 휴대폰에 있을 사진인지(없는 경로는 건너뜀)
export function indexImages(images) {
    const groups = new Map();
    for (const row of images.values()) {
        const key = `${row['종류']}|${row['대상 키']}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
    }
    for (const [key, rows] of groups) groups.set(key, rows.sort((a, b) => a['순서'] - b['순서']).map(row => row['키']));
    return { of: (kind, target) => groups.get(`${kind}|${target}`) ?? [], has: (path) => images.has(path) };
}
const usable = (paths, index) => [...new Set(paths)].filter(path => index.has(path));
export const postPhotos = (row, index) => usable([...linesOf(row['갤러리']), ...index.of('글', row['키'])], index);
export const workPhotos = (row, index) => usable([row['커버 이미지'], ...index.of('작품', row['키'])], index);
// 작품 자체 사진과, 그 작품 하나만 다룬 글의 사진
export const relatedPhotos = (row, posts, index) => [...new Set([...workPhotos(row, index), ...posts.filter(post => post['품번'] === row['키']).flatMap(post => postPhotos(post, index))])];
export const actorPhotos = (row, index) => ({
    profile: usable([row['프로필 이미지'], ...index.of('배우', row['키'])], index),
    breast: usable([row['가슴 사진'], ...index.of('가슴', row['키'])], index),
});

// ---- 사진 넘기기 ----

export const TICK_MS = 100;         // 자동 넘김을 확인하는 간격
export const HOLD_MS = 3000;        // 손으로 넘긴 뒤 자동 넘김을 쉬는 시간
const SHOW_MS = 2000 - TICK_MS / 2; // 한 장을 보이는 시간(타이머가 조금 일찍 불려도 한 번 더 기다리지 않게 반 칸 뺌)
const CLIP_MS = 6000;               // 길이를 모르거나 재생이 멈춘 움짤을 기다리는 시간

// 마지막 다음은 첫 장, 첫 장 앞은 마지막 장
export const turnedAt = (at, step, total) => (at + step + total) % total;
// 가로 스크롤 위치 → 몇 번째 장. width: 한 장의 너비(사이 간격 포함)
export const placeAt = (left, width, total) => Math.min(total - 1, Math.max(0, Math.round(left / width)));

// 지금 장을 본 기록을 잇는다. done이면 다음 장으로 넘긴다. past: 지난 기록(새 장이면 null)
// 사진 { ready: 다 받았거나 받지 못했음 }, 움짤 { clip: true, time: 재생 위치, length: 길이(초) }
// since: 사진은 다 받은 때, 움짤은 재생이 마지막으로 나아간 때
export function watchPhoto(past, now, { clip, ready, time, length }) {
    const { start, since, time: before, played } = past ?? { start: now, since: now, time, played: false };
    if (!clip) return { start, since: ready ? since : now, now, done: ready && now - since >= SHOW_MS };
    const next = { start, since: time === before ? since : now, now, time, played: played || time < before };   // 반복 재생이라 처음으로 돌아가면 다 본 것이다.
    const stuck = now - next.since >= CLIP_MS || (!(length > 0 && length < Infinity) && now - start >= CLIP_MS);
    return { ...next, done: stuck || (next.played && now - start >= SHOW_MS) };
}

// ---- 아래 막대 ----

// 지금 탭 버튼을 「맨 위」로 바꿀지. 화면 절반쯤 내리면 바꾸고, 맨 위로 돌아올 때까지 그대로 둔다(경계에서 번쩍이지 않게).
export const topShown = (was, scrolled, height) => scrolled > height / 2 || (was && scrolled > 0);
// 지금 보는 구역. tops: 구역마다 화면에서의 위치, line: 이 선에 닿은 마지막 구역, atEnd: 더 내릴 수 없어 마지막이 선에 닿지 못함
export const partAt = (tops, line, atEnd) => (atEnd ? tops.length - 1 : Math.max(0, tops.findLastIndex(top => top <= line)));

// ---- 차례와 거르기 ----

const down = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
// 글 날짜 새로운 순, 같으면 키(URL) 역순
export const sortPosts = (rows) => [...rows].sort((a, b) => down(a['글 날짜'], b['글 날짜']) || down(a['키'], b['키']));
// 최근 30일 글 수, 전체 글 수 많은 순. 같으면 탭에 적힌 차례
export const sortActors = (rows) => [...rows].sort((a, b) => b['최근 30일 글 수'] - a['최근 30일 글 수'] || b['전체 글 수'] - a['전체 글 수']);
// 작품 차례는 지침에 없어 배우와 같은 기준 뒤에 발매일 새로운 순을 더했다.
export const sortWorks = (rows) => [...rows].sort((a, b) => b['최근 30일 글 수'] - a['최근 30일 글 수'] || b['전체 글 수'] - a['전체 글 수'] || down(a['발매일'], b['발매일']));
export const trendingOf = (rows, kind) => [...rows].filter(row => row['종류'] === kind).sort((a, b) => a['순위'] - b['순위']);

export const filterPosts = (rows, { site = '', category = '', ltx = false, hot = false } = {}) => rows.filter(row =>
    (!site || row['사이트'] === site) && (!category || row['분류'] === category) && (!ltx || row.LTX === 'O') && (!hot || row['🔥'] === 'O'));

// 고르기 목록 [[값, 글 수]]. 글이 많은 순
export function choicesOf(rows, column) {
    const counts = new Map();
    for (const row of rows) if (row[column]) counts.set(row[column], (counts.get(row[column]) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
}

// ---- 찾기 ----

// 띄어쓰기, 대소문자, 품번의 -는 무시하고 찾는다(web/feed-tab.js와 같음).
export const searchKey = (text) => text.normalize('NFC').toLowerCase().replace(/[\s-]+/g, '');

// 종류(글·배우·작품)별 [{ row, text }]. 처음 찾을 때 한 번 만든다.
export function indexSearch(kind, rows, { actors, works }) {
    const names = (row) => [row['배우(원문)'], row['배우(한국어)'], row['로마자'], ...linesOf(row['다른 이름'])];
    const cast = (row) => [row['배우(원문)'], row['배우(한국어)'], ...listOf(row['배우(원문)']).flatMap(ja => (actors.has(ja) ? names(actors.get(ja)) : []))];
    const titles = (code) => [code, works.get(code)?.['제목(한국어)'] ?? '', works.get(code)?.['제목(일본어)'] ?? ''];
    const words = {
        글: (row) => [row['글 제목'], row['메모'], row['요약'], ...listOf(row['품번']).flatMap(titles), ...cast(row)],
        배우: names,
        작품: (row) => [...titles(row['키']), ...cast(row)],
    }[kind];
    return rows.map(row => ({ row, text: words(row).map(word => searchKey(word ?? '')).join('\n') }));
}

// 모든 낱말이 든 줄. 이름이나 품번(키)이 검색어와 똑같은 것을 맨 앞에 둔다.
export function search(index, query) {
    const words = query.split(/\s+/).map(searchKey).filter(Boolean);
    const exact = searchKey(query);
    const found = index.filter(({ text }) => words.every(word => text.includes(word))).map(({ row }) => row);
    const same = (row) => Boolean(exact) && searchKey(row['키']) === exact;
    return [...found.filter(same), ...found.filter(row => !same(row))];
}
