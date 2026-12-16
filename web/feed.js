import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { extractCodes, koreaToday, parseKoneList, parseKonePost } from './kone.js';
import { parseKskList, parseKskPost } from './ksk.js';
import { sitesFromSheet } from './feed-sites.js';
import { tweetImages } from './tweets.js';
import { parseMemoryLaneList } from './memorylane.js';
import { parseMemoryLanePost } from './memorylane-post.js';
import { parseMemoryLaneGallery, parseMemoryLaneRanking } from './memorylane-rank.js';
import { tursoRun, tursoTarget } from './turso.js';

const schema = [
    [`CREATE TABLE IF NOT EXISTS 게시글 (
        주소 TEXT PRIMARY KEY, 도메인 TEXT, "글 ID" TEXT, "출처 주소" TEXT, 분류 TEXT,
        제목 TEXT, "정규화 제목" TEXT, 작성자 TEXT, "글 날짜" TEXT, "시간 원문" TEXT,
        조회 TEXT, 추천 TEXT, 댓글 TEXT, LTX TEXT, "찾은 날" TEXT, 상태 TEXT DEFAULT '새 글'
    )`],
    ['CREATE UNIQUE INDEX IF NOT EXISTS 게시글_제목 ON 게시글 (도메인, "정규화 제목")'],
    [`CREATE TABLE IF NOT EXISTS 게시글_태그 (
        "게시글 주소" TEXT, 종류 TEXT, 값 TEXT, PRIMARY KEY ("게시글 주소", 종류, 값)
    )`],
    [`CREATE TABLE IF NOT EXISTS 품번_속성 (
        품번 TEXT, 속성 TEXT, "처음 본 글" TEXT, "처음 본 날" TEXT, PRIMARY KEY (품번, 속성)
    )`],
    // 받은 이미지. 같은 원본 주소(쿼리 제외)는 다시 받지 않고, 내용(해시)이 같으면 먼저 받은 파일을 쓴다.
    [`CREATE TABLE IF NOT EXISTS 이미지 (
        "원본 주소" TEXT PRIMARY KEY, "원본 파일명" TEXT NOT NULL DEFAULT '', 해시 TEXT NOT NULL, 크기 INTEGER NOT NULL DEFAULT 0,
        형식 TEXT NOT NULL DEFAULT '', 경로 TEXT NOT NULL, "받은 날" TEXT NOT NULL DEFAULT ''
    )`],
    ['CREATE INDEX IF NOT EXISTS 이미지_해시 ON 이미지 (해시)'],
];

// 블로그 글에서 읽은 배우 프로필과 SNS. 키는 마스터 배우정보와 같은 일본어명(ja)이다.
const actorSchema = [
    [`CREATE TABLE IF NOT EXISTS 배우정보_프로필 (
        ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', 로마자 TEXT NOT NULL DEFAULT '',
        데뷔일 TEXT NOT NULL DEFAULT '', 레이블 TEXT NOT NULL DEFAULT '', 소속사 TEXT NOT NULL DEFAULT '',
        생년월일 TEXT NOT NULL DEFAULT '', 출신지 TEXT NOT NULL DEFAULT '', 키 TEXT NOT NULL DEFAULT '',
        쓰리사이즈 TEXT NOT NULL DEFAULT '', "출처 주소" TEXT NOT NULL DEFAULT '', 갱신일 TEXT NOT NULL DEFAULT ''
    )`],
    [`CREATE TABLE IF NOT EXISTS 배우정보_SNS (
        ja TEXT NOT NULL, 종류 TEXT NOT NULL, 계정 TEXT NOT NULL, 주소 TEXT NOT NULL, 구분 TEXT NOT NULL DEFAULT '',
        "출처 주소" TEXT NOT NULL DEFAULT '', "처음 본 날" TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, 주소)
    )`],
    // 배우가 언급된 글마다 대표 이미지 한 장(게시글 주소), 프로필 사진은 'profile' 한 장. 파일은 data/feed/actors/<ja>/
    [`CREATE TABLE IF NOT EXISTS 배우_이미지 (
        ja TEXT NOT NULL, "게시글 주소" TEXT NOT NULL, 종류 TEXT NOT NULL DEFAULT '', 경로 TEXT NOT NULL,
        "원본 주소" TEXT NOT NULL DEFAULT '', 날짜 TEXT NOT NULL DEFAULT '', PRIMARY KEY (ja, "게시글 주소")
    )`],
    // 품번·배우가 언급된 글 수. 최근 30일 글 수가 많을수록 요즘 많이 언급되는 배우·작품이다.
    [`CREATE VIEW IF NOT EXISTS 언급_순위 AS
        SELECT t.종류, t.값, COUNT(DISTINCT t."게시글 주소") AS "전체 글 수",
            COUNT(DISTINCT CASE WHEN COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날") >= date('now', '+9 hours', '-30 days')
                THEN t."게시글 주소" END) AS "최근 30일 글 수",
            COUNT(DISTINCT g.도메인) AS "사이트 수",
            MAX(substr(COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날"), 1, 10)) AS "최근 언급일"
        FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소"
        GROUP BY t.종류, t.값`],
];
const KSK = 'https://blog.kskjapan-store.com';
// 공개 사이트에서 동시에 읽는 글 수. 사이트가 빠른 연속 접속을 막지 않을 만큼만.
const PUBLIC_LIMIT = 4;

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

