import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createFeed } from '../web/feed.js';
import { postFolder } from '../web/feed-view.js';
import { FFMPEG } from '../web/media.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

function fakeTurso(db) {
    const value = (v) => (v === null ? { type: 'null' } : typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) });
    function execute(statement) {
        const stmt = db.prepare(statement.sql);
        const args = statement.args.map(arg => arg.value);
        const cols = stmt.columns().map(col => ({ name: col.name, decltype: col.type }));
        const rows = cols.length ? stmt.all(...args).map(row => Object.values(row).map(value)) : (stmt.run(...args), []);
        return { cols, rows, affected_row_count: 0 };
    }
    function batch({ steps }) {
        const step_results = Array(steps.length).fill(null);
        const step_errors = Array(steps.length).fill(null);
        function matches(cond) {
            switch (cond.type) {
                case 'ok': return !!step_results[cond.step];
                case 'error': return !!step_errors[cond.step];
                case 'not': return !matches(cond.cond);
                case 'and': return cond.conds.every(matches);
                case 'or': return cond.conds.some(matches);
                case 'is_autocommit': return !db.isTransaction;
                default: throw new Error('알 수 없는 조건');
            }
        }
        steps.forEach(({ condition, stmt }, i) => {
            if (condition && !matches(condition)) return;
            try {
                step_results[i] = execute(stmt);
            } catch (err) {
                step_errors[i] = { message: err.message };
            }
        });
        return { step_results, step_errors };
    }
    return vi.fn(async (target, init) => {
        if (target !== 'https://sample.turso.io/v3/pipeline' || init.headers.Authorization !== 'Bearer test') {
            return new Response('', { status: 401 });
        }
        const [request, close] = JSON.parse(init.body).requests;
        const result = batch(request.batch);
        return Response.json({ results: [
            { response: { type: request.type, result } }, { response: close },
        ] });
    });
}

// 이토랜드 글 수집(web/feed.js collectBlog + web/media.js savePostMedia). 틀은 test/feed.test.js와 같다.
let dir, db;
afterEach(() => {
    vi.unstubAllGlobals();
    db?.close();
    db = null;
    if (dir) rmSync(dir, { recursive: true, force: true });
});

function setup(fetchPage, settings = 'TURSO_URL=libsql://sample.turso.io\nTURSO_TOKEN=test', describeWork, summarize, react, names = {}) {
    dir = mkdtempSync(join(tmpdir(), 'feed-'));
    const envFile = join(dir, 'settings');
    writeFileSync(envFile, settings);
    db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT, main TEXT)');
    vi.stubGlobal('fetch', fakeTurso(db));
    return createFeed({ envFile, fetchPage, dataDir: dir, backupDir: join(dir, 'backup'), describeWork, summarize, react, ...names });
}


const CDN = 'https://btcdn.etoland.co.kr';
const big = Buffer.alloc(40); big.write('RIFF', 0); big.write('WEBP', 8); big.write('VP8X', 12); big.writeUIntLE(799, 24, 3); big.writeUIntLE(599, 27, 3);
const other = Buffer.from(big); other[39] = 1;
const tiny = Buffer.from(big); tiny.writeUIntLE(87, 24, 3); tiny.writeUIntLE(30, 27, 3);

