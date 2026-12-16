import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { extractCodes, koreaToday, parseKoneList, parseKonePost } from './kone.js';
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

export function createFeed({ envFile, fetchPage, dataDir, backupDir = join(homedir(), 'Documents') }) {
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
        const info = await run([...schema, ['PRAGMA table_info(게시글)']]);
        const columns = values(info.at(-1)).map(row => row[1]);
        const changes = [];
        for (const name of ['대표 이미지', '이미지 수', '읽은 날']) {
            if (!columns.includes(name)) changes.push([`ALTER TABLE 게시글 ADD COLUMN "${name}" ${name === '이미지 수' ? 'INTEGER' : 'TEXT'}`]);
        }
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
        const post = parseKonePost(await fetchPage(url, 'article img, article header, main > header, .post-header, .article-header, a[href*="/account/signin"]'));
        const codes = extractCodes(post.title);
        const actors = matchActors(post.title, names);
        const statements = [];
        addPost(statements, { ...post, url, id, codes, time: post.date, ltx: /ltx/i.test(post.title) }, url, actors);
        const inserted = await run([...statements, lookup]);
        if (!inserted.at(-1).rows.length) return { url, images: 0, saved: 0, failed: 0, codes, actors };

        const images = post.images.slice(0, 20);
        const paths = [];
        for (const src of images) {
            const image = await download(src).catch(() => null);
            if (!image) continue;
            const name = (paths.length + 1) + '.' + image.ext;
            const path = join('feed', 'kone.gg', id, name);
            await save(join(dataDir, path), image.bytes);
            for (const code of codes.length ? codes : ['_품번없음']) {
                await save(join(backupDir, code, `kone_${id}_${name}`), image.bytes);
            }
            paths.push(path);
        }
        await run([[`UPDATE 게시글 SET "대표 이미지" = ?, "이미지 수" = ?, "읽은 날" = ?, 상태 = '읽음',
            "글 날짜" = COALESCE(NULLIF(?, ''), "글 날짜") WHERE 주소 = ?`,
            [paths[0] ?? '', paths.length, koreaToday(), post.date, url]]]);
        return { url, images: images.length, saved: paths.length, failed: images.length - paths.length, codes, actors };
    }
    return { collectPage, collectPost };
}

async function save(path, bytes) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
}

async function download(src) {
    const response = await fetch(src, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', Referer: 'https://kone.gg/' },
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
