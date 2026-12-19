// 이토랜드(etoland.co.kr) 게시판 목록과 글을 읽는다. 로그인한 Chrome에서 받은 HTML을 쓴다(Next.js로 그린 페이지).
// 목록: 머리 줄(번호·카테고리·제목·글쓴이·날짜·추천·조회) 바로 뒤의 main ul.divide-y > li.
//   첫 칸이 글 번호(숫자)인 줄만 글이다(공지 줄은 번호 칸에 아이콘이 있다). 목록 주소의 게시판 글만 고른다
//   (목록 사이에 끼운 다른 게시판 글, 아래·옆의 인기글은 뺀다).
//   날짜 칸은 24시간 안의 글이면 '16:18', 그 전이면 '12-16'이라 now(한국 시각)로 연도·날짜를 채운다.
// 글: 제목 main h1, 그 앞 '[분류]', '[댓글수 (10)]', 같은 section의 작성자(.nickname)와
//   '2026-12-17 (목) 05:42 / 조회 : 771 / 추천 : 23'.
//
// 본문 선택자: .view-content
// 뺀 영역: 주소 복사 줄(.link-copy), 앱 설치 안내, 반응 버튼(좋아요 등), 추천 버튼, 댓글(#comment-section),
//   작성자 등급 아이콘(.member-icon), 사이트 아이콘·이모티콘·배너(web/media.js isDecor), 다른 주소로 가는 링크 사진
// 동영상: 본문의 <video>·mp4 주소는 videos로 돌려준다(수집에서 앞 6초 움짤로 만든다. web/media.js).
// 본문 글: 정보가 있는 줄만 남긴다. 다운로드·클라우드·비밀번호·주소가 있는 줄, 인사·감사·광고 줄은 버린다
//   (다운로드 링크·클라우드 이름·비밀번호는 저장하지 않는다는 사용자 규칙). 품번이 하나인 글의 출시일·제작사는 works로 돌려준다.
import { load } from 'cheerio';
import { unpadCode } from './kone.js';
import { splitImages, videoUrls } from './media.js';

const ORIGIN = 'https://etoland.co.kr';
const POST = /^\/b\/([\w-]+)\/view\/([^/?#]*-\d+)$/;

const clean = text => text.replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');
const num = text => {
    const m = String(text || '').replace(/,/g, '').match(/\d+/);
    return m ? Number(m[0]) : null;
};

// 글 주소: '/b/star02/view/<슬러그>-<번호>?category=배우' → 'https://etoland.co.kr/b/star02/view/<슬러그>-<번호>'. 글 주소가 아니면 ''.
export function etolandPostUrl(href) {
    if (!href || !URL.canParse(href, ORIGIN)) return '';
    const url = new URL(href, ORIGIN);
    if (!/^(?:www\.)?etoland\.co\.kr$/.test(url.hostname)) return '';
    return POST.test(url.pathname) ? ORIGIN + url.pathname : '';
}

// 한국 시각의 연·월·일·시·분
function koreaToday(now) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map(p => [p.type, p.value]));
    return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), time: `${parts.hour}:${parts.minute}` };
}

// 목록 날짜 칸: '16:18'(24시간 안: 지금보다 늦은 시각이면 어제), '12-16'(올해, 오늘보다 뒤면 작년), '2025-12-16'
function listDate(text, now) {
    const value = clean(text);
    const today = koreaToday(now);
    let m = value.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
        const time = `${pad(m[1])}:${m[2]}`;
        const day = time > today.time ? koreaToday(new Date(now.getTime() - 864e5)) : today;
        return `${day.year}-${pad(day.month)}-${pad(day.day)} ${time}`;
    }
    m = value.match(/^(\d{4})[-.](\d{1,2})[-.](\d{1,2})$/);
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = value.match(/^(\d{1,2})[-.](\d{1,2})$/);
    if (m) {
        const month = Number(m[1]), day = Number(m[2]);
        const later = month > today.month || (month === today.month && day > today.day);
        return `${later ? today.year - 1 : today.year}-${pad(month)}-${pad(day)}`;
    }
    return '';
}

