import { load } from 'cheerio';
import { extractCodes } from './kone.js';

function absoluteUrl(href, base) {
    if (!href || !URL.canParse(href, base)) return null;
    const url = new URL(href, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
}

function postId(url) {
    const slug = url.pathname.split('/').filter(Boolean).at(-1) || '';
    if (!slug) return '';
    try { return decodeURIComponent(slug); } catch { return slug; }
}

function listDate(time) {
    const iso = (time.attr('datetime') || '').match(/^(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];
    const text = time.text().trim().match(/^(\d{4})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})/);
    if (!text) return '';
    return text[1] + '-' + text[2].padStart(2, '0') + '-' + text[3].padStart(2, '0');
}

function imageUrl(img, base) {
    for (const name of ['src', 'data-src', 'data-lazy-src']) {
        const url = absoluteUrl(img.attr(name), base);
        if (url) return url.href;
    }
    return '';
}

function categoryName($, pageUrl) {
    const heading = $('.ml-archive-header h1').first().text().replace(/\s+/g, ' ').trim();
    if (heading) return heading;
    const match = new URL(pageUrl).pathname.match(/\/category\/([^/]+)/);
    if (!match) return '';
    try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}

function lastPageOf($, pageUrl) {
    const base = new URL(pageUrl);
    let lastPage = 1;
    const here = base.pathname.match(/\/page\/(\d+)\/?$/);
    if (here) lastPage = Number(here[1]);
    $('.page-numbers.current').each((_, el) => {
        const value = Number($(el).text().trim());
        if (Number.isInteger(value) && value > 0) lastPage = Math.max(lastPage, value);
    });
    $('a.page-numbers[href]').each((_, link) => {
        const url = absoluteUrl($(link).attr('href'), pageUrl);
        if (!url || url.origin !== base.origin) return;
        const page = url.pathname.match(/\/page\/(\d+)\/?$/);
        if (page) lastPage = Math.max(lastPage, Number(page[1]));
    });
    return lastPage;
}

export function parseMemoryLaneList(html, pageUrl) {
    const $ = load(html);
    const base = new URL(pageUrl);
    const category = categoryName($, pageUrl);
    const posts = [];
    $('article.ml-archive-card').each((_, card) => {
        const node = $(card);
        if (node.closest('aside, .widget, .widget-area, #secondary').length) return;
        const titleLink = node.find('.ml-archive-post-title a[href]').first();
        const href = titleLink.attr('href') || node.find('a.ml-archive-image[href]').attr('href');
        const url = absoluteUrl(href, pageUrl);
        if (!url || url.origin !== base.origin) return;
        if (/\/(?:category|tag|author)\//.test(url.pathname) || /\/page\/\d+\/?$/.test(url.pathname)) return;
        const title = (titleLink.text() || node.find('.ml-archive-post-title, h2').first().text()).trim();
        const id = postId(url);
        if (!title || !id) return;
        posts.push({
            id, url: url.origin + encodeURI(decodeURI(url.pathname)), title, date: listDate(node.find('time').first()), category,
            thumbnail: imageUrl(node.find('a.ml-archive-image img, img.wp-post-image').first(), pageUrl),
            codes: extractCodes(title), ltx: /ltx/i.test(title), notice: false,
        });
    });
    return { posts, lastPage: lastPageOf($, pageUrl) };
}
