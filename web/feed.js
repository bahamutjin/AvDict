import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, posix } from 'node:path';
import { extractCodes, koreaToday, parseKoneList, parseKonePost } from './kone.js';
import { parseKskList, parseKskPost } from './ksk.js';
import { collectorOf, sitesFromSheet } from './feed-sites.js';
import { actorsIn, bakusaiPeople, FORUMS } from './forum-sites.js';
import { bakusaiReviews, bakusaiThreadUrl, cleanBakusaiReplies, groupBakusaiReplies, readBakusaiReplies } from './bakusai.js';
import { pickPhotos, tweetIdOf, tweetImages } from './tweets.js';
import { parseMemoryLaneList } from './memorylane.js';
import { parseMemoryLanePost } from './memorylane-post.js';
import { parseMemoryLaneGallery, parseMemoryLaneRanking } from './memorylane-rank.js';
import { feedSchema, refreshViews } from './feed-schema.js';
import { nameCandidates, topName } from './stage-names.js';
import { postFolder, postImages, readActor, readActorCounts, readActorPage, readConflicts, readFacets, readFeed, readFeedPage, readOppaiDetail, readOppaiList, readPostDetail, readSearch, readTrending, readWorkDetail, readWorkList, SNS_POSTS } from './feed-view.js';
import { createRawStore } from './feed-raw.js';
import { savePostMedia } from './media.js';
import { parseAvKenkyukaiList } from './avkenkyukai.js';
import { parseEenukiList, parseEenukiPost } from './eenuki.js';
import { parseAvlovekoList, parseAvlovekoPost } from './avloveko.js';
import { parseNanjotonaList, parseNanjotonaPost } from './nanjotona.js';
import { parseMayonakabinList, parseMayonakabinPost } from './mayonakabin.js';
import { parseInvenList, parseInvenPost } from './inven.js';
import { tursoRun, tursoTarget } from './turso.js';
import { workMaterials } from './work-summary.js';

const KSK = 'https://blog.kskjapan-store.com';
// 공개 사이트에서 동시에 읽는 글 수. 사이트가 빠른 연속 접속을 막지 않을 만큼만.
const PUBLIC_LIMIT = 4;
const IMAGE_LIMIT = 3;   // 코네 글 하나에서 동시에 받는 이미지 수

// items를 limit개씩 동시에 처리한다. 결과 순서는 items와 같다.
async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await fn(items[i], i);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}
const MEMORY_LANE = 'https://memory-lane.co.kr';
const MEMORY_LANE_DOMAIN = 'memory-lane.co.kr';
const KENKYUKAI = 'https://av-kenkyukai.com/av-kenkyukai/popular-av-work/';
const EENUKI = 'https://eenuki.ldblog.jp';
const REACTION_POSTS = 60;   // 한 번에 요약할 X 게시물 수

const compact = name => name.normalize('NFC').replace(/\s/g, '');
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

function actorKoreanName(name) {
    const ko = compact(name);
    return [...ko].length >= 3 ? ko : '';
}

// 한국어명은 긴 것부터 찾고 찾은 자리를 지운다. '하타노유이' 안의 '타노유'(田野憂)처럼 더 긴 이름의 일부는 따로 세지 않는다.
export function matchActors(title, names) {
    let text = compact(title);
    const actors = new Set();
    for (const { ja, ko, main } of [...names].sort((a, b) => (b.ko?.length ?? 0) - (a.ko?.length ?? 0))) {
        if (title.includes(ja)) actors.add(main || ja);
        if (ko && text.includes(ko)) {
            actors.add(main || ja);
            text = text.replaceAll(ko, '\n');
        }
    }
    return [...actors];
}

// '3,778' → 3778
// 숫자가 아니면 ''. Turso로는 모든 값이 글자로 가서 null이 'null'로 저장되므로 SQL에서 NULLIF로 비운다.
const count = text => (/^[\d,]+$/.test(text ?? '') ? Number(text.replaceAll(',', '')) : '');

function addPost(statements, post, source, actors) {
    const today = koreaToday();
    const normalized = post.title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const index = statements.length;
    statements.push([`INSERT OR IGNORE INTO 게시글
        (주소, 도메인, "글 ID", "출처 주소", 분류, 제목, "정규화 제목", 작성자,
         "글 날짜", "시간 원문", 조회, 추천, 댓글, LTX, "찾은 날")
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), NULLIF(?, ''), ?, ?) RETURNING 주소`, [
        post.url, 'kone.gg', post.id, source, post.category, post.title, normalized, post.author,
        post.date, post.time, count(post.views), count(post.likes), count(post.comments), post.ltx ? 'LTX' : '', today,
    ]]);

    const tags = post.codes.map(code => ['품번', code]);
    for (const actor of actors) tags.push(['배우', actor]);
    // 새 글이면 태그가 들어가고, 중복 글이면 두 INSERT 모두 변경 수가 0이다.
    if (tags.length) statements.push([`INSERT INTO 게시글_태그 ("게시글 주소", 종류, 값)
        SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]')
        FROM json_each(?) WHERE changes() = 1`, [post.url, JSON.stringify(tags)]]);
    if (post.ltx && post.codes.length) statements.push([`INSERT OR IGNORE INTO 품번_속성
        SELECT value, 'LTX', ?, ? FROM json_each(?) WHERE changes() > 0`,
        [post.url, today, JSON.stringify(post.codes)]]);
    return index;
}

