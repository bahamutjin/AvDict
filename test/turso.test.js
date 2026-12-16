import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createRequire } from 'module';
import { createSheetSync, rowIds } from '../web/gsheet.js';
import { parseCsv, toCsv } from '../web/history.js';
import { tursoImport, tursoRequest, tursoTarget } from '../web/turso.js';

// Vitest 1이 node:sqlite를 import로 읽지 못해 require로 불러온다.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const TARGET = 'https://avdict-test.aws-ap-northeast-1.turso.io';
const TOKEN = 'secret-token';

// Turso HTTP API(/v2/pipeline)를 흉내 내는 가짜 서버. 실제 SQLite(node:sqlite)에서 문장을 실행한다.
function fakeTurso() {
    const db = new DatabaseSync(':memory:');
    const requests = [];
    const value = (v) => (v === null ? { type: 'null' } : typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) });
    const fetch = vi.fn(async (url, init) => {
        if (init.headers.Authorization !== `Bearer ${TOKEN}`) return new Response('', { status: 401 });
        const body = JSON.parse(init.body);
        requests.push(body);
        const results = body.requests.map((request) => {
            if (request.type === 'close') return { type: 'ok', response: { type: 'close' } };
            try {
                const stmt = db.prepare(request.stmt.sql);
                const args = request.stmt.args.map(arg => arg.value);
                const cols = stmt.columns().map(col => ({ name: col.name, decltype: col.type }));
                const rows = cols.length ? stmt.all(...args).map(row => Object.values(row).map(value)) : (stmt.run(...args), []);
                return { type: 'ok', response: { type: 'execute', result: { cols, rows, affected_row_count: 0 } } };
            } catch (err) {
                return { type: 'error', error: { message: err.message } };
            }
        });
        // 실제 서버처럼 오류가 난 뒤의 문장도 결과를 돌려준다(여기서는 실행함). 트랜잭션은 열린 채로 남는다.
        return Response.json({ baton: 'b', base_url: null, results });
    });
    // 표 보기: 머리글이 첫 줄인 2차원 배열(_r 뺌, null은 '').
    const table = (name) => {
        const stmt = db.prepare(`SELECT * FROM "${name}" ORDER BY _r`);
        const header = stmt.columns().map(col => col.name).filter(n => n !== '_r');
        return [header, ...stmt.all().map(row => header.map(n => row[n] ?? ''))];
    };
    return { db, fetch, requests, table };
}

