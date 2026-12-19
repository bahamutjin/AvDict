import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import vm from 'vm';
import { createSheetSync, mergeTable, rowIds } from '../web/gsheet.js';
import { parseCsv, toCsv } from '../web/history.js';

const URL = 'https://script.google.com/macros/s/abc_-1/exec';

// web/sheets.gs를 실제로 실행할 가짜 스프레드시트. 칸에는 화면에 보이는 글자를 둔다. 줄을 지우는 함수는 없다.
function fakeBook() {
    const sheets = {};
    const writes = [];
    const makeSheet = (name) => {
        const cells = [];
        let maxRows = 3;
        let maxColumns = 2;
        const sheet = {
            cells,
            getLastRow: () => cells.reduce((last, row, i) => (row?.some(Boolean) ? i + 1 : last), 0),
            getLastColumn: () => Math.max(0, ...cells.map(row => (row || []).reduce((last, v, i) => (v ? i + 1 : last), 0))),
            // 사람이나 다른 프로그램이 칸을 넣으면 시트가 커진다.
            getMaxRows: () => Math.max(maxRows, sheet.getLastRow()),
            getMaxColumns: () => Math.max(maxColumns, sheet.getLastColumn()),
            insertRowsAfter: (_, n) => { maxRows = sheet.getMaxRows() + n; },
            insertColumnsAfter: (_, n) => { maxColumns = sheet.getMaxColumns() + n; },
            setFrozenRows: () => {},
            getRange(row, column, rows = 1, columns = 1) {
                if (row + rows - 1 > sheet.getMaxRows() || column + columns - 1 > sheet.getMaxColumns()) throw new Error('범위가 시트 밖입니다.');
                const set = (r, c, value) => {
                    cells[r] ??= [];
                    cells[r][c] = String(value).replace(/^'/, '');
                    writes.push([name, r + 1, c + 1]);
                };
                return {
                    getDisplayValues: () => Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (__, c) => cells[row - 1 + r]?.[column - 1 + c] ?? '')),
                    setValues: (values) => values.forEach((line, r) => line.forEach((value, c) => set(row - 1 + r, column - 1 + c, value))),
                    setValue: (value) => set(row - 1, column - 1, value),
                };
            },
        };
        return sheet;
    };
    const book = {
        getSheetByName: (name) => sheets[name] ?? null,
        insertSheet: (name) => (sheets[name] = makeSheet(name)),
        getUrl: () => 'https://docs.google.com/x',
    };
    const context = {
        SpreadsheetApp: { getActiveSpreadsheet: () => book, flush: () => {} },
        LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
        ContentService: { createTextOutput: (text) => ({ setMimeType: () => text }), MimeType: { JSON: 'json' } },
    };
    vm.createContext(context);
    vm.runInContext(readFileSync(new globalThis.URL('../web/sheets.gs', import.meta.url), 'utf-8'), context);
    // 시트를 표로 보기: 빈 줄과 끝의 빈 칸은 뺀다.
    const table = (name) => sheets[name].cells.map(row => [...(row || [])].map(v => v ?? '')).filter(row => row.some(Boolean))
        .map(row => row.slice(0, row.reduce((last, v, i) => (v ? i + 1 : last), 0)));
    // fetch 대신: 주소에 name이 있으면 doGet, 아니면 doPost.
    const fetch = vi.fn(async (url, init) => {
        const name = new globalThis.URL(url).searchParams.get('name');
        const text = init?.method === 'POST' ? context.doPost({ postData: { contents: init.body } }) : context.doGet({ parameter: { name } });
        return new Response(text);
    });
    return { sheets, writes, table, fetch, context, insertSheet: book.insertSheet };
}

it('sheets.gs: 머리글에 없던 열은 시트의 맨 뒤에 붙고 있던 칸은 그대로다(changes 모드)', () => {
    const { context, table } = fakeBook();
    const send = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ name: '포털-글', key: '키', ...body }) } }));
    send({ header: ['키', '제목'], changes: [{ id: 'a\u00010', values: { 키: 'a', 제목: '하나' } }, { id: 'b\u00010', values: { 키: 'b', 제목: '둘' } }] });
    expect(send({ header: ['키', '제목', '작품 구분'], changes: [{ id: 'a\u00010', values: { 키: 'a', 제목: '하나', '작품 구분': '단체작' } }] })).toMatchObject({ ok: true, changed: 1, added: 0 });
    expect(table('포털-글')).toEqual([['키', '제목', '작품 구분'], ['a', '하나', '단체작'], ['b', '둘']]);
});

