// mayonakabin.com(真夜中便, 마요나카빈) 목록과 글을 읽는다. WordPress(SWELL) 사이트다.
// 목록: 첫 화면과 /page/N/의 글 카드(#main_content .p-postList__item a.p-postList__link)
// 글: 작품마다 제목(h2)과 정보 표(出演者·出演, 発売日·配信開始日, メーカー·レーベル, 品番). 品番은 'SQTE-628' 또는 FANZA ID('mida00867')로 적는다.
// 랭킹 글(「中出しの新着人気作品4選」, 「DUGA人気作品おすすめ4選」 등): 제목이 「1. …」처럼 번호로 시작하고 그 순서가 순위다.
//   표에 「総合ランキング1位」가 있으면 그 순위를 쓴다(DUGA 글은 1·2·3·5위를 골라 싣는다).
//
// 본문 선택자: .post_content
// 뺀 영역: 사이드바(#sidebar), 목차(.p-toc), 관련 글(.p-relatedPosts), 머리글·꼬리글, 18세 확인 창(#age-gate),
//   FANZA·DUGA·ソクミル 링크로 감싼 작품 사진, 샘플 동영상(iframe), 버튼
// 이 사이트 본문 사진은 모두 쇼핑몰 링크라 images는 대개 비어 있다. 대표 이미지(image)는 사이트가 만든 og:image(eyecatch)다.
import { load } from 'cheerio';
import { fanzaCode } from './avloveko.js';

const ORIGIN = 'https://mayonakabin.com';
// 앞 숫자 접두 3자리(300NTK-387)까지 품번으로 본다. 접두 앞에 영문·숫자가 붙으면 품번으로 보지 않는다(web/scan.js extractCode 참고).
const CODE = /(?<![A-Za-z0-9-])(?:\d{3})?[A-Z]{2,6}-\d{3,5}(?![A-Za-z0-9])/g;
const SHOP = /fanza\.co|dmm\.co|duga\.jp|sokmil\.com|mgstage\.com/;

const clean = text => text.replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');

function dateOf(text) {
    const m = text.normalize('NFKC').match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
    return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : '';
}

// 'SQTE-628' 그대로, 'mida00867' → 'MIDA-867'
function codeOf(text) {
    const value = clean(text).normalize('NFKC');
    return value.toUpperCase().match(/^(?:\d{3})?[A-Z]{2,6}-\d{3,5}$/)?.[0] || fanzaCode(value);
}

// '工藤あすか（27）'、'りの、あかり' → 이름 목록. '表記なし'는 빈 목록.
function castOf(text) {
    return clean(text).split(/[、,／/]\s*/).map(name => name.replace(/[（(][^）)]*[）)]/g, '').trim())
        .filter(name => name && !/^(?:表記なし|不明|ー|－|-)$/.test(name));
}

// 목록 페이지: 글 주소와 마지막 쪽
export function parseMayonakabinList(html) {
    const $ = load(html);
    const urls = $('#main_content .p-postList__item a.p-postList__link[href]').map((_, a) => $(a).attr('href')).get()
        .filter(href => URL.canParse(href) && new URL(href).origin === ORIGIN && /^\/[\w-]+\/$/.test(new URL(href).pathname));
    const pages = $('.c-pagination .page-numbers').map((_, el) => Number(clean($(el).text())) || 0).get();
    return { urls: [...new Set(urls)], lastPage: Math.max(1, ...pages) };
}

// 글 하나: { title, date, image, actors: [{ ja }], codes, works, ranks, text, images }
// works: [{ code, title, actors, date, maker }], ranks: [{ rank, code, actor }](품번이 없으면 code는 '')
export function parseMayonakabinPost(html) {
    const $ = load(html);
    const meta = property => $(`meta[property="${property}"]`).first().attr('content')?.trim() || '';
    const content = $('.post_content').first();
    content.find('script, style, noscript, iframe, .p-toc, .p-relatedPosts, .swell-block-button').remove();

    const works = [];
    const ranks = [];
    content.find('h2').each((_, h) => {
        const head = clean($(h).text());
        const part = $(h).nextUntil('h2');
        const table = part.filter('table').add(part.find('table')).first();
        if (!table.length) return;
        const rows = {};
        table.find('tr').each((__, tr) => {
            const key = clean($(tr).children('th, td').first().text());
            const value = $(tr).children('td').last();
            if (key && value.length) rows[key] = clean(value.text());
        });
        const code = codeOf(rows['品番'] || '');
        const actors = castOf(rows['出演者'] || rows['出演'] || '');
        const number = head.match(/^(\d{1,3})[.．、]\s*/);
        const title = head.replace(/^\d{1,3}[.．、]\s*/, '');
        if (!code && !actors.length && !number) return;
        works.push({
            code, title, actors,
            date: dateOf(rows['発売日'] || rows['配信開始日'] || ''),
            maker: rows['メーカー'] || rows['レーベル'] || '',
        });
        if (number) {
            const overall = Object.values(rows).join(' ').match(/総合ランキング(\d{1,3})位/)?.[1];
            ranks.push({ rank: Number(overall || number[1]), code, actor: actors[0] || '' });
        }
    });

    // 쇼핑몰 링크 사진은 뺀다.
    const images = [...new Set(content.find('img').filter((_, img) => !SHOP.test($(img).closest('a').attr('href') || ''))
        .map((_, img) => $(img).attr('data-src') || $(img).attr('src') || '').get()
        .filter(src => /^https?:\/\//.test(src) && !/icon|emoji|button|no_img/i.test(src)))];

    const text = content.find('h2, h3, p, li, th, td').filter((_, el) => !$(el).find('p, li, td').length)
        .map((_, el) => clean($(el).text())).get().filter(Boolean).join('\n');
    const codes = [...new Set([...works.map(w => w.code).filter(Boolean), ...(text.normalize('NFKC').match(CODE) || [])])];
    const actors = [...new Set(works.flatMap(w => w.actors))].map(ja => ({ ja }));
    const date = $('time.c-postTitle__date').attr('datetime') || $('.p-articleMetas time.c-postTimes__posted').attr('datetime')
        || meta('article:published_time') || '';
    return {
        title: clean($('h1.c-postTitle__ttl').first().text()) || meta('og:title'),
        date: date.slice(0, 10),
        image: images[0] || meta('og:image'),
        actors, codes, works,
        // 번호 붙은 제목이 둘 이상이어야 랭킹 글로 본다. 품번도 배우도 없는 순위는 이을 곳이 없어 뺀다.
        ranks: ranks.length >= 2 ? ranks.filter(r => r.code || r.actor) : [],
        text, images,
    };
}
