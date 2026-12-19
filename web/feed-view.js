// 피드 탭에 보여 줄 자료: 글, 글이나 순위에 나온 배우와 품번
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { workMaterials } from './work-summary.js';
import { nameCandidates } from './stage-names.js';
import { normalizeMaker } from './makers.js';
import { bodyTags } from './body-tags.js';
import { isBakusai, threadReviews } from './forum-sites.js';
import { oppaiScore, SCORE_PARTS } from './oppai.js';
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));
const number = text => (text === '' ? null : Number(text));
export const SNS_POSTS = 'SNS 모음';   // 15분마다 자동으로 올라오는 글이라 최근 30일 글 수와 🔥에는 세지 않는다(언급_순위 뷰, web/feed-schema.js).
const HOT = 2;   // 최근 30일에 이만큼 언급되면 🔥

// 전체를 읽는 쿼리(예전 /api/feed). 글이 늘면 읽은 행이 많아지므로 화면은 readFeedPage를 쓴다.
const fullQueries = () => [
        [`SELECT g.주소, COALESCE(s.이름, g.도메인), g.분류, g.제목, g.작성자, g."글 날짜", g.조회, g.추천, g.댓글, g.LTX, g.요약, g."대표 이미지", g.만료일, g."이미지 수"
            FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인 WHERE g.상태 = '읽음' ORDER BY g."글 날짜" DESC, g."찾은 날" DESC`],
        ['SELECT "게시글 주소", 종류, 값, 내용 FROM 게시글_태그'],
        ['SELECT 종류, 값, 출처, 기간, 순위, 코멘트, "출처 주소" FROM 순위_기록 ORDER BY 기간 DESC, 순위'],
        ['SELECT ja, ko, sizes, 생년월일, main, source FROM 배우정보'],
        ["SELECT date('now', '+9 hours', '-30 days')"],
        ['SELECT ja, ko, 로마자, 데뷔일, 레이블, 소속사, 생년월일, 출신지, 키, 쓰리사이즈 FROM 배우정보_프로필'],
        ['SELECT ja, 종류, 계정, 주소, 구분 FROM 배우정보_SNS ORDER BY 구분 DESC'],
        [`SELECT ja, 종류, 경로 FROM 배우_이미지 ORDER BY CASE 종류 WHEN '프로필' THEN 0 WHEN '갤러리' THEN 1 WHEN '순위' THEN 2 ELSE 3 END, 순서, 날짜 DESC`],
        ['SELECT 품번, "한국어 제목", "일본어 제목", 발매일 FROM 작품정보'],
        ['SELECT 품번, ja FROM 작품_배우'],
        ['SELECT 품번, 종류, 경로 FROM 작품_이미지 ORDER BY 품번, 순서'],
        ["SELECT 품번 FROM 품번_속성 WHERE 속성 = 'LTX'"],
        ['SELECT 대표, 이름, 한국어명, 구분, 상태, "근거 주소" FROM 배우_활동명 ORDER BY 대표, 순서'],
        ['SELECT ja, 소식, 반응, "글 수", 날짜 FROM 배우_반응 ORDER BY 날짜 DESC'],
        [`SELECT ja, 작성자, 계정, 날짜, 원문, 번역, "출처 주소" FROM 배우_SNS글 WHERE 번역 <> '' ORDER BY 날짜 DESC`],
        // 배우마다 가장 최근 줄을 쓴다. 찾은 날이 같으면 활동 끝이 있는 줄
        [`SELECT ja, "활동 시작", "활동 끝", 복귀일, "활동 원문", "출처 주소" FROM 배우_글정보 ORDER BY "찾은 날" DESC, "활동 끝" = ''`],
        ['SELECT 품번, 출시일, 제작사 FROM 작품_글정보 ORDER BY "찾은 날" DESC, "출처 주소"'],
];

// scope가 없으면 전체, 있으면 그 글들(scope.posts: 글 줄)과 거기 나온 배우·품번만 읽는다(키 검색).
// scope.actors·scope.codes: 글이 없어도 마스터 자료로 함께 만들 배우(ja)·품번
async function fetchFeed(run, scope) {
    if (!scope) return (await run(fullQueries())).map(values);
    const urls = JSON.stringify(scope.posts.map(([url]) => url));
    const [tags, [[monthAgo]]] = (await run([
        ['SELECT "게시글 주소", 종류, 값, 내용 FROM 게시글_태그 WHERE "게시글 주소" IN (SELECT value FROM json_each(?))', [urls]],
        ["SELECT date('now', '+9 hours', '-30 days')"],
    ])).map(values);
    const raw = [...new Set([...tags.filter(([, kind]) => kind === '배우').map(([, , value]) => value), ...scope.actors ?? []])];
    const codes = JSON.stringify([...new Set([...tags.filter(([, kind]) => kind === '품번').map(([, , value]) => value), ...scope.codes ?? []])]);
    // 대표 이름으로 묶은 배우는 대표 이름의 자료도 읽는다.
    const [master, names] = (await run([
        ['SELECT ja, ko, sizes, 생년월일, main, source FROM 배우정보 WHERE ja IN (SELECT value FROM json_each(?)) OR main IN (SELECT value FROM json_each(?))', [JSON.stringify(raw), JSON.stringify(raw)]],
        ['SELECT 대표, 이름, 한국어명, 구분, 상태, "근거 주소" FROM 배우_활동명 WHERE 대표 IN (SELECT value FROM json_each(?)) OR 이름 IN (SELECT value FROM json_each(?)) ORDER BY 대표, 순서', [JSON.stringify(raw), JSON.stringify(raw)]],
    ])).map(values);
    // 예전 이름(대표가 같은 이름)의 자료도 대표 이름으로 합치므로 함께 읽는다.
    const actors = JSON.stringify([...new Set([...raw, ...master.flatMap(row => [row[0], row[4]]), ...names.flatMap(row => [row[0], row[1]])].filter(Boolean))]);
    const inActors = 'IN (SELECT value FROM json_each(?))';
    const results = (await run([
        [`SELECT 종류, 값, 출처, 기간, 순위, 코멘트, "출처 주소" FROM 순위_기록 WHERE (종류 = '배우' AND 값 ${inActors}) OR (종류 = '품번' AND 값 ${inActors}) ORDER BY 기간 DESC, 순위`, [actors, codes]],
        [`SELECT ja, ko, 로마자, 데뷔일, 레이블, 소속사, 생년월일, 출신지, 키, 쓰리사이즈 FROM 배우정보_프로필 WHERE ja ${inActors}`, [actors]],
        [`SELECT ja, 종류, 계정, 주소, 구분 FROM 배우정보_SNS WHERE ja ${inActors} ORDER BY 구분 DESC`, [actors]],
        [`SELECT ja, 종류, 경로 FROM 배우_이미지 WHERE ja ${inActors} ORDER BY CASE 종류 WHEN '프로필' THEN 0 WHEN '갤러리' THEN 1 WHEN '순위' THEN 2 ELSE 3 END, 순서, 날짜 DESC`, [actors]],
        [`SELECT 품번, "한국어 제목", "일본어 제목", 발매일 FROM 작품정보 WHERE 품번 ${inActors}`, [codes]],
        [`SELECT 품번, ja FROM 작품_배우 WHERE 품번 ${inActors}`, [codes]],
        [`SELECT 품번, 종류, 경로 FROM 작품_이미지 WHERE 품번 ${inActors} ORDER BY 품번, 순서`, [codes]],
        [`SELECT 품번 FROM 품번_속성 WHERE 속성 = 'LTX' AND 품번 ${inActors}`, [codes]],
        [`SELECT ja, 소식, 반응, "글 수", 날짜 FROM 배우_반응 WHERE ja ${inActors} ORDER BY 날짜 DESC`, [actors]],
        [`SELECT ja, 작성자, 계정, 날짜, 원문, 번역, "출처 주소" FROM 배우_SNS글 WHERE 번역 <> '' AND ja ${inActors} ORDER BY 날짜 DESC LIMIT 200`, [actors]],
        [`SELECT ja, "활동 시작", "활동 끝", 복귀일, "활동 원문", "출처 주소" FROM 배우_글정보 WHERE ja ${inActors} ORDER BY "찾은 날" DESC, "활동 끝" = ''`, [actors]],
        [`SELECT 품번, 출시일, 제작사 FROM 작품_글정보 WHERE 품번 ${inActors} ORDER BY "찾은 날" DESC, "출처 주소"`, [codes]],
        // 언급 수는 이 묶음이 아니라 전체 글 기준(언급_순위 뷰, 값으로 찾음)
        // (언급_순위 뷰는 표 전체를 묶어 읽으므로 값 인덱스로 직접 센다)
        ...[['배우', actors], ['품번', codes]].map(([kind, list]) => [`SELECT t.종류, t.값, COUNT(*),
            SUM(g.분류 <> '${SNS_POSTS}' AND COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날") >= date('now', '+9 hours', '-30 days'))
            FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" WHERE t.종류 = ? AND t.값 ${inActors} GROUP BY t.종류, t.값`, [kind, list]]),
    ])).map(values);
    const [ranks, profiles, sns, photos, titles, casts, shots, ltx, reactions, tweets, periods, workPosts, actorMentions, workMentions] = results;
    const mentions = [...actorMentions, ...workMentions];
    return [scope.posts, tags, ranks, master, [[monthAgo]], profiles, sns, photos, titles, casts, shots, ltx, names, reactions, tweets, periods, workPosts, mentions];
}

