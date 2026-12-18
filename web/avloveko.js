// avloveko.com(AV러브코, マニアックＡＶ研究会) 목록과 글을 읽는다. WordPress(AFFINGER) 사이트다.
// 목록: 분류 페이지(/category/<분류>/, /category/<분류>/page/N/)의 글 카드(aside .kanren dl h3 a)
// 글: 배우마다 「女優プロフィール」 표(女優名, 生年月日, 身長/３サイズ, SNS)와 FANZA 작품 카드, 그 아래 발매 표(発売日, メーカー)가 이어진다.
//
// 본문 선택자: .entry-content
// 뺀 영역: 사이드바(#side), 관련 글·다른 글 카드(.kanren, .st-cardbox, 본문 안 다른 글로 가는 링크 사진),
//   FANZA·DMM 링크로 감싼 사진(작품 카드 pics.dmm.co.jp, 프로필 칸 사진 포함), 버튼(.wp-block-buttons), 머리글·꼬리글
// 이 사이트 본문 사진은 모두 FANZA 링크로 감싸져 있어 images는 대개 비어 있다.
// 배우 프로필 칸 사진(사이트에 올린 사진)은 actor.image로만 따로 주고, 저장할지는 저장 연결에서 정한다.
import { load } from 'cheerio';
import { snsLinks } from './ksk.js';

const ORIGIN = 'https://avloveko.com';
const SHOP = /(?:^|\.)(?:fanza|dmm)\.co(?:\.jp|m)?\//;
// 앞 숫자 접두 3자리(300NTK-387)까지 품번으로 본다. 접두 앞에 영문·숫자가 붙으면 품번으로 보지 않는다(web/scan.js extractCode 참고).
const CODE = /(?<![A-Za-z0-9-])(?:\d{3})?[A-Z]{2,6}-\d{3,5}(?![A-Za-z0-9])/g;

const clean = text => text.replace(/\s+/g, ' ').trim();
// 전각 숫자·영문을 반각으로(２０００年 → 2000年, Ｂ８２（Ｄ） → B82(D))
const half = text => text.normalize('NFKC');
const pad = n => String(n).padStart(2, '0');

// MGS 숫자 접두와 레이블 짝(300MIUM-161, 259LUXU-1892). cid가 이 짝 그대로 시작할 때만 접두를 남긴다.
const MGS_PREFIX = {
    stcv: '529', mium: '300', jac: '390', luxu: '259', suke: '428', ten: '459', ene: '550', ind: '534',
    beaf: '567', ankk: '726', erofv: '546', ppz: '563', srya: '417', shinki: '467', ntk: '300', maan: '300',
};

// DMM·FANZA 작품 ID(cid)를 품번으로(web/oppai.js codeOfCid도 이 함수를 쓴다).
// 앞 숫자는 대개 DMM 제작사 번호라 뗀다: '1sdam00184' → 'SDAM-184', '118abp00005' → 'ABP-005', 'h_1711maan01177' → 'MAAN-1177'.
// FANZA의 1stcv·h_1711suke 등은 MGS 같은 품번과 다른 작품인 경우가 있어 접두를 붙이지 않는다.
// 숫자 3자리 + 레이블이 MGS_PREFIX의 짝과 같을 때만 접두를 남긴다: '300mium161' → '300MIUM-161'(433neo처럼 짝이 아니면 뗌).
// 끝의 영문 한 글자(h_706naac00025b)는 버린다. 'tkk094' → 'TKK-094'. 영문 1~8자·숫자 2~6자만 품번으로 본다(h_1651y00402 → 'Y-402', yrnknkjsero00267 → '')
export function fanzaCode(cid) {
    const m = String(cid || '').toLowerCase().replace(/^h_\d+/, '').match(/^(\d*)([a-z]{1,8})(\d{2,6})[a-z]?$/);
    if (!m) return '';
    const prefix = MGS_PREFIX[m[2]] === m[1] ? m[1] : '';
    return `${prefix}${m[2].toUpperCase()}-${(m[3].replace(/^0+/, '') || '0').padStart(3, '0')}`;
}

// FANZA 링크 주소에서 cid를 꺼낸다(lurl 안의 id=… 또는 /cid=…/).
export function fanzaCid(href) {
    const decoded = decodeURIComponent(String(href || '').replace(/&amp;/g, '&'));
    return decoded.match(/[?&]id=([\w]+)/)?.[1] || decoded.match(/\/cid=([\w]+)/)?.[1] || '';
}

// '2000年2月10日' → '2000-02-10'. '－年－月－日'처럼 비어 있으면 ''.
function dateOf(text) {
    const m = half(text).match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
    return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : '';
}