// 사이트가 발표한 순위. 기간은 '2026-11', '2026-상반기', '2025-연간'. 코멘트는 그 배우에 대한 순위 평가 글 그대로.
const rankSchema = [
    [`CREATE TABLE IF NOT EXISTS 순위_기록 (
        "출처 주소" TEXT NOT NULL, 종류 TEXT NOT NULL, 값 TEXT NOT NULL, 순위 INTEGER NOT NULL,
        출처 TEXT NOT NULL DEFAULT '', 기간 TEXT NOT NULL DEFAULT '', 코멘트 TEXT NOT NULL DEFAULT '', 날짜 TEXT NOT NULL DEFAULT '',
        PRIMARY KEY ("출처 주소", 종류, 값)
    )`],
];

// 1단계: 구글 시트 「뮤즈-사이트」에서 옮긴 사이트 목록. 시트가 원본이고 여기는 덮어쓴다.
const siteSchema = [
    [`CREATE TABLE IF NOT EXISTS 사이트 (
        도메인 TEXT PRIMARY KEY, 이름 TEXT NOT NULL DEFAULT '', 로그인 TEXT NOT NULL DEFAULT 'false',
        언어 TEXT NOT NULL DEFAULT '', 메모 TEXT NOT NULL DEFAULT ''
    )`],
    [`CREATE TABLE IF NOT EXISTS 사이트_주소 (
        주소 TEXT PRIMARY KEY, 도메인 TEXT NOT NULL, 경로 TEXT NOT NULL DEFAULT '', 구분 TEXT NOT NULL DEFAULT '',
        이름 TEXT NOT NULL DEFAULT '', 메모 TEXT NOT NULL DEFAULT '', 지침 TEXT NOT NULL DEFAULT '',
        수집기 TEXT NOT NULL DEFAULT '', "참고 건수" TEXT NOT NULL DEFAULT '', 추가일 TEXT NOT NULL DEFAULT '',
        "최종 참고일" TEXT NOT NULL DEFAULT ''
    )`],
];

const compact = name => name.normalize('NFC').replace(/\s/g, '');
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

function actorKoreanName(name) {
    const ko = compact(name);
    return [...ko].length >= 3 ? ko : '';
}

function matchActors(title, names) {
    const text = compact(title);
    const actors = new Set();
    for (const { ja, ko, main } of names) {
        if (title.includes(ja) || (ko && text.includes(ko))) actors.add(main || ja);
    }
    return [...actors];
}

