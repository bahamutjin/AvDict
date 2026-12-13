import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createSubtitleStore, findSubtitles, searchUrl } from '../web/subtitlecat.js';

const page = (count, ...names) => `<table class="table sub-table"><thead><tr><th><h2>${count} subtitles found</h2></th></tr></thead><tbody>${
    names.map(name => `<tr><td><a href="subs/1/x.html">${name}</a> (translated from Japanese)</td><td>13</td></tr>`).join('')}</tbody></table>`;
const answer = (html, init) => vi.stubGlobal('fetch', vi.fn(async () => new Response(html, init)));

describe('findSubtitles', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('품번이 정확히 같은 자막만 돌려준다', async () => {
        answer(page(5, 'SONE-17 jp', 'hhd800.com@sone-17', 'sone-748_00_06_17-01', 'SONE-174 jp', 'XSONE-17'));
        expect(await findSubtitles('SONE-17')).toEqual(['SONE-17 jp', 'hhd800.com@sone-17']);
        expect(fetch.mock.calls[0][0]).toBe(searchUrl('SONE-17'));
    });

    it('결과가 없는 것과 읽지 못한 것을 구분한다', async () => {
        answer(page(0));
        expect(await findSubtitles('NHMS-001')).toEqual([]);
        answer('<h1>Just a moment...</h1>');
        await expect(findSubtitles('NHMS-001')).rejects.toThrow('읽지 못했습니다');
        answer('', { status: 503 });
        await expect(findSubtitles('NHMS-001')).rejects.toThrow('HTTP 503');
    });
});

describe('createSubtitleStore', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

    it('결과를 저장해 다시 쓰고, 없던 자막은 7일 뒤에 다시 찾는다', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'avdict-subtitles-'));
        const file = join(dir, 'subtitles.json');
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 13, 12) });
        const store = createSubtitleStore(file);
        expect(store.saved(['A-01'])).toEqual({});

        answer(page(1, 'A-01 jp'));
        const found = { url: searchUrl('A-01'), names: ['A-01 jp'], checked: '2026-12-13' };
        expect(await store.find('A-01')).toEqual(found);
        answer(page(0));
        expect((await store.find('B-02')).names).toEqual([]);

        // 서버를 다시 켜도 저장된 결과를 쓴다.
        const again = createSubtitleStore(file);
        answer(page(2, 'A-01 jp', 'A-01 ko', 'B-02 jp'));
        expect(await again.find('A-01')).toEqual(found);
        expect((await again.find('B-02')).names).toEqual([]);
        expect(fetch).not.toHaveBeenCalled();
        expect(again.saved(['A-01', 'C-03'])).toEqual({ 'A-01': found });

        vi.setSystemTime(new Date(2026, 11, 21, 12));
        expect(await again.find('A-01')).toEqual(found);
        expect(await again.find('B-02')).toMatchObject({ names: ['B-02 jp'], checked: '2026-12-21' });
        expect((await again.find('A-01', true)).names).toEqual(['A-01 jp', 'A-01 ko']);

        // 검색에 실패하면 저장된 결과를 지우지 않는다.
        answer('', { status: 503 });
        await expect(again.find('A-01', true)).rejects.toThrow('HTTP 503');
        expect(again.saved(['A-01'])['A-01'].names).toHaveLength(2);

        writeFileSync(file, '{깨짐');
        expect(again.saved(['A-01'])).toEqual({});
        rmSync(dir, { recursive: true });
    });
});