// 배우는 일본어 대표 이름(ja), 작품은 품번(code)으로 서로를 가리킨다. scope: fetchFeed 참고
export async function readFeed(run, scope) {
    const [posts, tags, ranks, master, [[monthAgo]], profiles, sns, photos, titles, casts, shots, ltx, names, reactions, tweets, periods, workPosts, mentions] = await fetchFeed(run, scope);

    // 저장한 뒤에 같은 배우로 묶은 이름도 대표 이름으로 합친다.
    const mains = new Map(master.filter(row => row[4]).map(row => [row[0], row[4]]));
    const own = new Set(master.map(([ja]) => ja));
    for (const [main, name, , kind, state] of names) if (state === '확인' && kind !== '현재' && !own.has(name)) mains.set(name, mains.get(main) ?? main);
    const mainOf = ja => mains.get(ja) ?? ja;

    const actors = new Map();
    const works = new Map();
    const find = (kind, name) => {
        const value = kind === '배우' ? mainOf(name) : name;
        const map = kind === '배우' ? actors : works;
        if (!map.has(value)) map.set(value, kind === '배우'
            ? { ja: value, ko: '', names: [], roman: '', sizes: '', birth: '', debut: '', label: '', agency: '', home: '', height: '', images: [], sns: [], codes: [], ranks: [], notes: [], reaction: null, active: null, mentions: 0, recent: 0, hot: false }
            : { code: value, ko: '', ja: '', date: '', makers: [], actors: [], cover: '', shots: [], ltx: false, ranks: [], notes: [], mentions: 0, recent: 0, hot: false });
        return map.get(value);
    };

    const feed = new Map(posts.map(([url, site, category, title, author, date, views, likes, comments, isLtx, summary, image, expires, shots]) => [url, {
        url, site, category, title, author, date, views: number(views), likes: number(likes), comments: number(comments), ltx: Boolean(isLtx), summary: summary.replaceAll('**', ''), image, shots: Number(shots),
        expires, request: isKoneRequest(URL.canParse(url) ? new URL(url).hostname : '', title), seen: null, digests: [], codes: [], actors: [], notes: [],
    }]));
    // 글 × 배우·품번 정리와 확인 횟수. 읽은 행이 늘지 않게 보여 줄 글의 주소로만 찾는다(키 검색).
    const urls = JSON.stringify([...feed.keys()]);
    const [digests, seen] = feed.size ? (await run([
        [`SELECT "게시글 주소", 종류, 값, 메모, 요약, "평가 태그" FROM 게시글_정리
            WHERE "게시글 주소" IN (SELECT value FROM json_each(?)) AND (메모 <> '' OR 요약 <> '' OR "평가 태그" <> '')`, [urls]],
        ['SELECT 주소, "확인 횟수", "최종 확인" FROM 게시글_확인 WHERE 주소 IN (SELECT value FROM json_each(?))', [urls]],
    ])).map(values) : [[], []];
    for (const [url, kind, value, memo, summary, marks] of digests) feed.get(url).digests.push({
        kind, value: kind === '배우' ? mainOf(value) : value, memo, summary, marks: marks.split(',').map(mark => mark.trim()).filter(Boolean),
    });
    for (const [url, times, last] of seen) feed.get(url).seen = { count: Number(times), last };
    for (const [url, kind, value, text] of tags) {
        const post = feed.get(url);
        if (!post) continue;
        const item = find(kind, value);
        const list = kind === '배우' ? post.actors : post.codes;
        const key = kind === '배우' ? item.ja : item.code;
        if (!list.includes(key)) {
            list.push(key);
            item.mentions++;
            if (post.date >= monthAgo && post.category !== SNS_POSTS) item.recent++;
        }
        if (text) item.notes.push({ text, url });
        // 글 카드에 보일 소개: 이 글이 그 배우·품번을 다룬 문장(배우는 대표 이름)
        if (text) post.notes.push({ kind, value: key, text });
    }
    // 바쿠사이 글은 배우마다 자기 평가만 보인다: reviews = { 대표 ja: 평가 }
    const namesOf = main => [...mains].filter(([, to]) => to === main).map(([ja]) => ja);
    for (const post of feed.values()) {
        if (!isBakusai(post.url)) continue;
        const own = tags.filter(([url, kind]) => url === post.url && kind === '배우').map(([, , ja, text]) => [ja, text]);
        post.reviews = Object.fromEntries(threadReviews(post, own, mainOf, namesOf));
    }
    // 글이 없어도 부른 배우·품번은 마스터 자료로 만든다(언급 0이라 정렬에서 뒤로 간다).
    for (const ja of scope?.actors ?? []) find('배우', ja);
    for (const code of scope?.codes ?? []) find('품번', code);
    for (const [kind, value, source, period, rank, comment, url] of ranks) find(kind, value).ranks.push({ source, period, rank: Number(rank), comment, url });
    // 소개는 최근 글부터
    for (const item of [...actors.values(), ...works.values()]) {
        item.notes.sort((a, b) => feed.get(b.url).date.localeCompare(feed.get(a.url).date));
        item.hot = item.recent >= HOT;
    }

    for (const [ja, ko, roman, debut, label, agency, birth, home, height, sizes] of profiles) {
        const actor = actors.get(mainOf(ja));
        for (const [key, value] of Object.entries({ ko, roman, debut, label, agency, birth, home, height, sizes })) if (actor && !actor[key]) actor[key] = value;
    }
    // 마스터 배우정보의 값이 먼저다. koSource: 마스터 한국어명의 출처('(읽기 변환)'·'(AI 발음)'이면 화면에 '추정')
    for (const [ja, ko, sizes, birth, , source] of master) {
        const actor = actors.get(ja);
        if (actor) Object.assign(actor, { ko: ko || actor.ko, sizes: sizes || actor.sizes, birth: birth || actor.birth, koSource: ko ? source : actor.koSource });
    }
    for (const [ja, kind, account, url, role] of sns) {
        const links = actors.get(mainOf(ja))?.sns;
        if (links && !links.some(link => link.url === url)) links.push({ kind, account, url, role });
    }
    for (const [main, name, ko, kind, state] of names) {
        const actor = actors.get(mainOf(main));
        // 대표를 나중에 바꿨으면 그때의 현재 이름도 예전 이름이 된다.
        if (actor && state === '확인' && name !== actor.ja) actor.names.push({ ja: name, ko, kind: kind === '현재' ? '예전 활동명' : kind });
    }
    for (const [ja, news, mood, total, date] of reactions) {
        const actor = actors.get(mainOf(ja));
        if (actor) actor.reaction ??= { news, mood, total: Number(total), date, posts: [] };
    }
    for (const [ja, name, account, date, original, text, url] of tweets) {
        const actor = actors.get(mainOf(ja));
        const own = actor?.sns.some(link => link.kind === 'X' && link.account.toLowerCase() === account.toLowerCase());
        actor?.reaction?.posts.push({ name, account, date, original, text, url, own: Boolean(own) });
    }
    // 복귀일이 활동 끝보다 뒤면 다시 활동 중이다.
    for (const [ja, from, to, back, text, url] of periods) {
        const actor = actors.get(mainOf(ja));
        if (actor) actor.active ??= { from, to, back, text, url, retired: Boolean(to) && (!back || back < to) };
    }
    for (const [ja, kind, path] of photos) {
        const images = actors.get(mainOf(ja))?.images;
        if (images && !images.some(image => image.path === path)) images.push({ kind, path });
    }
    for (const [code, ko, ja, date] of titles) if (works.has(code)) Object.assign(works.get(code), { ko, ja, date });
    // 제작사는 적힌 그대로, 발매일은 비었을 때만 글의 출시일로
    for (const [code, date, maker] of workPosts) {
        const work = works.get(code);
        if (!work) continue;
        if (maker && !work.makers.includes(maker)) work.makers.push(maker);
        if (!work.date && date) work.date = date.slice(0, 10);
    }
    for (const [code, ja] of casts) {
        works.get(code)?.actors.push(ja);
        actors.get(ja)?.codes.push(code);
    }
    for (const [code, kind, path] of shots) {
        const work = works.get(code);
        if (work && kind === '표지') work.cover = path;
        else work?.shots.push(path);
    }
    for (const [code] of ltx) if (works.has(code)) works.get(code).ltx = true;
    // 묶음만 읽었으면 언급 수는 전체 글 기준(예전 이름은 대표 이름에 더한다)
    const counted = new Map();
    for (const [kind, value, total, recent] of mentions ?? []) {
        const item = (kind === '배우' ? actors : works).get(kind === '배우' ? mainOf(value) : value);
        if (!item) continue;
        const sum = counted.get(item) ?? [0, 0];
        counted.set(item, [sum[0] + Number(total), sum[1] + Number(recent)]);
    }
    for (const [item, [total, recent]] of counted) Object.assign(item, { mentions: total, recent, hot: recent >= HOT });
    const byMentions = (a, b) => b.recent - a.recent || b.mentions - a.mentions || b.ranks.length - a.ranks.length;
    return { posts: [...feed.values()], actors: [...actors.values()].sort(byMentions), works: [...works.values()].sort(byMentions) };
}

