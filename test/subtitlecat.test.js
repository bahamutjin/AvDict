import { describe, it, expect, vi, afterEach } from 'vitest';
import { findSubtitles } from '../web/subtitlecat.js';

const page = (count, ...names) => `<table class="table sub-table"><thead><tr><th><h2>${count} subtitles found</h2></th></tr></thead><tbody>${
    names.map(name => `<tr><td><a href="subs/1/x.html">${name}</a> (translated from Japanese)</td><td>13</td></tr>`).join('')}</tbody></table>`;
const answer = (html, init) => vi.stubGlobal('fetch', vi.fn(async () => new Response(html, init)));

describe('findSubtitles', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('품번이 정확히 같은 자막만 돌려준다', async () => {
        answer(page(5, 'SONE-17 jp', 'hhd800.com@sone-17', 'sone-748_00_06_17-01', 'SONE-174 jp', 'XSONE-17'));
        expect(await findSubtitles('SONE-17')).toEqual({
            url: 'https://www.subtitlecat.com/index.php?search=SONE-17', names: ['SONE-17 jp', 'hhd800.com@sone-17'],
        });
    });

    it('결과가 없는 것과 읽지 못한 것을 구분한다', async () => {
        answer(page(0));
        expect((await findSubtitles('NHMS-001')).names).toEqual([]);
        answer('<h1>Just a moment...</h1>');
        await expect(findSubtitles('NHMS-001')).rejects.toThrow('읽지 못했습니다');
        answer('', { status: 503 });
        await expect(findSubtitles('NHMS-001')).rejects.toThrow('HTTP 503');
    });
});
