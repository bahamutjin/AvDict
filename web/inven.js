// www.inven.co.kr 오픈이슈갤러리(/board/webzine/2097) 목록과 글을 읽는다.
// 목록: .board-list table tbody의 글 줄(공지 tr.notice는 뺀다) a.subject-link. 쪽 번호는 #paging(마지막 쪽 번호는 없고 「다음」이 다음 10쪽 첫 쪽).
// 글: 제목 .articleTitle h1, 분류 .articleCategory, 날짜 .articleDate('2026-12-17 15:49'), 본문 #powerbbsContent.
// 배우 이름은 한국어로 적는다. 「한국어명(日本語名)」 꼴이면 둘 다 읽고, 그 밖에는 known(이미 아는 한국어명 → 일본어명)에 있는 이름만 배우로 본다.
//
// 본문 선택자: #powerbbsContent
// 뺀 영역: 머리 광고(.googleSubjectAd), 추천·공유 버튼(#bbsViewRecom), 작성자 프로필·서명(.inventory-section, #powerbbsViewSignContents),
//   댓글, 사이드바·머리글·꼬리글, 인벤 아이콘·이모티콘(static.inven.co.kr), 다른 주소로 가는 링크 사진, 동영상(video)
import { load } from 'cheerio';

const BOARD = 'https://www.inven.co.kr/board/webzine/2097';
const POST = /^https:\/\/www\.inven\.co\.kr\/board\/webzine\/2097\/(\d+)$/;
// 앞 숫자 접두 3자리(300NTK-387)까지 품번으로 본다. 접두 앞에 영문·숫자가 붙으면 품번으로 보지 않는다(web/scan.js extractCode 참고).
const CODE = /(?<![A-Za-z0-9-])(?:\d{3})?[A-Z]{2,6}-\d{3,5}(?![A-Za-z0-9])/g;
// 한국어명(日本語名): '카와키타 사이카(河北彩花)'
const NAMED = /([가-힣]{2,6}(?: [가-힣]{1,6}){0,2})\s?[(（]([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー・]{2,12})[)）]/gu;

const clean = text => text.replace(/\s+/g, ' ').trim();

// 목록 페이지: 글 주소(쪽 번호 같은 뒤 붙임은 뗀다)와 보이는 가장 큰 쪽 번호
export function parseInvenList(html) {
    const $ = load(html);
    const urls = $('.board-list tbody tr').not('.notice').find('a.subject-link[href]').map((_, a) => {
        const href = $(a).attr('href');
        if (!URL.canParse(href, BOARD)) return '';
        const url = new URL(href, BOARD);
        return POST.test(url.origin + url.pathname) ? url.origin + url.pathname : '';
    }).get().filter(Boolean);
    const pages = $('#paging a[href]').map((_, a) => {
        const href = $(a).attr('href');
        return URL.canParse(href) ? Number(new URL(href).searchParams.get('p')) || 0 : 0;
    }).get();
    return { urls: [...new Set(urls)], lastPage: Math.max(1, ...pages) };
}

// 글 하나: { title, date, category, image, actors: [{ ko, ja }], codes, text, images }
// known: Map(한국어명 → 일본어명) 또는 Set(한국어명)
export function parseInvenPost(html, known = new Map()) {
    const $ = load(html);
    const title = clean($('.articleTitle h1').first().text()) || $('meta[property="og:title"]').attr('content')?.trim() || '';
    const date = clean($('.articleDate').first().text()).match(/\d{4}-\d{2}-\d{2}/)?.[0] || '';
    const category = clean($('.articleCategory').first().text()).replace(/^\[|\]$/g, '');
    const body = $('#powerbbsContent').first();
    body.find('script, style, iframe, video, .googleSubjectAd').remove();

    const images = [...new Set(body.find('img').filter((_, img) => {
        const href = $(img).closest('a').attr('href') || '';
        return !href || /\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(href);
    }).map((_, img) => ($(img).attr('data-src') || $(img).attr('src') || '').replace(/\?MW=\d+$/, '')).get()
        .filter(src => /^https?:\/\//.test(src) && !/static\.inven\.co\.kr|icon|emoticon|emoji/i.test(src)))];

    // 본문 글자: 링크 주소(파일 공유 링크 포함)는 읽지 않는다.
    const copy = body.clone();
    copy.find('a').each((_, a) => { if (/^https?:\/\//.test(clean($(a).text()))) $(a).remove(); });
    copy.find('br').replaceWith('\n');
    copy.find('div, p').each((_, el) => { $(el).append('\n'); });
    const text = copy.text().split('\n').map(clean).filter(Boolean).join('\n');

    const all = `${title}\n${text}`;
    const actors = new Map();
    for (const m of all.matchAll(NAMED)) if (!actors.has(m[1])) actors.set(m[1], { ko: m[1], ja: m[2] });
    const names = known instanceof Map ? known : new Map([...known].map(ko => [ko, '']));
    for (const [ko, ja] of names) {
        if (ko.length >= 2 && !actors.has(ko) && all.includes(ko)) actors.set(ko, { ko, ja: ja || '' });
    }
    const codes = [...new Set(all.normalize('NFKC').toUpperCase().match(CODE) || [])];
    return { title, date, category, image: images[0] || '', actors: [...actors.values()], codes, text, images };
}