// 마스터와 글에 적힌 값이 다른 것. 고치지 않고 화면에 보여 주기만 한다.
// 피드 한 묶음: 글 날짜가 새로운 순. before는 지난 묶음의 next('글 날짜\n주소'). filter: { site, actor, code, saved, followed }
// filter.category: 분류, filter.ltx: LTX 글만(글이 LTX이거나 품번이 LTX), filter.days: 최근 N일 글만
// 돌려주는 모양은 readFeed와 같고 posts에 saved, actors에 followed가 붙는다. next가 null이면 끝.
// 코네의 요청 글: (요청), [복구 요청] 처럼 제목에 '요청'이 있는 글
const KONE_REQUEST = table => `(${table}.도메인 = 'kone.gg' AND ${table}.제목 LIKE '%요청%')`;
export const isKoneRequest = (domain, title) => domain === 'kone.gg' && title.includes('요청');

export async function readFeedPage(run, { before = '', limit = 20, filter = {} } = {}) {
    const size = Math.min(Math.max(Number(limit) || 20, 1), 60);
    const where = ["g.상태 = '읽음'"];
    const args = [];
    if (before) {
        const [date, url] = String(before).split('\n');
        where.push('(g."글 날짜" < ? OR (g."글 날짜" = ? AND g.주소 < ?))');
        args.push(date, date, url ?? '');
    }
    if (filter.grid) where.push(`g."대표 이미지" <> ''`);
    if (filter.fresh) where.push(FRESH);
    if (filter.site) { where.push('g.도메인 = ?'); args.push(filter.site); }
    if (filter.category) { where.push('g.분류 = ?'); args.push(filter.category); }
    if (filter.ltx) where.push(`(g.LTX <> '' OR g.주소 IN (SELECT t."게시글 주소" FROM 게시글_태그 t JOIN 품번_속성 p ON p.품번 = t.값 AND p.속성 = 'LTX' WHERE t.종류 = '품번'))`);
    if (Number(filter.days) > 0) { where.push(`g."글 날짜" >= date('now', '+9 hours', ?)`); args.push(`-${Math.floor(Number(filter.days))} days`); }
    if (filter.actor) {
        where.push(`g.주소 IN (SELECT "게시글 주소" FROM 게시글_태그 WHERE 종류 = '배우' AND 값 IN (SELECT ? UNION SELECT ja FROM 배우정보 WHERE main = ?))`);
        args.push(filter.actor, filter.actor);
    }
    if (filter.code) { where.push(`g.주소 IN (SELECT "게시글 주소" FROM 게시글_태그 WHERE 종류 = '품번' AND 값 = ?)`); args.push(filter.code); }
    if (filter.saved) where.push('g.주소 IN (SELECT 주소 FROM 저장한_글)');
    // 코네의 복구·요청 글은 내용이 없으므로, 같은 품번의 다른 글이 있으면 홈에서 뺀다(품번으로 거르면 보여 준다).
    if (!filter.code) where.push(`NOT (${KONE_REQUEST('g')} AND EXISTS (SELECT 1 FROM 게시글_태그 t
        JOIN 게시글_태그 o ON o.종류 = '품번' AND o.값 = t.값 AND o."게시글 주소" <> t."게시글 주소"
        JOIN 게시글 h ON h.주소 = o."게시글 주소" AND h.상태 = '읽음' AND NOT (${KONE_REQUEST('h')})
        WHERE t."게시글 주소" = g.주소 AND t.종류 = '품번'))`);
    if (filter.followed) where.push(`(g.도메인 IN (SELECT 값 FROM 팔로우 WHERE 종류 = '사이트')
        OR g.주소 IN (SELECT t."게시글 주소" FROM 게시글_태그 t JOIN 팔로우 f ON f.종류 = t.종류 AND f.값 = t.값)
        OR g.주소 IN (SELECT t."게시글 주소" FROM 게시글_태그 t JOIN 배우정보 m ON m.ja = t.값 JOIN 팔로우 f ON f.종류 = '배우' AND f.값 = m.main WHERE t.종류 = '배우'))`);
    const [rows] = (await run([[`SELECT g.주소, COALESCE(s.이름, g.도메인), g.분류, g.제목, g.작성자, g."글 날짜", g.조회, g.추천, g.댓글, g.LTX, g.요약, g."대표 이미지", g.만료일, g."이미지 수"
        FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인
        ${filter.fresh ? 'LEFT JOIN 게시글_확인 c ON c.주소 = g.주소' : ''} WHERE ${where.join(' AND ')}
        ORDER BY g."글 날짜" DESC, g.주소 DESC LIMIT ?`, [...args, size + 1]]])).map(values);
    const posts = rows.slice(0, size);
    if (!posts.length) return { posts: [], actors: [], works: [], next: null };
    const feed = await readFeed(run, { posts });
    const urls = JSON.stringify(posts.map(([url]) => url));
    const [saved, followed] = (await run([
        ['SELECT 주소 FROM 저장한_글 WHERE 주소 IN (SELECT value FROM json_each(?))', [urls]],
        ["SELECT 값 FROM 팔로우 WHERE 종류 = '배우'"],
    ])).map(values);
    const keep = new Set(saved.flat());
    const follows = new Set(followed.flat());
    for (const post of feed.posts) post.saved = keep.has(post.url);
    for (const actor of feed.actors) actor.followed = follows.has(actor.ja);
    const last = posts.at(-1);
    return { ...feed, next: rows.length > size ? `${last[5]}\n${last[0]}` : null };
}

// 글 거르기에 보일 사이트·분류별 글 수(읽은 글 전체). 코네 요청 글처럼 홈에서 빼는 글도 세므로 보이는 글 수보다 조금 많을 수 있다.
export async function readFacets(run) {
    const [rows] = (await run([[`SELECT g.도메인, COALESCE(s.이름, g.도메인), g.분류, COUNT(*) FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인
        WHERE g.상태 = '읽음' GROUP BY g.도메인, g.분류 ORDER BY 4 DESC, 1, 3`]])).map(values);
    return { facets: rows.map(([domain, site, category, count]) => ({ domain, site, category, count: Number(count) })) };
}

// 요즘 뜨는 배우·작품: 최근 30일 언급 순으로 종류마다 상위 limit개(배우는 대표 이름으로 묶음). 모양은 readFeed의 actors·works와 같다(글은 그들의 최근 글 몇 개).
export async function readTrending(run, { limit = 20 } = {}) {
    const top = (await run([
        [`SELECT '배우', COALESCE(NULLIF(m.main, ''), v.값) FROM 언급_순위 v LEFT JOIN 배우정보 m ON m.ja = v.값
            WHERE v.종류 = '배우' GROUP BY 2 HAVING SUM(v."최근 30일 글 수") > 0
            ORDER BY SUM(v."최근 30일 글 수") DESC, SUM(v."전체 글 수") DESC LIMIT ?`, [limit]],
        [`SELECT 종류, 값 FROM 언급_순위 WHERE 종류 = '품번' AND "최근 30일 글 수" > 0
            ORDER BY "최근 30일 글 수" DESC, "전체 글 수" DESC LIMIT ?`, [limit]],
    ])).flatMap(values);
    const want = new Set(top.map(([kind, value]) => `${kind}\n${value}`));
    const { actors, works } = await entitiesOf(run, top);
    const pick = (list, kind, key) => list.filter(item => want.has(`${kind}\n${item[key]}`)).slice(0, limit);
    return { actors: pick(actors, '배우', 'ja'), works: pick(works, '품번', 'code') };
}

const POST_COLUMNS = `g.주소, COALESCE(s.이름, g.도메인), g.분류, g.제목, g.작성자, g."글 날짜", g.조회, g.추천, g.댓글, g.LTX, g.요약, g."대표 이미지", g.만료일, g."이미지 수"`;

// 배우·품번 목록([[종류, 값]])의 자료: 각자의 최근 글 하나로 범위를 잡아 readFeed와 같은 가공을 쓴다(한 번에 보냄).
// 글이 없는 배우·품번도 마스터(배우정보·작품정보 등)로 만든다.
async function entitiesOf(run, list) {
    if (!list.length) return { posts: [], actors: [], works: [] };
    const found = (await run(list.map(([kind, value]) => [`SELECT ${POST_COLUMNS}
        FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" LEFT JOIN 사이트 s ON s.도메인 = g.도메인
        WHERE t.종류 = ? AND t.값 = ? AND g.상태 = '읽음' ORDER BY g."글 날짜" DESC LIMIT 1`, [kind, value]]))).map(values);
    const rows = [];
    for (const [row] of found) if (row && !rows.some(other => other[0] === row[0])) rows.push(row);
    const of = kind => list.filter(([k]) => k === kind).map(([, value]) => value);
    return readFeed(run, { posts: rows, actors: of('배우'), codes: of('품번') });
}

