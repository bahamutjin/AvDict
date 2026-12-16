import { load } from 'cheerio';
import { extractCodes } from './kone.js';

const DEFAULT_URL = 'https://av-kenkyukai.com/av-kenkyukai/popular-av-work/';

function codeFromSlug(slug) {
    const stripped = slug.replace(/^av-work-/i, '').replace(/^h_\d+/i, '').replace(/^\d+/, '');
    const match = stripped.match(/^([a-z]+)(\d+)$/i);
    if (!match) return '';
    const prefix = match[1].toUpperCase();
    const num = (match[2].replace(/^0+/, '') || '0').padStart(3, '0');
    return `${prefix}-${num}`;
}

export function parseAvKenkyukaiList(html, pageUrl = DEFAULT_URL) {
    const $ = load(html);
    const base = new URL(pageUrl);
    const posts = [];
    const seen = new Set();
    let section = '';
    let rank = 0;

    $('h2, div.popular-titles-parts.pw-card').each((_, el) => {
        const node = $(el);
        if (node.is('h2')) {
            section = node.text().replace(/\u00a0/g, '').trim();
            return;
        }

        const href = node.find("a[href*='/work/av-work-']").first().attr('href');
        if (!href || !URL.canParse(href, base)) return;

        const parsed = new URL(href, base);
        const id = parsed.pathname.match(/\/work\/(av-work-[^/]+)/i)?.[1];
        if (!id) return;

        const url = parsed.origin + parsed.pathname;
        // 구간마다 따로 매긴 순위라, 같은 작품이 다른 구간에 또 나올 수 있다.
        if (seen.has(`${section}\n${url}`)) return;
        seen.add(`${section}\n${url}`);
        rank = posts.at(-1)?.section === section ? rank + 1 : 1;

        const title = node.find('.popular-titles-parts-text p').first().text().trim();
        const imgSrc = node.find('img').first().attr('src')?.trim() || '';
        const thumbnail = imgSrc && URL.canParse(imgSrc, base) ? new URL(imgSrc, base).href : imgSrc;
        const actresses = node
            .find(".popular-titles-parts-text-02 a[href*='/actress/']")
            .map((_, a) => $(a).text().trim())
            .get()
            .filter(Boolean);

        const extracted = extractCodes(title);
        const fallback = extracted.length ? '' : codeFromSlug(id);
        const codes = extracted.length ? extracted : (fallback ? [fallback] : []);

        posts.push({
            id,
            url,
            title,
            thumbnail,
            actresses,
            section,
            rank,
            category: '인기작품',
            date: '',
            codes,
            ltx: /ltx/i.test(title),
            notice: false,
        });
    });

    return { posts, lastPage: 1 };
}
