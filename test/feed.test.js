import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createFeed } from '../web/feed.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const url = 'https://kone.gg/s/pornvideo?q=title%3Altx';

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

const row = (id, title, category = 'AV') => `<a href="/s/pornvideo/${id.repeat(22)}?q=x">
    <div class="hidden md:block"><div title="${title}" class="md:grid">
        <div>${category}</div><div>${title}</div><div>작성자</div><div>12:30</div><div>5</div><div>2</div>
    </div></div></a>`;

let dir, db;
afterEach(() => {
    vi.unstubAllGlobals();
    db?.close();
    db = null;
    if (dir) rmSync(dir, { recursive: true, force: true });
});

function setup(fetchPage, settings = 'TURSO_URL=libsql://sample.turso.io\nTURSO_TOKEN=test') {
    dir = mkdtempSync(join(tmpdir(), 'feed-'));
    const envFile = join(dir, 'settings');
    writeFileSync(envFile, settings);
    db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT, main TEXT)');
    vi.stubGlobal('fetch', fakeTurso(db));
    return createFeed({ envFile, fetchPage, dataDir: dir, backupDir: join(dir, 'backup') });
}

it('공지와 중복을 빼고 새 글에만 태그를 붙인다', async () => {
    const html = row('a', '공지', '🔔공지') + row('b', 'LTX MIDE 594 + STARS-147') + row('c', '기타');
    const fetchPage = vi.fn().mockResolvedValue(html);
    const { collectPage } = setup(fetchPage);
    expect(await collectPage({ url })).toMatchObject({
        page: 1, lastPage: 1, found: 2, added: 2, skipped: 0, newOnPage: [{ category: 'AV' }, { title: '기타' }],
    });
    expect(fetchPage).toHaveBeenCalledWith(url + '&p=1', 'a[href="/saved"], a[href*="/account/signin"]');
    expect(await collectPage({ url })).toMatchObject({ added: 0, skipped: 2, newOnPage: [] });
    fetchPage.mockResolvedValue(row('d', 'ltx   mide 594 + stars-147') + row('c', 'LTX KTB-104'));
    expect(await collectPage({ url, page: 2 })).toMatchObject({ added: 0, skipped: 2 });
    expect(db.prepare('SELECT 종류, 값 FROM 게시글_태그 ORDER BY 값').all()).toEqual([
        { 종류: '품번', 값: 'MIDE-594' }, { 종류: '품번', 값: 'STARS-147' },
    ]);
    expect(db.prepare('SELECT 제목, 상태 FROM 게시글 ORDER BY 주소').all()).toEqual([
        { 제목: 'LTX MIDE 594 + STARS-147', 상태: '새 글' }, { 제목: '기타', 상태: '새 글' },
    ]);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(db.prepare('SELECT 품번, 속성 FROM 품번_속성 ORDER BY 품번').all()).toEqual([
        { 품번: 'MIDE-594', 속성: 'LTX' }, { 품번: 'STARS-147', 속성: 'LTX' },
    ]);
});

it('태그 저장 실패 시 페이지 전체를 되돌린다', async () => {
    const { collectPage } = setup(async () => row('a', '글') + row('b', 'LTX ABC-123'));
    db.exec('CREATE TABLE 게시글_태그 (주소 TEXT, 종류 TEXT, 값 TEXT CHECK (0))');
    await expect(collectPage({ url })).rejects.toThrow(/CHECK/);
    expect(db.isTransaction).toBe(false);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='게시글'").get()).toBeUndefined();
});

it('로그인 요청을 전달한다', async () => {
    const { collectPage } = setup(async () => '');
    await expect(collectPage({ url })).rejects.toMatchObject({ site: 'kone' });
});

it('주소와 설정을 먼저 검사한다', async () => {
    const fetchPage = vi.fn();
    const { collectPage } = setup(fetchPage, '');
    await expect(collectPage({ url })).rejects.toThrow(/TURSO_URL/);
    await expect(collectPage({ url: 'https://kone.gg.example/' })).rejects.toThrow(/주소/);
    await expect(collectPage({ url, page: 0 })).rejects.toThrow(/페이지/);
    expect(fetchPage).not.toHaveBeenCalled();
});