const pattern = word => `%${word.replace(/[%_\\]/g, ch => `\\${ch}`)}%`;
const has = column => `${column} LIKE ? ESCAPE '\\'`;
// 배우 결과와 글·SNS 검색이 같은 대표 이름을 쓴다. 글 쪽을 나눌 때도 배우 첫 쪽에 한정하지 않는다.
const ACTOR_MATCH = `SELECT COALESCE(NULLIF(main, ''), ja) AS 대표 FROM 배우정보 WHERE ${has('ja')} OR ${has('ko')} OR ${has('main')}
    UNION ALL SELECT COALESCE(NULLIF(m.main, ''), a.대표) FROM 배우_활동명 a LEFT JOIN 배우정보 m ON m.ja = a.대표
        WHERE a.상태 = '확인' AND (${has('a.이름')} OR ${has('a.한국어명')})
    UNION ALL SELECT COALESCE(NULLIF(m.main, ''), g.ja) FROM 가슴 g LEFT JOIN 배우정보 m ON m.ja = g.ja
        WHERE ${has('g.ja')} OR ${has('g."사이트 이름"')} OR ${has('g.읽기')}`;
// IN은 같은 값이 여럿이어도 한 번만 일치한다. 배우 카드 목록에서만 중복을 없앤다.
const actorNames = matches => `WITH 대상(ja) AS (${matches})
    SELECT ja FROM 대상 UNION ALL SELECT ja FROM 배우정보 WHERE main IN (SELECT ja FROM 대상)
    UNION ALL SELECT a.이름 FROM 배우_활동명 a LEFT JOIN 배우정보 m ON m.ja = a.대표
        WHERE a.상태 = '확인' AND COALESCE(NULLIF(m.main, ''), a.대표) IN (SELECT ja FROM 대상)`;

// 종류별로 한 줄 더 읽어 다음 쪽 유무를 판단한다. 더 보기에서는 고른 종류만 다시 찾는다.
export async function readSearch(run, { q = '', limit = 20, kind, offset = 0 } = {}) {
    const text = String(q).normalize('NFC').trim();
    if (!text) return { actors: [], works: [], posts: [] };
    const size = Math.min(20, Math.max(1, Math.trunc(Number(limit)) || 20));
    const start = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
    const like = pattern(text);
    const compact = pattern(text.replaceAll('-', '') || text);
    const code = column => has(`replace(${column}, '-', '')`);
    const numeric = /\d/.test(text);
    const queries = {
        actors: [`SELECT DISTINCT 대표 FROM (${ACTOR_MATCH}) ORDER BY 1`, Array(8).fill(like)],
        // 같은 품번이 여럿이면 한 번만 센다. 가슴 출연작의 제목은 하나로 일치할 때만 표시용으로 쓴다.
        works: [`SELECT 품번, CASE WHEN COUNT(DISTINCT NULLIF(제목, '')) = 1 THEN MAX(제목) END FROM (
            SELECT 품번, '' AS 제목 FROM 작품정보 WHERE ${code('품번')} OR ${has('"한국어 제목"')} OR ${has('"일본어 제목"')}
            UNION ALL SELECT 값, '' FROM 게시글_태그 WHERE 종류 = '품번' AND ${code('값')}
            ${numeric ? `UNION ALL SELECT 품번, 제목 FROM 가슴_작품 WHERE ${code('품번')}` : ''}
            ) GROUP BY 품번 ORDER BY 품번`, [compact, like, like, compact, ...(numeric ? [compact] : [])]],
        posts: [`SELECT ${POST_COLUMNS} FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인
            WHERE g.상태 = '읽음' AND (${has('g.제목')} OR g.주소 IN
                (SELECT "게시글 주소" FROM 게시글_태그 WHERE 종류 = '배우' AND 값 IN (${actorNames(ACTOR_MATCH)}))
                ${numeric ? `OR ${code('g.제목')} OR g.주소 IN
                (SELECT "게시글 주소" FROM 게시글_태그 WHERE 종류 = '품번' AND ${code('값')})` : ''})
            ORDER BY g."글 날짜" DESC, g.주소 DESC`, [...Array(9).fill(like), ...(numeric ? [compact, compact] : [])]],
    };
    const keys = Object.keys(queries).filter(key => !kind || key === kind);
    if (!keys.length) throw new Error('검색 종류를 확인하세요.');
    const results = await run(keys.map(key => {
        const [sql, args] = queries[key];
        return [`${sql} LIMIT ? OFFSET ?`, [...args, size + 1, start]];
    }));
    const next = {};
    const pages = {};
    keys.forEach((key, i) => {
        const rows = values(results[i]);
        next[key] = rows.length > size ? start + size : null;
        pages[key] = rows.slice(0, size);
    });
    const wantActors = new Set((pages.actors ?? []).flat());
    const titles = new Map(pages.works);
    const entities = await entitiesOf(run, [...[...wantActors].map(ja => ['배우', ja]), ...[...titles.keys()].map(code => ['품번', code])]);
    const works = entities.works.filter(work => titles.has(work.code));
    for (const work of works) if (!work.ko && !work.ja) work.ja = titles.get(work.code);
    const posts = pages.posts?.length ? (await readFeed(run, { posts: pages.posts })).posts : [];
    return { actors: entities.actors.filter(actor => wantActors.has(actor.ja)), works, posts, next };
}

// 글 상세: 그 글과 같은 품번을 다룬 다른 글(최근 10개)
export async function readPostDetail(run, { url }) {
    const [[row], related] = (await run([
        [`SELECT ${POST_COLUMNS} FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인 WHERE g.주소 = ?`, [url]],
        [`SELECT DISTINCT ${POST_COLUMNS} FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" LEFT JOIN 사이트 s ON s.도메인 = g.도메인
            WHERE t.종류 = '품번' AND t.값 IN (SELECT 값 FROM 게시글_태그 WHERE "게시글 주소" = ? AND 종류 = '품번')
                AND g.주소 <> ? AND g.상태 = '읽음' ORDER BY g."글 날짜" DESC LIMIT 10`, [url, url]],
    ])).map(values).map((rows, i) => (i === 0 ? [rows[0]] : rows));
    if (!row) throw new Error('글을 찾지 못했습니다.');
    const feed = await readFeed(run, { posts: [row, ...related] });
    const [post, ...others] = feed.posts;
    const [saved] = (await run([['SELECT 1 FROM 저장한_글 WHERE 주소 = ?', [url]]])).map(values);
    post.saved = saved.length > 0;
    return {
        post, related: others,
        actors: feed.actors.filter(actor => post.actors.includes(actor.ja)),
        works: feed.works.filter(work => post.codes.includes(work.code)),
    };
}

// 배우 목록 한 쪽: counts는 [[ja, 전체 글 수, 최근 30일 글 수]](최근 순). before는 지난 쪽의 next(몇 번째부터).
// body: 몸매 태그(web/body-tags.js) 하나나 목록. 주면 그 태그가 모두 붙는 배우만. sizes: ja → 쓰리사이즈
export async function readActorPage(run, counts, { before = 0, limit = 40, sort = 'recent', body = '' } = {}, sizes = new Map()) {
    const [followed] = (await run([["SELECT 값 FROM 팔로우 WHERE 종류 = '배우'"]])).map(values);
    const follows = new Set(followed.flat());
    const wanted = [body].flat().filter(Boolean);   // 하나(글자)나 여러 개(목록). 여러 개면 모두 붙는 배우만
    const list = counts.filter(([ja]) => (sort !== 'followed' || follows.has(ja)) && wanted.every(tag => bodyTags(sizes.get(ja)).includes(tag)));
    const start = Number(before) || 0;
    const page = list.slice(start, start + Math.min(Number(limit) || 40, 80));
    const { actors } = await entitiesOf(run, page.map(([ja]) => ['배우', ja]));
    const order = new Map(page.map(([ja], i) => [ja, i]));
    const shown = actors.filter(actor => order.has(actor.ja)).sort((a, b) => order.get(a.ja) - order.get(b.ja));
    for (const actor of shown) actor.followed = follows.has(actor.ja);
    return { actors: shown, next: start + page.length < list.length ? start + page.length : null };
}

// 배우 목록의 순서(readActorPage의 counts)와 몸매 태그용 쓰리사이즈. 언급_순위를 대표 이름으로 묶어 최근 30일 글 수 순.
export async function readActorCounts(run) {
    const [counts, sizes] = (await run([
        [`SELECT COALESCE(NULLIF(m.main, ''), v.값), SUM(v."전체 글 수"), SUM(v."최근 30일 글 수") FROM 언급_순위 v
            LEFT JOIN 배우정보 m ON m.ja = v.값 WHERE v.종류 = '배우' GROUP BY 1 ORDER BY 3 DESC, 2 DESC`],
        ["SELECT ja, sizes FROM 배우정보 WHERE sizes <> ''"],
    ])).map(values);
    return { counts, sizes: new Map(sizes) };
}

// 피드에 보일 수 있는 품번 전체: 글에 나온 품번과 작품정보의 품번(배우 프로필의 출연작)
export async function readWorkCodes(run) {
    const [rows] = (await run([[`SELECT 값 FROM 언급_순위 WHERE 종류 = '품번' UNION SELECT 품번 FROM 작품정보`]])).map(values);
    return rows.map(([code]) => code);
}