// 읽은 글 한 개. source: 글을 찾은 목록 주소
function articleRows({ url, domain, source, category, title, author, date, summary = '', image, ltx = false }) {
    const today = koreaToday();
    return [
        [`INSERT OR IGNORE INTO 게시글 (주소, 도메인, "글 ID", "출처 주소", 분류, 제목, "정규화 제목", 작성자, "글 날짜", LTX, "찾은 날")
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [url, domain, url.split('/').filter(Boolean).pop(), source, category, title, title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(), author, date, ltx ? 'LTX' : '', today]],
        [`UPDATE 게시글 SET 상태 = '읽음', "읽은 날" = ?, 요약 = COALESCE(NULLIF(?, ''), 요약),
            "대표 이미지" = COALESCE(NULLIF(?, ''), "대표 이미지"), "이미지 수" = COALESCE(NULLIF(?, ''), "이미지 수") WHERE 주소 = ?`,
            [today, summary, image?.path || '', image ? image.count ?? 1 : '', url]],
    ];
}

const tagRow = (url, kind, value, text = '') => [`INSERT INTO 게시글_태그 ("게시글 주소", 종류, 값, 내용) VALUES (?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET 내용 = COALESCE(NULLIF(excluded.내용, ''), 내용)`, [url, kind, value, text]];

// 글에 적힌 출연 배우를 작품정보의 빈 칸에 채운다. 작품 제목은 사이트가 바꿔 적은 것이라 쓰지 않는다.
const workRow = (code, cast, date = '') => [fillEmpty('작품정보', '품번', ['배우', '발매일']),
    [code, cast.map(({ ko, ja }) => `${ko}(${ja})`).join(', '), date.length === 10 ? date : '']];

// 글에 적힌 출시일·제작사는 글마다 남기고, 작품정보의 빈 발매일만 채운다(다른 값은 화면에서 비교).
const releaseRows = (releases, url) => releases.flatMap(({ code, date, maker }) => [
    [`INSERT OR REPLACE INTO 작품_글정보 (품번, "출처 주소", 출시일, 제작사, "찾은 날") VALUES (?, ?, ?, ?, ?)`, [code, url, date, maker, koreaToday()]],
    ...(date.length === 10 ? [[fillEmpty('작품정보', '품번', ['발매일']), [code, date]]] : []),
]);

// 글에 적힌 배우의 활동 기간과 이전 예명(같은 배우인지는 사용자가 정한다)
function actorNoteRows(ja, { active, aliases = [] }, url) {
    const rows = [];
    if (active && (active.from || active.to || active.back || active.text)) {
        rows.push([`INSERT OR REPLACE INTO 배우_글정보 (ja, "출처 주소", "활동 시작", "활동 끝", 복귀일, "활동 원문", "찾은 날")
            VALUES (?, ?, ?, ?, ?, ?, ?)`, [ja, url, active.from, active.to, active.back, active.text, koreaToday()]]);
    }
    for (const alias of aliases) {
        if (alias.ja !== ja) rows.push([`INSERT OR IGNORE INTO 배우_예명후보 (ja, 이름, 한국어명, "출처 주소", "찾은 날") VALUES (?, ?, ?, ?, ?)`,
            [ja, alias.ja, alias.ko || '', url, koreaToday()]]);
    }
    return rows;
}

const coverRow = (code, path, url) => [`INSERT OR IGNORE INTO 작품_이미지 (품번, 종류, 순서, 경로, "출처 주소") VALUES (?, '표지', 0, ?, ?)`, [code, path, url]];

const rankRow = (url, source, period, kind, value, rank, comment = '') => [
    'INSERT OR REPLACE INTO 순위_기록 ("출처 주소", 출처, 기간, 종류, 값, 순위, 코멘트) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [url, source, period, kind, value, rank, comment]];

// 요약에서 그 배우를 다룬 줄
const summaryLine = (summary, { ja, ko }) => (summary.split('\n').find(line => line.includes(ja) || (ko && line.includes(ko))) ?? '')
    .replace(/^[-*\s]+/, '').replaceAll('**', '');

// describeWork(품번): 품번 조회로 얻은 작품 정보 { titleJa, titleKo, date, cast: [{ ja, ko, sizes }] } 또는 null.
// 주면 작품정보·배우정보 마스터의 빈 칸을 채우고 없는 배우를 더한다.
// linkNames([{ ja, main, ko }]): 배우 정보에서 ja를 대표 main(한국어명 ko)에 묶는다.
// react(배우, 게시물): 배우 이름으로 모은 X 게시물 요약(web/agy.js의 reactionsWithAgy). 없으면 게시물만 저장한다.
// summarize(글): 블로그 본문 요약. 없거나 실패하면 요약 없이 저장한다.
// notes(글): 글 × 배우·품번 정리(summarizeNotes). 뮤즈 시트와 같은 메모·요약·평가 태그를 만든다.
// groupReplies(글): 바쿠사이 스레드 레스를 반응 묶음(JSON 줄)으로 나누는 AI 호출(web/bakusai.js의 groupPrompt, agy → Claude → Grok CLI). 없으면 바쿠사이도 summarize를 쓴다.
// translatePost({ title, text, codes }): 외국어 글(JKF)의 제목·본문 번역. 실패하면 그 글은 저장하지 않고 다음 수집 때 다시 읽는다.
// digestPost({ title, text, codes }): PLAYNO1 글의 판정과 한국어 제목·요약(web/playno1.js playno1Digest). 없거나 실패하면 저장하지 않고 다음 수집 때 다시 읽는다.
// digestWork({ code, work, materials }): 작품의 소개·반응 요약(web/work-summary.js workDigest의 check 결과). 없거나 실패하면 저장하지 않는다.
// checkImage({ url, image, query }): 코네 글 대표 이미지의 글자를 읽어 DB와 대조하고 빈 칸을 채운다(web/post-ocr.js의 checkPost, 맥만).
export function createFeed({ envFile, fetchPage, dataDir, backupDir = join(dataDir, 'image-backup'), describeWork, summarize, react, linkNames, notes, checkImage, groupReplies, translatePost, digestPost, digestWork, viewer = false }) {
    let cache;
    // 공개 사이트 글의 원문. 파서를 고친 뒤 사이트에 다시 접속하지 않고 다시 읽는다(코네는 남기지 않음).
    const raw = createRawStore(join(dataDir, 'feed-raw'));
    async function fetchPost(url, offline = false) {
        const kept = offline ? await raw.read(url) : null;
        if (kept) return kept;
        const html = await fetchText(url);
        await raw.save(url, html);
        return html;
    }

    function database() {
        const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf-8')) : {};
        const target = tursoTarget(env.TURSO_URL);
        if (!target || !env.TURSO_TOKEN) throw new Error('.env에 TURSO_URL과 TURSO_TOKEN을 넣으세요.');

        return statements => tursoRun(target, env.TURSO_TOKEN, statements);
    }

    async function actorNames(run) {
        if (!cache || cache.until <= Date.now()) {
            const results = await run([...feedSchema, [`SELECT ja, ko, main FROM 배우정보 UNION ALL
                SELECT 이름, 한국어명, 대표 FROM 배우_활동명 WHERE 상태 = '확인' AND 구분 <> '현재' AND 이름 NOT IN (SELECT ja FROM 배우정보)`]]);
            const rows = values(results.at(-1)).filter(([ja]) => ja);
            const mains = new Map(rows.map(([ja, , main]) => [ja, main.trim()]));
            // main은 대표를 끝까지 따라간 이름이다. 대표이거나 대표가 서로를 가리키면 ''(원래 이름을 쓴다).
            const names = rows.map(([ja, ko]) => {
                const main = topName(ja, mains);
                return { ja, ko: actorKoreanName(ko), main: main === ja ? '' : main };
            });
            cache = { names, until: Date.now() + 300000 };
        }
        return cache.names;
    }

    // rows: 「뮤즈-사이트」 시트 내용. 시트에 없는 주소는 지우지 않는다(이미 모은 글이 가리킬 수 있음).
    async function saveSites(rows) {
        const { sites, addresses } = sitesFromSheet(rows);
        const upsert = (table, key, record) => {
            const columns = Object.keys(record);
            const quoted = columns.map(c => `"${c}"`);
            return [`INSERT INTO ${table} (${quoted.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
                ON CONFLICT("${key}") DO UPDATE SET ${quoted.filter(c => c !== `"${key}"`).map(c => `${c} = excluded.${c}`).join(', ')}`,
            columns.map(c => String(record[c]))];
        };
        await database()([...feedSchema,
            ...sites.map(site => upsert('사이트', '도메인', site)),
            ...addresses.map(address => upsert('사이트_주소', '주소', address))]);
        return { sites: sites.length, addresses: addresses.length, collectors: addresses.filter(a => a.수집기).length };
    }

    // 이미지를 받아 base(확장자 없는 data 아래 경로)에 저장한다. 이미 받은 원본이거나 내용이 같으면 그 파일을 쓴다.
    // 반환: { path, bytes }(bytes는 새로 저장했을 때만) 또는 null(받지 못함)
    // 같은 원본을 동시에 받는 경우(병렬 수집) 먼저 시작한 다운로드를 기다린다.
    const pendingImages = new Map();
    let storing = Promise.resolve();
    // accept(bytes): false면 저장하지 않는다(예: 작은 사진, web/media.js isSmall).
    function storeImage(run, src, referer, base, accept) {
        if (!URL.canParse(src)) return Promise.resolve(null);
        const key = new URL(src).origin + new URL(src).pathname;
        // 기다린 쪽은 새로 저장한 것이 아니므로 bytes를 주지 않는다(백업을 두 번 하지 않게).
        if (pendingImages.has(key)) return pendingImages.get(key).then(stored => stored && { path: stored.path, bytes: null });
        const job = fetchImage(run, src, referer, base, key, accept).finally(() => pendingImages.delete(key));
        pendingImages.set(key, job);
        return job;
    }

    async function fetchImage(run, src, referer, base, key, accept) {
        const [known] = await run([['SELECT 경로 FROM 이미지 WHERE "원본 주소" = ?', [key]]]);
        if (known.rows.length) return { path: known.rows[0][0].value, bytes: null };
        // 끊기거나 서버가 바쁘면 다시 받는다(모두 3번).
        let image = null;
        for (let left = 2; left >= 0; left--) {
            try {
                image = await download(src, referer);
                break;
            } catch {
                if (left) await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }
        if (!image || (accept && !accept(image.bytes))) return null;
        // 동시에 받은 같은 이미지를 두 번 저장하지 않게 확인과 저장은 한 장씩 한다.
        const job = storing.then(() => keepImage(run, src, base, key, image));
        storing = job.catch(() => {});
        return job;
    }

    async function keepImage(run, src, base, key, image) {
        const hash = createHash('sha256').update(image.bytes).digest('hex');
        const [same] = await run([['SELECT 경로 FROM 이미지 WHERE 해시 = ? LIMIT 1', [hash]]]);
        let path = same.rows.length ? same.rows[0][0].value : `${base}.${image.ext}`;
        if (!same.rows.length) {
            // 긴 주소를 잘라 만든 이름은 다른 글과 같을 수 있다.
            if (existsSync(join(dataDir, path))) path = `${base}_${hash.slice(0, 8)}.${image.ext}`;
            await save(join(dataDir, path), image.bytes);
        }
        const last = new URL(src).pathname.split('/').pop() || '';
        const original = URL.canParse(`x:${last}`) ? (() => { try { return decodeURIComponent(last); } catch { return last; } })() : last;
        await run([[`INSERT OR REPLACE INTO 이미지 ("원본 주소", "원본 파일명", 해시, 크기, 형식, 경로, "받은 날") VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [key, original, hash, image.bytes.length, image.ext, path, koreaToday()]]]);
        return { path, bytes: same.rows.length ? null : image.bytes };
    }

    const actorFolder = ja => posix.join('feed', 'actors', ja.replace(/[\\/:*?"<>|]/g, '_'));

    // 배우_이미지에 넣을 문장을 만든다. 이미 있으면 받지 않는다. src가 data 아래 경로(feed/…)면 그 파일을 가리킨다.
    async function actorImage(run, saved, { ja, kind, source = '', order = 0, src, referer, date = '' }) {
        const key = [ja, kind, source, order].join('\n');
        if (!src || saved.has(key)) return null;
        const name = kind === '프로필' ? 'profile' : (source.replace(/^https?:\/\//, '') + (order ? `_${order}` : '')).replace(/[^\w.-]+/g, '_').slice(-80);
        const stored = src.startsWith('feed/') ? { path: src } : await storeImage(run, src, referer, posix.join(actorFolder(ja), name));
        if (!stored) return null;
        saved.add(key);
        return ['INSERT OR REPLACE INTO 배우_이미지 (ja, 종류, "출처 주소", 순서, 경로, 날짜) VALUES (?, ?, ?, ?, ?, ?)',
            [ja, kind, source, order, stored.path, date]];
    }

    // 받은 배우 이미지 목록. 글마다 표 전체를 읽으면 읽은 행이 많아지므로 10분 동안 같은 목록을 쓴다.
    // actorImage가 새로 받은 것을 이 목록에 더한다. 다른 PC가 받은 것은 10분 뒤에 보인다(다시 받아도 같은 파일).
    let saved = null;
    async function savedImages(run) {
        if (!saved || saved.until <= Date.now()) {
            const [result] = await run([['SELECT ja, 종류, "출처 주소", 순서 FROM 배우_이미지']]);
            saved = { keys: new Set(values(result).map(row => row.join('\n'))), until: Date.now() + 600000 };
        }
        return saved.keys;
    }

    // 글 대표 이미지
    const coverImage = (run, src, url) => (src
        ? storeImage(run, src, new URL(url).origin + '/', posix.join(postFolder(url).folder, '1')) : null);

    // 사진·움짤을 저장할 글 폴더. 예전 이름의 폴더에 저장한 글을 다시 읽으면 사진이 두 폴더로 나뉘지 않게 그 폴더를 계속 쓴다.
    // 대표 이미지에 _해시가 붙어 있으면 다른 글의 폴더이므로 새 이름을 쓴다.
    async function mediaFolder(run, url) {
        const { folder, old } = postFolder(url);
        if (folder === old || existsSync(join(dataDir, folder)) || !existsSync(join(dataDir, old))) return folder;
        const [saved] = await run([['SELECT "대표 이미지" FROM 게시글 WHERE 주소 = ?', [url]]]);
        const image = values(saved)[0]?.[0] || '';
        return posix.dirname(image) === old && !posix.basename(image).includes('_') ? old : folder;
    }

    // 글에 적힌 배우: 프로필과 마스터의 빈 칸을 채운다. 프로필은 대표 이름(ja)으로, 마스터는 글에 적힌 이름(actor.ja)으로 적는다.
    const actorRows = (ja, actor, url) => [
        [fillEmpty('배우정보_프로필', 'ja', ['ko', '로마자', '데뷔일', '레이블', '소속사', '생년월일', '출신지', '키', '쓰리사이즈', '"출처 주소"']), [
            ja, actor.ko, actor.roman, actor.debut, actor.label || '', actor.agency || '', actor.birth, actor.home || '', actor.height, actor.sizes, url]],
        ['UPDATE 배우정보_프로필 SET 갱신일 = ? WHERE ja = ?', [koreaToday(), ja]],
        [fillEmpty('배우정보', 'ja', ['ko', 'sizes', '생년월일']), [actor.ja, actor.ko, actor.sizes, actor.birth]],
        // 이 글에 적힌 값(글마다 남긴다)
        ...(actor.sizes || actor.birth ? [[`INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, 쓰리사이즈, 생년월일) VALUES (?, '배우', ?, ?, ?)
            ON CONFLICT DO UPDATE SET 쓰리사이즈 = excluded.쓰리사이즈, 생년월일 = excluded.생년월일`, [url, ja, actor.sizes || '', actor.birth || '']]] : []),
    ];

    // memory-lane 분류 목록의 모든 글. 「AV판매순위」는 순위·프로필·순위 사진·1~10위 갤러리, 그 밖은 소개 글
    // offline: 사이트 목록을 읽지 않고, 이 목록에서 찾은 글을 보관한 원문으로 다시 읽는다(원문이 없으면 사이트에서).
    async function collectMemoryLane({ url, again = false, offline = false }) {
        const source = URL.canParse(url) ? new URL(url) : null;
        const path = source?.pathname.replace(/\/?$/, '/');
        if (source?.origin !== MEMORY_LANE || source.username || source.password || !/^\/category\/([^/]+\/)+$/.test(path)) {
            throw new Error('memory-lane 분류 목록 주소를 확인하세요.');
        }
        const run = database();
        await run(feedSchema);
        const done = await readUrls(run, 'memory-lane.co.kr');
        const posts = offline ? await storedPosts(run, url) : await memoryLaneList(path, done, again);
        if (!offline) await run(seenRows(posts.map(post => post.url)));
        for (const post of posts) post.source = url;
        const result = { found: posts.length, read: 0, skipped: 0, failed: [], empty: [], ranks: 0, gallery: 0, actors: 0 };
        const galleries = new Set();
        const todo = posts.filter(post => offline || again === true || !done.has(post.url));
        result.skipped = posts.length - todo.length;
        await mapLimit(todo, PUBLIC_LIMIT, async post => {
            try {
                const { empty, ...counts } = compact(post.category) === 'AV판매순위'
                    ? await saveRankingPost(run, post, galleries, offline) : await saveMemoryLanePost(run, post, offline);
                result.read++;
                if (empty) result.empty.push(post.url);
                for (const [key, count] of Object.entries(counts)) result[key] += count;
            } catch (err) {
                result.failed.push({ url: post.url, error: err.message });
            }
        });
        return result;
    }

    async function memoryLaneList(path, done, again) {
        const first = parseMemoryLaneList(await fetchText(MEMORY_LANE + path), MEMORY_LANE + path);
        return listPages(first.posts, first.lastPage,
            async page => parseMemoryLaneList(await fetchText(`${MEMORY_LANE}${path}page/${page}/`), MEMORY_LANE + path).posts,
            post => !done.has(post.url), again);
    }

    // 이 목록에서 찾아 저장한 글. 목록에만 있는 값(썸네일, 제목의 품번)은 없다.
    async function storedPosts(run, source) {
        const [rows] = await run([['SELECT 주소, 제목, 분류 FROM 게시글 WHERE "출처 주소" = ?', [source]]]);
        return values(rows).map(([url, title, category]) => ({ url, title, category, thumbnail: '', codes: [], ltx: false }));
    }

    async function saveRankingPost(run, { url, title: listTitle, thumbnail, source }, galleries, offline = false) {
        const ranking = parseMemoryLaneRanking(await fetchPost(url, offline));
        const names = await actorNames(run);
        const known = new Map(names.map(name => [name.ja, name.main || name.ja]));
        // 한국어명만 적힌 순위(분기 51~100위 등)는 그 이름의 배우가 한 명일 때만 쓴다.
        const onlyKorean = ko => {
            const found = new Set(names.filter(name => name.ko && compact(name.ko) === compact(ko)).map(name => name.main || name.ja));
            return found.size === 1 ? [...found][0] : '';
        };
        const byWork = ranking.entries.filter(entry => entry.code).length > ranking.entries.length / 2;
        const saved = await savedImages(run);
        const image = await coverImage(run, thumbnail, url);
        const statements = articleRows({
            url, domain: MEMORY_LANE_DOMAIN, source, category: 'AV판매순위', title: ranking.title || listTitle, author: '메모리레인', date: ranking.date, image,
        });
        let gallery = 0;
        let ranks = 0;
        for (const entry of ranking.entries) {
            const ja = entry.ja ? known.get(entry.ja) || entry.ja : onlyKorean(entry.ko);
            if (byWork && entry.code) statements.push(tagRow(url, '품번', entry.code));
            const value = byWork ? entry.code : ja;
            if (value) {
                ranks++;
                statements.push(rankRow(url, ranking.source, ranking.period, byWork ? '품번' : '배우', value, entry.rank, entry.comment));
            }
            if (!ja) continue;
            statements.push(tagRow(url, '배우', ja));
            if (!entry.ja) continue;
            statements.push(...actorRows(ja, entry, url));
            const shot = await actorImage(run, saved, { ja, kind: '순위', source: url, src: entry.image, referer: MEMORY_LANE + '/', date: ranking.date });
            if (shot) statements.push(shot);
            // 갤러리 버튼이 있는 배우(1~10위)만, 배우마다 한 번 받는다.
            if (entry.comment && !galleries.has(ja) && ![...saved].some(key => key.startsWith(`${ja}\n갤러리\n`))) {
                galleries.add(ja);
                const rows = await galleryImages(run, ja, entry, saved);
                statements.push(...rows);
                gallery += rows.length;
            }
        }
        await run(statements);
        // 이 글에서 새로 알게 된 배우를 다음 글이 쓴다.
        cache = null;
        return { ranks, gallery, empty: !ranking.entries.length };
    }

    // 신인소개·배우추천·품번추천 글
    async function saveMemoryLanePost(run, { url, title, category, thumbnail, codes, ltx, source }, offline = false) {
        const post = parseMemoryLanePost(await fetchPost(url, offline));
        const known = new Map((await actorNames(run)).map(name => [name.ja, name.main || name.ja]));
        const saved = await savedImages(run);
        // 한국어 글이라 요약하지 않고 머리말을 쓴다. 배우·품번마다의 소개는 태그의 내용에 있다.
        const summary = post.text.split('\n')[0];
        const image = await coverImage(run, thumbnail, url);
        const statements = [
            ...articleRows({ url, domain: MEMORY_LANE_DOMAIN, source, category, title: post.title || title, author: '메모리레인', date: post.date, summary, image, ltx }),
            // 다시 읽을 때 예전 파서가 잘못 뽑은 값이 남지 않게 이 글의 값을 지우고 새로 넣는다.
            ...['작품_글정보', '배우_글정보', '배우_예명후보'].map(table => [`DELETE FROM ${table} WHERE "출처 주소" = ?`, [url]]),
        ];
        const about = new Map(post.works.map(work => [work.code, [work.title, work.comment].filter(Boolean).join('\n')]));
        for (const code of post.codes) statements.push(tagRow(url, '품번', code, about.get(code)));
        if (ltx) for (const code of codes) statements.push(['INSERT OR IGNORE INTO 품번_속성 VALUES (?, \'LTX\', ?, ?)', [code, url, koreaToday()]]);
        for (const { code, actors, image: cover } of post.works) {
            statements.push(workRow(code, post.actors.filter(actor => actors.includes(actor.ja))));
            const stored = cover && await storeImage(run, cover, MEMORY_LANE + '/', posix.join('feed', 'works', code, '_cover'));
            if (stored) statements.push(coverRow(code, stored.path, url));
        }
        for (const actor of post.actors) {
            const ja = known.get(actor.ja) || actor.ja;
            statements.push(tagRow(url, '배우', ja, actor.comment), ...actorRows(ja, actor, url));
            if (actor.debutWork) statements.push(workRow(actor.debutWork, [actor], actor.debut));
            statements.push(...actorNoteRows(ja, actor, url));
            // 배우 한 명을 다룬 글은 소제목 아래 사진까지(actor.images), 그 밖에는 이름 제목 아래 사진 한 장
            for (const [i, src] of (actor.images ?? [actor.image]).entries()) {
                const shot = await actorImage(run, saved, { ja, kind: '글', source: url, order: actor.images ? i + 1 : 0, src, referer: MEMORY_LANE + '/', date: post.date });
                if (shot) statements.push(shot);
            }
        }
        statements.push(...releaseRows(post.releases ?? [], url));
        await run(statements);
        cache = null;
        return { actors: post.actors.length, empty: !post.actors.length && !post.codes.length };
    }

    // 배우 페이지의 갤러리 사진(최대 12장). 사이트가 다른 배우 페이지를 거는 때가 있어 일본어명이 같을 때만 쓴다.
    async function galleryImages(run, ja, entry, saved) {
        const candidates = [entry.gallery, `${MEMORY_LANE}/${encodeURIComponent(entry.ko.replace(/\s+/g, '-'))}/`]
            .filter(link => URL.canParse(link) && new URL(link).origin === MEMORY_LANE);
        for (const link of candidates) {
            const page = parseMemoryLaneGallery(await fetchText(link).catch(() => ''));
            if (page.ja !== entry.ja || !page.images.length) continue;
            const rows = [];
            for (const [i, src] of page.images.slice(0, 12).entries()) {
                const row = await actorImage(run, saved, { ja, kind: '갤러리', source: link, order: i + 1, src, referer: MEMORY_LANE + '/' });
                if (row) rows.push(row);
            }
            return rows;
        }
        return [];
    }

    // kskjapan 블로그: 분류 목록 주소면 모든 페이지의 글을, 글 주소면 그 글 하나를 읽는다.
    async function collectKsk({ url, again = false }) {
        const source = URL.canParse(url) ? new URL(url) : null;
        const path = source?.pathname.replace(/\/?$/, '/');
        const list = path?.match(/^\/ko\/category\/[\w-]+\/$/);
        if (source?.origin !== KSK || source.username || source.password || (!list && !/^\/ko\/[\w-]+\/[\w-]+\/$/.test(path))) {
            throw new Error('kskjapan 블로그의 분류 목록이나 글 주소를 확인하세요.');
        }
        const run = database();
        await run(feedSchema);
        const done = await readUrls(run, new URL(KSK).hostname);
        let urls = [KSK + path];
        if (list) {
            const first = parseKskList(await fetchText(KSK + path), KSK + path);
            urls = [...new Set(await listPages(first.urls, first.lastPage,
                async page => parseKskList(await fetchText(`${KSK}${path}page/${page}/`), KSK + path).urls,
                address => !done.has(address), again))];
        }
        await run(seenRows(urls));
        const result = { found: urls.length, read: 0, skipped: 0, failed: [], empty: [], actors: 0, sns: 0 };
        const todo = urls.filter(address => again === true || !done.has(address));
        result.skipped = urls.length - todo.length;
        await mapLimit(todo, PUBLIC_LIMIT, async address => {
            try {
                const counts = await saveKskPost(run, address, url);
                result.read++;
                if (counts.empty) result.empty.push(address);
                result.actors += counts.actors;
                result.sns += counts.sns;
            } catch (err) {
                result.failed.push({ url: address, error: err.message });
            }
        });
        if (result.actors) cache = null;
        return result;
    }

    async function saveKskPost(run, url, source) {
        const post = parseKskPost(await fetchPost(url));
        if (!post.title) throw new Error('글 제목을 찾지 못했습니다.');
        const domain = new URL(KSK).hostname;
        const today = koreaToday();
        const known = new Map((await actorNames(run)).map(name => [name.ja, name.main || name.ja]));
        const summary = summarize ? await summarize(post.text).catch(() => '') : '';
        const image = post.image && URL.canParse(post.image) && new URL(post.image).origin === KSK ? await coverImage(run, post.image, url) : null;
        const statements = articleRows({
            url, domain, source, category: post.category, title: post.title, author: 'The JAV Actress Wire', date: post.date, summary, image,
        });
        for (const code of post.codes) statements.push(tagRow(url, '품번', code));
        let sns = 0;
        const saved = await savedImages(run);
        for (const actor of post.actors) {
            const ja = known.get(actor.ja) || actor.ja;
            // 이 글의 대표 이미지: 배우 부분의 X 게시물 사진, 없으면 단독 글의 대표 이미지. 프로필 사진은 X 작성자 사진.
            let photo = '';
            for (const tweet of actor.tweets.slice(0, 3)) {
                const found = await tweetImages(tweet);
                if (!photo) photo = found.photo;
                const profile = await actorImage(run, saved, { ja, kind: '프로필', src: found.profile, referer: 'https://x.com/', date: today });
                if (profile) statements.push(profile);
                if (photo) break;
            }
            const single = post.actors.length === 1 && image ? image.path : '';
            const shot = await actorImage(run, saved, {
                ja, kind: photo ? 'SNS' : '글', source: url, src: photo || single, referer: 'https://x.com/', date: post.date,
            });
            if (shot) statements.push(shot);
            statements.push(tagRow(url, '배우', ja, summaryLine(summary, actor)), ...actorRows(ja, actor, url));
            for (const link of actor.sns) {
                sns++;
                statements.push([`INSERT OR IGNORE INTO 배우정보_SNS (ja, 종류, 계정, 주소, 구분, "출처 주소", "처음 본 날")
                    VALUES (?, ?, ?, ?, ?, ?, ?)`, [ja, link.kind, link.account, link.url, link.role, url, today]]);
            }
        }
        await run(statements);
        return { actors: post.actors.length, sns, empty: !post.actors.length && !post.codes.length };
    }

    // AV연구회 인기 작품: 구간(24시간·주간·월간·누적)마다 그날의 순위와 표지. 목록의 배우는 일부만 적혀 있어 저장하지 않는다.
    async function collectKenkyukai({ url }) {
        const { posts } = parseAvKenkyukaiList(await fetchText(KENKYUKAI), KENKYUKAI);
        const run = database();
        await run(feedSchema);
        const today = koreaToday();
        const result = { found: posts.length, ranks: 0, covers: 0, failed: [] };
        const covers = new Map();
        const statements = [];
        for (const { section, rank, codes: [code], title, thumbnail } of posts) {
            const span = [[/24時間/, '24시간'], [/今週/, '주간'], [/今月/, '월간'], [/累計/, '누적']].find(([pattern]) => pattern.test(section))?.[1];
            if (!code || !span) continue;
            statements.push(rankRow(url, `AV연구회 ${span}`, today, '품번', code, rank));
            result.ranks++;
            // 긴 제목은 '...'로 잘려 있다.
            statements.push([fillEmpty('작품정보', '품번', ['"일본어 제목"']), [code, title.endsWith('...') ? '' : title]]);
            covers.set(code, thumbnail);
        }
        await mapLimit([...covers], PUBLIC_LIMIT, async ([code, src]) => {
            const stored = await storeImage(run, src, KENKYUKAI, posix.join('feed', 'works', code, '_cover'));
            if (!stored) return;
            result.covers++;
            statements.push(coverRow(code, stored.path, url));
        });
        await run(statements);
        return result;
    }

    // ええぬき: 최근 글부터 pages쪽. 본문에 다른 배우의 작품도 섞여 있어 품번을 배우와 잇지 않는다.
    async function collectEenuki({ url, pages = 1, again = false }) {
        if (!Number.isSafeInteger(pages) || pages < 1) throw new Error('쪽수는 양의 정수여야 합니다.');
        const run = database();
        await run(feedSchema);
        const domain = new URL(EENUKI).hostname;
        const done = await readUrls(run, domain);
        const listOf = async page => parseEenukiList(await fetchText(`${EENUKI}/${page > 1 ? `?p=${page}` : ''}`)).urls;
        const urls = new Set(await listPages(await listOf(1), pages, listOf, address => !done.has(address), again));
        await run(seenRows([...urls]));
        const todo = [...urls].filter(address => again === true || !done.has(address));
        const result = { found: urls.size, read: 0, skipped: urls.size - todo.length, failed: [] };
        await mapLimit(todo, PUBLIC_LIMIT, async address => {
            try {
                const names = await actorNames(run);
                const post = parseEenukiPost(await fetchPost(address), new Set(names.map(({ ja }) => ja)));
                if (!post.title) throw new Error('글 제목을 찾지 못했습니다.');
                const ja = names.find(name => name.ja === post.actor)?.main || post.actor;
                const photos = ja ? await ownPhotos(run, ja, post.tweets, address, post.date) : [];
                await run([
                    ...photos,
                    ...articleRows({ url: address, domain, source: url, category: SNS_POSTS, title: post.title, author: 'ええぬき', date: post.date, image: await coverImage(run, post.image, address) }),
                    ...post.codes.map(code => tagRow(address, '품번', code)),
                    ...(ja ? [tagRow(address, '배우', ja)] : []),
                    ...post.tweets.map(({ name, account, date, text }) => [
                        'INSERT OR IGNORE INTO 배우_SNS글 (ja, 계정, 원문, 작성자, 날짜, "출처 주소") VALUES (?, ?, ?, ?, ?, ?)', [ja, account, text, name, date, address]]),
                ]);
                result.read++;
            } catch (err) {
                result.failed.push({ url: address, error: err.message });
            }
        });
        if (react) result.reactions = await updateReactions({});
        return result;
    }

    // 블로그·게시판 4곳(AV러브코, よるまとめch, 마요나카빈, 인벤). 목록 주소면 목록의 글(pages쪽까지), 글 주소면 그 글 하나.
    // 잡담이 많은 곳(onlyTagged)은 배우나 품번이 나온 글만 남긴다.
    // postUrl: 글 주소를 저장하는 모양으로 맞춘다. 글은 경로만으로 구분되므로 쿼리와 해시를 떼고 끝 빗금(end)을 맞춘다.
    // 쿼리로 글을 구분하는 주소(/?p=123)는 목록으로 보아(isList) 바꾸지 않는다.
    const blogPost = (host, end = '') => url => `https://${host}${new URL(url).pathname.replace(/\/*$/, end)}`;
    const BLOGS = {
        'avloveko.com': { postUrl: blogPost('avloveko.com', '/'), list: parseAvlovekoList, post: parseAvlovekoPost, page: (base, n) => `${base.replace(/\/?$/, '/')}page/${n}/`, author: 'AV러브코', isList: path => path === '/' || path.startsWith('/category/') },
        'nanjotona.blog.jp': { postUrl: blogPost('nanjotona.blog.jp'), list: parseNanjotonaList, post: parseNanjotonaPost, page: (base, n) => `${base}?p=${n}`, author: 'よるまとめch', onlyTagged: true, isList: path => !path.startsWith('/archives/') },
        'mayonakabin.com': { postUrl: blogPost('mayonakabin.com', '/'), list: parseMayonakabinList, post: parseMayonakabinPost, page: (base, n) => `${base.replace(/\/?$/, '/')}page/${n}/`, author: '마요나카빈', isList: path => path === '/' || path.startsWith('/category/') },
        'www.inven.co.kr': { postUrl: blogPost('www.inven.co.kr'), list: parseInvenList, post: parseInvenPost, page: (base, n) => `${base}?p=${n}`, author: '인벤', onlyTagged: true, isList: path => /^\/board\/webzine\/2097\/?$/.test(path) },
        ...FORUMS,
    };
    // 바쿠사이 스레드의 모든 쪽 레스를 반응 묶음으로 요약한다. 지난번에 읽은 마지막 레스 뒤부터만 읽고, 새 레스만 묶어 지난 묶음과 합친다.
    // 묶음마다 누구 이야기인지(who) 함께 받아 배우별 평가로 나눈다. who가 없는 예전 묶음은 모아 둔 레스로 처음부터 다시 묶는다.
    // 상태 파일 data/bakusai-react/<tid>.json: { url, title, replies(정리한 레스), groups(최종 묶음), first, last, updated }
    // 결과: { pages, newReplies, calls, summary(전체 요약), groups, actors(배우별 평가) }
    // fresh: 모아 둔 레스 전체를 처음부터 다시 묶는다(쪽은 새 레스만 읽음). dry: 상태 파일을 쓰지 않는다.
    async function threadReactions(url, first, readPage, { fresh = false, dry = false } = {}) {
        const file = join(dataDir, 'bakusai-react', `${url.match(/tid=(\d+)/)[1]}.json`);
        const kept = JSON.parse(await readFile(file, 'utf8').catch(() => 'null'));
        const after = kept?.last ?? 0;
        const read = await readBakusaiReplies(url, first, readPage, { after });
        const newOnes = read.replies.filter(reply => reply.no > after);
        const title = read.title || kept?.title || '';
        const report = { pages: read.pages, newReplies: newOnes.length, calls: 0 };
        fresh ||= Boolean(kept?.groups.some(group => group.who === undefined));
        const cleaned = cleanBakusaiReplies(newOnes);
        const had = new Set((kept?.replies ?? []).map(reply => reply.no));
        const replies = [...(kept?.replies ?? []), ...cleaned.filter(reply => !had.has(reply.no))];
        const names = await actorNames(database());
        const people = bakusaiPeople(title, replies.map(reply => reply.text).join('\n'), names, searchNames(names));
        // 요약한 뒤에 같은 사람으로 묶은 이름도 대표 이름으로 본다.
        const mainOf = ja => names.find(name => name.ja === ja)?.main || ja;
        const reviewsOf = ({ groups, first, last }) => bakusaiReviews({ groups: groups.map(group => ({ ...group, who: mainOf(group.who) })), first, last, people });
        if (kept && !newOnes.length && !fresh) return { ...report, ...reviewsOf(kept), groups: kept.groups };
        const { groups, calls } = await groupBakusaiReplies({ title, people, ask: groupReplies, ...(fresh || !kept ? { replies } : { replies: cleaned, previous: kept.groups }) });
        // 묶을 평가가 없으면 지난 묶음을 지우지 않는다.
        if (!groups.length && kept?.groups?.length) return { ...report, calls, summary: kept.summary, groups, actors: [] };
        const state = {
            url, title, first: Math.min(kept?.first ?? Infinity, ...newOnes.map(reply => reply.no)), last: Math.max(after, ...newOnes.map(reply => reply.no)),
            replies, groups, updated: new Date().toISOString(),
        };
        const reviews = reviewsOf(state);
        state.summary = reviews.summary;
        if (!dry) await save(file, JSON.stringify(state));
        return { ...report, calls, cleaned: replies.length, first: state.first, last: state.last, ...reviews, groups };
    }

    // 바쿠사이 스레드 하나의 반응을 다시 요약한다(scripts/bakusai-react.mjs). dry면 DB와 상태 파일을 바꾸지 않고 결과만 돌려준다.
    async function bakusaiReact({ url, dry = false, fresh = false }) {
        const address = bakusaiThreadUrl(url);
        if (!address) throw new Error('바쿠사이 스레드 주소를 확인하세요.');
        // 수집을 보류한 게시판(bid=245)은 이미 저장한 글만 다시 분석한다.
        if (!collectorOf(address)) {
            const [rows] = (await database()([...feedSchema, ["SELECT 1 FROM 게시글 WHERE 주소 = ? AND 상태 = '읽음'", [address]]])).slice(-1);
            if (!rows.rows.length) throw new Error('읽지 않기로 한 바쿠사이 게시판입니다.');
        }
        if (!groupReplies) throw new Error('반응을 요약할 AI가 없습니다.');
        if (!dry) return collectBlog({ url: address, again: true, fresh, redo: true });
        const readPage = async (page) => { const html = await fetchPage(page, 'body'); await new Promise(r => setTimeout(r, 3000)); return html; };
        const first = await readPage(address);
        const { title } = FORUMS['bakusai.com'].post(first);
        const reason = FORUMS['bakusai.com'].screen(address, title, searchNames(await actorNames(database())));
        if (reason) throw new Error(`읽지 않는 스레드입니다: ${title} (${reason})`);
        return threadReactions(address, first, readPage, { dry: true, fresh });
    }

    // 글에서 찾을 일본어 이름: 'ゆう', 'Himari'처럼 짧거나 흔한 낱말과 겹치는 이름은 뺀다(한자가 있으면 2자, 없으면 4자 이상).
    const searchNames = names => new Set(names.map(name => name.ja).filter(ja => (/\p{sc=Han}/u.test(ja) ? ja.length >= 2 : ja.length >= 4)));

    // redo: 바쿠사이 스레드 하나의 다시 분석. 태그는 제목의 배우와 평가가 있는 배우만 붙이고, AI가 실패하면 아무것도 저장하지 않는다.
    // since('YYYY-MM-DD'): 목록에 날짜가 있는 사이트(PLAYNO1)에서 이 날짜보다 오래된 글이 나오면 그만 읽는다. 쪽수를 안 주면 그 날짜까지 모두.
    async function collectBlog({ url, since = '', pages = since ? Infinity : 1, again = false, fresh = false, redo = false }) {
        const domain = new URL(url).hostname;
        const site = BLOGS[domain] ?? BLOGS[`www.${domain}`] ?? BLOGS[domain.replace(/^www\./, '')];
        if (!site) throw new Error('수집할 수 있는 주소가 아닙니다.');
        if (since && (!site.needsSince || !/^\d{4}-\d\d-\d\d$/.test(since))) throw new Error('since를 쓸 수 없는 사이트이거나 날짜 모양(YYYY-MM-DD)이 다릅니다.');
        const run = database();
        await run(feedSchema);
        // 글 주소에도 다른 글 카드가 있어 목록인지는 주소로 정한다.
        const single = !site.isList(new URL(url).pathname);
        if (single) url = await savedUrl(run, site, url);
        else if (site.needsSince && !since) throw new Error('이 사이트의 목록은 since(YYYY-MM-DD)를 함께 줘야 읽습니다.');
        // 로그인·사람 확인이 필요한 게시판은 사용자 Chrome으로 하나씩 읽는다(분당 20개 이하).
        const readPage = site.browser ? async (address) => {
            const html = await fetchPage(address, site.ready?.[site.isList(new URL(address).pathname) ? 'list' : 'post'] ?? 'body');
            await new Promise(r => setTimeout(r, site.wait ?? 3000));
            return html;
        } : site.read ? async (address) => {
            const page = await site.read(address, site.wait);
            // 옛 주소가 새 주소로 넘어갔으면 새 주소로 저장한다.
            if (single) url = page.url;
            await new Promise(r => setTimeout(r, site.wait));
            return page.html;
        } : fetchText;
        const first = await readPage(url);
        const list = single ? null : site.list(first, url);
        let urls = list?.urls ?? [];
        const done = await readUrls(run, site.domain ?? new URL(urls[0] ?? url).hostname);
        if (single) urls = [url];
        else {
            // 쪽 번호가 있는 목록 주소(바쿠사이 p=3)는 그 쪽부터 pages쪽을 읽는다.
            const start = site.startPage?.(url) ?? 1;
            const dateOf = address => list.titles.find(([item]) => item === address)?.[2] ?? '';
            urls = [...new Set(await listPages(urls, Math.min(pages, list.lastPage - start + 1), async (n) => {
                const more = site.list(await readPage(site.page(url, start + n - 1)), url);
                list.titles?.push(...more.titles);
                return more.urls;
            }, address => !done.has(address), again, since ? found => dateOf(found.at(-1)) >= since : undefined))];
            if (since) urls = urls.filter(address => !dateOf(address) || dateOf(address) >= since);
        }
        // 목록 제목으로 거른 글은 열지 않고 DB에도 적지 않는다(배우가 나중에 추가되면 읽는다).
        const filtered = [];
        if (site.screen && !single) {
            const titles = new Map(list.titles);
            const known = searchNames(await actorNames(run));
            urls = urls.filter((address) => {
                const reason = site.screen(address, titles.get(address), known);
                if (reason) filtered.push({ url: address, title: titles.get(address), reason });
                return !reason;
            });
        }
        await run(seenRows(urls));
        const todo = urls.filter(address => again === true || !done.has(address));
        const result = { found: urls.length, read: 0, skipped: urls.length - todo.length, failed: [], empty: [], ...(site.screen ? { filtered } : {}) };
        // 저장하지 않기로 한 글. 다음 수집 때 다시 읽지 않게 '건너뜀'으로 적고, 제목과 예전에 저장한 내용은 남기지 않는다.
        const leaveOut = (address, date) => run([[`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", "글 날짜", 상태, "찾은 날", "읽은 날") VALUES (?, ?, '', '', ?, '건너뜀', ?, ?)
            ON CONFLICT (주소) DO UPDATE SET 상태 = '건너뜀', 제목 = '', "정규화 제목" = '', 요약 = '', "대표 이미지" = '', "이미지 수" = 0, "읽은 날" = excluded."읽은 날"`,
            [address, site.domain, date, koreaToday(), koreaToday()]], ['DELETE FROM 게시글_태그 WHERE "게시글 주소" = ?', [address]]]);
        let blocked = '';
        await mapLimit(todo, site.browser || site.read ? 1 : PUBLIC_LIMIT, async (address, i) => {
            try {
                if (blocked) throw new Error(blocked);
                if (site.read) console.log(`${site.author} ${i + 1}/${todo.length} ${address}`);
                const names = await actorNames(run);
                const byKo = new Map(names.filter(name => name.ko).map(name => [name.ko, name.ja]));
                const known = domain.includes('inven') || site.koNames ? byKo : searchNames(names);
                const html = single ? first : site.browser || site.read ? await readPage(address) : await fetchPost(address);
                const post = site.post(html, known, address);
                if (!post.title) throw new Error('글 제목을 찾지 못했습니다.');
                const reason = site.screen?.(address, post.title, known, post.text);
                if (reason) {
                    filtered.push({ url: address, title: post.title, reason });
                    if (site.digest) await leaveOut(address, post.date);
                    return;
                }
                if (since && post.date.slice(0, 10) < since) return;
                // 옛 주소와 새 주소로 각각 들어온 같은 글: 옛 화면은 제목이 잘리거나 고치기 전이고 시각도 1분쯤 달라, 작성 시각이 10분 안이면 같은 글로 본다.
                // 한 번 건너뛴 글을 다시 읽을 때(again)는 저장된 글과만 견준다.
                if (site.digest) {
                    const [same] = await run([[`SELECT 1 FROM 게시글 WHERE 도메인 = ? AND 주소 <> ? AND "읽은 날" IS NOT NULL AND (상태 = '읽음' OR ? = '처음')
                        AND ABS(julianday("글 날짜") - julianday(?)) * 1440 < 10 LIMIT 1`, [site.domain, address, done.has(address) ? '다시' : '처음', post.date]]]);
                    if (same.rows.length) {
                        await leaveOut(address, post.date);
                        result.skipped++;
                        return;
                    }
                }
                if (redo) Object.assign(post, { actors: actorsIn(post.title, known), codes: [] });
                const main = ja => names.find(name => name.ja === ja)?.main || ja;
                const actors = post.actors.map(actor => ({ ...actor, ja: actor.ja || byKo.get(actor.ko) || '' })).filter(actor => actor.ja);
                if (site.onlyTagged && !redo && !actors.length && !post.codes.length) {
                    // 배우·품번이 없는 글은 피드에 넣지 않지만, 다음 수집 때 다시 읽지 않게 '건너뜀'으로 적어 둔다(피드·정리·시트는 '읽음'만 씀).
                    await run([[`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "찾은 날", "읽은 날") VALUES (?, ?, ?, '', '건너뜀', ?, ?)
                        ON CONFLICT (주소) DO UPDATE SET 상태 = '건너뜀', "읽은 날" = excluded."읽은 날"`, [address, new URL(address).hostname, post.title, koreaToday(), koreaToday()]]]);
                    result.empty.push(address);
                    return;
                }
                const host = site.domain ?? new URL(address).hostname;
                // 바쿠사이 스레드는 모든 쪽의 레스를 반응 묶음으로 요약한다. 사람 확인 오류는 그대로 넘기고, AI가 실패하면 지난 요약을 둔다.
                let summary = '';
                let reactions;
                if (site.reactions && groupReplies) {
                    try {
                        result.reactions = reactions = await threadReactions(address, html, readPage, { fresh });
                        // 묶을 평가가 하나도 없는 스레드는 피드에 넣지 않는다.
                        if (site.needsSummary(address) && (!reactions.groups.length || !reactions.summary)) {
                            filtered.push({ url: address, title: post.title, reason: '묶을 평가가 없음' });
                            return;
                        }
                        summary = reactions.summary;
                    } catch (err) {
                        if (redo || /사람 확인/.test(err.message) || site.needsSummary(address)) throw err;
                        result.reactionError = err.message;
                    }
                } else if (site.digest) {
                    const digest = await digestPost?.(post);
                    if (!digest) throw new Error('글을 판정할 AI가 없습니다.');
                    if (digest.exclude) {
                        filtered.push({ url: address, title: post.title, reason: `AI 판정: ${digest.exclude}` });
                        await leaveOut(address, post.date);
                        return;
                    }
                    // 원문 제목과 본문은 남기지 않는다.
                    ({ title: post.title, summary } = digest);
                    if (digest.childhood) post.image = '';
                } else if (site.translate) {
                    const ko = translatePost && post.text ? await translatePost(post) : '';
                    summary = [ko, `[원문]\n${post.title}\n${post.text}`].filter(Boolean).join('\n\n');
                } else if (summarize && post.text) summary = await summarize(post.text).catch(() => '');
                // 요약이 목적인 글은 요약이 없으면 저장하지 않고 다음 수집 때 다시 읽는다.
                if (site.needsSummary?.(address) && !summary) throw new Error('팬 평가를 요약하지 못했습니다.');
                // 동영상 목록을 주는 파서(이토랜드)의 글은 본문 사진을 모두(작은 사진 빼고) 받고, 동영상은 앞 6초 움짤(mp4)로 만든다. 움짤은 수집용 PC만 만든다.
                let image;
                if (post.videos) {
                    const folder = await mediaFolder(run, address);
                    const media = await savePostMedia({
                        images: post.images, videos: post.videos, folder, dataDir, clips: !viewer, referer: new URL(address).origin + '/',
                        store: (src, base, accept) => storeImage(run, src, new URL(address).origin + '/', base, accept), log: console.log,
                    });
                    result.media = [...(result.media ?? []), { url: address, saved: media.paths.length, small: media.small, failed: media.failed, clips: media.clips, clipErrors: media.clipErrors }];
                    image = media.paths.length ? { path: media.paths[0], count: media.paths.length } : null;
                } else image = post.image && URL.canParse(post.image) ? await coverImage(run, post.image, address).catch(() => null) : null;
                const statements = articleRows({ url: address, domain: host, source: url, category: post.category || '', title: post.title, author: (site.postAuthor && post.author) || site.author, date: post.date, summary, image });
                // 건너뛴 글을 다시 읽어 저장할 때 빈 제목이 남지 않게 그 줄을 먼저 지운다.
                if (site.digest) statements.unshift([`DELETE FROM 게시글 WHERE 주소 = ? AND 상태 = '건너뜀'`, [address]]);
                if (site.digest) statements.push(['INSERT OR IGNORE INTO 사이트 (도메인, 이름, 언어) VALUES (?, ?, ?)', [host, site.author, site.language]]);
                for (const code of post.codes) statements.push(tagRow(address, '품번', code));
                const saved = await savedImages(run);
                for (const actor of actors) {
                    const ja = main(actor.ja);
                    statements.push(tagRow(address, '배우', ja));
                    // 프로필이 있는 글(AV러브코)은 빈 칸을 채우고 글에 적힌 값을 남긴다.
                    if (actor.birth || actor.sizes || actor.height) statements.push(...actorRows(ja, { ko: actor.ko || '', roman: '', debut: '', ...actor }, address));
                    // 배우 프로필 사진(사이트에 올린 사진. 작품 표지가 아니다)
                    const shot = await actorImage(run, saved, { ja, kind: '글', source: address, src: actor.image || '', referer: new URL(address).origin + '/', date: post.date });
                    if (shot) statements.push(shot);
                }
                // 배우별 평가는 태그의 내용에 둔다. 제목에 없는 배우는 자기 평가 레스가 2개 이상일 때만 태그를 새로 붙인다.
                if (reactions?.groups.length) {
                    statements.push([`UPDATE 게시글_태그 SET 내용 = '' WHERE "게시글 주소" = ? AND 종류 = '배우'`, [address]]);
                    const titled = new Set(actors.map(actor => main(actor.ja)));
                    for (const { ja, text, count } of reactions.actors) {
                        statements.push(titled.has(ja) || count >= 2 ? tagRow(address, '배우', ja, text)
                            : [`UPDATE 게시글_태그 SET 내용 = ? WHERE "게시글 주소" = ? AND 종류 = '배우' AND 값 = ?`, [text, address, ja]]);
                    }
                }
                for (const work of post.works ?? []) {
                    statements.push(workRow(work.code, work.actors.map(ja => ({ ja: main(ja), ko: names.find(name => name.ja === ja)?.ko || '' })).filter(a => a.ko), work.date || ''));
                    if (work.date || work.maker) statements.push(...releaseRows([{ code: work.code, date: work.date || '', maker: work.maker || '' }], address));
                }
                for (const rank of post.ranks ?? []) {
                    statements.push(rank.code ? rankRow(address, site.author, post.date, '품번', rank.code, rank.rank) : rankRow(address, site.author, post.date, '배우', main(rank.actor), rank.rank));
                }
                await run(statements);
                result.read++;
                if (!redo && !actors.length && !post.codes.length) result.empty.push(address);
            } catch (err) {
                // 사이트가 막으면 남은 글은 읽지 않는다.
                if (err.blocked) blocked = err.message;
                result.failed.push({ url: address, error: err.message });
            }
        });
        cache = null;
        return result;
    }

    // 배우 본인 X 계정 게시물의 사진(팬·광고 계정 사진은 받지 않는다). 고르는 규칙은 pickPhotos.
    async function ownPhotos(run, ja, tweets, address, date) {
        const [own] = await run([["SELECT lower(계정) FROM 배우정보_SNS WHERE ja = ? AND 종류 = 'X'", [ja]]]);
        const accounts = new Set(values(own).flat());
        const lists = [];
        for (const tweet of tweets.filter(({ account, pics }) => pics?.length && accounts.has(account.toLowerCase())).slice(0, 10)) {
            const id = await tweetIdOf(tweet.pics[0]);
            if (id) lists.push((await tweetImages(id)).photos);
        }
        const saved = await savedImages(run);
        const rows = [];
        for (const [i, src] of pickPhotos(lists).entries()) {
            const row = await actorImage(run, saved, { ja, kind: 'SNS', source: address, order: i + 1, src, referer: 'https://x.com/', date });
            if (row) rows.push(row);
        }
        return rows;
    }

    // 새 게시물이 생긴 배우의 소식과 팬 반응을 다시 요약한다. 다른 글이나 배우 정보에 있는 이름만, 많이 언급된 배우부터.
    // only: 이 배우 하나만 새 게시물이 없어도 다시 요약한다(요약 규칙을 바꾼 뒤 확인할 때).
    async function updateReactions({ limit = 10, only = '' }) {
        const run = database();
        const waiting = `FROM (SELECT ja, COUNT(*) AS n FROM 배우_SNS글 GROUP BY ja) p LEFT JOIN 배우_반응 r ON r.ja = p.ja
            WHERE p.n > COALESCE(r."글 수", 0) AND (p.ja IN (SELECT ja FROM 배우정보) OR p.ja IN (SELECT ja FROM 배우정보_프로필)
                OR p.ja IN (SELECT t.값 FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" WHERE t.종류 = '배우' AND g.분류 <> '${SNS_POSTS}'))`;
        // 나중에 묶은 이름의 게시물은 대표 이름으로 옮겨 함께 요약한다.
        // 대표가 다른 이름을 가리키면(서로 가리킴, A→B→C의 A) 옮기지 않는다. 옮긴 곳도 묶인 이름이라 아래에서 지워진다.
        const linked = "SELECT a.ja FROM 배우정보 a JOIN 배우정보 b ON b.ja = a.main WHERE a.main <> '' AND COALESCE(b.main, '') = ''";
        const results = await run([...feedSchema,
            [`UPDATE OR IGNORE 배우_SNS글 SET ja = (SELECT main FROM 배우정보 WHERE ja = 배우_SNS글.ja) WHERE ja IN (${linked})`],
            [`DELETE FROM 배우_SNS글 WHERE ja IN (${linked})`], [`DELETE FROM 배우_반응 WHERE ja IN (${linked})`],
            only ? ['SELECT ja, COUNT(*) FROM 배우_SNS글 WHERE ja = ? GROUP BY ja', [only]]
                : [`SELECT p.ja, p.n ${waiting} ORDER BY r.ja IS NOT NULL, p.n DESC, p.ja LIMIT ?`, [limit]]]);
        const failed = [];
        let done = 0;
        await mapLimit(values(results.at(-1)), 2, async ([ja, total]) => {
            try {
                const [rows, own] = (await run([
                    ['SELECT 계정, 원문, 날짜 FROM 배우_SNS글 WHERE ja = ? ORDER BY 날짜 DESC, rowid DESC LIMIT ?', [ja, REACTION_POSTS]],
                    ["SELECT lower(계정) FROM 배우정보_SNS WHERE ja = ? AND 종류 = 'X'", [ja]],
                ])).map(values);
                const accounts = new Set(own.flat());
                const posts = rows.map(([account, text]) => ({ account, text, own: accounts.has(account.toLowerCase()) }));
                const result = await react(ja, posts);
                if (!result) return;
                // 작품 소개 글은 소식 칸에 '작품 소개: …'로 남기고, 그 게시물의 번역으로도 쓴다.
                const works = result.works.slice(0, 3);
                const quotes = [...result.quotes.filter(({ at }) => posts[at]).slice(0, 5),
                    ...works.filter(({ at }) => posts[at] && !result.quotes.some(quote => quote.at === at))];
                await run([
                    ["UPDATE 배우_SNS글 SET 번역 = '' WHERE ja = ?", [ja]],
                    ...quotes.map(({ at, text }) => [
                        'UPDATE 배우_SNS글 SET 번역 = ? WHERE ja = ? AND 계정 = ? AND 원문 = ?', [text, ja, posts[at].account, posts[at].text]]),
                    ['INSERT OR REPLACE INTO 배우_반응 (ja, 소식, 반응, "글 수", 날짜, 갱신일) VALUES (?, ?, ?, ?, ?, ?)',
                        [ja, [...result.news.slice(0, 3), ...works.map(({ text }) => `작품 소개: ${text}`)].join('\n'), result.mood.slice(0, 5).join('\n'), Number(total), rows[0][2], koreaToday()]],
                ]);
                done++;
            } catch (err) {
                failed.push({ ja, error: err.message });
            }
        });
        const [[[left]]] = (await run([[`SELECT COUNT(*) ${waiting}`]])).map(values);
        return { done, failed, left: Number(left) };
    }

    // 같은 사람인지 사용자가 확인할 배우. 이미 정한 배우는 뺀다.
    async function nameTodo() {
        const results = await database()([...feedSchema,
            ['SELECT ja, ko, main FROM 배우정보'],
            ['SELECT 제목 FROM 게시글'],
            ["SELECT 값, 코멘트 FROM 순위_기록 WHERE 종류 = '배우' AND 코멘트 <> ''"],
            ["SELECT ja, 원문 FROM 배우_SNS글 WHERE 원문 LIKE '%改名%' OR 원문 LIKE '%旧名%' OR 원문 LIKE '%旧芸名%'"],
            ['SELECT 대표, 이름 FROM 배우_활동명'],
            ['SELECT ja, 이름, 한국어명, "출처 주소" FROM 배우_예명후보']]);
        const [people, titles, comments, tweets, done, aliases] = results.slice(-6).map(values);
        return nameCandidates({ people: people.map(([ja, ko, main]) => ({ ja, ko, main })), titles: titles.flat(), comments, tweets, aliases, seen: new Set(done.flat()) });
    }

    // 사용자가 정한 결과를 저장하고, 같은 배우면 대표 이름으로 묶는다.
    // main: 같은 배우면 지금 쓰는 이름(ja나 other), 다른 배우이거나 묶을 이름이 없으면 ''
    async function decideName(body) {
        const [ja, other, main] = [body.ja, body.other, body.main].map(name => String(name ?? '').trim());
        if (!ja || ja === other || (main && (!other || ![ja, other].includes(main)))) throw new Error('묶을 배우의 일본어명 두 개를 확인하세요.');
        const run = database();
        const results = await run([...feedSchema, ['SELECT ja, ko FROM 배우정보 WHERE ja IN (?, ?)', [ja, other]]]);
        const ko = Object.fromEntries(values(results.at(-1)));
        const insert = (top, name, kind, order, state, onConflict = 'REPLACE') => [`INSERT OR ${onConflict} INTO 배우_활동명 (대표, 이름, 한국어명, 구분, 순서, 상태, "찾은 날")
            VALUES (?, ?, ?, ?, ?, ?, ?)`, [top, name, ko[name] ?? '', kind, order, state, koreaToday()]];
        if (!main) {
            await run([insert(ja, ja, '현재', 0, '없음', 'IGNORE'), ...(other ? [insert(ja, other, '예전 활동명', 1, '아님')] : [])]);
            return { ok: true };
        }
        const name = main === ja ? other : ja;
        await linkNames([{ ja: name, main, ko: ko[main] ?? '' }]);
        const same = ko[name] && ko[main] && compact(ko[name]) === compact(ko[main]);
        await run([
            // 묶인 이름에 달려 있던 예전 이름도 새 대표로 옮긴다.
            ['UPDATE OR REPLACE 배우_활동명 SET 대표 = ? WHERE 대표 = ?', [main, name]],
            insert(main, main, '현재', 0, '확인'),
            insert(main, name, same ? '표기 차이' : '예전 활동명', 1, '확인'),
        ]);
        cache = null;
        return { ok: true };
    }

    // 피드 탭의 자료와, 수집할 수 있는 목록 주소. 읽지 않기로 한 주소(feed-sites.js)는 표에 수집기가 남아 있어도 뺀다.
    async function show() {
        const run = database();
        const results = await run([...feedSchema, [`SELECT 주소, 이름, 수집기 FROM 사이트_주소 WHERE 수집기 <> '' AND 구분 = '수동 모니터링'`]]);
        const sources = values(results.at(-1)).filter(([url]) => collectorOf(url)).map(([url, name, collector]) => ({ url, name, collector }));
        const [feed, pending, conflicts] = await Promise.all([readFeed(run), nameTodo(), readConflicts(run)]);
        return { ...feed, sources, pending, conflicts };
    }

    // 카드 갤러리: 글 폴더의 사진(최대 10장은 화면이 자름, web/feed-tab.js galleryOf). 규칙은 feed-view.js postImages
    async function withImages(list) {
        await Promise.all(list.map(async (post) => { post.images = await postImages(dataDir, post); }));
    }
    const pictured = async (result) => {
        await withImages([...(result.posts ?? []), ...(result.related ?? []), ...(result.post ? [result.post] : [])]);
        return result;
    };

    // 화면 개편(docs/feed-portal-redesign.md 3.1): 보이는 것만 읽는다.
    const posts = async ({ before, limit, filter }) => pictured(await readFeedPage(await ready(), { before, limit, filter: filter ?? {} }));
    // 요즘 뜨는 배우는 표 전체를 세어야 해서 10분 동안 같은 결과를 쓴다.
    let hot = null;
    async function trending({ limit = 20 }) {
        if (!hot || hot.until <= Date.now() || hot.limit !== limit) hot = { limit, until: Date.now() + 600000, value: await readTrending(await ready(), { limit }) };
        return hot.value;
    }
    // 글 거르기의 사이트·분류별 글 수도 표 전체를 세므로 10분 동안 같은 결과를 쓴다.
    let facetCache = null;
    async function facets() {
        if (!facetCache || facetCache.until <= Date.now()) facetCache = { until: Date.now() + 600000, value: await readFacets(await ready()) };
        return facetCache.value;
    }
    const search = async ({ q }) => pictured(await readSearch(await ready(), { q }));
    const postDetail = async ({ url }) => pictured(await readPostDetail(await ready(), { url }));
    const actor = async ({ ja }) => pictured(await readActor(await ready(), { ja }));
    // 작품 목록은 전체 글 수를 센다. 동시에 연 창끼리도 같은 조회를 쓴다.
    let workCache = null;
    async function workList() {
        if (!workCache || workCache.until <= Date.now()) {
            const value = ready().then(readWorkList).catch(err => { workCache = null; throw err; });
            workCache = { until: Date.now() + 600000, value };
        }
        return workCache.value;
    }
    const workDetail = async ({ code }) => pictured(await readWorkDetail(await ready(), { code }));
    const oppaiList = async () => readOppaiList(await ready());
    const oppaiDetail = async ({ ja }) => readOppaiDetail(await ready(), { ja });
    // 가슴 수집 진행: 받은 배우 수 / おっぱい名鑑 전체 배우 수. 전체는 사이트에 1시간에 한 번만 묻고, 못 받으면 null.
    let oppaiTotal = null;
    async function oppaiProgress() {
        if (!oppaiTotal || oppaiTotal.until <= Date.now()) {
            oppaiTotal = { until: Date.now() + 3600000, value: fetchOppaiTotal().catch(() => null) };
        }
        const [[[done]]] = (await (await ready())([['SELECT COUNT(*) FROM 가슴']])).map(values);
        return { done: Number(done), total: await oppaiTotal.value };
    }
    // 배우 목록은 언급 수를 표 전체에서 세야 해서 10분 동안 같은 순서를 쓴다(팔로우 표시는 매번 새로).
    let ranking = null;
    async function actorList({ before, limit, sort, body }) {
        const run = await ready();
        if (!ranking || ranking.until <= Date.now()) ranking = { ...await readActorCounts(run), until: Date.now() + 600000 };
        return readActorPage(run, ranking.counts, { before, limit, sort, body }, ranking.sizes);
    }
    // 수집 관리: 수집할 목록 주소, 같은 사람 확인, 값 차이, 배우·품번이 하나도 안 나온 글(최근 100개)
    async function admin() {
        const run = await ready();
        const [sources, empty] = (await run([
            [`SELECT 주소, 이름, 수집기 FROM 사이트_주소 WHERE 수집기 <> '' AND 구분 = '수동 모니터링'`],
            [`SELECT g.주소, g.제목, COALESCE(s.이름, g.도메인), g."글 날짜" FROM 게시글 g LEFT JOIN 사이트 s ON s.도메인 = g.도메인
                WHERE g.상태 = '읽음' AND NOT EXISTS (SELECT 1 FROM 게시글_태그 t WHERE t."게시글 주소" = g.주소) ORDER BY g."글 날짜" DESC LIMIT 100`],
        ])).map(values);
        const [pending, conflicts] = await Promise.all([nameTodo(), readConflicts(run)]);
        return {
            sources: sources.filter(([url]) => collectorOf(url)).map(([url, name, collector]) => ({ url, name, collector })),
            empty: empty.map(([url, title, site, date]) => ({ url, title, site, date })), pending, conflicts,
        };
    }
    async function savePost({ url, on }) {
        if (!URL.canParse(url ?? '')) throw new Error('글 주소를 확인하세요.');
        await (await ready())([on ? ['INSERT OR IGNORE INTO 저장한_글 VALUES (?, ?)', [url, koreaToday()]] : ['DELETE FROM 저장한_글 WHERE 주소 = ?', [url]]]);
        return { on: Boolean(on) };
    }
    async function follow({ kind, value, on }) {
        if (!['배우', '품번', '사이트'].includes(kind) || !value) throw new Error('팔로우할 배우·품번·사이트를 확인하세요.');
        await (await ready())([on ? ['INSERT OR IGNORE INTO 팔로우 VALUES (?, ?, ?)', [kind, value, koreaToday()]] : ['DELETE FROM 팔로우 WHERE 종류 = ? AND 값 = ?', [kind, value]]]);
        return { on: Boolean(on) };
    }
    // 표 만들기는 서버를 켠 뒤 한 번만(매번 하면 요청이 늘어난다)
    let schemaReady = null;
    async function ready() {
        const run = database();
        // 보기 전용 PC는 읽기 전용 토큰이라 표를 만들지 않는다(맥에서 이미 만들어 둠).
        schemaReady ??= viewer ? Promise.resolve() : run(feedSchema).then(() => refreshViews(run)).catch(err => { schemaReady = null; throw err; });
        await schemaReady;
        return run;
    }

    // 피드 이미지 파일. 다른 PC가 받아 이 PC에 파일이 없으면 원본 주소에서 다시 받는다.
    // savedOnly: 다시 받지 않고 있는 파일만 준다.
    async function image(path, { savedOnly = false } = {}) {
        if (!/^feed\/[^\\]+\.(jpe?g|png|webp|gif|mp4)$/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) return null;
        const file = join(dataDir, path);
        // 움짤(mp4)은 맥이 만든 파일만 있다(동기화로 받음). 원본 주소에서 다시 받지 않는다.
        const type = path.endsWith('.mp4') ? 'video/mp4' : `image/${path.split('.').pop().replace('jpg', 'jpeg')}`;
        const bytes = await readFile(file).catch(() => null);
        if (bytes) return { type, bytes };
        if (savedOnly || path.endsWith('.mp4')) return null;
        const [found] = await database()([['SELECT "원본 주소" FROM 이미지 WHERE 경로 = ? LIMIT 1', [path]]]);
        const [src] = values(found)[0] ?? [];
        const fresh = src && await download(src, new URL(src).origin + '/').catch(() => null);
        if (!fresh) return null;
        await save(file, fresh.bytes);
        return { type, bytes: fresh.bytes };
    }

    // 공개 사이트의 목록 주소 하나를 읽는다. 어느 수집기인지는 주소로 정한다(feed-sites.js).
    async function collect({ url, pages, again, offline, since }) {
        const collector = { ksk: collectKsk, memorylane: collectMemoryLane, kenkyukai: collectKenkyukai, eenuki: collectEenuki, blog: collectBlog }[collectorOf(url)];
        if (!collector) throw new Error('수집할 수 있는 목록 주소가 아닙니다.');
        return collector({ url, pages, again, offline, since });
    }

    // 글에 나왔는데 일본어 제목이 없는 품번. 많은 글에 나온 것부터. FC2는 fillWork가 조회하지 않으므로 뺀다.
    async function workTodo({ limit = 100 }) {
        const [rows] = (await database()([...feedSchema, [`SELECT t.값, COUNT(DISTINCT t."게시글 주소") AS n FROM 게시글_태그 t
            LEFT JOIN 작품정보 w ON w.품번 = t.값 WHERE t.종류 = '품번' AND t.값 NOT LIKE 'FC2-%' AND COALESCE(w."일본어 제목", '') = ''
            GROUP BY t.값 ORDER BY n DESC, t.값 LIMIT ?`, [limit]]])).slice(-1);
        return { codes: values(rows).map(([code, mentions]) => ({ code, mentions: Number(mentions) })) };
    }

    // 품번 하나를 조회해 작품정보·배우정보의 빈 칸을 채운다(코네 글과 같은 describeWork).
    async function fillWork({ code }) {
        if (!/^[A-Z0-9]+-\d+$/.test(code ?? '')) throw new Error('품번을 확인하세요.');
        if (!describeWork) throw new Error('품번 조회를 쓸 수 없습니다.');
        // 사람 확인·로그인 오류는 그대로 넘겨 스크립트가 멈추게 한다(saveWorks는 오류를 '없음'으로 바꿈).
        const found = await describeWork(code);
        const [work] = found ? await saveWorks(database(), '', [code], async () => found) : [];
        if (work?.cast.some(actor => actor.ja)) cache = null;
        return { code, found: Boolean(work), title: work ? work.titleKo || work.titleJa || '' : '' };
    }

    // 품번들의 요약 재료: [{ code, posts(글 수), work, saved(지난 요약의 재료 해시), materials, exclude, hash }]. 글 많은 품번부터.
    // 글 수는 언급_순위의 전체 글 수와 같다(포털의 「전체 글 수」). 재료는 읽은 글만.
    async function workInputs(run, { min = 1, codes }) {
        const [totals] = (await run([codes
            ? [`SELECT 값, COUNT(*) FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소" WHERE t.종류 = '품번' AND t.값 IN (SELECT value FROM json_each(?)) GROUP BY 값`, [JSON.stringify(codes)]]
            : [`SELECT 값, "전체 글 수" FROM 언급_순위 WHERE 종류 = '품번' AND "전체 글 수" >= CAST(? AS INTEGER) ORDER BY "전체 글 수" DESC, 값`, [min]]])).map(values);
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

    // 요약할 작품(글이 min개 이상). 재료가 지난 요약 때와 같으면 뺀다. DB에 쓰지 않는다.
    // total: 글이 min개 이상인 작품, empty: 내용 있는 글이 없는 작품, done: 이미 한 작품, excluded: codes 중 AI에 묻지 않고 규칙으로 거를 작품
    async function workSummaryTodo({ min = 3 }) {
        if (!Number.isSafeInteger(min) || min < 1) throw new Error('글 수는 1 이상의 정수여야 합니다.');
        const all = await workInputs(await ready(), { min });
        const todo = all.filter(item => item.hash && item.hash !== item.saved);
        return {
            total: all.length, empty: all.filter(item => !item.hash).length, done: all.filter(item => item.hash && item.hash === item.saved).length,
            excluded: todo.filter(item => item.exclude).length,
            codes: todo.map(({ code, posts, materials, exclude }) => ({ code, posts, materials: materials.length, exclude })),
        };
    }

    // 작품 하나의 소개와 반응을 요약해 저장한다. 걸러진 작품은 이유만 적고, AI가 모두 실패하면 저장하지 않고 오류를 던진다.
    async function makeWorkSummary({ code }) {
        const run = await ready();
        const [item] = await workInputs(run, { codes: [String(code ?? '')] });
        if (!item?.hash) return { code, state: '재료 없음' };
        if (item.hash === item.saved) return { code, state: '그대로' };
        const { work, materials, hash } = item;
        const result = item.exclude ? { exclude: item.exclude } : await digestWork?.({ code, work, materials });
        if (!result) throw new Error('작품을 요약할 AI(agy, Claude, Grok)가 없습니다.');
        const { intro = '', reaction = '', exclude = '' } = result;
        await run([['INSERT OR REPLACE INTO 작품_요약 (품번, 소개, 반응, "글 수", "재료 날짜", 재료, 제외, 갱신일) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [code, intro, reaction, item.posts, materials[0]?.date ?? '', hash, exclude, koreaToday()]]]);
        return { code, state: exclude ? `제외(${exclude})` : '저장', intro, reaction };
    }

    async function collectPage({ url, page = 1 }) {
        const source = URL.canParse(url) ? new URL(url) : null;
        if (source?.origin !== 'https://kone.gg' || source.username || source.password || source.protocol !== 'https:') {
            throw new Error('코네 목록 주소를 확인하세요.');
        }
        if (!Number.isSafeInteger(page) || page < 1) throw new Error('페이지 번호는 양의 정수여야 합니다.');
        const run = database();
        source.searchParams.set('p', page);
        const html = await fetchPage(source.href, 'a[href="/saved"], a[href*="/account/signin"]');
        const { posts, lastPage } = parseKoneList(html, source.href);
        const rows = posts.filter(post => !post.notice);
        const names = await actorNames(run);
        const statements = [...feedSchema];
        const inserts = rows.map(post => addPost(statements, post, url, matchActors(post.title, names)));
        statements.push(...seenRows(rows.map(post => post.url)));
        const results = await run(statements);
        const newOnPage = rows.filter((_, i) => results[inserts[i]].rows.length);
        const added = newOnPage.length;
        return { page, lastPage, found: rows.length, added, skipped: rows.length - added, newOnPage };
    }

    async function collectPost({ url, again = false }) {
        const source = URL.canParse(url) ? new URL(url) : null;
        const id = source?.pathname.match(/^\/s\/pornvideo\/([\w-]{22})$/)?.[1];
        if (!id || source.origin !== 'https://kone.gg' || source.username || source.password) {
            throw new Error('코네 글 주소를 확인하세요.');
        }
        url = source.origin + source.pathname;
        const run = database();
        const lookup = ['SELECT "읽은 날", "이미지 수" FROM 게시글 WHERE 주소 = ?', [url]];
        const tags = ['SELECT 종류, 값 FROM 게시글_태그 WHERE "게시글 주소" = ? ORDER BY rowid', [url]];
        const results = await run([...feedSchema, lookup, tags]);
        const [read, count] = values(results.at(-2))[0] ?? [];
        if (read && again !== true) {
            const stored = values(results.at(-1));
            const list = kind => stored.filter(([type]) => type === kind).map(row => row[1]);
            return { url, images: Number(count), saved: 0, failed: 0, codes: list('품번'), actors: list('배우') };
        }

        const names = await actorNames(run);
        const mainOf = ja => names.find(name => name.ja === ja)?.main || ja;
        const post = parseKonePost(await fetchPage(url, 'a[href="/saved"], a[href*="/account/signin"]'));
        const codes = extractCodes(post.title);
        const actors = matchActors(post.title, names);
        const statements = [];
        addPost(statements, { ...post, url, id, codes, time: post.date, ltx: /ltx/i.test(post.title) }, url, actors);
        const inserted = await run([...statements, lookup]);
        if (!inserted.at(-1).rows.length) return { url, images: 0, saved: 0, failed: 0, codes, actors };

        const { images } = post;
        // 한 장에 수 MB인 글이 많아 나누어 받는다.
        const paths = (await mapLimit(images, IMAGE_LIMIT, async (src, i) => {
            const stored = await storeImage(run, src, 'https://kone.gg/', posix.join('feed', 'kone.gg', id, String(i + 1)));
            if (!stored) return null;
            // 새로 받은 파일만 품번 폴더에 백업한다(같은 이미지는 한 번만).
            if (stored.bytes) {
                for (const code of codes.length ? codes : ['_품번없음']) {
                    await save(join(backupDir, code, `kone_${id}_${stored.path.split(/[\\/]/).pop()}`), stored.bytes);
                }
            }
            return stored.path;
        })).filter(Boolean);
        await run([[`UPDATE 게시글 SET "대표 이미지" = ?, "이미지 수" = ?, "읽은 날" = ?, 상태 = '읽음',
            "글 날짜" = COALESCE(NULLIF(?, ''), "글 날짜"), 만료일 = ? WHERE 주소 = ?`,
            [paths[0] ?? '', paths.length, koreaToday(), post.date, post.expires, url]]]);
        const result = { url, images: images.length, saved: paths.length, failed: images.length - paths.length, codes, actors };
        const works = describeWork ? await saveWorks(run, url, codes, describeWork, mainOf) : [];
        if (works.length) cache = null;   // 새로 더한 배우를 다음 글에서 찾게 한다.
        // 사진 글자 대조는 품번 조회 뒤에 한다(조회로 못 채운 칸만 채움). 실패해도 수집은 계속한다.
        if (checkImage && paths[0] && codes.length) {
            await checkImage({ url, image: join(dataDir, paths[0]), query: async statements => (await run(statements)).map(values) })
                .catch(err => console.log(`사진 글자 대조 실패 ${url}: ${err.message.split('\n')[0]}`));
        }
        // 이 글에 나온 배우마다 글의 첫 이미지를 대표 이미지로 둔다.
        const named = new Set([...actors, ...works.flatMap(work => work.cast.map(actor => actor.ja).filter(Boolean).map(mainOf))]);
        if (paths[0] && named.size) {
            const saved = await savedImages(run);
            const rows = [];
            for (const ja of named) {
                const row = await actorImage(run, saved, { ja, kind: '글', source: url, src: paths[0], date: post.date.slice(0, 10) });
                if (row) rows.push(row);
            }
            if (rows.length) await run(rows);
        }
        return describeWork ? { ...result, works } : result;
    }
    // 정리가 없는 글(배우·품번 태그가 있고, 요약할 내용이 있는 글)을 최근 글부터 AI로 정리한다. 코네는 제목뿐이라, 바쿠사이는 배우별 평가를 이미 요약해 두어서 뺀다.
    async function fillNotes({ limit = 20 }) {
        if (!notes) throw new Error('정리할 AI(agy, Claude)가 없습니다.');
        const run = database();
        const [posts] = (await run([...feedSchema, [`SELECT g.주소, g.제목, g.분류, g.요약 FROM 게시글 g
            WHERE g.도메인 NOT IN ('kone.gg', 'bakusai.com') AND EXISTS (SELECT 1 FROM 게시글_태그 t WHERE t."게시글 주소" = g.주소
                AND NOT EXISTS (SELECT 1 FROM 게시글_정리 n WHERE n."게시글 주소" = t."게시글 주소" AND n.종류 = t.종류 AND n.값 = t.값 AND n."정리한 날" <> ''))
            ORDER BY COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날") DESC LIMIT ?`, [limit]]])).slice(-1);
        const result = { posts: 0, items: 0, failed: [] };
        for (const [url, title, category, summary] of values(posts)) {
            try {
                const [tags, tweets] = (await run([
                    [`SELECT t.종류, t.값, t.내용, COALESCE(NULLIF(m.ko, ''), p.ko, '') FROM 게시글_태그 t
                        LEFT JOIN 배우정보 m ON t.종류 = '배우' AND m.ja = t.값 LEFT JOIN 배우정보_프로필 p ON t.종류 = '배우' AND p.ja = t.값
                        WHERE t."게시글 주소" = ? AND NOT EXISTS (SELECT 1 FROM 게시글_정리 n WHERE n."게시글 주소" = t."게시글 주소"
                            AND n.종류 = t.종류 AND n.값 = t.값 AND n."정리한 날" <> '') ORDER BY t.종류, t.값 LIMIT 40`, [url]],
                    ['SELECT ja, 원문 FROM 배우_SNS글 WHERE "출처 주소" = ? LIMIT 20', [url]],
                ])).map(values);
                const said = tweets.map(([ja, text]) => ({ ja, text }));
                // 그 항목을 다룬 부분: 태그 내용, 배우는 그 배우의 게시물, 품번은 품번이 나온 게시물. 없으면 AI에 묻지 않는다(지어내지 않게).
                const all = tags.map(([kind, value, context, name]) => ({
                    kind, value, name,
                    context: [context, ...said.filter(tweet => (kind === '배우' ? tweet.ja === value : tweet.text.includes(value))).map(tweet => tweet.text)]
                        .filter(Boolean).join('\n'),
                }));
                const items = all.filter(item => item.context);
                const today = koreaToday();
                // 다룬 부분이 없는 항목은 정리한 날만 적어 다시 고르지 않는다.
                const skip = all.filter(item => !item.context).map(item => [`INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, "정리한 날") VALUES (?, ?, ?, ?)
                    ON CONFLICT DO UPDATE SET "정리한 날" = excluded."정리한 날"`, [url, item.kind, item.value, today]]);
                if (!items.length) { if (skip.length) await run(skip); result.posts++; continue; }
                const text = [summary, ...items.map(item => item.context)].filter(Boolean).join('\n');
                const found = await notes({ title, category, text, items });
                if (!found) {
                    // 같은 글을 묶음마다 다시 고르지 않게 '실패'로 적어 둔다(정리한 곳 = '실패'인 줄을 지우면 다시 시도).
                    await run(items.map(item => [`INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, "정리한 곳", "정리한 날") VALUES (?, ?, ?, '실패', ?)
                        ON CONFLICT DO UPDATE SET "정리한 곳" = '실패', "정리한 날" = excluded."정리한 날"`, [url, item.kind, item.value, today]]));
                    throw new Error('AI 정리 실패(agy, Claude)');
                }
                await run([...skip, ...found.items.map(({ at, memo, summary: about, tags: words }) => [
                    `INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, "세부 분류", 메모, 요약, "평가 태그", "정리한 곳", "정리한 날")
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET "세부 분류" = excluded."세부 분류", 메모 = excluded.메모,
                        요약 = excluded.요약, "평가 태그" = excluded."평가 태그", "정리한 곳" = excluded."정리한 곳", "정리한 날" = excluded."정리한 날"`,
                    [url, items[at].kind, items[at].value, found.category, memo, about, words.join(', '), found.by || '', today]])]);
                result.posts++;
                result.items += found.items.length;
            } catch (err) {
                result.failed.push({ url, error: err.message });
                // AI가 둘 다 안 되면(한도 등) 남은 글까지 '실패'로 적지 않게 이 묶음은 멈춘다.
                break;
            }
        }
        return result;
    }

    // 뮤즈 시트로 보낼 글 × 태그 줄. 게시판은 그 글을 찾은 목록의 이름(가장 길게 맞는 사이트_주소), 없으면 사이트 이름.
    async function museRows() {
        const [rows] = (await database()([...feedSchema, [`SELECT g.주소, g.도메인, g.제목, g.분류 AS 글분류,
                COALESCE((SELECT a.이름 FROM 사이트_주소 a WHERE g."출처 주소" LIKE a.주소 || '%' ORDER BY length(a.주소) DESC LIMIT 1), s.이름, g.도메인) AS 게시판,
                t.종류, t.값, t.내용, COALESCE(n."세부 분류", '') AS 세부분류, COALESCE(n.메모, '') AS 메모, COALESCE(n.요약, '') AS 요약,
                COALESCE(n."평가 태그", '') AS 평가태그, COALESCE(n.쓰리사이즈, '') AS 쓰리사이즈, COALESCE(n.생년월일, '') AS 생년월일,
                COALESCE(c."최초 확인", g."찾은 날") AS 최초, COALESCE(c."최종 확인", g."찾은 날") AS 최종, COALESCE(c."확인 횟수", 1) AS 횟수,
                (SELECT MIN(r.순위) FROM 순위_기록 r WHERE r."출처 주소" = g.주소 AND r.종류 = t.종류 AND r.값 = t.값) AS 순위,
                COALESCE(NULLIF(m.ko, ''), p.ko, '') AS ko, COALESCE(NULLIF(m.sizes, ''), p.쓰리사이즈, '') AS sizes,
                COALESCE(NULLIF(m.생년월일, ''), p.생년월일, '') AS birth,
                COALESCE(NULLIF(w."일본어 제목", ''), w."한국어 제목", '') AS 작품제목, COALESCE(w.배우, '') AS 작품배우,
                COALESCE(k.지역, '') AS 지역, COALESCE(k.플랫폼, '') AS 플랫폼, COALESCE(k."공식/팬", '') AS 공식
            FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소"
            LEFT JOIN 사이트 s ON s.도메인 = g.도메인 LEFT JOIN 사이트_구분 k ON k.도메인 = g.도메인
            LEFT JOIN 게시글_정리 n ON n."게시글 주소" = t."게시글 주소" AND n.종류 = t.종류 AND n.값 = t.값
            LEFT JOIN 게시글_확인 c ON c.주소 = g.주소
            LEFT JOIN 배우정보 m ON t.종류 = '배우' AND m.ja = t.값 LEFT JOIN 배우정보_프로필 p ON t.종류 = '배우' AND p.ja = t.값
            LEFT JOIN 작품정보 w ON t.종류 = '품번' AND w.품번 = t.값`]])).slice(-1);
        // SQL NULL({ type: 'null' })은 ''로(values와 같은 규칙)
        return rows.rows.map(row => Object.fromEntries(rows.cols.map((col, i) => [col.name ?? col, row[i]?.value ?? ''])));
    }

    // 뮤즈 시트에서 사이트별 지역·플랫폼·공식/팬을 처음 한 번 가져온다(이미 있는 사이트는 그대로).
    async function saveSiteKinds(rows) {
        const [header = [], ...data] = rows;
        const at = name => header.indexOf(name);
        const kinds = new Map();
        for (const row of data) {
            const domain = URL.canParse(row[at('원문 URL')]) ? new URL(row[at('원문 URL')]).hostname : '';
            if (!domain) continue;
            const kind = kinds.get(domain) ?? { 지역: '', 플랫폼: '', 공식: '' };
            kind.지역 ||= row[at('지역')] || ''; kind.플랫폼 ||= row[at('플랫폼')] || ''; kind.공식 ||= row[at('공식/팬')] || '';
            kinds.set(domain, kind);
        }
        await database()([...feedSchema, ...[...kinds].map(([domain, kind]) => ['INSERT OR IGNORE INTO 사이트_구분 VALUES (?, ?, ?, ?)',
            [domain, kind.지역, kind.플랫폼, kind.공식]])]);
        return kinds.size;
    }

    return { show, posts, facets, trending, admin, savePost, follow, search, postDetail, actor, actorList, workList, workDetail, oppaiList, oppaiDetail, oppaiProgress, image, collect, fillNotes, museRows, saveSiteKinds, collectPage, collectPost, bakusaiReact, saveSites, updateReactions, decideName, workTodo, fillWork, workSummaryTodo, makeWorkSummary, prepare: ready };
}

// 목록의 2쪽부터 last쪽까지 읽어 first 뒤에 붙인다. 한 쪽의 글이 모두 이미 읽은 글이면(isNew가 모두 false)
// 그 뒤 쪽은 읽지 않는다. 목록은 최근 글부터이므로 그 뒤는 예전에 읽은 글이다. again이면 끝까지 읽는다.
// more(한 쪽의 글): 다음 쪽을 읽을지 다르게 정할 때(날짜 하한) 준다.
async function listPages(first, last, readPage, isNew, again, more = found => again === true || found.some(isNew)) {
    const items = [...first];
    for (let page = 2, found = first; page <= last && more(found); page++) {
        found = await readPage(page);
        items.push(...found);
    }
    return items;
}

// 직접 입력한 글 주소를 저장하는 모양으로 바꾼다. 같은 글(글 번호가 같음)이 다른 주소로 이미 있으면 저장된 주소를 쓴다.
async function savedUrl(run, site, url) {
    const clean = site.postUrl(url);
    if (!clean) throw new Error('글 주소를 확인하세요.');
    if (!site.postId) return clean;
    const [rows] = await run([['SELECT 주소 FROM 게시글 WHERE 도메인 = ?', [new URL(clean).hostname]]]);
    const saved = values(rows).flat();
    return saved.includes(clean) ? clean : saved.find(address => site.postId(address) === site.postId(clean)) ?? clean;
}

// 이미 읽은 글 주소(도메인 하나)
async function readUrls(run, domain) {
    const [read] = await run([['SELECT 주소 FROM 게시글 WHERE 도메인 = ? AND "읽은 날" IS NOT NULL', [domain]]]);
    return new Set(values(read).map(([address]) => address));
}

// 목록에서 본 글의 확인 횟수를 하나 올린다(게시글_확인).
function seenRows(urls) {
    const now = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
    return [...new Set(urls)].map(url => [`INSERT INTO 게시글_확인 (주소, "최초 확인", "최종 확인", "확인 횟수") VALUES (?, ?, ?, 1)
        ON CONFLICT(주소) DO UPDATE SET "최종 확인" = excluded."최종 확인", "확인 횟수" = "확인 횟수" + 1`, [url, now, now]]);
}

// 빈 칸만 채운다. 이미 값이 있으면 그대로 둔다(바뀐 값은 동기화가 맡음).
const fillEmpty = (table, key, columns) => `INSERT INTO ${table} (${[key, ...columns].join(', ')})
    VALUES (${[key, ...columns].map(() => '?').join(', ')})
    ON CONFLICT(${key}) DO UPDATE SET ${columns.map(c => `${c} = CASE WHEN ${table}.${c} = '' THEN excluded.${c} ELSE ${table}.${c} END`).join(', ')}`;

// mainOf(ja): 글에 붙일 배우 태그의 대표 이름. 배우정보에는 조회한 이름 그대로 적는다.
async function saveWorks(run, url, codes, describeWork, mainOf = ja => ja) {
    const works = [];
    for (const code of codes) {
        const work = await describeWork(code).catch(() => null);
        if (work) works.push({ code, ...work });
    }
    const statements = [];
    for (const { code, titleJa, titleKo, date, cast } of works) {
        const named = cast.filter(actor => actor.ja);
        statements.push([fillEmpty('작품정보', '품번', ['"한국어 제목"', '"일본어 제목"', '배우', '발매일', '쓰리사이즈']), [
            code, titleKo || '', titleJa || '',
            named.map(({ ja, ko }) => (ko ? `${ko}(${ja})` : ja)).join(', '), date || '',
            named.map(actor => actor.sizes).filter(Boolean).join(', '),
        ]]);
        for (const { ja, ko, sizes } of named) {
            statements.push([fillEmpty('배우정보', 'ja', ['ko', 'sizes']), [ja, ko || '', sizes || '']]);
            if (url) statements.push(tagRow(url, '배우', mainOf(ja)));
        }
    }
    if (statements.length) await run(statements);
    return works;
}

async function save(path, bytes) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
}

const AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

// おっぱい名鑑 배우 수(WordPress API의 X-WP-Total 머리글)
async function fetchOppaiTotal() {
    const response = await fetch('https://oppaimeikan.com/wp-json/wp/v2/oppai?per_page=1&_fields=id', { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(15000) });
    await response.body?.cancel();
    const total = Number(response.headers.get('x-wp-total'));
    if (!response.ok || !total) throw new Error(`oppaimeikan.com: HTTP ${response.status}`);
    return total;
}

// 로그인이 필요 없는 공개 페이지
async function fetchText(url) {
    const response = await fetch(url, { headers: { 'User-Agent': AGENT }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.text();
}

// JKF 첨부 주소(/attachment/<번호>)는 사이트의 이미지 서버(mymyatt.net)로 한 번 넘긴다. 다른 곳으로 넘기면 받지 않는다.
async function imageAddress(src, referer) {
    if (!/^https:\/\/jkforum\.net\/attachment\/\d+$/.test(src)) return src;
    const response = await fetch(src, { headers: { 'User-Agent': AGENT, Referer: referer }, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    await response.body?.cancel();
    const next = response.headers.get('location') ?? '';
    if (!/^https:\/\/(?:[\w-]+\.)?mymyatt\.net\//.test(next)) throw new Error(`이미지 주소를 받지 못했습니다(HTTP ${response.status}).`);
    return next;
}

async function download(src, referer = 'https://kone.gg/') {
    const response = await fetch(await imageAddress(src, referer), {
        headers: { 'User-Agent': AGENT, Referer: referer },
        redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
    }
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const ext = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' }[type];
    const limit = 15 * 1024 * 1024;
    if (!response.ok || !type?.startsWith('image/') || !ext || Number(response.headers.get('content-length')) > limit) {
        await response.body?.cancel();
        return null;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > limit) return null;
        chunks.push(chunk);
    }
    return size ? { ext, bytes: Buffer.concat(chunks) } : null;
}
