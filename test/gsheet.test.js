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

    it('보내기 전에 시트 내용을 받아 합칠 시트만 먼저 합친다', async () => {
        answer(() => Response.json({ ok: true, version: 3, rows: [['ja', 'ko'], ['楓', '카에데']] }));
        const pull = vi.fn(async () => writeFileSync(files.배우, 'ja,ko\n葵,아오이\n楓,카에데\n'));
        await createSheetSync(env, files, { 배우: pull }).sync();
        expect(pull).toHaveBeenCalledWith([['ja', 'ko'], ['楓', '카에데']]);
        expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([[URL, 'POST'], [`${URL}?name=${encodeURIComponent('배우')}`, undefined], [URL, 'POST']]);
        expect(JSON.parse(fetch.mock.calls[2][1].body).groups).toEqual({ 葵: [['葵', '아오이']], 楓: [['楓', '카에데']] });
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