// 포털 화면과 시트가 함께 쓰는 작품과 요약. 제외된 줄은 예전 문장이 남아 있어도 읽지 않는다.
async function readWorkSummaries(run, code) {
    const [rows] = (await run([[`SELECT 품번, 소개, 반응, 갱신일 FROM 작품_요약 WHERE 제외 = '' AND 소개 <> ''${code ? ' AND 품번 = ?' : ''}`, code ? [code] : []]])).map(values);
    return new Map(rows.map(([key, intro, reaction, date]) => [key, { intro, reaction, date }]));
}
export async function readPortalWorks(run) {
    const { works } = await readFeed(run, { posts: [], codes: await readWorkCodes(run) });
    return { works, workSummaries: await readWorkSummaries(run) };
}

// 가슴_작품의 제목은 일본어다. 양쪽에 있는 항목 중 하나라도 다르면 같은 품번이어도 빼고,
// 여러 배우의 출연작에 같은 평가가 있으면 대조한 줄 중 평가 수가 가장 큰 하나만 쓴다.
const titleKey = text => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export function workRating(work, rows) {
    let best = null;
    for (const { title, date, rating, reviews } of rows) {
        if (!(rating > 0 && rating <= 5 && Number.isInteger(reviews) && reviews > 0)) continue;
        const byDate = work.date && date;
        const original = work.ja || (/[가-힣]/.test(title) ? work.ko : '');
        const byTitle = original && title;
        if (byDate && work.date !== date) continue;
        if (byTitle && titleKey(original) !== titleKey(title)) continue;
        const codeOnly = !byDate && !byTitle;
        if (!best || (best.codeOnly && !codeOnly) || (best.codeOnly === codeOnly && reviews > best.reviews)) {
            best = { rating, reviews, codeOnly };
        }
    }
    return best;
}

// 주연은 작품_배우에서만 가져온다. 가슴_작품은 품번으로 후보를 좁힌 뒤 위에서 대조한다.
async function workExtras(run, works) {
    const names = [...new Set(works.flatMap(w => w.actors))];
    const [actors, rows] = (await run([
        [`SELECT ja, ko FROM 배우정보 WHERE ja IN (SELECT value FROM json_each(?))`, [JSON.stringify(names)]],
        [`SELECT DISTINCT 품번, 제목, 발매일, 평점, "평가 수" FROM 가슴_작품
            WHERE 품번 IN (SELECT value FROM json_each(?)) ORDER BY "평가 수" DESC, 제목, 발매일`, [JSON.stringify(works.map(w => w.code))]],
    ])).map(values);
    const ko = new Map(actors);
    const byCode = new Map();
    for (const [code, title, date, rating, reviews] of rows) {
        if (!byCode.has(code)) byCode.set(code, []);
        byCode.get(code).push({ title, date, rating: number(rating), reviews: Number(reviews) });
    }
    return works.map(work => {
        const entries = byCode.get(work.code) ?? [];
        const cast = work.actors.map(ja => ({ ja, ko: ko.get(ja) || '' }));
        return { work, cast, score: workRating(work, entries), entries };
    });
}

// 목록은 readFeed의 최근 언급 순 그대로 보낸다. 긴 요약·순위·사진 목록은 상세에서만 보낸다.
export async function readWorkList(run) {
    const { works, workSummaries } = await readPortalWorks(run);
    const extras = await workExtras(run, works);
    return { works: extras.map(({ work, cast, score }) => {
        const { code, ko, ja, date, cover, ltx, mentions, recent } = work;
        return { code, ko, ja, date, cover, ltx, mentions, recent, cast, score, hasSummary: workSummaries.has(code) };
    }) };
}

export async function readWorkDetail(run, { code }) {
    if (typeof code !== 'string' || !code.trim()) throw new Error('품번이 없습니다.');
    const page = await readFeedPage(run, { filter: { code } });
    const work = page.works.find(w => w.code === code) ?? (await readFeed(run, { posts: [], codes: [code] })).works[0];
    const [{ cast, score, entries }] = await workExtras(run, [work]);
    const summary = (await readWorkSummaries(run, code)).get(code);
    if (!page.posts.length && !work.mentions && !entries.length && !summary && !work.ranks.length && !work.cover && !work.shots.length && !work.ltx) {
        const [known] = (await run([['SELECT 1 FROM 작품정보 WHERE 품번 = ?', [code]]])).map(values);
        if (!known.length) throw new Error('작품을 찾지 못했습니다.');
    }
    const makers = work.makers.map(normalizeMaker);
    const distinct = key => [...new Set(makers.map(row => row[key]).filter(Boolean))];
    // 탐색이나 가슴 상세에서 온, 마스터에 없는 작품은 제목만 표시용으로 빌린다.
    const titles = new Set(entries.filter(row => row.title && (!work.date || !row.date || row.date === work.date)).map(row => row.title));
    const fallback = !work.ko && titles.size === 1 ? [...titles][0] : '';
    return { ...page, work: { ...work, ja: work.ja || fallback, cast, score, summary,
        makers: distinct('maker'), labels: distinct('label') } };
}

// 글 사진 폴더(data 아래 '/' 경로): feed/<호스트>/<주소 끝>. 80자를 넘으면 앞부분 + 주소 해시 8자(모두 80자)로 줄여 다른 글과 겹치지 않게 한다.
// old: 2026-12-19 전에 쓰던 이름(앞 80자만). 80자 이하면 둘이 같다.
export function postFolder(url) {
    const name = url.split('/').filter(Boolean).pop();
    const path = last => posix.join('feed', new URL(url).hostname, last);
    const old = path(name.slice(0, 80));
    return { old, folder: name.length > 80 ? path(`${name.slice(0, 71)}_${createHash('sha256').update(url).digest('hex').slice(0, 8)}`) : old };
}

// 글 카드 갤러리 사진: 글 폴더(feed/<호스트>/<주소 끝>)의 사진(1, 2, 3… 순). 경로는 data 아래 '/' 경로. DB는 읽지 않는다.
// 대표 이미지(첫 사진)가 이미 받은 사진과 같으면 다른 폴더(작품 표지, 다른 글)를 가리킨다. 그때는 대표 이미지 뒤에 이 글 폴더의 2번부터 붙인다(1번은 예전에 읽은 첫 사진).
// 글 폴더에 사진이 없으면 모두 다른 글과 같은 사진이다. 대표가 그 글의 1번이고 장수(shots)도 같을 때만 그 글의 사진을 쓰고, 아니면 대표 이미지만 쓴다.
// 같은 폴더를 다른 글과 나눠 쓰면(이름 뒤에 _해시가 붙은 파일이 있거나, 예전 이름의 폴더에 1.jpg와 1.png처럼 번호가 겹치는 파일이 있음) 섞이지 않게 대표 이미지만 쓴다.
export async function postImages(dataDir, { url, image, shots = 0 }) {
    const only = image ? [image] : [];
    if (!image || !URL.canParse(url)) return only;
    const { folder, old } = postFolder(url);
    const photos = async (dir) => {
        const names = await readdir(join(dataDir, dir)).catch(() => []);
        if (names.some(name => /^\d+_[0-9a-f]{8}\./.test(name))) return [];
        const numbered = names.filter(name => /^\d+\.(jpe?g|png|webp|gif|avif|mp4)$/i.test(name)).sort((a, b) => parseInt(a) - parseInt(b));
        if (dir === old && old !== folder && new Set(numbered.map(name => parseInt(name))).size < numbered.length) return [];
        return numbered.map(name => `${dir}/${name}`);
    };
    const used = posix.dirname(image);
    // 예전 이름의 폴더는 대표 이미지가 거기 있는 글(예전에 저장한 글)만 본다.
    const own = used === old && !existsSync(join(dataDir, folder)) ? old : folder;
    const mine = await photos(own);
    if (used === own) return mine.length > 1 ? mine : only;
    const rest = mine.filter(path => parseInt(posix.basename(path)) > 1);
    if (rest.length) return [image, ...rest];
    const same = /^feed\/[^/]+\.[^/]+\//.test(image) ? await photos(used) : [];
    return same[0] === image && same.length === shots ? same : only;
}