it('한글 띄어쓰기와 일본어 별명을 대표 이름으로 합친다', async () => {
    const { collectPage } = setup(async () => row('a', '야마기시아야카 山岸逢花') +
        row('b', '야마 기시 아야카'.normalize('NFD')) + row('c', '別名') + row('d', '가나'));
    db.exec(`INSERT INTO 배우정보 VALUES ('山岸逢花','야마기시 아야카',NULL), ('別名','','山岸逢花'), ('短','가나','')`);
    await collectPage({ url });
    expect(db.prepare("SELECT 값 FROM 게시글_태그 WHERE 종류='배우'").all()).toEqual(Array(3).fill({ 값: '山岸逢花' }));
});

it('이미지 20개까지 시도하고 각 품번에 백업한 뒤 읽은 글은 건너뛴다', async () => {
    const id = 'a'.repeat(22);
    const address = 'https://kone.gg/s/pornvideo/' + id;
    const imgs = Array.from({ length: 21 }, (_, i) => `<img src="https://gimel.mittere.io/${i}?v=x">`).join('');
    const fetchPage = vi.fn().mockResolvedValue(`<article><header><h1>ltx ABC-123 DEF-456</h1></header>${imgs}</article>`);
    const { collectPost } = setup(fetchPage);
    const turso = fetch;
    const image = vi.fn(async src => {
        const type = ['image/webp', 'text/html', 'image/jpeg'][Number(new URL(src).pathname.slice(1))];
        return new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': type || 'text/plain' } });
    });
    vi.stubGlobal('fetch', (src, init) => src.startsWith('https://gimel.') ? image(src, init) : turso(src, init));
    await expect(collectPost({ url: 'https://example.org/s/pornvideo/' + id })).rejects.toThrow(/주소/);
    expect(await collectPost({ url: address + '?q=x' })).toEqual({
        url: address, images: 20, saved: 2, failed: 18, codes: ['ABC-123', 'DEF-456'], actors: [],
    });
    for (const name of ['1.webp', '2.jpg']) {
        expect(readFileSync(join(dir, 'feed', 'kone.gg', id, name))).toEqual(Buffer.from([1, 2]));
        for (const code of ['ABC-123', 'DEF-456']) {
            expect(readFileSync(join(dir, 'backup', code, `kone_${id}_${name}`))).toEqual(Buffer.from([1, 2]));
        }
    }
    expect(db.prepare('SELECT * FROM 게시글').get()).toMatchObject({
        '대표 이미지': `feed/kone.gg/${id}/1.webp`, '이미지 수': 2, '읽은 날': expect.stringMatching(/^20/), 상태: '읽음',
    });
    expect(await collectPost({ url: address })).toMatchObject({ saved: 0, images: 2 });
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(image).toHaveBeenCalledTimes(20);
    await collectPost({ url: address, again: true });
    expect(image).toHaveBeenCalledTimes(40);
});

it('목록에서 찾은 품번 없는 글도 읽고 크기 제한을 넘긴 이미지는 제외한다', async () => {
    const id = 'b'.repeat(22);
    const fetchPage = vi.fn().mockResolvedValueOnce(row('b', '기타')).mockResolvedValue(`
        <main><header><h1>기타</h1></header><article>
        <img src="https://gimel.mittere.io/big"><img src="https://gimel.mittere.io/small"></article></main>`);
    const { collectPage, collectPost } = setup(fetchPage);
    await collectPage({ url });
    const turso = fetch;
    vi.stubGlobal('fetch', (src, init) => {
        if (!src.startsWith('https://gimel.')) return turso(src, init);
        return new Response('png', { headers: {
            'Content-Type': 'image/png', 'Content-Length': src.endsWith('big') ? '16000000' : '3',
        } });
    });
    expect(await collectPost({ url: 'https://kone.gg/s/pornvideo/' + id })).toMatchObject({ saved: 1, failed: 1 });
    expect(readFileSync(join(dir, 'backup', '_품번없음', `kone_${id}_1.png`), 'utf8')).toBe('png');
    expect(db.prepare('SELECT 상태 FROM 게시글').all()).toEqual([{ 상태: '읽음' }]);
});