const hasFfmpeg = (() => { try { execFileSync(FFMPEG, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

it.runIf(hasFfmpeg)('이토랜드 글: 사진을 모두(작은 사진·배너 빼고) 받고, 동영상은 움짤 mp4로, 본문은 정보 줄만 요약에 넘긴다', async () => {
    const video = join(mkdtempSync(join(tmpdir(), 'vid-')), 'v.mp4');
    execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=1280x720:d=10', '-f', 'lavfi', '-i', 'sine=d=10', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', video]);
    const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(readFileSync(video)); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const clipUrl = `http://127.0.0.1:${server.address().port}/clip.mp4`;
    const address = 'https://etoland.co.kr/b/r_board/view/snos-517-x-9667819';
    const html = `<html><body><main><article><section><span>[AV]</span><h1>SNOS-517 아오이 스즈</h1><span class="nickname">가짜</span>
      <span>2026-12-17 (목) 05:42</span><span>조회 : 10</span></section><div class="view-content">
      <p>안녕하세요</p><p>품번: SNOS-517<br>출시일: 2026-12-09<br>제작사: S1</p><p>표정 연기가 좋다</p>
      <p>다운로드 <a href="https://mega.nz/x">메가</a> 비번 1234</p>
      <p><img data-src="${CDN}/static/media/r_board/a.webp"></p><p><img data-src="${CDN}/static/media/r_board/small.webp"></p>
      <p><img src="${CDN}/static/media/banner/top.jpg"></p><p><img data-src="${CDN}/static/media/r_board/b.webp"></p><p><img data-src="${CDN}/static/media/r_board/dup.webp"></p>
      <video src="${clipUrl}"></video></div></article></main></body></html>`;
    const summarize = vi.fn().mockResolvedValue('- 요약');
    const { collect, posts, image } = setup(vi.fn().mockResolvedValue(html), undefined, undefined, summarize);
    db.exec(`CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 쓰리사이즈 TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');
        DROP TABLE 배우정보; CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');`);
    const turso = fetch;
    const files = { 'a.webp': big, 'small.webp': tiny, 'b.webp': other, 'dup.webp': big };
    vi.stubGlobal('fetch', async (src, init) => {
        if (!String(src).startsWith(CDN)) return turso(src, init);
        const bytes = files[String(src).split('/').pop()];
        return bytes ? new Response(bytes, { headers: { 'content-type': 'image/webp' } }) : new Response('', { status: 404 });
    });
    const result = await collect({ url: address });
    server.close();
    expect(result).toMatchObject({ read: 1, failed: [], media: [{ url: address, saved: 3, small: 1, failed: 0, clips: 1, clipErrors: [] }] });
    const folder = 'feed/etoland.co.kr/snos-517-x-9667819';
    expect(readdirSync(join(dir, folder)).sort()).toEqual(['1.webp', '2.webp', '3.mp4']);
    expect(db.prepare('SELECT "대표 이미지" AS i, "이미지 수" AS n, 요약 AS s FROM 게시글').get()).toEqual({ i: `${folder}/1.webp`, n: 3, s: '- 요약' });
    expect(summarize).toHaveBeenCalledWith('품번: SNOS-517\n출시일: 2026-12-09\n제작사: S1\n표정 연기가 좋다');
    expect(db.prepare('SELECT 품번, 출시일, 제작사 FROM 작품_글정보').all()).toEqual([{ 품번: 'SNOS-517', 출시일: '2026-12-09', 제작사: 'S1' }]);
    expect(JSON.stringify(db.prepare('SELECT * FROM 게시글').all())).not.toMatch(/mega|1234/);
    // 카드·크게 보기 자료에 움짤이 들어가고, /feed/…mp4는 video/mp4로 준다.
    const page = await posts({ limit: 10 });
    expect(page.posts[0].images).toEqual([`${folder}/1.webp`, `${folder}/2.webp`, `${folder}/3.mp4`]);
    expect((await image(`${folder}/3.mp4`)).type).toBe('video/mp4');
    expect(await image(`${folder}/9.mp4`)).toBeNull();
}, 30000);

it('이토랜드 글: 주소 앞 80자가 같은 두 글은 다른 폴더에 저장하고, 예전 폴더에 저장한 글을 다시 읽으면 그 폴더를 계속 쓴다', async () => {
    const [one, two] = [1, 2].map(n => `https://etoland.co.kr/b/r_board/view/${'a'.repeat(80)}-${n}`);
    const page = name => `<main><section><h1>SNOS-517 아오이 스즈</h1><span>2026-12-17 (목) 05:42</span></section><div class="view-content"><p><img src="${CDN}/static/media/r_board/${name}"></p></div></main>`;
    const { collect } = setup(vi.fn(async url => page(url === one ? 'a.webp' : 'b.webp')));
    const turso = fetch;
    const files = { 'a.webp': big, 'b.webp': other };
    vi.stubGlobal('fetch', async (src, init) => (String(src).startsWith(CDN)
        ? new Response(files[String(src).split('/').pop()], { headers: { 'content-type': 'image/webp' } }) : turso(src, init)));
    const image = url => db.prepare('SELECT "대표 이미지" AS i FROM 게시글 WHERE 주소 = ?').get(url).i;
    for (const url of [one, two]) expect(await collect({ url })).toMatchObject({ read: 1, failed: [] });
    expect([image(one), image(two)]).toEqual([one, two].map(url => `${postFolder(url).folder}/1.webp`));
    expect(image(one)).not.toBe(image(two));

    // one을 예전 이름의 폴더에 저장한 글로 바꾸고, 사진이 바뀐 글을 다시 읽는다
    const { folder, old } = postFolder(one);
    rmSync(join(dir, folder), { recursive: true });
    mkdirSync(join(dir, old), { recursive: true });
    db.prepare('UPDATE 게시글 SET "대표 이미지" = ? WHERE 주소 = ?').run(`${old}/9.webp`, one);
    db.exec('DELETE FROM 이미지');
    expect(await collect({ url: one, again: true })).toMatchObject({ read: 1, failed: [] });
    expect(image(one)).toBe(`${old}/1.webp`);
}, 30000);