// 목록 페이지: [{ url, title, date, views, likes, comments, category }]
// now: 오늘 날짜 기준(시험용). 날짜 칸에 연도가 없어서 쓴다.
export function parseEtolandList(html, listUrl, now = new Date()) {
    const $ = load(html);
    const board = new URL(listUrl, ORIGIN).pathname.match(/^\/b\/([\w-]+)\//)?.[1] || '';
    const lists = $('main ul.divide-y');
    const list = lists.filter((_, ul) => /번호/.test($(ul).prev().text()) && /제목/.test($(ul).prev().text())).first();
    const posts = [];
    (list.length ? list : lists.first()).children('li').each((_, li) => {
        const cells = $(li).children('div');
        if (!/^\d+$/.test(clean(cells.first().text()))) return; // 공지·광고 줄
        const link = $(li).find('a[href*="/view/"]').not('.comment-xs').filter((__, a) => !!etolandPostUrl($(a).attr('href'))).first();
        const url = etolandPostUrl(link.attr('href'));
        if (!url || new URL(url).pathname.split('/')[2] !== board) return;
        const comment = $(li).find('a.comment-xs').first();
        const tail = cells.slice(-3); // 날짜, 추천, 조회
        posts.push({
            url,
            title: clean(link.text()),
            date: listDate(tail.eq(0).text(), now),
            views: num(tail.eq(2).text()),
            likes: num(tail.eq(1).text()),
            comments: comment.length ? num(comment.text()) : 0,
            category: clean($(li).find('a[href*="/list?category="]').first().text()).replace(/^\[|\]$/g, ''),
        });
    });
    return [...new Map(posts.map(p => [p.url, p])).values()];
}

// 본문 사진 주소: btcdn의 크기 줄인 주소('/optimize/w_920,.../https://...')는 원본으로 바꾼다.
function imageUrl(src) {
    const value = (src || '').trim();
    const original = value.match(/\/optimize\/[^/]+\/(https?:\/\/.+)$/)?.[1];
    return original || value;
}

// 다운로드·클라우드·비밀번호·주소가 적힌 줄
const SECRET = /https?:\/\/|www\.|\b[\w-]+\.(?:com|net|org|io|me|to|cc|co|kr|jp)\b|다운|받기|링크|클라우드|드라이브|mega|mediafire|pixeldrain|gofile|k2s|keep2share|rapidgator|tezfiles|fboom|katfile|nitroflare|filejoker|파일조|토렌트|torrent|magnet|웹하드|mybox|텔레그램|telegram|비번|비밀번호|암호|password|passwd|\bpw\b|압축|분할|\.(?:zip|rar|7z)\b|용량/i;
// 인사·감사·광고 줄
const CHATTER = /안녕|반갑|감사|고맙|즐감|즐거운|좋은\s*(?:하루|밤|주말|시간)|추천\s*(?:부탁|좀|꾹)|댓글|구독|퍼옴|펌|출처|광고|홍보|카톡|문의|가입|이벤트|쿠폰|바로가기|이용\s*안내/;
// 앞 숫자 접두 3자리(300NTK-387)까지 품번으로 본다. 접두 앞에 영문·숫자가 붙으면 품번으로 보지 않는다(web/scan.js extractCode 참고).
const CODE = /(?<![A-Za-z0-9-])(?:\d{3})?[A-Z]{2,6}-\d{3,5}(?![A-Za-z0-9])/g;
const RELEASE = /(?:발매일?|출시일?|release(?:\s*date)?|発売日|配信開始日)\s*[:：]?\s*(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/i;
const MAKER = /(?:제작사|메이커|maker|studio|스튜디오|레이블|label|メーカー|レーベル)\s*[:：]\s*([^\n|/]+)/i;

// 본문 줄에서 정보가 있는 줄만 남긴다('ㅎㅎ ^^'처럼 낱자·기호뿐인 줄도 버린다). { lines, dropped }
export function keepInfoLines(lines) {
    const kept = [];
    let dropped = 0;
    for (const line of lines) {
        if (!/[가-힣A-Za-z0-9\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u.test(line) || SECRET.test(line) || CHATTER.test(line)) dropped++;
        else kept.push(line);
    }
    return { lines: kept, dropped };
}

// 품번이 하나뿐인 글의 출시일·제작사: [{ code, actors: [], date, maker }]. 둘 다 없거나 품번이 여럿이면 []
export function releaseInfo(title, text) {
    const codes = [...new Set(`${title}\n${text}`.normalize('NFKC').toUpperCase().match(CODE)?.map(unpadCode))];
    if (codes.length !== 1) return [];
    const d = text.match(RELEASE);
    const date = d ? `${d[1]}-${pad(d[2])}-${pad(d[3])}` : '';
    const maker = clean(text.match(MAKER)?.[1] || '');
    return date || maker ? [{ code: codes[0], actors: [], date, maker }] : [];
}

// 글 하나: { title, date, author, category, views, likes, comments, text, images, videos, works, dropped }
// dropped: { images(꾸밈 이미지로 뺀 수), lines(버린 줄 수) }
export function parseEtolandPost(html, url) {
    const $ = load(html);
    const body = $('.view-content').first();
    if (!body.length) {
        const login = $('input[type="password"]').length
            || /로그인이 필요|로그인 후 이용|성인인증/.test(clean($('main').text() || $('body').text()))
            || /\/(?:login|bbs\/login)/.test(url ? new URL(url, ORIGIN).pathname : '');
        if (login) throw new Error('이토랜드 로그인이 필요합니다.');
        throw new Error('이토랜드 글 본문을 찾지 못했습니다');
    }

    const h1 = $('main h1').first();
    const head = h1.closest('section');
    const meta = clean(head.text());
    const date = meta.match(/(\d{4}-\d{2}-\d{2})\s*(?:\([^)]*\))?\s*(\d{2}:\d{2})?/);

    body.find('script, style, .link-copy').remove();
    const videos = videoUrls($, body, url || ORIGIN);
    body.find('iframe, video').remove();
    const found = [...new Set(body.find('img').filter((_, img) => {
        const href = $(img).closest('a').attr('href') || '';
        return !href || /\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(href);
    }).map((_, img) => imageUrl($(img).attr('data-src') || $(img).attr('src'))).get()
        .filter(src => /^https?:\/\//.test(src)))];
    const { kept: images, dropped: decor } = splitImages(found);

    // 본문 글자: 링크 주소만 쓴 링크는 읽지 않는다.
    const copy = body.clone();
    copy.find('a').each((_, a) => { if (/^https?:\/\//.test(clean($(a).text()))) $(a).remove(); });
    copy.find('br').replaceWith('\n');
    copy.find('div, p, li').each((_, el) => { $(el).append('\n'); });
    const { lines, dropped } = keepInfoLines(copy.text().split('\n').map(clean).filter(Boolean));
    const text = lines.join('\n');
    const title = clean(h1.text());

    return {
        title,
        date: date ? (date[2] ? `${date[1]} ${date[2]}` : date[1]) : '',
        author: clean(head.find('.nickname').first().text()),
        category: clean(h1.prev('span').text()).replace(/^\[|\]$/g, ''),
        views: num(meta.match(/조회\s*:\s*([\d,]+)/)?.[1]),
        likes: num(meta.match(/추천\s*:\s*([\d,]+)/)?.[1]),
        comments: num(meta.match(/댓글수\s*\(\s*([\d,]+)\s*\)/)?.[1]),
        text,
        images,
        videos,
        works: releaseInfo(title, text),
        dropped: { images: decor.length, lines: dropped },
    };
}