function addPost(statements, post, source, actors) {
    const today = koreaToday();
    const normalized = post.title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const index = statements.length;
    statements.push([`INSERT OR IGNORE INTO 게시글
        (주소, 도메인, "글 ID", "출처 주소", 분류, 제목, "정규화 제목", 작성자,
         "글 날짜", "시간 원문", 조회, 추천, 댓글, LTX, "찾은 날")
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING 주소`, [
        post.url, 'kone.gg', post.id, source, post.category, post.title, normalized, post.author,
        post.date, post.time, post.views, post.likes, post.comments, post.ltx ? 'LTX' : '', today,
    ]]);

    const tags = post.codes.map(code => ['품번', code]);
    for (const actor of actors) tags.push(['배우', actor]);
    // 새 글이면 태그가 들어가고, 중복 글이면 두 INSERT 모두 변경 수가 0이다.
    if (tags.length) statements.push([`INSERT INTO 게시글_태그
        SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]')
        FROM json_each(?) WHERE changes() = 1`, [post.url, JSON.stringify(tags)]]);
    if (post.ltx && post.codes.length) statements.push([`INSERT OR IGNORE INTO 품번_속성
        SELECT value, 'LTX', ?, ? FROM json_each(?) WHERE changes() > 0`,
        [post.url, today, JSON.stringify(post.codes)]]);
    return index;
}

