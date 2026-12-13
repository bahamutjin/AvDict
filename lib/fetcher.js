import { execFileSync } from 'child_process';
import * as cheerio from 'cheerio';
import { getCache, setCache, getConfig } from './cache.js';
import { fetchHtmlWithChrome } from './chrome.js';
import chalk from 'chalk';
import {getLang} from "./i18n.js";

export const SUPPORTED_SOURCES = ['auto', 'javbus', 'javdb', 'njav', 'javlibrary', 'avjb'];

// ─── 通用请求函数（所有数据源共用）──────────────────────
// 使用参数数组调用 curl，不经过 shell，避免番号内容被当作命令执行
// 连接失败或 HTTP 错误时抛出异常；404 视为"未收录"，正常返回
function fetchHtml(url, cookie = '') {
    const args = [
        '-sSL', '--globoff',
        '-H', 'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
        '-H', 'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        '-H', 'Accept-Language: zh-CN,zh;q=0.9,en;q=0.8',
        '-w', '\n%{http_code}',
    ];
    if (cookie) args.push('-H', `Cookie: ${cookie}`);
    args.push(url);

    let output;
    try {
        output = execFileSync('curl', args, {
            timeout: 15000,
            maxBuffer: 1024 * 1024 * 10,
            stdio: ['ignore', 'pipe', 'pipe'],
        }).toString();
    } catch (err) {
        // err.message 含完整命令行（包括 Cookie），不能直接输出
        throw new Error(err.stderr?.toString().trim() || err.code || 'curl failed');
    }

    const splitAt = output.lastIndexOf('\n');
    const status = Number(output.slice(splitAt + 1));
    if (status >= 400 && status !== 404) throw new Error(`HTTP ${status}`);
    return output.slice(0, splitAt);
}

// ─── 数据源一：JAVBUS ────────────────────────────────────
function searchJavbus(id) {
    const url = `https://www.javbus.com/${encodeURIComponent(id)}`;
    const html = fetchHtml(url);
    const $ = cheerio.load(html);

    if ($('title').text().includes('404') || !$('.container .row').length) {
        return null;
    }

    const coverSrc = $('.screencap img').attr('src');
    const result = {
        id,
        source: 'JAVBUS',
        title: $('h3').first().text().trim(),
        actresses: [],
        actors: [],
        releaseDate: '',
        duration: '',
        studio: '',
        label: '',
        director: '',
        series: '',
        tags: [],
        coverUrl: coverSrc ? new URL(coverSrc, url).href : '',
        score: '',
    };

    $('.info p').each((_, el) => {
        const text = $(el).text().trim();
        const label = $(el).find('span.header').text().trim();
        if (/發行日期|发行日期/.test(label)) {
            result.releaseDate = text.replace(label, '').trim();
        } else if (/長度|长度/.test(label)) {
            result.duration = text.replace(label, '').trim();
        } else if (/導演|导演/.test(label)) {
            result.director = $(el).find('a').text().trim();
        } else if (/製作商|制作商/.test(label)) {
            result.studio = $(el).find('a').text().trim();
        } else if (/發行商|发行商/.test(label)) {
            result.label = $(el).find('a').text().trim();
        } else if (/系列/.test(label)) {
            result.series = $(el).find('a').text().trim();
        }
    });

    $('.star-name a').each((_, el) => {
        const name = $(el).text().trim();
        if (name) result.actresses.push(name);
    });

    // 女优名也使用 span.genre，需要排除
    $('span.genre a').each((_, el) => {
        const tag = $(el).text().trim();
        if (tag && !result.actresses.includes(tag)) result.tags.push(tag);
    });

    return result.title ? result : null;
}

// 只保留文件名含番号的 DMM 大图，例如 GVH-905 → .../gvh00905jp-1.jpg
function isScreenshot(url, id) {
    const [, letters, digits] = id.match(/^([A-Z]+)-?(\d+)$/i) || [];
    if (!letters) return false;
    return new RegExp(`^https://pics\\.dmm\\.(?:co\\.jp|com)/[\\w/-]+/\\w*?${letters}0*${Number(digits)}(?:jp)?-\\d+\\.jpg$`, 'i').test(url);
}