// 배우 프로필: 배우 자료, 출연작(작품_배우), 그 배우가 나온 최근 글 20개.
// 글이 없으면 마스터(배우정보)·가슴·작품정보로 만든다(글 목록은 빈 채로). oppai: 가슴 요약(가슴 표에 없으면 null)
export async function readActor(run, { ja }) {
    const posts = await readFeedPage(run, { limit: 20, filter: { actor: ja } });
    let actor = posts.actors.find(item => item.ja === ja);
    if (!actor) {
        // 어디에도 없는 이름이면 빈 프로필을 만들지 않는다(앞에서 찾으면 뒤 표는 읽지 않는다).
        const [known] = (await run([[`SELECT 1 FROM 배우정보 WHERE ja = ? UNION ALL SELECT 1 FROM 가슴 WHERE ja = ?
            UNION ALL SELECT 1 FROM 배우_활동명 WHERE 이름 = ? UNION ALL SELECT 1 FROM 작품_배우 WHERE ja = ?
            UNION ALL SELECT 1 FROM 배우_SNS글 WHERE ja = ? UNION ALL SELECT 1 FROM 배우_반응 WHERE ja = ?
            UNION ALL SELECT 1 FROM 순위_기록 WHERE 종류 = '배우' AND 값 = ? LIMIT 1`, Array(7).fill(ja)]])).map(values);
        if (known.length) actor = (await entitiesOf(run, [['배우', ja]])).actors.find(item => item.ja === ja);
    }
    if (!actor) throw new Error('배우를 찾지 못했습니다.');
    const names = JSON.stringify([ja, ...actor.names.map(name => name.ja)]);
    const [titles, covers, ltx, followed, [[oppaiJa] = []], cast, [[tweets, translated]]] = (await run([
        [`SELECT w.품번, w."한국어 제목", w."일본어 제목", w.발매일 FROM 작품_배우 c JOIN 작품정보 w ON w.품번 = c.품번
            WHERE c.ja IN (SELECT value FROM json_each(?)) ORDER BY w.발매일 DESC LIMIT 60`, [names]],
        [`SELECT i.품번, i.경로 FROM 작품_이미지 i WHERE i.종류 = '표지' AND i.품번 IN (SELECT c.품번 FROM 작품_배우 c WHERE c.ja IN (SELECT value FROM json_each(?)))`, [names]],
        [`SELECT 품번 FROM 품번_속성 WHERE 속성 = 'LTX' AND 품번 IN (SELECT c.품번 FROM 작품_배우 c WHERE c.ja IN (SELECT value FROM json_each(?)))`, [names]],
        ["SELECT 1 FROM 팔로우 WHERE 종류 = '배우' AND 값 = ?", [ja]],
        // 가슴의 ja는 대표 이름이거나 예전 이름(활동명·배우정보 main)일 수 있다.
        [`SELECT ja FROM 가슴 WHERE ja IN (SELECT value FROM json_each(?))
            UNION ALL SELECT g.ja FROM 가슴 g JOIN 배우정보 m ON m.ja = g.ja WHERE m.main = ? LIMIT 1`, [names, ja]],
        ['SELECT 품번, ja FROM 작품_배우 WHERE 품번 IN (SELECT c.품번 FROM 작품_배우 c WHERE c.ja IN (SELECT value FROM json_each(?)))', [names]],
        [`SELECT COUNT(*), COUNT(NULLIF(번역, '')) FROM 배우_SNS글 WHERE ja IN (${actorNames('SELECT ?')})`, [ja]],
    ])).map(values);
    actor.tweets = { total: Number(tweets), translated: Number(translated) };
    const cover = new Map(covers.map(([code, path]) => [code, path]));
    const marked = new Set(ltx.flat());
    actor.followed = followed.length > 0;
    const [oppai] = oppaiJa ? await oppaiRows(run, 'WHERE g.ja = ?', [oppaiJa]) : [];
    actor.oppai = oppai ? oppaiSummary(oppai) : null;
    return {
        actor, posts: posts.posts, next: posts.next,
        works: titles.map(([code, ko, jaTitle, date]) => ({ code, ko, ja: jaTitle, date, cover: cover.get(code) || '', ltx: marked.has(code),
            actors: cast.filter(([c]) => c === code).map(([, name]) => name) })),
    };
}

const NAME_QUERIES = [
    ['SELECT ja, ko, main FROM 배우정보'],
    ["SELECT 제목 FROM 게시글 WHERE 제목 LIKE '%(%)%'"],
    ["SELECT 값, 코멘트 FROM 순위_기록 WHERE 종류 = '배우' AND 코멘트 <> ''"],
    ["SELECT ja, 원문 FROM 배우_SNS글 WHERE 원문 LIKE '%改名%' OR 원문 LIKE '%旧名%' OR 원문 LIKE '%旧芸名%'"],
    ['SELECT 대표, 이름 FROM 배우_활동명'],
    ['SELECT ja, 이름, 한국어명, "출처 주소" FROM 배우_예명후보'],
];
function pendingNames([people, titles, comments, tweets, done, aliases]) {
    return nameCandidates({ people: people.map(([ja, ko, main]) => ({ ja, ko, main })), titles: titles.flat(), comments, tweets, aliases, seen: new Set(done.flat()) });
}
export async function readPendingNames(run) {
    return pendingNames((await run(NAME_QUERIES)).map(values));
}

const CONFLICT_QUERIES = [
    [`SELECT m.ja, COALESCE(NULLIF(m.ko, ''), p.ko), m.생년월일 AS 저장, p.생년월일 AS 글, p."출처 주소" FROM 배우정보 m JOIN 배우정보_프로필 p ON p.ja = m.ja
        WHERE length(m.생년월일) = 10 AND length(p.생년월일) = 10 AND m.생년월일 <> p.생년월일 ORDER BY m.ja`],
    [`SELECT w.품번, w.발매일, g.출시일, g."출처 주소" FROM 작품정보 w JOIN 작품_글정보 g ON g.품번 = w.품번
        WHERE length(w.발매일) = 10 AND length(g.출시일) = 10 AND w.발매일 <> g.출시일 ORDER BY w.품번, g."출처 주소"`],
];
export async function readConflicts(run) {
    return conflictsOf(...(await run(CONFLICT_QUERIES)).map(values));
}
function conflictsOf(births, dates) {
    return {
        births: births.map(([ja, ko, master, post, url]) => ({ ja, ko, master, post, url })),
        dates: dates.map(([code, saved, post, url]) => ({ code, saved, post, url })),
    };
}

// 가슴(おっぱい名鑑) 화면. 종합 평점은 저장한 배우 중 즐겨찾기 최대값과 견주므로 읽을 때 계산한다.
const objects = result => result.rows.map(row => Object.fromEntries(result.cols.map((col, i) => [col.name, row[i].value ?? ''])));
// 쓰리사이즈는 마스터 배우정보 값. 가슴의 ja가 예전 이름이면 대표 이름(main) 줄의 값을 쓴다.
// 한국어명 출처(koSource)는 한국어명(m.ko)과 같은 줄의 값이라 대표 이름 줄로 대신하지 않는다.
const OPPAI = `SELECT g.*, m.ko, m.source AS koSource, COALESCE(NULLIF(m.sizes, ''), r.sizes, '') AS sizes FROM 가슴 g LEFT JOIN 배우정보 m ON m.ja = g.ja
    LEFT JOIN 배우정보 r ON r.ja = NULLIF(m.main, '')`;