// describeWork(품번): 품번 조회로 얻은 작품 정보 { titleJa, titleKo, date, cast: [{ ja, ko, sizes }] } 또는 null.
// 주면 작품정보·배우정보 마스터의 빈 칸을 채우고 없는 배우를 더한다.
// summarize(글): 블로그 본문 요약. 없거나 실패하면 요약 없이 저장한다.
export function createFeed({ envFile, fetchPage, dataDir, backupDir = join(homedir(), 'Documents'), describeWork, summarize }) {
    let cache;
    function database() {
        const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf-8')) : {};
        const target = tursoTarget(env.TURSO_URL);
        if (!target || !env.TURSO_TOKEN) throw new Error('.env에 TURSO_URL과 TURSO_TOKEN을 넣으세요.');

        return statements => tursoRun(target, env.TURSO_TOKEN, statements);
    }

    async function actorNames(run) {
        if (!cache || cache.until <= Date.now()) {
            const [result] = await run([['SELECT ja, ko, main FROM 배우정보']]);
            const names = values(result).filter(([ja]) => ja).map(([ja, ko, main]) => ({
                ja, ko: actorKoreanName(ko), main: main.trim(),
            }));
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
        await database()([...siteSchema,
            ...sites.map(site => upsert('사이트', '도메인', site)),
            ...addresses.map(address => upsert('사이트_주소', '주소', address))]);
        return { sites: sites.length, addresses: addresses.length, collectors: addresses.filter(a => a.수집기).length };
    }

    // 게시글에 나중에 더한 열
    async function columnChanges(run) {
        const info = await run([...schema, ['PRAGMA table_info(게시글)']]);
        const columns = values(info.at(-1)).map(row => row[1]);
        return ['대표 이미지', '이미지 수', '읽은 날', '요약'].filter(name => !columns.includes(name))
            .map(name => [`ALTER TABLE 게시글 ADD COLUMN "${name}" ${name === '이미지 수' ? 'INTEGER' : 'TEXT'}`]);
    }

    // 이미지를 받아 base(확장자 없는 data 아래 경로)에 저장한다. 이미 받은 원본이거나 내용이 같으면 그 파일을 쓴다.
    // 반환: { path, bytes }(bytes는 새로 저장했을 때만) 또는 null(받지 못함)
    // 같은 원본을 동시에 받는 경우(병렬 수집) 먼저 시작한 다운로드를 기다린다.
    const pendingImages = new Map();
    function storeImage(run, src, referer, base) {
        if (!URL.canParse(src)) return Promise.resolve(null);
        const key = new URL(src).origin + new URL(src).pathname;
        // 기다린 쪽은 새로 저장한 것이 아니므로 bytes를 주지 않는다(백업을 두 번 하지 않게).
        if (pendingImages.has(key)) return pendingImages.get(key).then(stored => stored && { path: stored.path, bytes: null });
        const job = fetchImage(run, src, referer, base, key).finally(() => pendingImages.delete(key));
        pendingImages.set(key, job);
        return job;
    }

    async function fetchImage(run, src, referer, base, key) {
        const [known] = await run([...schema, ['SELECT 경로 FROM 이미지 WHERE "원본 주소" = ?', [key]]]).then(r => r.slice(-1));
        if (known.rows.length) return { path: known.rows[0][0].value, bytes: null };
        const image = await download(src, referer).catch(() => null);
        if (!image) return null;
        const hash = createHash('sha256').update(image.bytes).digest('hex');
        const [same] = await run([['SELECT 경로 FROM 이미지 WHERE 해시 = ? LIMIT 1', [hash]]]);
        const path = same.rows.length ? same.rows[0][0].value : `${base}.${image.ext}`;
        if (!same.rows.length) await save(join(dataDir, path), image.bytes);
        const last = new URL(src).pathname.split('/').pop() || '';
        const original = URL.canParse(`x:${last}`) ? (() => { try { return decodeURIComponent(last); } catch { return last; } })() : last;
        await run([[`INSERT OR REPLACE INTO 이미지 ("원본 주소", "원본 파일명", 해시, 크기, 형식, 경로, "받은 날") VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [key, original, hash, image.bytes.length, image.ext, path, koreaToday()]]]);
        return { path, bytes: same.rows.length ? null : image.bytes };
    }

    const actorFolder = ja => join('feed', 'actors', ja.replace(/[\\/:*?"<>|]/g, '_'));

    // 배우_이미지에 넣을 문장을 만든다. 이미 있으면(같은 글) 받지 않는다. src가 data 아래 경로(feed/…)면 그 파일을 가리킨다.
    async function actorImage(ja, key, kind, src, referer, date, saved, run) {
        if (!src || saved.has(`${ja}\n${key}`)) return null;
        const name = kind === '프로필' ? 'profile' : key.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_').slice(-80);
        const stored = src.startsWith('feed/') ? { path: src } : await storeImage(run, src, referer, join(actorFolder(ja), name));
        if (!stored) return null;
        const path = stored.path;
        saved.add(`${ja}\n${key}`);
        return [`INSERT OR REPLACE INTO 배우_이미지 (ja, "게시글 주소", 종류, 경로, "원본 주소", 날짜) VALUES (?, ?, ?, ?, ?, ?)`,
            [ja, key, kind, path, src.startsWith('feed/') ? '' : src, date]];
    }

    async function savedImages(run) {
        const [result] = await run([...actorSchema, ['SELECT ja, "게시글 주소" FROM 배우_이미지']]).then(r => r.slice(-1));
        return new Set(values(result).map(([ja, key]) => `${ja}\n${key}`));
    }

    // memory-lane 「AV판매순위」 분류: 모든 글의 배우 순위, 프로필, 순위 사진, 1~10위 갤러리
    async function collectRanking({ url, again = false }) {
        const source = URL.canParse(url) ? new URL(url) : null;
        const path = source?.pathname.replace(/\/?$/, '/');
        if (source?.origin !== MEMORY_LANE || source.username || source.password || !/^\/category\/[^/]+\/$/.test(path)) {
            throw new Error('memory-lane 분류 목록 주소를 확인하세요.');
        }
        const run = database();
        await run([...await columnChanges(run), ...actorSchema, ...rankSchema]);
        const first = parseMemoryLaneList(await fetchText(MEMORY_LANE + path), MEMORY_LANE + path);
        const posts = [...first.posts];
        for (let page = 2; page <= first.lastPage; page++) {
            posts.push(...parseMemoryLaneList(await fetchText(`${MEMORY_LANE}${path}page/${page}/`), MEMORY_LANE + path).posts);
        }
        const [read] = await run([['SELECT 주소 FROM 게시글 WHERE 도메인 = ? AND "읽은 날" IS NOT NULL', ['memory-lane.co.kr']]]);
        const done = new Set(values(read).map(([address]) => address));
        const result = { found: posts.length, read: 0, skipped: 0, failed: [], ranks: 0, gallery: 0, actors: 0 };
        const galleries = new Set();
        const todo = posts.filter(post => again === true || !done.has(post.url));
        result.skipped = posts.length - todo.length;
        await mapLimit(todo, PUBLIC_LIMIT, async post => {
            try {
                const counts = compact(post.category) === 'AV판매순위' ? await saveRankingPost(run, post, galleries) : await saveMemoryLanePost(run, post);
                result.read++;
                for (const [key, count] of Object.entries(counts)) result[key] += count;
            } catch (err) {
                result.failed.push({ url: post.url, error: err.message });
            }
        });
        return result;
    }

    async function saveRankingPost(run, { url, title: listTitle, thumbnail }, galleries) {
        const ranking = parseMemoryLaneRanking(await fetchText(url));
        const today = koreaToday();
        const title = ranking.title || listTitle;
        const names = await actorNames(run);
        const known = new Map(names.map(name => [name.ja, name.main || name.ja]));
        // 한국어명만 적힌 순위(분기 51~100위 등)는 그 이름의 배우가 한 명일 때만 쓴다.
        const onlyKorean = ko => {
            const found = new Set(names.filter(name => name.ko && compact(name.ko) === compact(ko)).map(name => name.main || name.ja));
            return found.size === 1 ? [...found][0] : '';
        };
        const byWork = ranking.entries.filter(entry => entry.code).length > ranking.entries.length / 2;
        const saved = await savedImages(run);
        const cover = thumbnail ? await storeImage(run, thumbnail, MEMORY_LANE + '/', join('feed', 'memory-lane.co.kr', url.split('/').filter(Boolean).pop().slice(0, 80), '1')) : null;
        const statements = [
            [`INSERT OR IGNORE INTO 게시글 (주소, 도메인, "글 ID", "출처 주소", 분류, 제목, "정규화 제목", 작성자, "글 날짜", "찾은 날")
                VALUES (?, 'memory-lane.co.kr', ?, ?, 'AV판매순위', ?, ?, '메모리레인', ?, ?)`,
                [url, url.split('/').filter(Boolean).pop(), url, title, title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(), ranking.date, today]],
            [`UPDATE 게시글 SET 상태 = '읽음', "읽은 날" = ?, "대표 이미지" = COALESCE(NULLIF(?, ''), "대표 이미지"), "이미지 수" = ? WHERE 주소 = ?`,
                [today, cover?.path || '', cover ? 1 : 0, url]],
        ];
        let gallery = 0;
        let ranks = 0;
        for (const entry of ranking.entries) {
            const ja = entry.ja ? known.get(entry.ja) || entry.ja : onlyKorean(entry.ko);
            if (byWork && entry.code) {
                statements.push(['INSERT OR IGNORE INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES (?, \'품번\', ?)', [url, entry.code]]);
            }
            const value = byWork ? entry.code : ja;
            if (value) {
                ranks++;
                statements.push([`INSERT OR REPLACE INTO 순위_기록 ("출처 주소", 종류, 값, 순위, 출처, 기간, 코멘트, 날짜) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                    [url, byWork ? '품번' : '배우', value, entry.rank, ranking.source, ranking.period, entry.comment, ranking.date]]);
            }
            if (!ja) continue;
            statements.push(['INSERT OR IGNORE INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES (?, \'배우\', ?)', [url, ja]]);
            if (!entry.ja) continue;
            statements.push([fillEmpty('배우정보_프로필', 'ja', ['ko', '로마자', '데뷔일', '생년월일', '키', '쓰리사이즈', '"출처 주소"']), [
                entry.ja, entry.ko, entry.roman, entry.debut, entry.birth, entry.height, entry.sizes, url]]);
            statements.push([fillEmpty('배우정보', 'ja', ['ko', 'sizes', '생년월일']), [entry.ja, entry.ko, entry.sizes, entry.birth]]);
            const shot = await actorImage(ja, url, '순위', entry.image, MEMORY_LANE + '/', ranking.date, saved, run);
            if (shot) statements.push(shot);
            // 갤러리 버튼이 있는 배우(1~10위)만, 배우마다 한 번 받는다.
            if (entry.comment && !galleries.has(ja) && ![...saved].some(key => key.startsWith(`${ja}\n`) && key.includes('#gallery/'))) {
                galleries.add(ja);
                for (const row of await galleryImages(run, ja, entry, saved)) {
                    statements.push(row);
                    gallery++;
                }
            }
        }
        await run(statements);
        // 이 글에서 새로 알게 된 배우를 다음 글이 쓴다.
        cache = null;
        return { ranks, gallery };
    }

    // 신인소개·배우추천·품번추천 글
    async function saveMemoryLanePost(run, { url, title: listTitle, category, thumbnail, ltx }) {
        const post = parseMemoryLanePost(await fetchText(url));
        const today = koreaToday();
        const title = post.title || listTitle;
        const id = url.split('/').filter(Boolean).pop();
        const known = new Map((await actorNames(run)).map(name => [name.ja, name.main || name.ja]));
        const saved = await savedImages(run);
        const summary = summarize && post.text ? await summarize(post.text).catch(() => '') : '';
        const cover = thumbnail ? await storeImage(run, thumbnail, MEMORY_LANE + '/', join('feed', 'memory-lane.co.kr', id.slice(0, 80), '1')) : null;
        const statements = [
            [`INSERT OR IGNORE INTO 게시글 (주소, 도메인, "글 ID", "출처 주소", 분류, 제목, "정규화 제목", 작성자, "글 날짜", LTX, "찾은 날")
                VALUES (?, 'memory-lane.co.kr', ?, ?, ?, ?, ?, '메모리레인', ?, ?, ?)`,
                [url, id, url, category, title, title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(), post.date, ltx ? 'LTX' : '', today]],
            [`UPDATE 게시글 SET 상태 = '읽음', "읽은 날" = ?, 요약 = COALESCE(NULLIF(?, ''), 요약),
                "대표 이미지" = COALESCE(NULLIF(?, ''), "대표 이미지"), "이미지 수" = ? WHERE 주소 = ?`,
                [today, summary, cover?.path || '', cover ? 1 : 0, url]],
        ];
        const tag = (kind, value) => statements.push(['INSERT OR IGNORE INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES (?, ?, ?)', [url, kind, value]]);
        for (const code of post.codes) tag('품번', code);
        for (const actor of post.actors) {
            const ja = known.get(actor.ja) || actor.ja;
            tag('배우', ja);
            statements.push([fillEmpty('배우정보_프로필', 'ja', ['ko', '로마자', '데뷔일', '생년월일', '키', '쓰리사이즈', '"출처 주소"']), [
                actor.ja, actor.ko, actor.roman, actor.debut, actor.birth, actor.height, actor.sizes, url]]);
            statements.push([fillEmpty('배우정보', 'ja', ['ko', 'sizes', '생년월일']), [actor.ja, actor.ko, actor.sizes, actor.birth]]);
            const shot = await actorImage(ja, url, '글', actor.image, MEMORY_LANE + '/', post.date, saved, run);
            if (shot) statements.push(shot);
        }
        await run(statements);
        cache = null;
        return { actors: post.actors.length };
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
                const key = `${link}#gallery/${i + 1}`;
                const row = await actorImage(ja, key, '갤러리', src, MEMORY_LANE + '/', '', saved, run);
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
        await run([...await columnChanges(run), ...actorSchema]);
        let urls = [KSK + path];
        if (list) {
            const first = parseKskList(await fetchText(KSK + path), KSK + path);
            const found = new Set(first.urls);
            for (let page = 2; page <= first.lastPage; page++) {
                for (const link of parseKskList(await fetchText(`${KSK}${path}page/${page}/`), KSK + path).urls) found.add(link);
            }
            urls = [...found];
        }
        const [read] = await run([[`SELECT 주소 FROM 게시글 WHERE 도메인 = ? AND "읽은 날" IS NOT NULL`, [new URL(KSK).hostname]]]);
        const done = new Set(values(read).map(([address]) => address));
        const result = { found: urls.length, read: 0, skipped: 0, failed: [], actors: 0, sns: 0 };
        const todo = urls.filter(address => again === true || !done.has(address));
        result.skipped = urls.length - todo.length;
        await mapLimit(todo, PUBLIC_LIMIT, async address => {
            try {
                const counts = await saveKskPost(run, address);
                result.read++;
                result.actors += counts.actors;
                result.sns += counts.sns;
            } catch (err) {
                result.failed.push({ url: address, error: err.message });
            }
        });
        if (result.actors) cache = null;
        return result;
    }

    async function saveKskPost(run, url) {
        const post = parseKskPost(await fetchText(url));
        if (!post.title) throw new Error('글 제목을 찾지 못했습니다.');
        const id = new URL(url).pathname.split('/').filter(Boolean).pop();
        const domain = new URL(KSK).hostname;
        const today = koreaToday();
        const known = new Map((await actorNames(run)).map(name => [name.ja, name.main || name.ja]));
        const summary = summarize ? await summarize(post.text).catch(() => '') : '';
        const image = post.image && URL.canParse(post.image) && new URL(post.image).origin === KSK
            ? await storeImage(run, post.image, KSK + '/', join('feed', domain, id, '1')) : null;
        const imagePath = image?.path || '';

        const normalized = post.title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
        const statements = [
            [`INSERT OR IGNORE INTO 게시글 (주소, 도메인, "글 ID", "출처 주소", 분류, 제목, "정규화 제목", 작성자, "글 날짜", "찾은 날")
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [url, domain, id, url, post.category, post.title, normalized, 'The JAV Actress Wire', post.date, today]],
            [`UPDATE 게시글 SET 상태 = '읽음', "읽은 날" = ?, 요약 = COALESCE(NULLIF(?, ''), 요약),
                "대표 이미지" = COALESCE(NULLIF(?, ''), "대표 이미지"), "이미지 수" = ? WHERE 주소 = ?`,
                [today, summary, imagePath, image ? 1 : 0, url]],
        ];
        const tag = (kind, value) => statements.push(['INSERT OR IGNORE INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES (?, ?, ?)', [url, kind, value]]);
        for (const code of post.codes) tag('품번', code);
        let sns = 0;
        const saved = await savedImages(run);
        for (const actor of post.actors) {
            const ja = known.get(actor.ja) || actor.ja;
            // 이 글의 대표 이미지: 배우 부분의 X 게시물 사진, 없으면 단독 글의 대표 이미지. 프로필 사진은 X 작성자 사진.
            let photo = '';
            for (const tweet of actor.tweets.slice(0, 3)) {
                const found = await tweetImages(tweet);
                if (!photo) photo = found.photo;
                if (found.profile) {
                    const profile = await actorImage(ja, 'profile', '프로필', found.profile, 'https://x.com/', today, saved, run);
                    if (profile) statements.push(profile);
                }
                if (photo) break;
            }
            const single = post.actors.length === 1 && image ? imagePath : '';
            const shot = await actorImage(ja, url, photo ? 'SNS' : '글', photo || single, photo ? 'https://x.com/' : KSK + '/', post.date, saved, run);
            if (shot) statements.push(shot);
            tag('배우', ja);
            statements.push([fillEmpty('배우정보_프로필', 'ja', ['ko', '로마자', '데뷔일', '레이블', '소속사', '생년월일', '출신지', '키', '쓰리사이즈', '"출처 주소"']), [
                actor.ja, actor.ko, actor.roman, actor.debut, actor.label, actor.agency, actor.birth, actor.home, actor.height, actor.sizes, url,
            ]]);
            statements.push(['UPDATE 배우정보_프로필 SET 갱신일 = ? WHERE ja = ?', [today, actor.ja]]);
            statements.push([fillEmpty('배우정보', 'ja', ['ko', 'sizes', '생년월일']), [actor.ja, actor.ko, actor.sizes, actor.birth]]);
            for (const link of actor.sns) {
                sns++;
                statements.push([`INSERT OR IGNORE INTO 배우정보_SNS (ja, 종류, 계정, 주소, 구분, "출처 주소", "처음 본 날")
                    VALUES (?, ?, ?, ?, ?, ?, ?)`, [actor.ja, link.kind, link.account, link.url, link.role, url, today]]);
            }
        }
        await run(statements);
        return { actors: post.actors.length, sns };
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
        const statements = [...schema];
        const inserts = rows.map(post => addPost(statements, post, url, matchActors(post.title, names)));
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
        const changes = await columnChanges(run);
        const lookup = ['SELECT "읽은 날", "이미지 수" FROM 게시글 WHERE 주소 = ?', [url]];
        const tags = ['SELECT 종류, 값 FROM 게시글_태그 WHERE "게시글 주소" = ? ORDER BY rowid', [url]];
        const results = await run([...changes, lookup, tags]);
        const [read, count] = values(results.at(-2))[0] ?? [];
        if (read && again !== true) {
            const stored = values(results.at(-1));
            const list = kind => stored.filter(([type]) => type === kind).map(row => row[1]);
            return { url, images: Number(count), saved: 0, failed: 0, codes: list('품번'), actors: list('배우') };
        }

        const names = await actorNames(run);
        const post = parseKonePost(await fetchPage(url, 'a[href="/saved"], a[href*="/account/signin"]'));
        const codes = extractCodes(post.title);
        const actors = matchActors(post.title, names);
        const statements = [];
        addPost(statements, { ...post, url, id, codes, time: post.date, ltx: /ltx/i.test(post.title) }, url, actors);
        const inserted = await run([...statements, lookup]);
        if (!inserted.at(-1).rows.length) return { url, images: 0, saved: 0, failed: 0, codes, actors };

        const images = post.images.slice(0, 20);
        const paths = [];
        for (const src of images) {
            const stored = await storeImage(run, src, 'https://kone.gg/', join('feed', 'kone.gg', id, String(paths.length + 1)));
            if (!stored) continue;
            // 새로 받은 파일만 품번 폴더에 백업한다(같은 이미지는 한 번만).
            if (stored.bytes) {
                for (const code of codes.length ? codes : ['_품번없음']) {
                    await save(join(backupDir, code, `kone_${id}_${stored.path.split(/[\\/]/).pop()}`), stored.bytes);
                }
            }
            paths.push(stored.path);
        }
        await run([[`UPDATE 게시글 SET "대표 이미지" = ?, "이미지 수" = ?, "읽은 날" = ?, 상태 = '읽음',
            "글 날짜" = COALESCE(NULLIF(?, ''), "글 날짜") WHERE 주소 = ?`,
            [paths[0] ?? '', paths.length, koreaToday(), post.date, url]]]);
        const result = { url, images: images.length, saved: paths.length, failed: images.length - paths.length, codes, actors };
        const works = describeWork ? await saveWorks(run, url, codes, describeWork) : [];
        if (works.length) cache = null;   // 새로 더한 배우를 다음 글에서 찾게 한다.
        // 이 글에 나온 배우마다 글의 첫 이미지를 대표 이미지로 둔다.
        const named = new Set([...actors, ...works.flatMap(work => work.cast.map(actor => actor.ja).filter(Boolean))]);
        if (paths[0] && named.size) {
            const saved = await savedImages(run);
            const rows = [];
            for (const ja of named) {
                const row = await actorImage(ja, url, '글', paths[0], '', post.date.slice(0, 10), saved, run);
                if (row) rows.push(row);
            }
            if (rows.length) await run(rows);
        }
        return describeWork ? { ...result, works } : result;
    }
    return { collectPage, collectPost, collectKsk, collectRanking, saveSites };
}

// 빈 칸만 채운다. 이미 값이 있으면 그대로 둔다(바뀐 값은 동기화가 맡음).
const fillEmpty = (table, key, columns) => `INSERT INTO ${table} (${[key, ...columns].join(', ')})
    VALUES (${[key, ...columns].map(() => '?').join(', ')})
    ON CONFLICT(${key}) DO UPDATE SET ${columns.map(c => `${c} = CASE WHEN ${table}.${c} = '' THEN excluded.${c} ELSE ${table}.${c} END`).join(', ')}`;

async function saveWorks(run, url, codes, describeWork) {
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
            statements.push(['INSERT OR IGNORE INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES (?, \'배우\', ?)', [url, ja]]);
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

// 로그인이 필요 없는 공개 페이지
async function fetchText(url) {
    const response = await fetch(url, { headers: { 'User-Agent': AGENT }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.text();
}

async function download(src, referer = 'https://kone.gg/') {
    const response = await fetch(src, {
        headers: { 'User-Agent': AGENT, Referer: referer },
        redirect: 'error', signal: AbortSignal.timeout(15000),
    });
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
