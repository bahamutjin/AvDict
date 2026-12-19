import { load } from 'cheerio';
import { LoginRequired } from './login.js';

export const koreaToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());

function postDate(raw, today) {
    if (/^\d\d:\d\d$/.test(raw)) return today;
    // '12.16', '12. 16.', '25. 12. 16.', '2025. 12. 16.'
    const match = raw.trim().match(/^(?:(\d\d|\d{4})\.\s*)?(\d{1,2})\.\s*(\d{1,2})\.?$/);
    if (!match) return '';
    const [, yy, month, day] = match;
    const md = month.padStart(2, '0') + '-' + day.padStart(2, '0');
    const year = yy ? (yy.length === 4 ? yy : '20' + yy) : Number(today.slice(0, 4)) - Number(md > today.slice(5));
    return year + '-' + md;
}

// DMM식 0 채움을 뺀 품번: 숫자가 5자리이고 0으로 시작할 때만 0을 떼고 최소 3자리로 맞춘다(SNOS-00299 → SNOS-299, DWD-00006 → DWD-006).
// HODV-21878처럼 원래 5자리인 품번과 FC2-PPV는 그대로 둔다.
export const unpadCode = code => (/^FC2-/.test(code) ? code
    : code.replace(/-(0\d{4})$/, (_, digits) => `-${digits.replace(/^0+/, '').padStart(3, '0')}`));

// 품번 바로 뒤의 v 한 글자(START-630v처럼 LTX 영상 표시)는 받는다. 뒤에 글자나 숫자가 더 오면 받지 않는다.
// 앞 숫자 접두(300NTK-387, 259LUXU 1497): 영문 바로 앞의 숫자 3자리는 하이픈·공백으로 나뉜 꼴에서만 품번에 넣는다(web/scan.js extractCode와 같은 규칙).
// 붙여 쓴 꼴(118abp00123 같은 FANZA cid)은 예전처럼 접두를 뗀다.
export function extractCodes(title) {
    const codes = new Set();
    const pattern = /(?<![a-z])(?:FC2[-_ ]*(?:PPV[-_ ]*)?(\d{5,})|(?:(?<![a-z\d])(\d{3}))?([a-z]{2,})(?:[-\s]+(\d{2,})|(\d{3,})))v?(?![a-z\d]|\.\d)/gi;
    for (const [, fc2, num, prefix, separated, joined] of title.matchAll(pattern)) {
        if (fc2) codes.add('FC2-PPV-' + fc2);
        else if (!/^(LTX|GB|MB|TB)$/i.test(prefix)) codes.add(unpadCode((separated && num ? num : '') + prefix.toUpperCase() + '-' + (separated || joined)));
    }
    return [...codes];
}

export function parseKoneList(html, pageUrl) {
    const $ = load(html);
    const loggedIn = !!$('a[href="/saved"]').length;
    const current = new URL(pageUrl);
    let lastPage = Number(current.searchParams.get('p')) || 1;
    const posts = [];
    const today = koreaToday();
    $('a[href]').each((_, link) => {
        const href = $(link).attr('href');
        if (!URL.canParse(href, current)) return;
        const url = new URL(href, current);
        if (url.origin !== 'https://kone.gg') return;
        if (url.pathname === current.pathname) {
            const page = Number(url.searchParams.get('p'));
            if (Number.isSafeInteger(page)) lastPage = Math.max(lastPage, page);
            return;
        }
        const id = url.pathname.match(/^\/s\/pornvideo\/([\w-]{22})$/)?.[1];
        if (!id) return;
        const grid = $(link).find('div.hidden[class~="md:block"] div[title][class~="md:grid"]').first();
        const title = grid.attr('title')?.trim();
        const cells = grid.children();
        if (!title || cells.length !== 6) return;
        const cell = i => cells.eq(i).text().trim();
        const category = cell(0);
        const time = cell(3);
        const count = cells.eq(1).clone().find('span.overflow-hidden.text-nowrap.text-ellipsis').remove().end().text();
        posts.push({
            id, url: url.origin + url.pathname, category, title, author: cell(2),
            time, date: postDate(time, today), views: cell(4), likes: cell(5),
            comments: count.match(/\[([\d,]+)\]/)?.[1] ?? '0',
            notice: category.includes('공지'), codes: extractCodes(title), ltx: /ltx/i.test(title),
        });
    });
    if (!loggedIn && !posts.length) throw new LoginRequired('kone');
    return { loggedIn, posts, lastPage };
}

// 공유 글에 적힌 기간('30일', 'ㄱㄱ 30')을 작성일에 더한 날짜. 공유 글인지는 긴 영숫자 문자열이 있는지로만 보고, 그 내용은 풀거나 저장하지 않는다.
function expiryDate(body, date) {
    const encoded = /[A-Za-z0-9+/]{24,}={0,2}/g;
    const text = body.find('*').addBack().contents().map((_, node) => (node.type === 'text' ? node.data : '')).get()
        .join('\n').replace(/https?:\/\/\S+/g, ' ');
    if (!date || !encoded.test(text)) return '';
    const match = text.replace(encoded, ' ').match(/(?<![\d.]|월\s*)(\d{1,3})\s*일(?!\s*(?:전|차|에|날))|ㄱㄱ\s*(\d{1,3})(?!\d)/);
    const days = Number(match?.[1] ?? match?.[2]);
    if (!days) return '';
    const day = new Date(date.slice(0, 10) + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() + days);
    return day.toISOString().slice(0, 10);
}

export function parseKonePost(html) {
    const $ = load(html);
    const article = $('article').first();
    const scope = article.length ? article : $('main').first();
    const local = scope.find('header, .post-header, .article-header').first();
    const header = local.length ? local : $('main > header, body > header, .post-header, .article-header').first();
    const field = selector => header.find(selector).first().text().trim();
    const title = field('h1, h2, .title') || $('article > h1, main > h1, body > h1').first().text().trim();
    if (!title && $('body').text().includes('게시글을 찾을 수 없습니다')) throw new Error('삭제되었거나 없는 글입니다.');
    if (!title) throw new LoginRequired('kone');
    const stamp = header.text().match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d\d:\d\d)/);
    const date = stamp ? postDate(stamp[1].padStart(2, '0') + '.' + stamp[2].padStart(2, '0'), koreaToday()) + ' ' + stamp[3] : '';
    const body = scope.find('.article-prose, .article-body, .post-body, .article-content, .post-content, .prose, [itemprop="articleBody"]').first();
    const images = new Map();
    (body.length ? body : scope).find('img[src]').each((_, img) => {
        const node = $(img);
        if (node.closest('header, .post-header, .article-header, footer, aside, nav, .comments, [class*="rounded-full"], .object-cover.h-full.w-full').length) return;
        const src = node.attr('src');
        if (!URL.canParse(src, 'https://kone.gg/')) return;
        const url = new URL(src, 'https://kone.gg/');
        if (url.origin !== 'https://gimel.mittere.io' || url.protocol !== 'https:' || url.username || url.password) return;
        if (!images.has(url.pathname)) images.set(url.pathname, url.href);
    });
    return {
        title, author: field('.author, [rel="author"], [data-author]'), date,
        category: field('.category, [data-category]'), views: field('.views, [data-views]'),
        likes: field('.likes, [data-likes]'), comments: field('.comments, [data-comments]') || '0',
        images: [...images.values()], expires: expiryDate(body, date),
    };
}