// '164/B82(D)W60H92' → { height: '164cm', sizes: 'B82(D컵)-W60-H92' }
function bodyOf(text) {
    const t = half(text).replace(/\s+/g, '');
    const height = t.match(/^(1[3-9]\d)(?:cm)?\//)?.[1];
    const m = t.match(/B(\d{2,3})(?:\(([A-Z])\))?W(\d{2,3})H(\d{2,3})/);
    return {
        height: height ? height + 'cm' : '',
        sizes: m ? `B${m[1]}${m[2] ? `(${m[2]}컵)` : ''}-W${m[3]}-H${m[4]}` : '',
    };
}

const imgSrc = ($, img) => $(img).attr('data-src') || $(img).attr('src') || '';

// 표의 두 칸 줄을 { 키: td } 로
function rowsOf($, table) {
    const rows = {};
    $(table).find('tr').each((_, tr) => {
        const cells = $(tr).children('td, th');
        if (cells.length >= 2) rows[clean(cells.eq(0).text())] = cells.eq(1);
    });
    return rows;
}

// 목록 페이지: 글 주소와 마지막 쪽
export function parseAvlovekoList(html) {
    const $ = load(html);
    const urls = $('main aside .kanren dl h3 a[href]').map((_, a) => $(a).attr('href')).get()
        .filter(href => URL.canParse(href) && new URL(href).origin === ORIGIN && /^\/[\w-]+\/$/.test(new URL(href).pathname));
    const pages = $('.st-pagelink .page-numbers').map((_, el) => Number(clean($(el).text())) || 0).get();
    return { urls: [...new Set(urls)], lastPage: Math.max(1, ...pages) };
}

// 글 하나: { title, date, image, actors, codes, works, text, images }
// actors: [{ ja, kana, birth, height, sizes, sns, image }], works: [{ code, title, actors, date, maker }]
export function parseAvlovekoPost(html) {
    const $ = load(html);
    const meta = property => $(`meta[property="${property}"]`).first().attr('content')?.trim() || '';
    const content = $('.entry-content').first();
    content.find('script, style, noscript, iframe, .kanren, .st-cardbox, .wp-block-buttons').remove();

    const actors = new Map();
    content.find('table').each((_, table) => {
        const rows = rowsOf($, table);
        const name = rows['女優名'] && half(clean(rows['女優名'].text()));
        if (!name) return;
        // '白羽根すぅ（しらはねすぅ）' → 이름과 읽기
        const [, ja, kana = ''] = name.match(/^([^()]+?)\s*(?:\(([^()]*)\))?$/) || [, name];
        if (actors.has(ja)) return;
        const bodyKey = Object.keys(rows).find(key => /身長|サイズ/.test(key));
        const snsKey = Object.keys(rows).find(key => /^SNS/.test(key));
        const hrefs = snsKey ? rows[snsKey].find('a[href]').map((__, a) => $(a).attr('href')).get().join(' ') : '';
        // 프로필 표 옆 칸(같은 wp-block-columns)의 사진
        const photo = $(table).closest('.wp-block-columns').find('img').map((__, img) => imgSrc($, img)).get()
            .find(src => src.startsWith(`${ORIGIN}/wp-content/uploads/`)) || '';
        actors.set(ja, {
            ja, kana,
            birth: rows['生年月日'] ? dateOf(rows['生年月日'].text()) : '',
            ...bodyOf(bodyKey ? rows[bodyKey].text() : ''),
            sns: snsLinks(hrefs),
            image: photo,
        });
    });

    // FANZA 작품 카드: 링크 안에 작품 사진과 제목(span), 카드 아래 p에 출연 배우, 다음 표에 発売日·メーカー
    const works = new Map();
    content.find('a[href]').filter((_, a) => SHOP.test($(a).attr('href')) && $(a).find('span').length > 0).each((_, a) => {
        const code = fanzaCode(fanzaCid($(a).attr('href')));
        if (!code || works.has(code)) return;
        const card = $(a).parent();
        const cast = clean(card.children('p').first().text());
        const next = card.next();
        const rows = rowsOf($, next.is('table') ? next : next.is('figure') ? next.find('table').first() : $());
        works.set(code, {
            code,
            title: clean($(a).find('span').first().text()),
            actors: cast ? cast.split(/[、,／/]\s*/).map(clean).filter(Boolean) : [],
            date: rows['発売日'] ? dateOf(rows['発売日'].text()) : '',
            maker: rows['メーカー'] ? clean(rows['メーカー'].text()) : '',
        });
    });

    // 본문 사진: 쇼핑몰·다른 글로 가는 링크 사진은 뺀다.
    const images = [...new Set(content.find('img').filter((_, img) => {
        const href = $(img).closest('a').attr('href') || '';
        return !href || /\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(href);
    }).map((_, img) => imgSrc($, img)).get().filter(src => /^https?:\/\//.test(src) && !/icon|emoji|button/i.test(src)))];

    const text = content.find('h2, h3, p, td').filter((_, el) => !$(el).find('p, td').length)
        .map((_, el) => clean($(el).text())).get().filter(Boolean).join('\n');
    const codes = [...new Set([...works.keys(), ...(half(text).match(CODE) || [])])];
    return {
        title: clean($('h1.entry-title').first().text()) || meta('og:title'),
        date: meta('article:published_time').slice(0, 10),
        image: images[0] || meta('og:image'),
        actors: [...actors.values()],
        codes,
        works: [...works.values()],
        text,
        images,
    };
}
