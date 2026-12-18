// 为 Node 18 提供 Web API polyfill
import { beforeAll } from 'vitest';

beforeAll(() => {
    if (typeof global.File === 'undefined') {
        global.File = class File {
            constructor(bits, name, options = {}) {
                this.bits = bits;
                this.name = name;
                this.type = options.type || '';
                this.size = bits?.length || 0;
            }
        };
    }

    if (typeof global.FormData === 'undefined') {
        global.FormData = class FormData {
            constructor() {
                this.data = new Map();
            }
            append(key, value) {
                this.data.set(key, value);
            }
        };
    }
});

// =====================================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock child_process
vi.mock('child_process', () => ({
    execFileSync: vi.fn(),
}));

// Mock cache
vi.mock('../lib/cache.js', () => ({
    getCache: vi.fn().mockReturnValue(null),
    setCache: vi.fn(),
}));

vi.mock('../lib/chrome.js', () => ({ fetchHtmlWithChrome: vi.fn() }));

import { execFileSync } from 'child_process';
import { fetchHtmlWithChrome } from '../lib/chrome.js';
import { getCache, setCache } from '../lib/cache.js';
import { search } from '../lib/fetcher.js';

// 模拟 curl 输出：正文 + 换行 + HTTP 状态码
const response = (html, status = 200) => Buffer.from(`${html}\n${status}`);

// 模拟 HTML 数据
const MOCK_JAVBUS_HTML = `
<html>
  <head><title>SSIS-001</title></head>
  <body>
    <div class="container">
      <div class="row">
        <h3>SSIS-001 测试标题</h3>
        <div class="screencap">
          <img src="https://example.com/cover.jpg" />
        </div>
        <div class="info">
          <p><span class="header">發行日期:</span> 2021-01-01</p>
          <p><span class="header">長度:</span> 150分鐘</p>
          <p><span class="header">導演:</span> <a>导演A</a></p>
          <p><span class="header">製作商:</span> <a>SOD Create</a></p>
          <p><span class="header">發行商:</span> <a>SOD</a></p>
          <p><span class="header">系列:</span> <a>系列A</a></p>
        </div>
        <span class="genre"><a>独占</a></span>
        <span class="genre"><a>美少女</a></span>
        <div class="star-name"><a>天使もえ</a></div>
      </div>
    </div>
  </body>
</html>
`;

const MOCK_404_HTML = `
<html>
  <head><title>404</title></head>
  <body></body>
</html>
`;

const MOCK_NJAV_HTML = `
<html>
  <head><title>SSIS-001 - NJAV</title></head>
  <body>
    <script type="application/ld+json">
      {
        "name": "SSIS-001 NJAV 标题",
        "uploadDate": "2021-02-03T00:00:00Z",
        "duration": "PT2H05M06S",
        "actor": [{ "name": "女优B" }],
        "genre": ["人妻", "剧情"],
        "partOfSeries": { "name": "系列B" }
      }
    </script>
    <div class="detail-item">
      <div><span>片商</span><span>Studio B</span></div>
      <div><span>導演</span><span>导演B</span></div>
    </div>
  </body>
</html>
`;


