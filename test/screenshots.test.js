import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { coverImage, saveImages } from '../web/screenshots.js';
import { findJavdbScreenshots } from '../web/javdb.js';
import { findGgjavImages } from '../web/ggjav.js';
import { waitForLogin } from '../web/login.js';

const image = (n) => ({ url: `https://pics.dmm.co.jp/digital/video/gvh00905/gvh00905jp-${n}.jpg`, name: `gvh00905jp-${n}.jpg` });

describe('saveImages', () => {
    let dir;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-shots-'));
        vi.stubGlobal('fetch', vi.fn(async (target) => target.endsWith('-3.jpg')
            ? new Response(null, { status: 302 })
            : new Response('new', { headers: { 'content-type': 'image/jpeg' } })));
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        rmSync(dir, { recursive: true, force: true });
    });

    it('새 이미지만 저장하고 기존 파일과 실패를 구분한다', async () => {
        writeFileSync(join(dir, 'gvh00905jp-1.jpg'), 'old');

        const onProgress = vi.fn();

        const result = await saveImages(dir, [image(1), image(2), image(3)], onProgress);

        expect(onProgress.mock.calls).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);

        expect(result).toEqual({ total: 3, saved: 1, existing: 1, failed: ['gvh00905jp-3.jpg: HTTP 302'] });
        expect(readFileSync(join(dir, 'gvh00905jp-1.jpg'), 'utf-8')).toBe('old');
        expect(readdirSync(dir).sort()).toEqual(['gvh00905jp-1.jpg', 'gvh00905jp-2.jpg']);
    });

    it('폴더가 없으면 만들지 않고 오류로 처리한다', async () => {
        await expect(saveImages(join(dir, 'none'), [image(1)])).rejects.toThrow('저장할 폴더가 없습니다');
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('findJavdbScreenshots', () => {
    const list = (...codes) => `<div class="movie-list">${codes.map((code, i) =>
        `<div class="item"><a class="box" href="/v/p${i}"><div class="video-title"><strong>${code}</strong></div></a></div>`).join('')}</div>`;
    const sample = (n) => `https://c0.jdbstatic.com/samples/xa/xAkdBB_l_${n}.jpg`;
    const detail = `<div class="preview-images"><a class="preview-video-container" href="/login"></a>
        ${[0, 1].map(n => `<a class="tile-item" href="${sample(n)}"></a>`).join('')}
        <a class="tile-item" href="https://evil.example/a.jpg"></a></div>`;

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    async function find(fetchPage) {
        const pending = findJavdbScreenshots('LUXU-1927', fetchPage).catch(e => e);
        await vi.runAllTimersAsync();
        return pending;
    }

    it('같은 품번의 상세 페이지에서 큰 이미지만 찾는다', async () => {
        const fetchPage = vi.fn().mockResolvedValueOnce(list('259LUXU-1927', 'LUXU-1922')).mockResolvedValueOnce(detail);

        expect(await find(fetchPage)).toEqual([
            { url: sample(0), name: 'LUXU-1927_01.jpg' }, { url: sample(1), name: 'LUXU-1927_02.jpg' }]);
        expect(fetchPage.mock.calls.flat()).toEqual(['https://javdb.com/search?q=LUXU-1927&f=all', 'https://javdb.com/v/p0']);
    });

    it('같은 품번이 없으면 상세 페이지를 열지 않는다', async () => {
        const fetchPage = vi.fn().mockResolvedValueOnce(list('LUXU-1922'));
        expect(await find(fetchPage)).toBeNull();
        expect(fetchPage).toHaveBeenCalledTimes(1);
    });

    it('로그인 페이지면 로그인이 필요한 사이트를 알린다', async () => {
        const result = await find(vi.fn().mockResolvedValueOnce('<form><input type="password"></form>'));
        expect(result.site).toBe('javdb');
    });

    it('숨은 로그인 칸이 있어도 작품 정보가 보이면 로그인 없이 찾는다', async () => {
        const hidden = '<div class="modal"><input type="password"></div>';
        const fetchPage = vi.fn().mockResolvedValueOnce(hidden + list('LUXU-1927')).mockResolvedValueOnce(hidden + detail);
        expect(await find(fetchPage)).toHaveLength(2);
    });
});

describe('findGgjavImages', () => {
    const cdn = 'https://cdn-1.ggjav.com/media';
    const list = (...items) => `<h2 class="title_text">검색</h2>${items.map(([id, title]) =>
        `<div class="item_title"><a href="/main/video?id=${id}">${title}</a></div>`).join('')}`;
    const detail = `<meta property="og:image" content="${cdn}/video/large_7.jpg"><h2 class="title_text">預覽圖</h2>
        <div class="previews">${[0, 1].map(n => `<img src="${cdn}/preview/7_${n}.jpg">`).join('')}<img src="https://evil.example/a.jpg"></div>
        <img src="${cdn}/video/small_8.jpg">`;
    const pages = (...htmls) => vi.stubGlobal('fetch', htmls.reduce((mock, html) => mock.mockResolvedValueOnce(new Response(html)), vi.fn()));
    afterEach(() => vi.unstubAllGlobals());

    it('같은 품번의 커버와 스크린샷만 찾고, 자막판보다 원래 작품을 고른다', async () => {
        pages(list([5, 'MIDE-1123 다른 작품'], [6, '[中文字幕]MIDE-112 제목'], [7, 'MIDE-112 제목']), detail);
        expect(await findGgjavImages('MIDE-112')).toMatchObject({
            cover: [{ url: `${cdn}/video/large_7.jpg`, name: 'MIDE-112_cover.jpg' }],
            screenshots: [{ url: `${cdn}/preview/7_0.jpg`, name: 'MIDE-112_01.jpg' }, { url: `${cdn}/preview/7_1.jpg`, name: 'MIDE-112_02.jpg' }],
        });
        expect(fetch.mock.calls.map(([url]) => url)).toEqual(['https://ggjav.com/main/search?string=MIDE-112', 'https://ggjav.com/main/video?id=7']);
    });

    it('같은 품번이 없으면 null, 차단 화면이면 오류로 처리한다', async () => {
        pages(list([5, 'SONE-538 제목 17']), '<p>blocked</p>');
        expect(await findGgjavImages('SONE-17')).toBeNull();
        await expect(findGgjavImages('SONE-17')).rejects.toThrow('작품 정보를 읽지 못했습니다');
    });
});

describe('waitForLogin', () => {
    it('로그인 완료, 창 닫힘, 설정에 없는 사이트를 구분한다', async () => {
        await expect(waitForLogin('javdb', async () => '')).resolves.toEqual({ ok: true });
        await expect(waitForLogin('javdb', async () => { throw Object.assign(new Error(), { code: 'closed' }); }))
            .rejects.toThrow('창이 닫혀서');
        const run = vi.fn();
        await expect(waitForLogin('constructor', run)).rejects.toThrow('설정에 없는 사이트');
        expect(run).not.toHaveBeenCalled();
    });
});

describe('coverImage', () => {
    it('품번으로 파일명을 만들고 JAVBUS에는 Referer를 붙인다', () => {
        expect(coverImage('SSIS-001', 'https://www.javbus.com/pics/cover/83ie_b.jpg')).toMatchObject({
            name: 'SSIS-001_cover.jpg', headers: { Referer: 'https://www.javbus.com/' } });
        const njav = coverImage('SSIS-001', 'https://static.javcdn.vip/images/ssis-001/thumb_h.webp');
        expect(njav.name).toBe('SSIS-001_cover.webp');
        expect(njav.headers).not.toHaveProperty('Referer');
    });

    it('커버가 없거나 모르는 주소면 null을 반환한다', () => {
        expect(coverImage('SSIS-001', '')).toBeNull();
        expect(coverImage('SSIS-001', 'https://127.0.0.1/a.jpg')).toBeNull();
        expect(coverImage('SSIS-001', 'http://www.javbus.com/a.jpg')).toBeNull();
    });
});