describe('rowIds', () => {
    it('ja의 공백과 NFC를 맞추고 같은 ja 안의 순번을 붙이며, web/sheets.gs와 같게 계산한다', () => {
        const values = [' 葵 ', '葵', 'カ\u3099イ', 'ガイ', '', '　葵', '__proto__', '__proto__', undefined];
        const ids = rowIds(values);
        expect(ids).toEqual(['葵\u00010', '葵\u00011', 'ガイ\u00010', 'ガイ\u00011', '', '葵\u00012',
            '__proto__\u00010', '__proto__\u00011', '']);
        expect([...fakeBook().context.rowIds(values)]).toEqual(ids);
    });
});

describe('mergeTable', () => {
    const header = ['ja', 'ko', 'sizes'];

    it('한쪽만 바뀐 칸은 바뀐 값을, 양쪽이 바뀐 칸은 CSV 값을 쓴다', () => {
        const base = [header, ['葵', '아오이', ''], ['凛', '린', 'B80']];
        const local = [header, ['葵', '아오이 CSV', ''], ['凛', '린 CSV', 'B80']];
        const sheet = [header, ['葵', '아오이', 'B85'], ['凛', '린 시트', 'B80']];
        const merged = mergeTable({ local, sheet, base });
        expect(merged.rows).toEqual([{ ja: '葵', ko: '아오이 CSV', sizes: 'B85' }, { ja: '凛', ko: '린 CSV', sizes: 'B80' }]);
        expect(merged.changes).toEqual([{ id: '葵\u00010', values: { ko: '아오이 CSV' } }, { id: '凛\u00010', values: { ko: '린 CSV' } }]);
        expect(merged.table).toEqual([header, ['葵', '아오이 CSV', 'B85'], ['凛', '린 CSV', 'B80']]);
        expect(merged).toMatchObject({ pulled: 1, conflicts: [] });
    });

    it('CSV에 없는 열과 시트에만 있는 새 줄은 CSV로 받고, CSV에만 있는 새 줄은 시트에 보낸다', () => {
        const base = [header, ['葵', '아오이', '']];
        const local = [header, ['葵', '아오이', ''], ['楓', '카에데', '']];
        const sheet = [[...header, '생년월일'], ['葵', '아오이', '', '1990-01-01'], ['凛', '린', 'B80', '']];
        const merged = mergeTable({ local, sheet, base });
        expect(merged.rows).toEqual([
            { ja: '葵', ko: '아오이', sizes: '', 생년월일: '1990-01-01' },
            { ja: '楓', ko: '카에데', sizes: '', 생년월일: '' },
            { ja: '凛', ko: '린', sizes: 'B80', 생년월일: '' }]);
        expect(merged.changes).toEqual([{ id: '楓\u00010', values: { ja: '楓', ko: '카에데', sizes: '' } }]);
        expect(merged.table.at(-1)).toEqual(['楓', '카에데', '', '']);
    });

    it('줄을 지우지 않는다: 시트에서 사라진 줄은 다시 쓰고, CSV에서 사라진 줄은 가져오지 않는다', () => {
        const base = [header, ['葵', '아오이', ''], ['凛', '린', '']];
        const merged = mergeTable({ local: [header, ['葵', '아오이', '']], sheet: [header, ['凛', '린', '']], base });
        expect(merged.rows).toBeNull();
        expect(merged.changes).toEqual([{ id: '葵\u00010', values: { ja: '葵', ko: '아오이', sizes: '' } }]);
        expect(merged.table).toEqual([header, ['凛', '린', ''], ['葵', '아오이', '']]);
    });

    it('시트에 없는 열은 CSV 값이 있을 때만 쓰고, 그 열을 CSV에서 비우지 않는다', () => {
        const local = [[...header, 'memo'], ['葵', '아오이', '', '메모'], ['凛', '린', '', '']];
        const merged = mergeTable({ local, sheet: [header, ['葵', '아오이', ''], ['凛', '린', '']], base: local });
        expect(merged.rows).toBeNull();
        expect(merged.changes).toEqual([{ id: '葵\u00010', values: { memo: '메모' } }]);
    });

    it('표기만 다른 ja(공백, NFD)는 같은 줄로 보고, 같은 배우의 여러 줄은 순서로 짝짓는다', () => {
        const nfd = 'カ\u3099イ';
        const base = [header, ['葵', '아오이', 'B80'], ['葵', '아오이', 'B85'], [nfd.normalize('NFC'), '', '']];
        const local = [header, ['葵 ', '아오이', 'B80'], ['葵', '아오이', 'B86'], [nfd, '', '']];
        const sheet = [header, ['葵', '아오이 츠카사', 'B80'], ['葵', '아오이', 'B85'], [nfd.normalize('NFC'), '바이', '']];
        const merged = mergeTable({ local, sheet, base });
        expect(merged.rows).toEqual([{ ja: '葵 ', ko: '아오이 츠카사', sizes: 'B80' }, { ja: '葵', ko: '아오이', sizes: 'B86' }, { ja: nfd, ko: '바이', sizes: '' }]);
        expect(merged.changes).toEqual([{ id: '葵\u00011', values: { sizes: 'B86' } }]);
    });

    it('첫 동기화는 빈 칸 채우기와 새 줄 추가만 하고 값이 다른 칸은 목록으로 돌려주며, 다음에는 CSV 값을 쓴다', () => {
        const local = [header, ['葵', '아오이', ''], ['凛', '린', 'B80'], ['楓', '카에데', '']];
        const sheet = [header, ['葵', '', 'B85'], ['凛', '린', 'B82'], ['椿', '츠바키', '']];
        const first = mergeTable({ local, sheet, base: null });
        expect(first.rows).toEqual([{ ja: '葵', ko: '아오이', sizes: 'B85' }, { ja: '凛', ko: '린', sizes: 'B80' },
            { ja: '楓', ko: '카에데', sizes: '' }, { ja: '椿', ko: '츠바키', sizes: '' }]);
        expect(first.changes).toEqual([{ id: '葵\u00010', values: { ko: '아오이' } }, { id: '楓\u00010', values: { ja: '楓', ko: '카에데', sizes: '' } }]);
        expect(first.conflicts).toEqual([{ ja: '凛', nth: 0, column: 'sizes', csv: 'B80', sheet: 'B82' }]);
        expect(first.table[2]).toEqual(['凛', '린', 'B82']);   // 덮지 않았다.

        const next = mergeTable({ local: [header, ...first.rows.map(row => header.map(name => row[name]))], sheet: first.table, base: first.table });
        expect(next.changes).toEqual([{ id: '凛\u00010', values: { sizes: 'B80' } }]);
        expect(next.rows).toBeNull();
    });
});