function oppaiActor(row, works, maxFavorites) {
    // 빈 값이나 숫자가 아닌 글자는 null(NaN이 평점과 화면에 번지지 않게)
    const num = (key) => (row[key] === '' || row[key] === null || !Number.isFinite(Number(row[key])) ? null : Number(row[key]));
    const actor = {
        ja: row.ja, ko: row.ko ?? '', koSource: row.ko ? row.koSource ?? '' : '', sizes: row.sizes ?? '', name: row['사이트 이름'], kana: row.읽기, url: row.주소, debut: row.데뷔일, favorites: num('즐겨찾기') ?? 0,
        size: row.크기, sizeCode: row['크기 코드'], sizeRating: num('크기 평점'), shape: row.모양, shapeCode: row['모양 코드'],
        areolaSize: row['유륜 크기'], areolaSizeRating: num('유륜 크기 평점'), areolaColor: row['유륜 색'], areolaColorCode: row['유륜 색 코드'], areolaColorValue: row['유륜 색 값'],
        nippleSize: row['유두 크기'], nippleSizeRating: num('유두 크기 평점'), nippleType: row['유두 모양'], nippleTypeCode: row['유두 모양 코드'],
        natural: num('천연 표') ?? 0, fake: num('인공 표') ?? 0, naturalRatio: num('천연 비율'),
        similarKey: row['닮은 기준'], similar: row['닮은 배우'] ? row['닮은 배우'].split(', ') : [],
        chest: row['가슴 사진'], face: row['얼굴 사진'], readAt: row['읽은 날'],
    };
    return { ...actor, ...oppaiScore({ ...actor, shape: actor.shapeCode, nippleType: actor.nippleTypeCode, works }, maxFavorites) };
}
// 배우 프로필의 가슴 요약 칸에 줄 값(종합 평점은 가슴 화면과 같은 계산)
export const oppaiSummary = (a) => ({ ja: a.ja, score: a.score, size: a.size, shape: a.shape, naturalRatio: a.naturalRatio, natural: a.natural, fake: a.fake, chest: a.chest });
async function oppaiRows(run, where = '', args = []) {
    const [rows, works, max] = await run([
        [`${OPPAI} ${where}`, args],
        [`SELECT ja, 평점, "평가 수" FROM 가슴_작품 WHERE 평점 IS NOT NULL ${where ? 'AND ja = ?' : ''}`, args],
        ['SELECT MAX(즐겨찾기) FROM 가슴'],
    ]);
    const worksBy = new Map();
    for (const [ja, rating, reviews] of values(works)) worksBy.set(ja, [...(worksBy.get(ja) ?? []), { rating: Number(rating), reviews: Number(reviews) }]);
    const maxFavorites = Number(values(max)[0]?.[0] || 0);
    return objects(rows).map(row => oppaiActor(row, worksBy.get(row.ja) ?? [], maxFavorites));
}
export async function readOppaiList(run) {
    const actors = await oppaiRows(run);
    return { actors: actors.sort((a, b) => b.score - a.score || b.favorites - a.favorites), parts: SCORE_PARTS };
}
// 가슴_이미지: ja → 사진 목록(저장 순서). ja를 주면 그 배우만, 없으면 전체 배우분을 한 번에 읽는다.
// 화면에서의 묶음과 차례는 web/feed-oppai.js oppaiSections
export async function readOppaiImages(run, ja) {
    const one = ja !== undefined;
    const [rows] = (await run([[`SELECT ja, 종류, 분류, 순서, "원본 주소", 품번, 경로 FROM 가슴_이미지 ${one ? 'WHERE ja = ?' : ''} ORDER BY rowid`, one ? [ja] : []]])).map(values);
    const by = new Map();
    for (const [who, kind, group, order, url, code, path] of rows) {
        if (!by.has(who)) by.set(who, []);
        by.get(who).push({ kind, group, order: Number(order), url, code, path });
    }
    return by;
}
export async function readOppaiDetail(run, { ja }) {
    const [actor] = await oppaiRows(run, 'WHERE g.ja = ?', [ja]);
    if (!actor) throw new Error('가슴 정보가 없는 배우입니다.');
    const [plays, comments, works, known] = await run([
        ['SELECT 코드, 플레이, "작품 수" FROM 가슴_플레이 WHERE ja = ? ORDER BY "작품 수" DESC, rowid', [ja]],
        ['SELECT 번호, 작성자, 날짜, 내용 FROM 가슴_댓글 WHERE ja = ? ORDER BY 날짜, 번호', [ja]],
        ['SELECT 품번, 제목, 발매일, 플레이, 평점, "평가 수", "기사 주소", 이미지 FROM 가슴_작품 WHERE ja = ? ORDER BY 발매일 DESC, 품번', [ja]],
        [`SELECT "사이트 이름", ja FROM 가슴 WHERE "사이트 이름" IN (${actor.similar.map(() => '?').join(',') || "''"})`, actor.similar],
    ]);
    const knownBy = new Map(values(known));
    return {
        actor: { ...actor, similar: actor.similar.map(name => ({ name, ja: knownBy.get(name) ?? '' })) },
        parts: SCORE_PARTS,
        images: (await readOppaiImages(run, ja)).get(ja) ?? [],
        plays: values(plays).map(([code, name, works]) => ({ code, name, works: Number(works) })),
        comments: values(comments).map(([id, who, date, text]) => ({ id: Number(id), who, date, text })),
        works: values(works).map(([code, title, date, plays, rating, reviews, article, image]) => ({
            code, title, date, plays: plays ? plays.split(', ') : [], rating: number(rating), reviews: Number(reviews), article, image })),
    };
}

// 품번들의 요약 재료: [{ code, posts(글 수), work, saved(지난 요약의 재료 해시), materials, exclude, hash }]. 글 많은 품번부터.
// 글 수는 언급_순위의 전체 글 수와 같다(포털의 「전체 글 수」). 재료는 읽은 글만.
const summaryCandidates = min => [`SELECT 값, "전체 글 수" FROM 언급_순위 WHERE 종류 = '품번' AND "전체 글 수" >= CAST(? AS INTEGER) ORDER BY "전체 글 수" DESC, 값`, [min]];
export async function workInputs(run, { min = 1, codes }) {
    const [totals] = (await run([codes
        ? [`SELECT 값, COUNT(*) FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" WHERE t.종류 = '품번' AND t.값 IN (SELECT value FROM json_each(?)) GROUP BY 값`, [JSON.stringify(codes)]]
        : summaryCandidates(min)])).map(values);
    return summaryInputs(run, totals);
}

async function summaryInputs(run, totals) {
    if (!totals.length) return [];
    const list = [JSON.stringify(totals.map(([code]) => code))];
    const [posts, works, saved] = (await run([
        [`SELECT t.값, g.주소, COALESCE(s.이름, g.도메인), g."글 날짜", g.제목, g.요약, t.내용, n.메모, n.요약, n."평가 태그", p.출시일,
                (SELECT COUNT(*) FROM 게시글_태그 o WHERE o."게시글 주소" = g.주소 AND o.종류 = '품번')
            FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" LEFT JOIN 사이트 s ON s.도메인 = g.도메인
            LEFT JOIN 게시글_정리 n ON n."게시글 주소" = g.주소 AND n.종류 = t.종류 AND n.값 = t.값
            LEFT JOIN 작품_글정보 p ON p.품번 = t.값 AND p."출처 주소" = g.주소
            WHERE t.종류 = '품번' AND t.값 IN (SELECT value FROM json_each(?)) AND g.상태 = '읽음' ORDER BY g."글 날짜" DESC, g.주소`, list],
        ['SELECT 품번, "한국어 제목", "일본어 제목", 배우, 발매일 FROM 작품정보 WHERE 품번 IN (SELECT value FROM json_each(?))', list],
        ['SELECT 품번, 재료 FROM 작품_요약 WHERE 품번 IN (SELECT value FROM json_each(?))', list],
    ])).map(values);
    const postsOf = new Map(totals.map(([code]) => [code, []]));
    for (const post of posts) postsOf.get(post[0]).push(post);
    const workOf = new Map(works.map(([code, titleKo, titleJa, cast, date]) => [code, { titleKo, titleJa, cast, date }]));
    const savedOf = new Map(saved);
    return totals.map(([code, total]) => {
        const work = workOf.get(code) ?? {};
        const found = postsOf.get(code).map(([, url, site, date, title, summary, text, memo, about, marks, released, count]) => ({
            url, site, date, title, summary, text, memo, about, marks, released, codes: count }));
        return { code, posts: Number(total), work, saved: savedOf.get(code), ...workMaterials(found, work) };
    });
}

export const needsSummary = item => item.hash && item.hash !== item.saved;

// 찾은 날·읽은 날은 한국 날짜만 저장한다. 나중에 다시 본 옛 글은 최초 확인이 최근이어도 새 글로 세지 않는다.
const FOUND = `CASE WHEN length(g."찾은 날") > 10 THEN g."찾은 날"
    WHEN substr(c."최초 확인", 1, 10) = g."찾은 날" OR g."찾은 날" = '' THEN c."최초 확인" ELSE g."찾은 날" END`;
const FRESH = `datetime(${FOUND}) > datetime('now', '+9 hours', '-1 day') AND datetime(${FOUND}) <= datetime('now', '+9 hours')`;
const UNTAGGED = `g.상태 = '읽음' AND NOT EXISTS (SELECT 1 FROM 게시글_태그 t WHERE t."게시글 주소" = g.주소)`;