// ─── 数据源二：JavLibrary ────────────────────────────────
function searchJavlibrary(id) {
    // Cloudflare 会拦截 curl，macOS 上改用 Chrome 读取页面
    const fetchPage = process.platform === 'darwin' ? fetchHtmlWithChrome : fetchHtml;
    const searchUrl = `https://www.javlibrary.com/cn/vl_searchbyid.php?keyword=${encodeURIComponent(id)}`;
    const searchHtml = fetchPage(searchUrl);
    const $ = cheerio.load(searchHtml);

    let detailHtml = searchHtml;
    const videos = $('.videos .video');
    if (videos.length) {
        // 搜索结果包含相似番号，只取完全一致的
        const match = videos.filter((_, el) =>
            $(el).find('.id').text().trim().toUpperCase() === id.toUpperCase()).first();
        if (!match.length) return null;
        detailHtml = fetchPage(new URL(match.find('a').attr('href'), searchUrl).href);
    }

    const $d = cheerio.load(detailHtml);
    if (!$d('#video_id .text').length) return null;

    const foundId = $d('#video_id .text').text().trim().toUpperCase();
    if (foundId !== id.toUpperCase()) return null;

    const result = {
        id,
        source: 'JavLibrary',
        title: $d('#video_title h3').text().trim(),
        actresses: [],
        actors: [],
        releaseDate: $d('#video_date .text').text().trim(),
        duration: $d('#video_length .text').text().trim(),
        studio: $d('#video_maker .text a').text().trim(),
        label: $d('#video_label .text a').text().trim(),
        director: $d('#video_director .text a').text().trim(),
        series: $d('#video_series .text a').text().trim(),
        tags: [],
        coverUrl: $d('#video_jacket_img').attr('src') || '',
        score: $d('#video_review .score').text().trim(),
        screenshots: [...new Set($d('.previewthumbs a').map((_, el) => $d(el).attr('href')).get())]
            .filter(url => isScreenshot(url, id)),
    };

    $d('#video_genres .genre a').each((_, el) => {
        const tag = $d(el).text().trim();
        if (tag) result.tags.push(tag);
    });

    $d('#video_cast .cast .star a').each((_, el) => {
        const name = $d(el).text().trim();
        if (name) result.actresses.push(name);
    });

    return result.title ? result : null;
}

// ─── 数据源三：JAVDB（Cookie可选，仅Linux/Mac）──────────
async function searchJavdb(id) {
    // Windows上Cloudflare封锁了非OpenSSL的TLS请求，跳过
    if (process.platform === 'win32') return null;

    const { session } = getConfig();
    const cookie = 'locale=zh; over18=1' +
        (session ? `; _jdb_session=${decodeURIComponent(session)}` : '');

    function fetchJavdbHtml(url) {
        const html = fetchHtml(url, cookie);
        // 地区限制页面返回的是 HTTP 200
        if (html.includes('prohibited in the country')) throw new Error('blocked in this region');
        // 未登录查询受限时会跳转到登录页
        if (/<title>\s*登入/.test(html)) throw new Error('login required, run jav --setup');
        return html;
    }

    const searchUrl = `https://javdb.com/search?q=${encodeURIComponent(id)}&f=all`;
    const searchHtml = fetchJavdbHtml(searchUrl);

    const $ = cheerio.load(searchHtml);
    let detailPath = null;

    $('.movie-list .item a.box').each((_, el) => {
        const foundId = $(el).find('.video-title strong').text().trim().toUpperCase();
        const normalize = s => s.replace(/[-_]/g, '');
        if (normalize(foundId) === normalize(id.toUpperCase())) {
            detailPath = $(el).attr('href');
            return false;
        }
    });

    if (!detailPath) return null;

    // 详情页最多重试 3 次，每次间隔 2 秒
    let detailHtml = '';
    for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        detailHtml = fetchJavdbHtml(`https://javdb.com${detailPath}`);
        if (detailHtml.length > 1000) break;
    }

    if (detailHtml.length < 1000) throw new Error('empty detail page');
    return parseJavdb(detailHtml, id);
}