describe('대표 이름(main)이 서로를 가리키지 않게', () => {
    const table = (a, b) => [['ja', 'ko', 'sizes', 'main'], ['A', '가', '', a], ['B', '가', '', b]];

    it('첫 동기화: CSV는 A→B, 시트는 B→A면 시트의 대표로 통일한다', () => {
        const merged = mergeTable({ local: table('B', ''), sheet: table('', 'A'), base: null });
        expect(merged.rows.map(row => row.main)).toEqual(['', 'A']);
        expect(merged.table).toEqual(table('', 'A'));
    });

    it('두 번째부터: 두 쪽이 다르게 묶었으면 CSV의 대표로 통일한다', () => {
        const merged = mergeTable({ local: table('B', ''), sheet: table('', 'A'), base: table('', '') });
        expect(merged.table).toEqual(table('B', ''));
        expect(merged.rows.map(row => row.main)).toEqual(['B', '']);
        expect(merged.changes).toEqual([{ id: 'A\u00010', values: { main: 'B' } }, { id: 'B\u00010', values: { main: '' } }]);
    });

    it('한쪽에서 서로 가리키던 것을 풀면 그대로 반영하고, 양쪽 모두 서로 가리키면 건드리지 않는다', () => {
        const loop = table('B', 'A');
        expect(mergeTable({ local: loop, sheet: table('B', ''), base: loop }).rows.map(row => row.main)).toEqual(['B', '']);
        expect(mergeTable({ local: table('B', ''), sheet: loop, base: loop }).table).toEqual(table('B', ''));
        expect(mergeTable({ local: loop, sheet: loop, base: loop })).toMatchObject({ rows: null, changes: [], table: loop });
    });
});

