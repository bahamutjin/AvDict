// eenuki.ldblog.jp(ええぬき) 글을 읽는다.
// 글 제목은 「배우명 | おっぱいまとめ」 꼴이고, 본문은 배우명(h2), 판매 광고 목록(今売れている動画), 이미지(画像), X 게시물 모음이다.
import { load } from 'cheerio';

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

// 「藤森里穂 | おっぱいまとめ」 → 「藤森里穂」. 이 꼴이 아니거나 일반 낱말이면 ''.
function actorOf(title) {
    const name = title.match(/^([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]{2,12})\s*[|｜]\s*\S*(?:おっぱい|画像|動画|まとめ)\S*$/u)?.[1] || '';
    return COMMON.test(name) ? '' : name;
}

// 글 하나: { title, date, image, actor, codes, images, text }
export function parseEenukiPost(html) {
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

    // X 게시물마다 줄을 나누고, 글자로 적힌 링크(광고, 파일 공유 등)는 지운다.
    body.find('h2, h3, p, blockquote, li, br').after('\n');
    const text = body.text().replace(/(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}\/[\w\-./?=&%#:;~+…]*/gi, '')
        .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
    const codes = [...new Set(`${title}\n${text}`.match(/\b[A-Z]{2,6}-\d{3,5}\b/g))];
    return { title, date, image, actor: actorOf(title), codes, images, text };
}