describe('tursoTarget', () => {
    it('libsql 주소를 https로 바꾸고, Turso와 이 PC 말고는 받지 않는다', () => {
        expect(tursoTarget('')).toBe('');
        expect(tursoTarget(undefined)).toBe('');
        expect(tursoTarget('libsql://avdict-jin.aws-ap-northeast-1.turso.io')).toBe('https://avdict-jin.aws-ap-northeast-1.turso.io');
        expect(tursoTarget(' https://avdict-jin.turso.io/ ')).toBe('https://avdict-jin.turso.io');
        expect(tursoTarget('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080');
        for (const bad of ['https://evil.com', 'https://turso.io.evil.com', 'http://avdict.turso.io', 'https://x.turso.io/v2/pipeline', 'http://10.0.0.1:8080']) {
            expect(() => tursoTarget(bad)).toThrow('TURSO_URL');
        }
    });
});

describe('tursoRequest (web/sheets.gs와 같은 규칙)', () => {
    let turso;
    const call = (args) => tursoRequest(TARGET, TOKEN, args, rowIds, { fetch: turso.fetch });
    beforeEach(() => { turso = fakeTurso(); });

    it('없는 시트를 읽으면 빈 목록이다', async () => {
        expect(await call({ name: '작업 이력' })).toEqual({ ok: true, url: 'https://app.turso.tech', rows: [] });
    });

    it('묶음: 받은 묶음의 줄만 고치거나 추가하고 남는 줄은 지우며, 다른 묶음과 열은 두다', async () => {
        await call({ body: { name: 'h', header: ['일시', '제목'], groups: { 1: [['1', '가'], ['1', '나']], 2: [['2', '다']] } } });
        turso.db.exec(`ALTER TABLE "h" ADD COLUMN "메모" TEXT; UPDATE "h" SET "메모" = '손으로 씀' WHERE "제목" = '다'`);
        const result = await call({ body: { name: 'h', header: ['일시', '제목', '저장'], groups: { 1: [['1', '가2', 'O']], 3: [['3', '라', '']] } } });
        expect(result).toMatchObject({ changed: 2, added: 1, removed: 1 });
        expect(turso.table('h')).toEqual([['일시', '제목', '메모', '저장'], ['1', '가2', '', 'O'], ['2', '다', '손으로 씀', ''], ['3', '라', '', '']]);
        expect((await call({ name: 'h' })).rows).toEqual(turso.table('h'));
    });

    it('줄 ID: 바뀐 칸만 쓰고, 없는 줄은 붙이며, 줄을 지우지 않는다', async () => {
        await call({ body: { name: 'a', header: ['ja', 'ko', 'sizes'], key: 'ja', changes: [
            { id: '葵\u00010', values: { ja: '葵', ko: '아오이', sizes: 'B85' } },
            { id: '葵\u00011', values: { ja: '葵', ko: '아오이', sizes: 'B88' } },
            { id: '凛\u00010', values: { ja: '凛', ko: '린' } },
        ] } });
        const result = await call({ body: { name: 'a', header: ['ja', 'ko', 'sizes', '생년월일'], key: 'ja', changes: [
            { id: '葵\u00011', values: { ko: '아오이', sizes: 'B90', 생년월일: '1990' } },
            { id: '楓\u00010', values: { ja: '楓', ko: '카에데' } },
        ] } });
        expect(result).toMatchObject({ changed: 2, added: 1, removed: 0 });
        expect(turso.table('a')).toEqual([['ja', 'ko', 'sizes', '생년월일'], ['葵', '아오이', 'B85', ''], ['葵', '아오이', 'B90', '1990'], ['凛', '린', '', ''], ['楓', '카에데', '', '']]);
    });

    it('웹 화면에서 숫자나 빈 값(NULL)을 넣어도 글자로 읽는다', async () => {
        await call({ body: { name: 'a', header: ['ja', 'sizes'], key: 'ja', changes: [{ id: '葵\u00010', values: { ja: '葵', sizes: 'B85' } }] } });
        turso.db.exec(`ALTER TABLE "a" ADD COLUMN "키" TEXT; UPDATE "a" SET "sizes" = NULL, "키" = 160`);
        expect((await call({ name: 'a' })).rows).toEqual([['ja', 'sizes', '키'], ['葵', '', '160']]);
    });

    it('따옴표가 든 시트·열 이름과 값도 그대로 쓴다', async () => {
        await call({ body: { name: 'x"y', header: ['a"b', 'c'], groups: { "'=1": [["'=1", '"; DROP TABLE x; --']] } } });
        expect((await call({ name: 'x"y' })).rows).toEqual([['a"b', 'c'], ["'=1", '"; DROP TABLE x; --']]);
    });

    it('읽기부터 쓰기까지 한 트랜잭션이고, 쓰다 실패하면 되돌린다', async () => {
        await call({ body: { name: 'h', header: ['k', 'v'], groups: { 1: [['1', 'a']] } } });
        expect(turso.requests.at(-3).requests[0].stmt.sql).toBe('BEGIN IMMEDIATE');
        expect(turso.requests.at(-1).requests.map(r => r.stmt?.sql ?? r.type)).toEqual(['COMMIT', 'close']);
        await expect(call({ body: { name: 'h', header: ['k', 'v'], key: 'k', changes: [] } })).resolves.toMatchObject({ changed: 0 });
        await expect(call({ body: { name: 'h', header: ['v'], key: 'k', changes: [] } })).rejects.toThrow('k 열이 없습니다');
        turso.db.exec('CREATE TRIGGER no_b BEFORE INSERT ON "h" WHEN NEW."k" = \'2\' BEGIN SELECT RAISE(ABORT, \'막음\'); END');
        await expect(call({ body: { name: 'h', header: ['k', 'v'], groups: { 1: [['1', 'changed']], 2: [['2', 'b']] } } })).rejects.toThrow('막음');
        expect(turso.requests.at(-1).requests.map(r => r.stmt?.sql ?? r.type)).toEqual(['ROLLBACK', 'close']);
        expect(turso.table('h')).toEqual([['k', 'v'], ['1', 'a']]);
    });

    it('처음 옮기기: 줄 순서와 겹치는 일본어명을 그대로 넣고, 이미 줄이 있는 표에는 넣지 않는다', async () => {
        const sheet = [['ja', 'ko', '생년월일'], ['葵', '아오이', ''], ['凛', '린', '2000'], ['葵', '아오이 2', '']];
        const options = { fetch: turso.fetch };
        expect(await tursoImport(TARGET, TOKEN, '배우 정보', sheet, options)).toBe(3);
        expect((await call({ name: '배우 정보' })).rows).toEqual(sheet);
        await expect(tursoImport(TARGET, TOKEN, '배우 정보', sheet, options)).rejects.toThrow('이미 줄이 3개');
        await expect(tursoImport(TARGET, TOKEN, 'x', [['a', ''], ['1', '2']], options)).rejects.toThrow('2번째 열');
        await expect(tursoImport(TARGET, TOKEN, 'y', [['a', 'a']], options)).rejects.toThrow('2번째 열');
        expect(await tursoImport(TARGET, TOKEN, 'z', [], options)).toBe(0);
        const many = [['k'], ...Array.from({ length: 450 }, (_, i) => [String(i)])];
        expect(await tursoImport(TARGET, TOKEN, 'many', many, options)).toBe(450);
        expect(turso.table('many')).toEqual(many);
    });

    it('토큰이 틀리면 알려 준다', async () => {
        await expect(tursoRequest(TARGET, 'wrong', { name: 'h' }, rowIds, { fetch: turso.fetch })).rejects.toThrow('TURSO_TOKEN');
    });
});

describe('createSheetSync를 Turso로 (배우 정보 양방향)', () => {
    const NAME = '배우 정보';
    let dir;
    let env;
    let csv;
    let turso;
    let sync;
    const read = (file) => parseCsv(readFileSync(file, 'utf-8').replace(/^﻿/, ''));
    const write = (rows) => writeFileSync(csv, toCsv(Object.keys(rows[0]), rows));
    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-turso-'));
        env = join(dir, '.env');
        csv = join(dir, 'actress_sizes.csv');
        // SHEETS_URL이 함께 있어도 TURSO_URL을 쓴다.
        writeFileSync(env, `SHEETS_URL=https://script.google.com/macros/s/abc/exec\nTURSO_URL=libsql://avdict-test.aws-ap-northeast-1.turso.io\nTURSO_TOKEN=${TOKEN}\n`);
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이,B85\n凛,린,\n');
        turso = fakeTurso();
        vi.stubGlobal('fetch', turso.fetch);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        ({ sync } = createSheetSync(env, { [NAME]: csv }, { [NAME]: { write } }));
        expect(await sync()).toMatchObject({ ready: true, error: '', rows: { [NAME]: 2 }, sheet: 'https://app.turso.tech' });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        rmSync(dir, { recursive: true });
    });

    it('처음에 CSV를 올리고, 웹 화면에서 고친 칸은 CSV로, CSV에서 고친 칸은 Turso로 간다', async () => {
        expect(turso.fetch.mock.calls[0][0]).toBe(`${TARGET}/v2/pipeline`);
        expect(turso.table(NAME)).toEqual([['ja', 'ko', 'sizes'], ['葵', '아오이', 'B85'], ['凛', '린', '']]);
        turso.db.exec(`UPDATE "${NAME}" SET "sizes" = 'B80' WHERE "ja" = '凛'`);
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이 츠카사,B85\n凛,린,\n');
        expect(await sync()).toMatchObject({ error: '' });
        expect(read(csv)).toEqual([['ja', 'ko', 'sizes'], ['葵', '아오이 츠카사', 'B85'], ['凛', '린', 'B80']]);
        expect(turso.table(NAME)).toEqual([['ja', 'ko', 'sizes'], ['葵', '아오이 츠카사', 'B85'], ['凛', '린', 'B80']]);
    });

    it('토큰을 보낸 기록 파일에 남기지 않는다', () => {
        expect(readFileSync(join(dir, '.sheets-sent.json'), 'utf-8')).not.toContain(TOKEN);
        expect(JSON.parse(readFileSync(join(dir, '.sheets-sent.json'), 'utf-8')).target).toBe(TARGET);
    });
});