// ─── 数据源四：NJAV（无需Cookie，覆盖率高）────────────
function searchNjav(id) {
    const url = `https://www.njav.com/zh/xvideos/${encodeURIComponent(id.toLowerCase())}`;
    const html = fetchHtml(url);
    const $ = cheerio.load(html);

    // 确认页面包含正确番号
    const pageTitle = $('title').text();
    if (!pageTitle.includes(id.toUpperCase())) return null;

    const result = {
        id,
        source: 'NJAV',
        title: '',
        actresses: [],
        actors: [],
        releaseDate: '',
        duration: '',
        studio: '',
        label: '',
        director: '',
        series: '',
        tags: [],
        coverUrl: `https://static.javcdn.vip/images/${encodeURIComponent(id.toLowerCase())}/thumb_h.webp`,
        score: '',
    };

    // 优先用 JSON-LD 解析，最稳定
    const jsonLd = $('script[type="application/ld+json"]').text();
    if (jsonLd) {
        try {
            const data = JSON.parse(jsonLd);
            result.title = data.name || '';
            result.releaseDate = data.uploadDate?.substring(0, 10) || '';
            // 解析时长 PT3H22M51S → 3:22:51
            if (data.duration) {
                const m = data.duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
                if (m) {
                    const h = m[1] || '0';
                    const min = m[2] ? m[2].padStart(2, '0') : '00';
                    const sec = m[3] ? m[3].padStart(2, '0') : '00';
                    result.duration = `${h}:${min}:${sec}`;
                }
            }
            if (Array.isArray(data.actor)) {
                result.actresses = data.actor.map(a => a.name).filter(Boolean);
            }
            if (Array.isArray(data.genre)) {
                result.tags = data.genre;
            }
            if (data.partOfSeries?.name) {
                result.series = data.partOfSeries.name;
            }
        } catch {}
    }

    // 补充 HTML 里的字段（JSON-LD 没有的）
    $('.detail-item div').each((_, el) => {
        const label = $(el).find('span').first().text().trim();
        const value = $(el).find('span').last().text().trim();
        if (/片商|制作|製作|Studio|Maker/i.test(label)) {
            result.studio = value;
        } else if (/導演|Director/i.test(label)) {
            result.director = value;
        }
    });

    return result.title ? result : null;
}

// ─── 数据源五：AVJB（仅用于 FC2-PPV，标题为韩文）──────────
function searchAvjb(id) {
    const number = id.match(FC2_ID)?.[1];
    if (!number) return null;

    const html = fetchHtml(`https://avjb.com/kr/search/FC2-PPV-${number}/videos/`);
    const $ = cheerio.load(html);
    if (!$('title').text().includes(number)) throw new Error('unexpected search page');

    // 没有结果时页面会填充无关影片，只取编号完全一致的
    const sameId = new RegExp(`^FC2[-_ ]*(?:PPV[-_ ]*)?${number}(?!\\d)`, 'i');
    const item = $('.list-videos .item a[title]').filter((_, el) => sameId.test($(el).attr('title').trim())).first();
    if (!item.length) return null;

    return {
        id,
        source: 'AVJB',
        title: item.attr('title').trim(),
        actresses: [],
        actors: [],
        releaseDate: '',
        duration: item.find('.duration').text().trim(),
        studio: '',
        label: '',
        director: '',
        series: '',
        tags: [],
        coverUrl: '',
        score: '',
    };
}

