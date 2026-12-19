// eenuki.ldblog.jp(ええぬき) 글을 읽는다.
// 글 제목은 「배우명 | おっぱいまとめ」 꼴이고, 본문은 배우명(h2), 판매 광고 목록(今売れている動画), 이미지(画像), X 게시물 모음이다.
import { load } from 'cheerio';
import { unpadCode } from './kone.js';

const POST = /^https:\/\/eenuki\.ldblog\.jp\/archives\/\d+\.html$/;
const AD_HEAD = '今売れている動画';
// 배우명 자리에 올 수 있는 일반 낱말
const COMMON = /乳|尻|おっぱい|エロ|人妻|熟女|素人|女子|美女|美少女|女優|ギャル|アイドル|グラビア|コスプレ|水着|下着|制服|盗撮|パンチラ|ナース|メイド|画像|動画|まとめ|ランキング/;

// 목록 페이지: 본문 글 주소와 마지막 페이지
export function parseEenukiList(html) {
    const $ = load(html);
    const urls = $('#main .article-title a[href]').map((_, a) => $(a).attr('href')).get().filter(href => POST.test(href));
    // 지금 보는 쪽은 링크가 아니므로 글자로 읽는다.
    const pages = $('.pager ol.paging-number > li, .pager li.paging-last').map((_, li) => Number($(li).text().trim()) || 0).get();
    return { urls: [...new Set(urls)], lastPage: Math.max(1, ...pages) };
}

// 「藤森里穂 | おっぱいまとめ」 → 「藤森里穂」. 이 꼴이 아니거나 일반 낱말이면 ''. known: 이미 아는 배우명(일반 낱말이 들어 있어도 배우로 본다)
function actorOf(title, known) {
    const name = title.match(/^([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー・A-Za-z]{2,16})\s*[|｜]\s*\S*(?:おっぱい|画像|動画|まとめ)\S*$/u)?.[1] || '';
    return COMMON.test(name) && !known.has(name) ? '' : name;
}

// 광고·판매 글. 원문이 짧은 글(배우명만 적은 글)과 자동 답글도 반응으로 보지 않는다.
const AD = /\bPR\b|ＰＲ|fanza\.co|dmm\.co|mgstage|duga\.jp|amzn|セール|割引|％OFF|%OFF|リプ欄|販売中|無料サンプル|クーポン/i;
const LINK = /(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}\/[\w\-./?=&%#:;~+…]*/gi;

// 「#배우명のツイート」 구역의 X 게시물: [{ name, account, date, text }]. 광고와 같은 글은 뺀다. 게시물 주소는 글에 없다.
function parseTweets($, body, actor) {
    const tweets = new Map();
    const head = body.find('h3').filter((_, h) => /^#.+のツイート$/.test($(h).text().trim())).first();
    head.parent().find('blockquote').each((_, quote) => {
        const original = $(quote).find('p').first().text();
        const [, name, account, day] = $(quote).clone().find('p').remove().end().text().replace(/\s+/g, ' ').match(/— (.*) \(@(\w+)\) ?(.*?)\s*$/) ?? [];
        const text = original.replace(/^\s*返信先:@\w+(?:他\d+人)?/, '').replace(LINK, '').replace(/\s+/g, ' ').trim();
        const rest = text.replaceAll(actor, '').replace(/#\S+|[^\p{L}\p{N}]/gu, '');
        if (!account || account === 'grok' || AD.test(name + original) || rest.length < 8) return;
        const time = Date.parse(`${day} UTC`);
        // 사진 링크: 글자가 pic.x.com/… 인 t.co 링크(게시물 번호는 t.co를 따라가야 안다)
        const pics = $(quote).find('p').first().find('a[href^="https://t.co/"]').filter((_, a) => /^pic\.(?:x|twitter)\.com\//.test($(a).text().trim()))
            .map((_, a) => $(a).attr('href')).get();
        tweets.set(`${account} ${text}`, { name, account, date: time ? new Date(time).toISOString().slice(0, 10) : '', text, pics });
    });
    return [...tweets.values()];
}

// 글 하나: { title, date, image, actor, codes, images, tweets }. 품번은 제목과 광고가 아닌 게시물에서 읽는다.
export function parseEenukiPost(html, known = new Set()) {
    const $ = load(html);
    const title = $('h1.article-title').first().text().trim();
    const date = ($('.article-date time').attr('datetime') || '').slice(0, 10);
    const body = $('.article-body-inner').first();
    body.find('script, style, iframe').remove();
    body.find('h3').filter((_, h) => $(h).text().trim() === AD_HEAD).each((_, h) => {
        $(h).nextUntil('h3').addBack().remove();
    });

    const images = [...new Set(body.find('img[src^="http"]')
        .filter((_, img) => !/al\.(?:fanza|dmm)\.co/.test($(img).closest('a').attr('href') || ''))
        .map((_, img) => $(img).attr('src')).get()
        .filter(src => !/emoji|icon/i.test(src)))].slice(0, 10);
    // livedoor 공통 로고는 이 글의 그림이 아니다.
    const cover = $('meta[property="og:image"]').attr('content') || '';
    const image = images[0] || (cover.includes('/img/usr/cmn/') ? '' : cover);

    const actor = actorOf(title, known);
    const tweets = actor ? parseTweets($, body, actor) : [];
    const codes = [...new Set([title, ...tweets.map(({ text }) => text)].join('\n').match(/\b(?:\d{3})?[A-Z]{2,6}-\d{3,5}\b/g)?.map(unpadCode))];
    return { title, date, image, actor, codes, images, tweets };
}
