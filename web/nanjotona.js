// nanjotona.blog.jp(よるまとめch, livedoor 블로그) 목록과 글을 읽는다. 5ch 스레드를 모은 글이다.
// 목록: #main-inner article h2.article-title a, 쪽 번호는 .pager(eenuki와 같은 livedoor 틀)
// 글: 댓글(.thread-res)마다 번호·이름·날짜와 본문(.thread-res-body). 사이트가 댓글에서 찾은 배우는
//   광고 카드의 「<배우>の関連作品」(.thread-product-note)에 적혀 있어 그것을 배우로 쓴다.
//
// 본문 선택자: .article-body-inner .matome-thread .thread-res-body
// 뺀 영역: 자동 번역 칸(.yoru-lang-panel의 data-lang이 ja가 아닌 것), 글 머리 DUGA 광고(.matome-auto-thumbnail-wrap, og:image도 이 광고 사진), 댓글 옆 광고 카드(aside.thread-product-card),
//   언어 전환 버튼(.yoru-lang-switch), 사이드바(#sidebar-left, #sidebar-right), 머리글·꼬리글, 이모지·아이콘
// 댓글 본문의 사진은 <img>와, 이미지 파일로 바로 가는 링크(예: https://tadaup.jp/xxx.jpg)다. 다른 주소 링크는 읽지 않는다.
import { load } from 'cheerio';

const POST = /^https:\/\/nanjotona\.blog\.jp\/archives\/\d+\.html$/;
// 앞 숫자 접두 3자리(300NTK-387)까지 품번으로 본다. 접두 앞에 영문·숫자가 붙으면 품번으로 보지 않는다(web/scan.js extractCode 참고).
const CODE = /(?<![A-Za-z0-9-])(?:\d{3})?[A-Z]{2,6}-\d{3,5}(?![A-Za-z0-9])/g;
const IMAGE = /^https?:\/\/[^\s"'<>]+\.(?:jpe?g|png|webp|gif)(?:\?[^\s"'<>]*)?$/i;

const clean = text => text.replace(/\s+/g, ' ').trim();

// 목록 페이지: 글 주소와 마지막 쪽
export function parseNanjotonaList(html) {
    const $ = load(html);
    const urls = $('#main-inner article .article-title a[href]').map((_, a) => $(a).attr('href')).get().filter(href => POST.test(href));
    const pages = $('.pager ol.paging-number > li, .pager li.paging-last').map((_, li) => Number(clean($(li).text())) || 0).get();
    return { urls: [...new Set(urls)], lastPage: Math.max(1, ...pages) };
}

// 글 하나: { title, date, image, actors: [{ ja }], codes, text, images, res: [{ no, date, text }] }
// known: 이미 아는 배우 일본어명. 댓글·제목에 나오면 배우에 더한다(광고 카드에 없는 배우).
export function parseNanjotonaPost(html, known = new Set()) {
    const $ = load(html);
    const title = clean($('h1.article-title').first().text());
    const date = ($('.matome-entry-meta time[datetime], time[itemprop="datePublished"]').first().attr('datetime') || '').slice(0, 10);
    const body = $('.article-body-inner').first();

    // 자동 번역(영어·한국어·중국어) 칸은 같은 스레드의 사본이다.
    body.find('.yoru-lang-panel').not('[data-lang="ja"]').remove();
    // 광고 카드의 「배우の関連作品」. 광고를 지우기 전에 읽는다.
    const names = new Set(body.find('.thread-product-note').map((_, el) => clean($(el).text()).match(/^(.+?)の関連作品$/)?.[1] || '').get().filter(Boolean));
    body.find('script, style, iframe, .matome-auto-thumbnail-wrap, aside.thread-product-card, .yoru-lang-switch').remove();

    const res = [];
    const images = [];
    body.find('.matome-thread .thread-res').each((_, el) => {
        const node = $(el).find('.thread-res-body').first();
        node.find('img').each((__, img) => images.push($(img).attr('data-src') || $(img).attr('src') || ''));
        node.find('a[href]').each((__, a) => { if (IMAGE.test($(a).attr('href'))) images.push($(a).attr('href')); });
        // 다른 주소(파일 공유 링크 포함)와 앵커(>>4)는 글자에서 뺀다.
        const copy = node.clone();
        copy.find('a').remove();
        copy.find('br').replaceWith('\n');
        const text = copy.text().split('\n').map(clean).filter(Boolean).join('\n');
        const no = Number($(el).find('.thread-res-number').first().text().match(/\d+/)?.[0] || 0);
        // '2026/12/16(水)', '26/12/15(火)'
        const day = $(el).find('.thread-res-date').first().text().match(/(?<!\d)(\d{2}|\d{4})\/(\d{2})\/(\d{2})/);
        const year = day && (day[1].length === 2 ? '20' + day[1] : day[1]);
        if (text) res.push({ no, date: day ? `${year}-${day[2]}-${day[3]}` : '', text });
    });

    const unique = [...new Set(images.filter(src => /^https?:\/\//.test(src) && !/emoji|icon|parts\.blog\.livedoor/i.test(src)))];
    const text = res.map(r => r.text).join('\n');
    const codes = [...new Set([title, text].join('\n').normalize('NFKC').match(CODE) || [])];
    for (const name of known) if (name.length >= 2 && `${title}\n${text}`.includes(name)) names.add(name);
    return { title, date, image: unique[0] || '', actors: [...names].map(ja => ({ ja })), codes, text, images: unique, res };
}