describe('배우 표 우선순위', () => {
    const cup = 'B85(C컵)-W60-H90';
    const plain = 'B85-W60-H90';
    const other = 'B86-W60-H90';

    it('어느 쪽에서 이름을 지워도 복원하고, 둘 다 고치면 CSV 이름을 쓴다', () => {
        const names = (...list) => [['ja', 'ko', 'sizes'], ...list.map(ko => ['葵', ko, ''])];
        const merged = mergeTable({
            local: names('', '나', '다'), sheet: names('가', '', '라'), base: names('가', '나', '마'),
        });
        expect(merged.table).toEqual(names('가', '나', '다'));
        expect(merged.rows.map(row => row.ko)).toEqual(['가', '나', '다']);
        expect(merged.pulled).toBe(1);
        expect(merged.changes.map(change => change.values)).toEqual([{ ko: '나' }, { ko: '다' }]);
    });

    it.each([
        ['CSV에서 컵 삭제', plain, cup, cup, true],
        ['시트에서 컵 삭제', cup, plain, cup, false],
        ['양쪽 변경', plain, cup, other, true],
        ['첫 동기화', cup, plain, null, false],
        ['일반 치수와 기타', '미상', plain, null, true],
        ['같은 등급에서 시트만 변경', plain, other, plain, true],
        ['같은 등급에서 양쪽 변경', plain, other, '', false],
    ])('%s: 출처와 갱신일, 사용 여부도 치수를 따른다', (_, mine, theirs, before, pull) => {
        const header = ['ja', 'ko', 'source', 'updated', 'used', 'sizes'];
        const table = (sizes, tag) => [header, ['葵', '아오이', tag, tag, tag, sizes]];
        const local = table(mine, 'L');
        const sheet = table(theirs, 'S');
        const base = before === null ? null : table(before, pull ? 'S' : 'L');
        const winner = pull ? sheet : local;
        expect(mergeTable({ local, sheet, base })).toEqual({
            table: winner, pulled: pull ? 4 : 0, conflicts: [],
            rows: pull ? [{ ja: '葵', ko: '아오이', source: 'S', updated: 'S', used: 'S', sizes: theirs }] : null,
            changes: pull ? [] : [{ id: '葵\u00010', values: { source: 'L', updated: 'L', used: 'L', sizes: mine } }],
        });
    });

    it('첫 동기화에서 같은 등급의 치수가 충돌하면 출처와 갱신일, 사용 여부를 유지한다', () => {
        const header = ['ja', 'ko', 'sizes', 'source', 'updated', 'used'];
        const local = [header, ['葵', '', plain, '', '오늘', 'true']];
        const sheet = [header, ['葵', '', other, 'S', '', 'false']];
        const merged = mergeTable({ local, sheet, base: null });
        expect(merged.conflicts).toEqual([{ ja: '葵', nth: 0, column: 'sizes', csv: plain, sheet: other }]);
        expect(merged).toMatchObject({ rows: null, changes: [], pulled: 0 });
        expect(merged.table).toEqual(sheet);
    });

    it('ko가 없는 표는 컵을 지운 변경도 반영한다', () => {
        const local = [['ja', 'sizes'], ['葵', cup]];
        const sheet = [['ja', 'sizes'], ['葵', plain]];
        expect(mergeTable({ local, sheet, base: local }).rows).toEqual([{ ja: '葵', sizes: plain }]);
    });
});

