import { load } from 'cheerio';
import { LoginRequired } from './login.js';

export const koreaToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());

function postDate(raw, today) {
    if (/^\d\d:\d\d$/.test(raw)) return today;
    const match = raw.match(/^(?:(\d\d)\.)?(\d\d)\.(\d\d)$/);
    if (!match) return '';
    const [, yy, month, day] = match;
    const md = month + '-' + day;
    const year = yy ? '20' + yy : Number(today.slice(0, 4)) - Number(md > today.slice(5));
    return year + '-' + md;
}

export function extractCodes(title) {
    const codes = new Set();
    const pattern = /(?<![a-z])(?:FC2[-_ ]*(?:PPV[-_ ]*)?(\d{5,})|([a-z]{2,})(?:[-\s]+(\d{2,})|(\d{3,})))(?![a-z\d]|\.\d)/gi;
    for (const [, fc2, prefix, separated, joined] of title.matchAll(pattern)) {
        if (fc2) codes.add('FC2-PPV-' + fc2);
        else if (!/^(LTX|GB|MB|TB)$/i.test(prefix)) codes.add(prefix.toUpperCase() + '-' + (separated || joined));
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
