// 로그인·사람 확인이 필요한 게시판(이토랜드, 바쿠사이)을 블로그 수집(web/feed.js collectBlog) 모양으로 바꾼다.
// 페이지는 사용자 Chrome(확장 프로그램)으로 읽고, 글 하나씩 차례로 읽는다.
import { bakusaiLastPage, bakusaiListPage, bakusaiListPageUrl, parseBakusaiList, parseBakusaiThread } from './bakusai.js';
import { parseEtolandList, parseEtolandPost } from './etoland.js';

// 앞 숫자 접두 3자리(300NTK-387)까지 품번으로 본다. 접두 앞에 영문·숫자가 붙으면 품번으로 보지 않는다(web/scan.js extractCode 참고).
const CODE = /(?<![A-Za-z0-9-])(?:\d{3})?[A-Z]{2,6}-\d{3,5}(?![A-Za-z0-9])/g;
// 제목의 'sone 991', 'SONE991'처럼 -가 빠진 품번(숫자 3~5자리). 제목에서만 찾는다.
const LOOSE = /(?<![A-Za-z0-9-])([A-Z]{2,6})[\s-]?(\d{3,5})(?![A-Za-z0-9])/g;

export function codesIn(title, text = '') {
    // 'ITZY 2024'처럼 뒤가 연도(19xx, 20xx)면 품번으로 보지 않는다.
    const loose = [...title.normalize('NFKC').toUpperCase().matchAll(LOOSE)].filter(m => !/^(19|20)\d\d$/.test(m[2])).map(m => `${m[1]}-${m[2]}`);
    const strict = `${title}\n${text}`.normalize('NFKC').toUpperCase().match(CODE) || [];
    return [...new Set([...loose, ...strict])];
}

// known: 이토랜드는 Map(한국어 이름 → 일본어 이름), 바쿠사이는 Set(일본어 이름)
// 한국어 이름은 띄어쓰기를 빼고 비교한다(web/feed.js가 띄어쓰기를 뺀 한국어명을 준다).
// 긴 이름부터 찾고 찾은 자리를 지운다. '아오이 스즈'(蒼井すず) 안의 '아오이'(葵)처럼 더 긴 이름의 일부는 따로 세지 않는다.
function actorsIn(all, known) {
    const korean = known instanceof Map;
    const key = name => (korean ? name.normalize('NFC').replace(/\s/g, '') : name);
    const entries = (korean ? [...known] : [...known].map(ja => [ja, ja])).filter(([name]) => !korean || key(name).length >= 2);
    let text = key(all);
    const found = [];
    for (const [name, ja] of entries.sort(([a], [b]) => key(b).length - key(a).length)) {
        if (!text.includes(key(name))) continue;
        text = text.replaceAll(key(name), '\n');
        found.push(korean ? { ko: name, ja } : { ja, ko: '' });
    }
    return found;
}

export function etolandPost(html, known = new Map()) {
    const post = parseEtolandPost(html);
    const all = `${post.title}\n${post.text}`;
    return { ...post, image: post.images[0] || '', actors: actorsIn(all, known), codes: codesIn(post.title, post.text) };
}

// 바쿠사이 여배우 게시판(bid=49): 배우 평가를 요약하는 용도로만 쓴다(2026-12-18).
// 레스에 이름만 나온 배우에게 다른 배우의 평가가 붙지 않게 배우는 스레드 제목에서만 찾고, 품번은 읽지 않는다.
const isReviewBoard = url => /\/bid=49(\/|$)/.test(url);

// 열지 않을 제목: 미성년자 관련 말과 신상 폭로 관련 말. JK·JC·JS는 영문·숫자가 붙지 않은 낱말일 때만.
const MINOR = /ジュニアアイドル|未成年|18歳未満|女子[小中高]|[小中]学生|高校生|児童|幼女|援交|援助交際|(?<![A-Z0-9])J[KCS](?![A-Z0-9])/i;
// 배우 이름의 일부일 수 있는 말(橋本名津, キャロリン)은 아는 배우 이름을 지우고 본다.
const MAYBE_NAME = /ロリ|身バレ|身元|本名|住所|特定|個人情報|自宅|実家|勤務先/;

// 바쿠사이 스레드를 읽지 않을 이유. 읽어도 되면 ''.
export function bakusaiScreen(url, title, known = new Set()) {
    const text = title.normalize('NFKC');
    const rest = actorsIn(text, known).reduce((left, { ja }) => left.replaceAll(ja, '\n'), text);
    if (MINOR.test(text) || MAYBE_NAME.test(rest)) return '미성년자·신상 관련 제목';
    return isReviewBoard(url) && !actorsIn(title, known).length ? '제목에 아는 배우가 없음' : '';
}

export function bakusaiPost(html, known = new Set(), url = '') {
    const thread = parseBakusaiThread(html);
    const review = isReviewBoard(url);
    return {
        title: thread.title, date: thread.date, category: '', text: thread.text, images: thread.images, image: thread.images[0] || '',
        views: thread.views, comments: thread.comments,
        actors: actorsIn(review ? thread.title : `${thread.title}\n${thread.text}`, known), codes: review ? [] : codesIn(thread.title, thread.text),
    };
}

export const FORUMS = {
    'etoland.co.kr': {
        list: (html, url) => ({ urls: parseEtolandList(html, url).map(item => item.url), lastPage: 1 }), post: etolandPost,
        page: (base, n) => `${base}${base.includes('?') ? '&' : '?'}page=${n}`,
        author: '이토랜드', onlyTagged: true, browser: true, koNames: true, isList: path => /\/list$/.test(path),
    },
    'bakusai.com': {
        list: (html, url) => {
            const items = parseBakusaiList(html, url);
            return { urls: items.map(item => item.url), lastPage: bakusaiLastPage(html, url), titles: items.map(item => [item.url, item.title]) };
        },
        post: bakusaiPost, page: bakusaiListPageUrl, startPage: bakusaiListPage,
        // screen: 읽지 않을 이유(목록 제목으로 먼저 거르고, 걸러진 글은 DB에 적지 않는다). needsSummary: 요약이 없으면 저장하지 않는 글.
        screen: bakusaiScreen, needsSummary: isReviewBoard,
        // reactions: 스레드의 모든 쪽 레스를 반응 묶음으로 요약한다(web/feed.js threadReactions).
        author: '바쿠사이', onlyTagged: true, browser: true, reactions: true, isList: path => path.startsWith('/thr_tl/'),
    },
};
