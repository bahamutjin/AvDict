// 코네 글 저장 흐름(collectPost)에서 사진 글자 대조(checkImage)를 부르는지
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createFeed } from '../web/feed.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

// Turso HTTP API(pipeline)를 메모리 SQLite로 흉내 낸다(test/feed.test.js와 같음).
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

let dir, db;
afterEach(() => {
    vi.unstubAllGlobals();
    db?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
});

it('코네 글을 저장한 뒤 대표 이미지 글자 대조를 부르고, 실패해도 수집은 끝낸다', async () => {
    const id = 'f'.repeat(22);
    const fetchPage = vi.fn().mockResolvedValue('<article><header><h1>ABC-123</h1></header><img src="https://gimel.mittere.io/a"></article>');
    dir = mkdtempSync(join(tmpdir(), 'feed-'));
    writeFileSync(join(dir, 'settings'), 'TURSO_URL=libsql://sample.turso.io\nTURSO_TOKEN=test');
    db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT, main TEXT)');
    const turso = fakeTurso(db);
    vi.stubGlobal('fetch', (src, init) => (src.startsWith('https://gimel.')
        ? new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/png' } }) : turso(src, init)));
    const checkImage = vi.fn().mockRejectedValue(new Error('인식 실패'));
    const { collectPost } = createFeed({ envFile: join(dir, 'settings'), fetchPage, dataDir: dir, backupDir: join(dir, 'backup'), checkImage });
    expect(await collectPost({ url: 'https://kone.gg/s/pornvideo/' + id })).toMatchObject({ saved: 1, codes: ['ABC-123'] });
    expect(checkImage).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://kone.gg/s/pornvideo/' + id, image: join(dir, 'feed', 'kone.gg', id, '1.png') }));
    expect(await checkImage.mock.calls[0][0].query([['SELECT 값 FROM 게시글_태그']])).toEqual([[['ABC-123']]]);
});