describe('fetcher.js', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getCache.mockReturnValue(null);
        // Chrome 读取默认与 curl 共用同一组模拟响应
        fetchHtmlWithChrome.mockReset().mockImplementation((url) => {
            const [, html, status] = execFileSync('chrome', [url]).toString().match(/^([^]*)\n(\d+)$/);
            if (status >= 400 && status !== '404') throw new Error(`HTTP ${status}`);
            return html;
        });
    });

    it('search：正常番号能返回结构完整的对象', async () => {
        execFileSync.mockReturnValue(response(MOCK_JAVBUS_HTML));

        const result = await search('SSIS-001');

        expect(result).not.toBeNull();
        expect(result.id).toBe('SSIS-001');
        expect(result.source).toBe('JAVBUS');
        expect(result.actresses).toContain('天使もえ');
        expect(result.releaseDate).toBe('2021-01-01');
        expect(result.studio).toBe('SOD Create');
        expect(getCache).toHaveBeenCalledWith('SSIS-001', 'auto');
        expect(setCache).toHaveBeenCalledWith('SSIS-001', expect.objectContaining({ source: 'JAVBUS' }), 'auto');
    });

    it('search：默认模式会按顺序自动兜底到下一个数据源', async () => {
        execFileSync.mockImplementation((_file, args) => {
            const command = args.at(-1);
            if (command.includes('https://www.javbus.com/SSIS-001')) {
                return response(MOCK_404_HTML);
            }

            if (command.includes('https://javdb.com/search')) {
                return response('<html><body>empty</body></html>');
            }

            if (command.includes('https://www.njav.com/zh/xvideos/ssis-001')) {
                return response(MOCK_NJAV_HTML);
            }

            throw new Error(`Unexpected command: ${command}`);
        });

        const result = await search('SSIS-001');

        expect(result).not.toBeNull();
        expect(result.source).toBe('NJAV');
        expect(result.title).toBe('SSIS-001 NJAV 标题');
        expect(result.studio).toBe('Studio B');
        expect(execFileSync).toHaveBeenCalledTimes(3);
        expect(setCache).toHaveBeenCalledWith('SSIS-001', expect.objectContaining({ source: 'NJAV' }), 'auto');
    });

    it('search：手动指定数据源时只查询该数据源', async () => {
        execFileSync.mockImplementation((_file, args) => {
            const command = args.at(-1);
            if (command.includes('https://www.javbus.com/SSIS-001')) {
                return response(MOCK_JAVBUS_HTML);
            }

            throw new Error(`Unexpected command: ${command}`);
        });

        const result = await search('SSIS-001', 'zh', 'javbus');

        expect(result).not.toBeNull();
        expect(result.source).toBe('JAVBUS');
        expect(execFileSync).toHaveBeenCalledTimes(1);
        expect(getCache).toHaveBeenCalledWith('SSIS-001', 'javbus');
        expect(setCache).toHaveBeenCalledWith('SSIS-001', expect.objectContaining({ source: 'JAVBUS' }), 'javbus');
    });

    it('search: 앞 숫자 접두 품번은 그대로 찾고, 없으면 숫자를 뗀 품번으로 같은 사이트에서 한 번 더 찾는다', async () => {
        execFileSync.mockImplementation((_file, args) => {
            const command = args.at(-1);
            if (command === 'https://www.javbus.com/300NTK-387') return response(MOCK_404_HTML);
            if (command === 'https://www.javbus.com/NTK-387') return response(MOCK_JAVBUS_HTML.replaceAll('SSIS-001', 'NTK-387'));
            throw new Error(`Unexpected command: ${command}`);
        });

        const result = await search('300NTK-387', 'zh', 'javbus');

        expect(result.id).toBe('NTK-387');
        expect(execFileSync).toHaveBeenCalledTimes(2);
        expect(setCache).toHaveBeenCalledWith('300NTK-387', expect.objectContaining({ source: 'JAVBUS' }), 'javbus');
    });

    it('search: 접두 없는 품번과 접두 품번으로 찾은 경우에는 다시 찾지 않는다', async () => {
        execFileSync.mockReturnValue(response(MOCK_404_HTML));
        expect(await search('SSIS-001', 'zh', 'javbus')).toBeNull();
        expect(execFileSync).toHaveBeenCalledTimes(1);

        execFileSync.mockClear().mockReturnValue(response(MOCK_JAVBUS_HTML.replaceAll('SSIS-001', '300NTK-387')));
        expect((await search('300NTK-387', 'zh', 'javbus')).id).toBe('300NTK-387');
        expect(execFileSync).toHaveBeenCalledTimes(1);
    });

    it('search：手动指定数据源未命中时不会回退到其他数据源', async () => {
        execFileSync.mockImplementation((_file, args) => {
            const command = args.at(-1);
            if (command.includes('https://www.javlibrary.com/cn/vl_searchbyid.php?keyword=SSIS-001')) {
                return response('<html><body>empty</body></html>');
            }

            throw new Error(`Unexpected command: ${command}`);
        });

        const result = await search('SSIS-001', 'zh', 'javlibrary');

        expect(result).toBeNull();
        expect(execFileSync).toHaveBeenCalledTimes(1);
    });

    it('search：返回对象包含所有预期字段', async () => {
        execFileSync.mockReturnValue(response(MOCK_JAVBUS_HTML));

        const result = await search('SSIS-001');
        const expectedFields = [
            'id', 'title', 'actresses', 'actors',
            'releaseDate', 'duration', 'studio', 'label',
            'director', 'series', 'tags', 'coverUrl', 'score',
        ];

        expectedFields.forEach(field => {
            expect(result).toHaveProperty(field);
        });
    });

    it('search：番号不经过 shell，且在 URL 中被编码', async () => {
        execFileSync.mockReturnValue(response(MOCK_404_HTML, 404));

        await search('X$(ECHO A>B)/..', 'zh', 'javbus');

        const [file, args] = execFileSync.mock.calls[0];
        expect(file).toBe('curl');
        expect(args.at(-1)).toBe('https://www.javbus.com/X%24(ECHO%20A%3EB)%2F..');
    });

    it('search：FC2-PPV 只查询 AVJB，且只取编号完全一致的影片', async () => {
        const page = (...titles) => response(`<title>FC2 PPV 4409072</title><div class="list-videos">${titles.map(title =>
            `<div class="item"><a href="/v" title="${title}"><div class="duration">1:10:54</div></a></div>`).join('')}</div>`);

        execFileSync.mockReturnValue(page('FC2-PPV-44090721 다른 작품', 'fc2-ppv-4409072 제목'));
        expect(await search('FC2-4409072', 'kr')).toMatchObject({ source: 'AVJB', title: 'fc2-ppv-4409072 제목', duration: '1:10:54' });
        expect(execFileSync.mock.calls.map(([, args]) => args.at(-1))).toEqual(['https://avjb.com/kr/search/FC2-PPV-4409072/videos/']);

        execFileSync.mockReturnValue(page('FC2-PPV-5003408 추천 작품'));
        expect(await search('FC2-PPV-4409072', 'kr')).toBeNull();

        execFileSync.mockReturnValue(response('<title>점검 중</title>'));
        await expect(search('FC2-PPV-4409072', 'kr', 'avjb')).rejects.toThrow('unexpected search page');
    });

    it('search：FC2 提示不写入 stdout', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        execFileSync.mockReturnValue(response(MOCK_404_HTML, 404));

        await search('031926-100', 'zh', 'javbus');

        expect(log).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledTimes(1);
        log.mockRestore();
        error.mockRestore();
    });

    it('search：数据源无法访问时抛出异常，且不泄露命令行', async () => {
        execFileSync.mockImplementation(() => {
            throw Object.assign(new Error('Command failed: curl secret'), {
                stderr: Buffer.from('curl: (35) Connection reset by peer\n'),
            });
        });
        const err = await search('SSIS-001', 'en', 'javbus').catch(e => e);
        expect(err.message).toBe('Unreachable sources: javbus (curl: (35) Connection reset by peer)');

        execFileSync.mockReset().mockReturnValue(response('blocked', 403));
        await expect(search('SSIS-001', 'en', 'javlibrary')).rejects.toThrow('HTTP 403');
        expect(setCache).not.toHaveBeenCalled();
    });

    it('search：部分数据源失败、其余未收录时返回 null', async () => {
        vi.useFakeTimers();
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        execFileSync.mockImplementation((_file, args) =>
            args.at(-1).includes('javlibrary') ? response('', 403) : response(MOCK_404_HTML, 404));

        const pending = search('ZZZZ-99999', 'en');
        await vi.runAllTimersAsync();

        expect(await pending).toBeNull();
        expect(error.mock.calls[0][0]).toContain('javlibrary (HTTP 403)');
        vi.useRealTimers();
        error.mockRestore();
    });

    it('JAVBUS：补全封面地址，类别中排除女优名', async () => {
        execFileSync.mockReturnValue(response(MOCK_JAVBUS_HTML
            .replace('https://example.com/cover.jpg', '/pics/cover/a_b.jpg')
            .replace('<div class="star-name">', '<span class="genre"><a>天使もえ</a></span><div class="star-name">')));

        const result = await search('SSIS-001', 'zh', 'javbus');

        expect(result.coverUrl).toBe('https://www.javbus.com/pics/cover/a_b.jpg');
        expect(result.tags).toEqual(['独占', '美少女']);
    });

    it('search：只重试访问失败的数据源，JavLibrary 和 JAVDB 不重试', async () => {
        vi.useFakeTimers();
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        execFileSync.mockImplementation((_file, args) =>
            /javlibrary|njav/.test(args.at(-1)) ? response('', 503) : response(MOCK_404_HTML, 404));

        const pending = search('ZZZZ-99999', 'en');
        await vi.runAllTimersAsync();
        await pending;

        const count = (host) => execFileSync.mock.calls.filter(([, args]) => args.at(-1).includes(host)).length;
        expect([count('javbus'), count('javdb'), count('njav'), count('javlibrary')]).toEqual([1, 1, 3, 1]);
        vi.useRealTimers();
        error.mockRestore();
    });

    describe('JavLibrary（使用 Chrome）', () => {
        const video = (id, href) => `<div class="video"><a href="${href}"><div class="id">${id}</div></a></div>`;
        const detail = `<div id="video_title"><h3>SSIS-002 标题</h3></div>
            <div id="video_id"><span class="text">SSIS-002</span></div>`;

        beforeEach(() => {
            fetchHtmlWithChrome.mockReset();
        });

        it('从列表中选择完全一致的番号', async () => {
            fetchHtmlWithChrome
                .mockReturnValueOnce(`<div class="videos">${video('SSIS-020', './a.html')}${video('SSIS-002', './b.html')}</div>`)
                .mockReturnValueOnce(detail);

            const result = await search('SSIS-002', 'zh', 'javlibrary');

            expect(result.title).toBe('SSIS-002 标题');
            expect(fetchHtmlWithChrome).toHaveBeenLastCalledWith('https://www.javlibrary.com/cn/b.html');
            expect(execFileSync).not.toHaveBeenCalled();
        });

        it('只提取含番号的大图截图', async () => {
            const base = 'https://pics.dmm.co.jp/digital/video';
            const link = (href) => `<a href="${href}"><img></a>`;
            fetchHtmlWithChrome.mockReturnValueOnce(`${detail}<div class="previewthumbs">
                ${link(`${base}/ssis00002/ssis00002jp-1.jpg`)}${link(`${base}/1ssis00002/1ssis00002jp-2.jpg`)}
                ${link(`${base}/ssis00002/ssis00002jp-1.jpg`)}${link(`${base}/ssis00020/ssis00020jp-1.jpg`)}
                ${link('https://evil.example/ssis00002jp-1.jpg')}${link('/ad.php')}</div>`);

            const result = await search('SSIS-002', 'zh', 'javlibrary');

            expect(result.screenshots).toEqual([
                `${base}/ssis00002/ssis00002jp-1.jpg`, `${base}/1ssis00002/1ssis00002jp-2.jpg`]);
        });

        it('列表中没有一致的番号时返回 null', async () => {
            fetchHtmlWithChrome.mockReturnValueOnce(`<div class="videos">${video('SSIS-020', './a.html')}</div>`);

            expect(await search('SSIS-002', 'zh', 'javlibrary')).toBeNull();
            expect(fetchHtmlWithChrome).toHaveBeenCalledTimes(1);
        });
    });

    describe('JAVDB', () => {
        const searchPage = (id) => `<div class="movie-list"><div class="item">
            <a class="box" href="/v/abc"><div class="video-title"><strong>${id}</strong></div></a></div></div>`;
        const detailPage = `<strong class="current-title">错误译名</strong>
            <span class="origin-title">原題</span>
            <img class="video-cover" src="https://example.com/c.jpg" />
            <nav class="movie-panel-info">
              <div class="panel-block"><strong>評分:</strong><span class="value">4.43分, 由2294人評價</span></div>
              <div class="panel-block"><strong>演員:</strong><span class="value">
                <a class="actor-female">女優A</a>, <a>男優B</a></span></div>
            </nav>${' '.repeat(1000)}`;

        beforeEach(() => {
            vi.useFakeTimers();
        });
        afterEach(() => vi.useRealTimers());

        async function query(html) {
            fetchHtmlWithChrome.mockReset().mockImplementation(url => (url.includes('/search?') ? html : detailPage));
            const pending = search('SSIS-001', 'zh', 'javdb').catch(e => e);
            await vi.runAllTimersAsync();
            return pending;
        }

        it('无 Cookie 也能查询，并正确解析字段', async () => {
            const result = await query(searchPage('SSIS-001'));

            expect(result).toMatchObject({
                title: '原題',
                actresses: ['女優A'],
                actors: ['男優B'],
                score: '4.43',
                scoreCount: '2294',
                coverUrl: 'https://example.com/c.jpg',
            });
            expect(fetchHtmlWithChrome.mock.calls.map(([url]) => url)).toEqual(['https://javdb.com/search?q=SSIS-001&f=all', 'https://javdb.com/v/abc']);
        });

        it('番号不一致时不返回其他作品', async () => {
            expect(await query(searchPage('SSIS-101'))).toBeNull();
        });

        it('地区限制页面视为访问失败', async () => {
            const err = await query('access to this site is prohibited in the country where');
            expect(err.message).toContain('blocked in this region');
        });

        it('跳转到登录页时视为访问失败', async () => {
            const err = await query('<title> 登入 | JavDB 成人影片數據庫 </title>');
            expect(err.message).toContain('로그인이 필요합니다');
        });
    });
});