function parseJavdb(html, queryId) {
    const $ = cheerio.load(html);
    const result = {
        id: queryId,
        source: 'JAVDB',
        // current-title 是译名，可能有误，优先使用原标题
        title: $('.origin-title').first().text().trim() || $('strong.current-title').text().trim(),
        actresses: [],
        actors: [],
        releaseDate: '',
        duration: '',
        studio: '',
        label: '',
        director: '',
        series: '',
        tags: [],
        coverUrl: $('img.video-cover').attr('src') || '',
        score: '',
        scoreCount: '',
        wantCount: ($('.panel-block:last .is-size-7').text().match(/(\d+)人想看/) || [])[1] || '',
    };

    $('.movie-panel-info .panel-block').each((_, el) => {
        const label = $(el).find('strong').first().text().replace(/：|:/g, '').trim();
        const valueEl = $(el).find('.value');
        const valueText = valueEl.text().trim();

        if (/日期/.test(label)) {
            const m = valueText.match(/\d{4}-\d{2}-\d{2}/);
            result.releaseDate = m ? m[0] : valueText;
        } else if (/時長|时长/.test(label)) {
            result.duration = valueText;
        } else if (/評分|评分/.test(label)) {
            result.score = (valueText.match(/([\d.]+)分/) || [])[1] || '';
            result.scoreCount = (valueText.match(/由(\d+)人/) || [])[1] || '';
        } else if (/導演|导演/.test(label)) {
            result.director = valueText;
        } else if (/片商/.test(label)) {
            result.studio = valueText;
        } else if (/發行商|发行商/.test(label)) {
            result.label = valueText;
        } else if (/系列/.test(label)) {
            result.series = valueText;
        } else if (/類別|类别/.test(label)) {
            valueEl.find('a').each((_, a) => {
                const t = $(a).text().trim();
                if (t) result.tags.push(t);
            });
        } else if (/演員|演员/.test(label)) {
            valueEl.find('a').each((_, a) => {
                const name = $(a).text().trim();
                if (name) result[$(a).hasClass('actor-female') ? 'actresses' : 'actors'].push(name);
            });
        } else if (/男優|男优/.test(label)) {
            valueEl.find('a').each((_, a) => {
                const name = $(a).text().trim();
                if (name) result.actors.push(name);
            });
        }
    });

    return result.title ? result : null;
}

const SOURCE_HANDLERS = {
    javbus: searchJavbus,
    njav: searchNjav,
    javlibrary: searchJavlibrary,
    javdb: searchJavdb,
    avjb: searchAvjb,
};

// FC2-PPV-4409072、FC2-4409072、FC2PPV4409072
const FC2_ID = /^FC2[-_ ]*(?:PPV[-_ ]*)?(\d{5,})$/i;

function getSearchPipeline(source, id) {
    const normalizedSource = (source || 'auto').toLowerCase();
    if (normalizedSource === 'auto') {
        return FC2_ID.test(id) ? ['avjb'] : ['javbus', 'javdb', 'njav', 'javlibrary'];
    }

    return SOURCE_HANDLERS[normalizedSource] ? [normalizedSource] : [];
}

// ─── 主入口：默认自动兜底，手动指定时仅查询单一数据源 ─────────
export async function search(id, lang = 'zh', source = 'auto', refresh = false) {
    const t = getLang(lang);
    const normalizedSource = (source || 'auto').toLowerCase();
    const searchPipeline = getSearchPipeline(normalizedSource, id);

    if (!searchPipeline.length) {
        throw new Error(`Unsupported source: ${source}`);
    }

    // FC2 格式识别：031926-100 → 031926_100
    let searchId = id;
    if (/^\d{5,6}-\d+$/.test(id)) {
        searchId = id.replace(/-/g, '_');
        // 输出到 stderr，避免破坏 --json 的 stdout
        console.error(chalk.gray(`  ${t.fc2Detected}: ${id} → ${searchId}`));
    }

    const cached = refresh ? null : getCache(id, normalizedSource);
    // 旧版缓存的 JavLibrary 结果没有 screenshots，需要重新查询
    if (cached && (cached.source !== 'JavLibrary' || cached.screenshots)) return cached;

    const MAX_RETRY = normalizedSource === 'auto' ? 3 : 1;

    const failures = new Map();
    let pending = searchPipeline;
    for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
        for (const sourceName of pending) {
            let result;
            try {
                result = await SOURCE_HANDLERS[sourceName](searchId);
            } catch (err) {
                failures.set(sourceName, err.message);
                continue;
            }
            failures.delete(sourceName);
            if (result) {
                setCache(id, result, normalizedSource);
                return result;
            }
        }

        // 只重试访问失败的数据源；JavLibrary 会打开浏览器，不重试
        pending = pending.filter(name => failures.has(name) && name !== 'javlibrary');
        if (!pending.length) break;

        if (attempt < MAX_RETRY) {
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }

    if (failures.size) {
        const details = [...failures].map(([name, reason]) => `${name} (${reason})`).join(', ');
        const message = `${t.sourceFailed}: ${details}`;
        // 全部数据源都无法访问时，不能判定为"未找到"
        if (failures.size === searchPipeline.length) throw new Error(message);
        console.error(chalk.gray(`\n  ${message}`));
    }

    return null;
}
