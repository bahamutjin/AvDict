import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createSheetSync } from '../web/gsheet.js';

const URL = 'https://script.google.com/macros/s/abc_-1/exec';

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
        answer(() => Response.json({ ok: true, url: 'https://docs.google.com/x' }));
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        rmSync(dir, { recursive: true });
    });

    it('CSV를 해석해 시트별로 보내고, 바뀐 파일만 다시 보낸다', async () => {
        const { sync } = createSheetSync(env, files);
        expect(await sync()).toMatchObject({ ready: true, rows: { 이력: 2, 배우: 1 }, error: '', sheet: 'https://docs.google.com/x' });
        expect(fetch.mock.calls[0][0]).toBe(URL);
        expect(bodies()).toEqual([
            { name: '이력', rows: [['일시', '제목', '메모'], ['2026', '쉼표, "따옴표"\n줄', '=1+1'], ['2027', '짧은 줄', '']] },
            { name: '배우', rows: [['ja', 'ko'], ['葵', '아오이']] },
        ]);

        fetch.mockClear();
        writeFileSync(files.배우, 'ja,ko\n葵,아오이 츠카사\n');
        writeFileSync(files.이력, '');   // 비어 버린 파일로 시트를 지우지 않는다.
        await sync();
        expect(bodies().map(({ name }) => name)).toEqual(['배우']);
    });

    it('실패하면 알리고 5분 뒤 다시 보낸다', async () => {
        answer(() => new Response('<html>로그인</html>'));
        const { sync, report } = createSheetSync(env, files);
        expect((await sync()).error).toContain('모든 사용자');
        answer(() => Response.json({ ok: true }));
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
