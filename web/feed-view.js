// 피드 탭에 보여 줄 자료: 글, 글이나 순위에 나온 배우와 품번
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));
const number = text => (text === '' ? null : Number(text));
export const SNS_POSTS = 'SNS 모음';   // 15분마다 자동으로 올라오는 글이라 🔥에는 세지 않는다.
const HOT = 2;   // 최근 30일에 이만큼 언급되면 🔥

// 전체를 읽는 쿼리(예전 /api/feed). 글이 늘면 읽은 행이 많아지므로 화면은 readFeedPage를 쓴다.
const fullQueries = () => [
        [`SELECT g.주소, COALESCE(s.이름, g.도메인), g.분류, g.제목, g.작성자, g."글 날짜", g.조회, g.추천, g.댓글, g.LTX, g.요약, g."대표 이미지", g.만료일
            FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인 WHERE g.상태 = '읽음' ORDER BY g."글 날짜" DESC, g."찾은 날" DESC`],
        ['SELECT "게시글 주소", 종류, 값, 내용 FROM 게시글_태그'],
        ['SELECT 종류, 값, 출처, 기간, 순위, 코멘트, "출처 주소" FROM 순위_기록 ORDER BY 기간 DESC, 순위'],
        ['SELECT ja, ko, sizes, 생년월일, main FROM 배우정보'],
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
async function fetchFeed(run, scope) {
    if (!scope) return (await run(fullQueries())).map(values);
    const urls = JSON.stringify(scope.posts.map(([url]) => url));
    const [tags, [[monthAgo]]] = (await run([
        ['SELECT "게시글 주소", 종류, 값, 내용 FROM 게시글_태그 WHERE "게시글 주소" IN (SELECT value FROM json_each(?))', [urls]],
        ["SELECT date('now', '+9 hours', '-30 days')"],
    ])).map(values);
    const raw = [...new Set(tags.filter(([, kind]) => kind === '배우').map(([, , value]) => value))];
    const codes = JSON.stringify([...new Set(tags.filter(([, kind]) => kind === '품번').map(([, , value]) => value))]);
    // 대표 이름으로 묶은 배우는 대표 이름의 자료도 읽는다.
    const [master, names] = (await run([
        ['SELECT ja, ko, sizes, 생년월일, main FROM 배우정보 WHERE ja IN (SELECT value FROM json_each(?)) OR main IN (SELECT value FROM json_each(?))', [JSON.stringify(raw), JSON.stringify(raw)]],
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
            SUM(COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날") >= date('now', '+9 hours', '-30 days'))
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

    const feed = new Map(posts.map(([url, site, category, title, author, date, views, likes, comments, isLtx, summary, image, expires]) => [url, {
        url, site, category, title, author, date, views: number(views), likes: number(likes), comments: number(comments), ltx: Boolean(isLtx), summary: summary.replaceAll('**', ''), image,
        expires, seen: null, digests: [], codes: [], actors: [],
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
    }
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
    // 마스터 배우정보의 값이 먼저다.
    for (const [ja, ko, sizes, birth] of master) {
        const actor = actors.get(ja);
        if (actor) Object.assign(actor, { ko: ko || actor.ko, sizes: sizes || actor.sizes, birth: birth || actor.birth });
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
// 돌려주는 모양은 readFeed와 같고 posts에 saved, actors에 followed가 붙는다. next가 null이면 끝.
export async function readFeedPage(run, { before = '', limit = 20, filter = {} } = {}) {
    const size = Math.min(Math.max(Number(limit) || 20, 1), 60);
    const where = ["g.상태 = '읽음'"];
    const args = [];
    if (before) {
        const [date, url] = String(before).split('\n');
        where.push('(g."글 날짜" < ? OR (g."글 날짜" = ? AND g.주소 < ?))');
        args.push(date, date, url ?? '');
    }
    if (filter.site) { where.push('g.도메인 = ?'); args.push(filter.site); }
    if (filter.actor) {
        where.push(`g.주소 IN (SELECT "게시글 주소" FROM 게시글_태그 WHERE 종류 = '배우' AND 값 IN (SELECT ? UNION SELECT ja FROM 배우정보 WHERE main = ?))`);
        args.push(filter.actor, filter.actor);
    }
    if (filter.code) { where.push(`g.주소 IN (SELECT "게시글 주소" FROM 게시글_태그 WHERE 종류 = '품번' AND 값 = ?)`); args.push(filter.code); }
    if (filter.saved) where.push('g.주소 IN (SELECT 주소 FROM 저장한_글)');
    if (filter.followed) where.push(`(g.도메인 IN (SELECT 값 FROM 팔로우 WHERE 종류 = '사이트')
        OR g.주소 IN (SELECT t."게시글 주소" FROM 게시글_태그 t JOIN 팔로우 f ON f.종류 = t.종류 AND f.값 = t.값)
        OR g.주소 IN (SELECT t."게시글 주소" FROM 게시글_태그 t JOIN 배우정보 m ON m.ja = t.값 JOIN 팔로우 f ON f.종류 = '배우' AND f.값 = m.main WHERE t.종류 = '배우'))`);
    const [rows] = (await run([[`SELECT g.주소, COALESCE(s.이름, g.도메인), g.분류, g.제목, g.작성자, g."글 날짜", g.조회, g.추천, g.댓글, g.LTX, g.요약, g."대표 이미지", g.만료일
        FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인 WHERE ${where.join(' AND ')}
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

// 요즘 뜨는 배우·작품: 최근 30일 언급 순 상위 limit개. 모양은 readFeed의 actors·works와 같다(글은 그들의 최근 글 몇 개).
export async function readTrending(run, { limit = 20 } = {}) {
    const [top] = (await run([[`SELECT 종류, 값 FROM 언급_순위 WHERE "최근 30일 글 수" > 0
        ORDER BY "최근 30일 글 수" DESC, "전체 글 수" DESC LIMIT ?`, [limit * 2]]])).map(values);
    const want = new Set(top.map(([kind, value]) => `${kind}\n${value}`));
    // 그 배우·작품이 나온 최근 글(하나씩)로 범위를 잡아 같은 가공을 쓴다(한 번에 보냄).
    const found = top.length ? (await run(top.map(([kind, value]) => [`SELECT g.주소, COALESCE(s.이름, g.도메인), g.분류, g.제목, g.작성자, g."글 날짜", g.조회, g.추천, g.댓글, g.LTX, g.요약, g."대표 이미지", g.만료일
        FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" LEFT JOIN 사이트 s ON s.도메인 = g.도메인
        WHERE t.종류 = ? AND t.값 = ? AND g.상태 = '읽음' ORDER BY g."글 날짜" DESC LIMIT 1`, [kind, value]]))).map(values) : [];
    const rows = [];
    for (const [row] of found) if (row && !rows.some(other => other[0] === row[0])) rows.push(row);
    if (!rows.length) return { actors: [], works: [] };
    const feed = await readFeed(run, { posts: rows });
    const pick = (list, kind, key) => list.filter(item => want.has(`${kind}\n${item[key]}`)).slice(0, limit);
    return { actors: pick(feed.actors, '배우', 'ja'), works: pick(feed.works, '품번', 'code') };
}

export async function readConflicts(run) {
    const [births, dates] = (await run([
        [`SELECT m.ja, COALESCE(NULLIF(m.ko, ''), p.ko), m.생년월일 AS 저장, p.생년월일 AS 글, p."출처 주소" FROM 배우정보 m JOIN 배우정보_프로필 p ON p.ja = m.ja
            WHERE length(m.생년월일) = 10 AND length(p.생년월일) = 10 AND m.생년월일 <> p.생년월일 ORDER BY m.ja`],
        [`SELECT w.품번, w.발매일, g.출시일, g."출처 주소" FROM 작품정보 w JOIN 작품_글정보 g ON g.품번 = w.품번
            WHERE length(w.발매일) = 10 AND length(g.출시일) = 10 AND w.발매일 <> g.출시일 ORDER BY w.품번, g."출처 주소"`],
    ])).map(values);
    return {
        births: births.map(([ja, ko, master, post, url]) => ({ ja, ko, master, post, url })),
        dates: dates.map(([code, saved, post, url]) => ({ code, saved, post, url })),
    };
}