// 전체 집계와 관리 목록을 한 번에 읽는다. 정리 실패는 글마다 여러 건일 수 있어 따로 센다.
export async function readCollection(run) {
    const [rows, failures, [counts], sources, empty, candidates, births, dates, ...names] = (await run([
        [`SELECT d.도메인, COALESCE(NULLIF(s.이름, ''), d.도메인), COUNT(g.주소),
            COUNT(*) FILTER (WHERE g.상태 = '읽음'),
            COUNT(*) FILTER (WHERE g.상태 = '읽음' AND date(${FOUND}) BETWEEN date('now', '+9 hours', '-6 days') AND date('now', '+9 hours')),
            MAX(CASE WHEN g.상태 = '읽음' THEN g."글 날짜" END), MAX(g."읽은 날"),
            COUNT(*) FILTER (WHERE g.상태 = '새 글'), COUNT(*) FILTER (WHERE g.상태 = '건너뜀'),
            COUNT(*) FILTER (WHERE g.상태 = '읽음' AND ${FRESH}), MAX(c."최종 확인"),
            COUNT(*) FILTER (WHERE ${UNTAGGED})
            FROM (SELECT 도메인 FROM 사이트 UNION SELECT 도메인 FROM 게시글) d
            LEFT JOIN 사이트 s ON s.도메인 = d.도메인 LEFT JOIN 게시글 g ON g.도메인 = d.도메인
            LEFT JOIN 게시글_확인 c ON c.주소 = g.주소 GROUP BY d.도메인 ORDER BY 4 DESC, 1`],
        [`SELECT g.도메인, COUNT(*) FROM 게시글_정리 n JOIN 게시글 g ON g.주소 = n."게시글 주소"
            WHERE n."정리한 곳" = '실패' GROUP BY g.도메인`],
        [`SELECT (SELECT COUNT(*) FROM 배우정보) AS 배우, (SELECT COUNT(*) FROM 작품정보) AS 작품,
            (SELECT COUNT(*) FROM 이미지) AS 이미지수, COUNT(*) AS 게시물, COUNT(NULLIF(번역, '')) AS 번역수,
            (SELECT COUNT(*) FROM 가슴) AS 가슴수, (SELECT COUNT(*) FROM 작품_요약) AS 요약수,
            (SELECT COUNT(DISTINCT t.값) FROM 게시글_태그 t LEFT JOIN 작품정보 w ON w.품번 = t.값
                WHERE t.종류 = '품번' AND t.값 NOT LIKE 'FC2-%' AND COALESCE(w."일본어 제목", '') = '') AS 대기
            FROM 배우_SNS글`],
        [`SELECT 주소, 이름, 수집기 FROM 사이트_주소 WHERE 수집기 <> '' AND 구분 = '수동 모니터링'`],
        [`SELECT g.주소, g.제목, COALESCE(s.이름, g.도메인), g."글 날짜" FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인
            WHERE ${UNTAGGED} ORDER BY g."글 날짜" DESC LIMIT 100`],
        summaryCandidates(3), ...CONFLICT_QUERIES, ...NAME_QUERIES,
    ])).map(values);
    const failed = new Map(failures);
    const sites = rows.map(([domain, site, total, read, week, latest, lastRead, unread, skipped, fresh, checked, untagged]) => ({
        domain, site, total: Number(total), read: Number(read), week: Number(week), latest, lastRead,
        unread: Number(unread), skipped: Number(skipped), failed: Number(failed.get(domain) ?? 0), fresh: Number(fresh), checked, untagged: Number(untagged),
    }));
    const sum = key => sites.reduce((n, site) => n + site[key], 0);
    const [actors, works, images, tweets, translated, oppai, summaries, todo] = counts.map(Number);
    const pending = pendingNames(names);
    const conflicts = conflictsOf(births, dates);
    // 표 전체를 세는 조회는 위 한 묶음으로 끝내고, 요약 재료만 해당 품번으로 대조한다.
    const inputs = await summaryInputs(run, candidates);
    const waiting = { works: todo, summaries: inputs.filter(needsSummary).length, names: pending.length, conflicts: births.length + dates.length, untagged: sum('untagged') };
    const totals = { posts: sum('total'), actors, works, images, tweets, translated, oppai, summaries };
    const checked = sites.flatMap(site => [site.checked, site.lastRead]).sort().at(-1) || '';
    const attention = waiting.names + waiting.conflicts + waiting.untagged + sum('failed');
    return {
        status: { sites, totals, waiting, checked, attention, read: sum('read'), fresh: sum('fresh') },
        pending, conflicts, sources: sources.map(([url, name, collector]) => ({ url, name, collector })),
        empty: empty.map(([url, title, site, date]) => ({ url, title, site, date })),
    };
}

// 사이트 순위와 언급 순위를 한 번에 읽는다. 언급 수는 홈과 같이 대표 이름으로 합친다.
export async function readRanks(run) {
    const [result] = await run([[`SELECT r.종류, r.값, r.출처, r.기간, r.순위, r.코멘트, r.url,
        CASE WHEN r.종류 = '배우' THEN COALESCE(NULLIF(m.ko, ''), p.ko)
            ELSE COALESCE(NULLIF(w."한국어 제목", ''), w."일본어 제목") END AS 제목,
        CASE WHEN r.종류 = '배우' THEN COALESCE((SELECT i.경로 FROM 배우_이미지 i
            WHERE i.ja = r.값 AND i.종류 IN ('프로필','갤러리','순위') AND i.경로 <> ''
            ORDER BY CASE i.종류 WHEN '프로필' THEN 0 WHEN '갤러리' THEN 1 ELSE 2 END, i.순서, i.날짜 DESC LIMIT 1), g."얼굴 사진")
            ELSE (SELECT i.경로 FROM 작품_이미지 i WHERE i.품번 = r.값 AND i.종류 = '표지' ORDER BY i.순서 LIMIT 1) END AS 사진
        FROM (
            SELECT h.종류, COALESCE(NULLIF(a.main, ''), h.값) AS 값, h.출처, h.기간, h.순위, h.코멘트, h."출처 주소" AS url
            FROM 순위_기록 h LEFT JOIN 배우정보 a ON h.종류 = '배우' AND a.ja = h.값
            UNION ALL
            SELECT v.종류, COALESCE(NULLIF(a.main, ''), v.값), '언급 순위', '최근 30일',
                ROW_NUMBER() OVER (PARTITION BY v.종류 ORDER BY SUM(v."최근 30일 글 수") DESC, SUM(v."전체 글 수") DESC, COALESCE(NULLIF(a.main, ''), v.값)),
                '최근 30일 글 ' || SUM(v."최근 30일 글 수") || '개', ''
            FROM 언급_순위 v LEFT JOIN 배우정보 a ON v.종류 = '배우' AND a.ja = v.값
            GROUP BY 1, 2 HAVING SUM(v."최근 30일 글 수") > 0
        ) r LEFT JOIN 배우정보 m ON r.종류 = '배우' AND m.ja = r.값
        LEFT JOIN 배우정보_프로필 p ON r.종류 = '배우' AND p.ja = r.값
        LEFT JOIN 가슴 g ON r.종류 = '배우' AND g.ja = r.값
        LEFT JOIN 작품정보 w ON r.종류 = '품번' AND w.품번 = r.값
        ORDER BY r.순위, r.값`]]);
    return values(result).map(([kind, value, source, period, rank, comment, url, title, image]) =>
        ({ kind, value, source: source || '출처 미상', period: period || '기간 미상', rank: Number(rank), comment, url, title, image }));
}

// 마스터에 없는 예전 활동명만 확인된 대표로 보낸다. 미등록 이름도 원문에서 빼지 않는다.
const SNS_ACTOR = `COALESCE(NULLIF(m.main, ''), m.ja, (
    SELECT COALESCE(NULLIF(b.main, ''), n.대표) FROM 배우_활동명 n LEFT JOIN 배우정보 b ON b.ja = n.대표
    WHERE n.이름 = t.ja AND n.상태 = '확인' AND n.구분 <> '현재' LIMIT 1), t.ja)`;
// 등록된 X 계정이 없거나 작성 계정이 비었으면 본인·팬 어느 쪽에도 넣지 않는다.
const X_ACCOUNT = `SELECT 1 FROM 배우정보_SNS s WHERE s.ja IN (t.ja, ${SNS_ACTOR}) AND s.종류 = 'X' AND s.계정 <> ''`;
const X_AUTHOR = `CASE WHEN t.계정 = '' THEN ''
    WHEN EXISTS (${X_ACCOUNT} AND s.계정 = t.계정 COLLATE NOCASE) THEN 'own'
    WHEN EXISTS (${X_ACCOUNT}) THEN 'fan' ELSE '' END`;

// 날짜와 rowid를 함께 써서 같은 날 쓴 글과 날짜가 빈 글도 건너뛰지 않는다.
export async function readSns(run, { view, actor, name, author, translated, text, before, limit = 30 } = {}) {
    const summary = view === 'summary';
    const date = summary ? 't.갱신일' : 't.날짜';
    const size = Math.min(60, Math.max(1, Math.trunc(Number(limit)) || 30));
    const where = [];
    const args = [];
    if (before) {
        where.push(`(${date}, t.rowid) < (?, ?)`);
        args.push(String(before.date), Number(before.id));
    }
    if (actor) {
        where.push(`${SNS_ACTOR} = ?`);
        args.push(actor);
    } else if (name) {
        where.push(`(${SNS_ACTOR} IN (${ACTOR_MATCH}) OR ${has('t.ja')} OR ${has('p.ko')})`);
        args.push(...Array(10).fill(pattern(String(name).normalize('NFC').trim())));
    }
    if (!summary) {
        if (translated === '1' || translated === true) where.push("t.번역 <> ''");
        if (author === 'own' || author === 'fan') {
            where.push(`${X_AUTHOR} = ?`);
            args.push(author);
        }
        if (text) {
            where.push(`(${has('t.원문')} OR ${has('t.번역')})`);
            args.push(...Array(2).fill(pattern(String(text).normalize('NFC').trim())));
        }
    }
    const fields = summary ? 't.소식, t.반응, t."글 수", t.날짜'
        : `t.작성자, t.계정, t.원문, t.번역, t."출처 주소", ${X_AUTHOR} AS 구분`;
    const [result] = await run([[`SELECT t.rowid, ${date}, ${SNS_ACTOR} AS 대표, COALESCE(NULLIF(a.ko, ''), p.ko) AS 이름, ${fields}
        FROM ${summary ? '배우_반응' : '배우_SNS글'} t LEFT JOIN 배우정보 m ON m.ja = t.ja
        LEFT JOIN 배우정보 a ON a.ja = ${SNS_ACTOR} LEFT JOIN 배우정보_프로필 p ON p.ja = ${SNS_ACTOR}
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${date} DESC, t.rowid DESC LIMIT ?`, [...args, size + 1]]]);
    const rows = values(result);
    const items = rows.slice(0, size).map(([id, date, ja, ko, ...rest]) => {
        if (summary) {
            const [news, mood, total, latest] = rest;
            return { ja, ko, date, news, mood, total: Number(total), latest };
        }
        const [name, account, original, translation, url, author] = rest;
        return { ja, ko, date, name, account, original, translation, url, author };
    });
    const next = rows.length > size ? { date: rows[size - 1][1], id: rows[size - 1][0] } : null;
    return { items, next };
}