describe('createSheetSync', () => {
    let dir;
    let env;
    let files;
    const bodies = () => fetch.mock.calls.map(([, { body }]) => JSON.parse(body));
    const answer = (make) => vi.stubGlobal('fetch', vi.fn(async () => make()));
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-sheet-'));
        env = join(dir, '.env');
        files = { 이력: join(dir, 'a.csv'), 배우: join(dir, 'b.csv') };
        writeFileSync(env, `SHEETS_URL=${URL}\n`);
        writeFileSync(files.이력, '﻿일시,제목,메모\r\n2026,"쉼표, ""따옴표""\n줄",\'=1+1\r\n2027,짧은 줄\r\n');
        writeFileSync(files.배우, 'ja,ko\n葵,아오이\n');
        answer(() => Response.json({ ok: true, version: 3, url: 'https://docs.google.com/x' }));
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        rmSync(dir, { recursive: true });
    });

    it('CSV를 해석해 첫 열 값별로 묶어 보내고, 바뀐 묶음만 다시 보낸다', async () => {
        const { sync } = createSheetSync(env, files);
        expect(await sync()).toMatchObject({ ready: true, rows: { 이력: 2, 배우: 1 }, error: '', sheet: 'https://docs.google.com/x' });
        expect(fetch.mock.calls[0][0]).toBe(URL);
        expect(bodies()).toEqual([
            { name: '이력', header: ['일시', '제목', '메모'], groups: { 2026: [['2026', '쉼표, "따옴표"\n줄', '=1+1']], 2027: [['2027', '짧은 줄', '']] } },
            { name: '배우', header: ['ja', 'ko'], groups: { 葵: [['葵', '아오이']] } },
        ]);

        fetch.mockClear();
        writeFileSync(files.배우, 'ja,ko\n葵,아오이 츠카사\n葵,아오이\n楓,카에데\n');
        writeFileSync(files.이력, '');   // 비어 버린 파일로 시트를 지우지 않는다.
        await sync();
        expect(bodies()).toEqual([{ name: '배우', header: ['ja', 'ko'], groups: { 葵: [['葵', '아오이 츠카사'], ['葵', '아오이']], 楓: [['楓', '카에데']] } }]);

        fetch.mockClear();
        await sync();
        expect(fetch).not.toHaveBeenCalled();
        await sync(true);   // 다시 보내기는 모든 묶음을 보낸다.
        expect(bodies().map(({ name, groups }) => [name, Object.keys(groups)])).toEqual([['배우', ['葵', '楓']]]);
    });

    it('보낸 내용을 기억해 서버를 다시 켜도 바뀐 것만 보낸다', async () => {
        await createSheetSync(env, files).sync();
        fetch.mockClear();
        writeFileSync(files.배우, 'ja,ko\n葵,아오이\n楓,카에데\n');
        await createSheetSync(env, files).sync();
        expect(bodies()).toEqual([{ name: '배우', header: ['ja', 'ko'], groups: { 楓: [['楓', '카에데']] } }]);
    });

    it('양방향 시트는 묶음 대신 시트를 받아 합치고 바뀐 칸만 보낸다', async () => {
        answer(() => Response.json({ ok: true, version: 3, rows: [['ja', 'ko'], ['楓', '카에데']] }));
        const write = vi.fn();
        await createSheetSync(env, files, { 배우: { write } }).sync();
        expect(write).toHaveBeenCalledWith([{ ja: '葵', ko: '아오이' }, { ja: '楓', ko: '카에데' }]);
        expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([[URL, 'POST'], [`${URL}?name=${encodeURIComponent('배우')}`, undefined], [URL, 'POST']]);
        expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ name: '배우', key: 'ja', header: ['ja', 'ko'], changes: [{ id: '葵\u00010', values: { ja: '葵', ko: '아오이' } }] });
    });

    it('시트의 스크립트가 예전 버전이면 다시 배포하라고 알린다', async () => {
        answer(() => Response.json({ ok: false, error: 'TypeError' }));
        expect((await createSheetSync(env, files).sync()).error).toContain('새 버전으로 배포');
    });

    it('실패하면 알리고 5분 뒤 다시 보낸다', async () => {
        answer(() => new Response('<html>로그인</html>'));
        const { sync, report } = createSheetSync(env, files);
        expect((await sync()).error).toContain('모든 사용자');
        answer(() => Response.json({ ok: true, version: 3 }));
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        await sync();
        expect(report()).toMatchObject({ error: '', rows: { 이력: 2, 배우: 1 } });
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('주소가 없거나 Apps Script가 아니면 보내지 않는다', async () => {
        for (const line of ['', 'SHEETS_URL=https://example.com/exec', 'SHEETS_URL=https://script.google.com.example.com/macros/s/a/exec']) {
            writeFileSync(env, line);
            const { sync } = createSheetSync(env, files);
            expect(await sync()).toMatchObject({ ready: false, error: expect.stringContaining('SHEETS_URL') });
        }
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('배우 정보 양방향 동기화(가짜 시트)', () => {
    const NAME = '배우 정보';
    let dir;
    let env;
    let csv;
    let book;
    let writes;
    let sync;
    const read = (file) => parseCsv(readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''));
    const baseFile = () => join(dir, '.sheets-base', `${NAME}.csv`);
    // people.js 대신: 받은 줄을 그대로 CSV에 쓴다.
    const write = (rows) => {
        writes.push(rows);
        writeFileSync(csv, toCsv(Object.keys(rows[0]), rows));
    };
    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-sheet-'));
        env = join(dir, '.env');
        csv = join(dir, 'actress_sizes.csv');
        writeFileSync(env, `SHEETS_URL=${URL}\n`);
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이,B85\n葵,아오이,B88\n凛,린,\n');
        book = fakeBook();
        vi.stubGlobal('fetch', book.fetch);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        writes = [];
        ({ sync } = createSheetSync(env, { [NAME]: csv }, { [NAME]: { write } }));
        expect(await sync()).toMatchObject({ error: '', rows: { [NAME]: 3 }, conflicts: { [NAME]: [] } });
        book.writes.length = 0;
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        rmSync(dir, { recursive: true });
    });

    it('처음에는 시트를 만들어 CSV를 모두 올리고 기준 사본을 남긴다', () => {
        expect(book.table(NAME)).toEqual([['ja', 'ko', 'sizes'], ['葵', '아오이', 'B85'], ['葵', '아오이', 'B88'], ['凛', '린']]);
        expect(read(baseFile())).toEqual([['ja', 'ko', 'sizes'], ['葵', '아오이', 'B85'], ['葵', '아오이', 'B88'], ['凛', '린', '']]);
        expect(writes).toEqual([]);
    });

    it('다른 PC가 고친 칸과 뮤즈가 채운 칸, 새 열, 새 줄을 CSV로 받고 시트에는 쓰지 않는다', async () => {
        const cells = book.sheets[NAME].cells;
        cells[2][1] = '아오이 츠카사';                 // 다른 PC가 고침
        cells[3][2] = 'B80(C)';                        // 뮤즈가 빈 칸을 채움
        cells[0][3] = '생년월일';                       // 뮤즈가 만든 열
        cells[1][3] = '1990-08-14';
        cells[4] = ['楓', '카에데', '', '2000-01-01'];   // 뮤즈가 넣은 줄
        expect(await sync()).toMatchObject({ error: '', rows: { [NAME]: 4 } });
        expect(read(csv)).toEqual([['ja', 'ko', 'sizes', '생년월일'], ['葵', '아오이', 'B85', '1990-08-14'], ['葵', '아오이 츠카사', 'B88', ''],
            ['凛', '린', 'B80(C)', ''], ['楓', '카에데', '', '2000-01-01']]);
        expect(book.writes).toEqual([]);

        // 받아 온 CSV로 다시 맞춰도 바뀌는 것이 없다.
        writes.length = 0;
        await sync();
        expect(writes).toEqual([]);
        expect(book.writes).toEqual([]);
    });

    it('CSV에서 바뀐 칸만 쓰고, 양쪽에서 바뀐 칸은 CSV 값을 쓰며, 시트에만 있는 열은 남긴다', async () => {
        const cells = book.sheets[NAME].cells;
        cells[0][3] = '생년월일';
        cells[1][3] = '1990-08-14';
        cells[2][1] = '시트에서 고침';
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이,B86\n葵,CSV에서 고침,B88\n凛,린,\n');
        await sync();
        expect(book.writes).toEqual([[NAME, 2, 3], [NAME, 3, 2]]);
        expect(book.table(NAME)).toEqual([['ja', 'ko', 'sizes', '생년월일'], ['葵', '아오이', 'B86', '1990-08-14'], ['葵', 'CSV에서 고침', 'B88'], ['凛', '린']]);
        expect(read(csv)[1]).toEqual(['葵', '아오이', 'B86', '1990-08-14']);
    });

    it('어느 쪽에서 지운 줄도 다른 쪽에서 지우지 않는다', async () => {
        const cells = book.sheets[NAME].cells;
        cells.splice(3, 1);                                         // 시트에서 凛을 지움
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이,B85\n凛,린,\n');   // CSV에서 葵 둘째 줄을 지움
        await sync();
        // CSV의 葵 줄은 하나뿐이므로 시트의 둘째 葵 줄은 남고, 시트에서 사라진 凛은 맨 아래에 다시 쓴다.
        expect(book.table(NAME)).toEqual([['ja', 'ko', 'sizes'], ['葵', '아오이', 'B85'], ['葵', '아오이', 'B88'], ['凛', '린']]);
        expect(read(csv)).toEqual([['ja', 'ko', 'sizes'], ['葵', '아오이', 'B85'], ['凛', '린', '']]);
    });

    it('첫 동기화에서 값이 다른 칸은 덮지 않고 알리며, 다음 동기화에서 CSV 값을 쓴다', async () => {
        rmSync(join(dir, '.sheets-base'), { recursive: true });
        book.sheets[NAME].cells[1][2] = 'B99';
        book.sheets[NAME].cells[3][2] = 'W60';
        ({ sync } = createSheetSync(env, { [NAME]: csv }, { [NAME]: { write } }));
        expect(await sync()).toMatchObject({ conflicts: { [NAME]: [{ ja: '葵', nth: 0, column: 'sizes', csv: 'B85', sheet: 'B99' }] } });
        expect(book.table(NAME)[1]).toEqual(['葵', '아오이', 'B99']);
        expect(read(csv)[3]).toEqual(['凛', '린', 'W60']);
        await sync();
        expect(book.table(NAME)[1]).toEqual(['葵', '아오이', 'B85']);
    });

    it('SHEETS_URL이 바뀌면 예전 기준 사본을 버리고 첫 동기화로 맞춘다', async () => {
        book.sheets[NAME].cells[1][2] = 'B99';
        writeFileSync(env, `SHEETS_URL=${URL.replace('abc', 'xyz')}\n`);
        expect(await sync()).toMatchObject({ error: '', conflicts: { [NAME]: [{ ja: '葵', csv: 'B85', sheet: 'B99' }] } });
        expect(book.table(NAME)[1]).toEqual(['葵', '아오이', 'B99']);
    });

    it('ja가 Object의 속성 이름이어도 시트에 쓴다', async () => {
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이,B85\n葵,아오이,B88\n凛,린,\nconstructor,c,\ntoString,t,\n');
        expect(await sync()).toMatchObject({ error: '' });
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이,B85\n葵,아오이,B88\n凛,린,\nconstructor,c2,\ntoString,t,\n');
        expect(await sync()).toMatchObject({ error: '' });   // 시트에 있는 줄을 찾을 때도
        expect(book.table(NAME).slice(-2)).toEqual([['constructor', 'c2'], ['toString', 't']]);
    });

    it('보내기에 실패하면 기준 사본을 바꾸지 않는다', async () => {
        const before = readFileSync(baseFile(), 'utf-8');
        writeFileSync(csv, 'ja,ko,sizes\n葵,아오이,B86\n葵,아오이,B88\n凛,린,\n');
        book.fetch.mockImplementation(async (url, init) => (init?.method === 'POST' ? new Response('<html>') : new Response(book.context.doGet({ parameter: { name: NAME } }))));
        expect((await sync()).error).toContain('모든 사용자');
        expect(readFileSync(baseFile(), 'utf-8')).toBe(before);
        expect(existsSync(baseFile())).toBe(true);
    });
});
