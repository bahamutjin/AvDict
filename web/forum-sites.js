// 로그인·사람 확인이 필요하거나 브라우저로만 그려지는 게시판(이토랜드, 바쿠사이, JKF)을 블로그 수집(web/feed.js collectBlog) 모양으로 바꾼다.
// 페이지는 사용자 Chrome(확장 프로그램)으로 읽고, 글 하나씩 차례로 읽는다.
import { bakusaiLastPage, bakusaiListPage, bakusaiListPageUrl, bakusaiThreadUrl, parseBakusaiList, parseBakusaiThread } from './bakusai.js';
import { etolandPostUrl, parseEtolandList, parseEtolandPost } from './etoland.js';
import { JK_MINOR, jkforumPage, jkforumPageUrl, jkforumPostUrl, parseJkforumList, parseJkforumPost } from './jkforum.js';
import { unpadCode } from './kone.js';
import { parsePlayno1List, parsePlayno1Post, playno1Page, playno1PageUrl, playno1PostUrl, readPlayno1 } from './playno1.js';

// 앞 숫자 접두 3자리(300NTK-387)까지 품번으로 본다. 접두 앞에 영문·숫자가 붙으면 품번으로 보지 않는다(web/scan.js extractCode 참고).
const CODE = /(?<![A-Za-z0-9-])(?:\d{3})?[A-Z]{2,6}-\d{3,5}(?![A-Za-z0-9])/g;
// 제목의 'sone 991', 'SONE991', '300NTK387'처럼 -가 빠진 품번(숫자 3~5자리). 제목에서만 찾는다.
// 계정(@kanna_seto0510)과 바로 뒤에 단위가 붙은 수(BOX694分, MAX5000円台)는 뺀다. 단위 글자로 시작하는 낱말(ABC123人妻)은 품번으로 본다.
const LOOSE = /(?<![A-Za-z0-9-]|@[\w.]*)((?:\d{3}(?=[A-Z]{3}))?[A-Z]{2,6})[\s-]?(\d{3,5})(?![A-Za-z0-9]|(?:円台|[分円万人年位枚분원만명년위])(?!\p{L}))/gu;
// 뒤에 수가 자주 오는 일반 낱말(TOP 100, BEST 480分, HD 980円, RTX 3090). 실제 글에서 잘못 잡힌 것만 넣는다.
// 실제 품번 앞글자(MAX, CLUB, NTR)는 넣지 않는다. 처음 보는 앞글자도 품번일 수 있어(URPW-057) DB에 있는 앞글자만 받지는 않는다.
const NOT_CODE = /^(TOP|BEST|SEX|BOX|DVD|HD|VR|TV|TIKTOK|FANZA|LTX|RTX|GTX|RX)$/;

export function codesIn(title, text = '') {
    // 'ITZY 2024'처럼 뒤가 연도(19xx, 20xx)면 품번으로 보지 않는다.
    const loose = [...title.normalize('NFKC').toUpperCase().matchAll(LOOSE)].filter(m => !/^(19|20)\d\d$/.test(m[2]) && !NOT_CODE.test(m[1])).map(m => `${m[1]}-${m[2]}`);
    const strict = `${title}\n${text}`.normalize('NFKC').toUpperCase().match(CODE) || [];
    return [...new Set([...loose, ...strict].map(unpadCode))];
}

// known: 이토랜드는 Map(한국어 이름 → 일본어 이름), 바쿠사이는 Set(일본어 이름)
// 이름은 띄어쓰기를 빼고 비교한다(web/feed.js가 띄어쓰기를 뺀 한국어명을 준다). 일본어는 줄이 다르면 잇지 않는다('あやみ 旬果' = 'あやみ旬果').
// 긴 이름부터 찾고 찾은 자리를 지운다. '아오이 스즈'(蒼井すず) 안의 '아오이'(葵)처럼 더 긴 이름의 일부는 따로 세지 않는다.
export function actorsIn(all, known) {
    const korean = known instanceof Map;
    const key = name => name.normalize('NFC').replace(korean ? /\s/g : /[^\S\n]/g, '');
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
export const MINOR = /ジュニアアイドル|未成年|18歳未満|女子[小中高]|[小中]学生|高校生|児童|幼女|援交|援助交際|(?<![A-Z0-9])J[KCS](?![A-Z0-9])/i;
// 배우 이름의 일부일 수 있는 말(橋本名津, キャロリン)은 아는 배우 이름을 지우고 본다.
const MAYBE_NAME = /ロリ|身バレ|身元|本名|住所|特定|個人情報|自宅|実家|勤務先/;

// 바쿠사이 스레드를 읽지 않을 이유. 읽어도 되면 ''.
export function bakusaiScreen(url, title, known = new Set()) {
    const text = title.normalize('NFKC');
    // 제목에서 이름을 글자 사이 띄어쓰기와 상관없이 지운다.
    const spaced = ja => new RegExp([...ja.replace(/\s/g, '')].map(ch => ch.replace(/[\\^$.*+?()[\]{}|]/, '\\$&')).join('\\s*'), 'g');
    const rest = actorsIn(text, known).reduce((left, { ja }) => left.replace(spaced(ja), '\n'), text);
    if (MINOR.test(text) || MAYBE_NAME.test(rest)) return '미성년자·신상 관련 제목';
    return isReviewBoard(url) && !actorsIn(title, known).length ? '제목에 아는 배우가 없음' : '';
}

// JKF 글을 읽지 않을 이유. 목록에서는 제목만, 글을 연 뒤에는 본문까지 본다. 읽어도 되면 ''.
export function jkforumScreen(url, title, known, text = '') {
    const all = `${title}\n${text}`.normalize('NFKC');
    return MINOR.test(all) || JK_MINOR.test(all) ? '미성년자 관련 글' : '';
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

// 스레드에서 누구 이야기인지 고를 후보: 제목의 배우(titled)와 레스(text)에 이름이 나온 배우. 같은 사람은 대표 이름 하나로 합친다.
// names: [{ ja, ko, main }], known: 찾을 일본어 이름(Set). 결과: [{ ja(대표), ko, names(글에 나온 이름), titled }]
export function bakusaiPeople(title, text, names, known) {
    const by = new Map(names.map(name => [name.ja, name]));
    const people = new Map();
    for (const [part, titled] of [[title, true], [text, false]]) {
        for (const { ja: name } of actorsIn(part, known)) {
            const ja = by.get(name)?.main || name;
            const person = people.get(ja) ?? { ja, ko: by.get(ja)?.ko || by.get(name)?.ko || '', names: [], titled };
            if (!person.names.includes(name)) person.names.push(name);
            people.set(ja, person);
        }
    }
    return [...people.values()];
}

export const isBakusai = url => /^https:\/\/bakusai\.com\//.test(url);
export const NAME_ONLY = '(이름만 나옴)';
// 바쿠사이 글이 태그된 배우마다 남긴 평가(시트 「뮤즈-배우반응」과 배우 화면이 함께 쓴다): [[ja, 평가]]. 같은 사람은 하나로.
// tags: [[ja(태그), 배우별 평가(게시글_태그.내용)]], mainOf(ja) → 대표 이름, namesOf(대표) → 그 사람의 모든 이름
// 배우별 평가가 하나라도 있는 글은 그 평가만 쓴다. 없는 글(예전 방식으로 저장)은 제목에 있는 배우에게만 전체 요약을 쓴다.
export function threadReviews({ title, summary }, tags, mainOf, namesOf) {
    const analyzed = tags.some(([, text]) => text);
    const people = new Map();
    for (const [ja, text] of tags) people.set(mainOf(ja), people.get(mainOf(ja)) || text);
    const names = new Map([...people.keys()].flatMap(main => [main, ...namesOf(main)].map(name => [name, main])));
    const titled = analyzed ? new Set() : new Set(actorsIn(title, new Set(names.keys())).map(({ ja }) => names.get(ja)));
    return [...people].map(([ja, text]) => [ja, text || (titled.has(ja) ? summary : NAME_ONLY)]);
}

// PLAYNO1: 새 주소(avno1tw.com)와 옛 주소(playno1.com)를 한 사이트로 다룬다.
// read: 브라우저 없이 직접 읽고 실제 글 주소도 준다(원문은 feed-raw에 남기지 않음). needsSince: 목록은 날짜 하한(since)을 줘야 읽는다.
// digest: AI가 저장해도 되는지 판정하고 만든 한국어 제목·요약만 저장한다(playno1.js playno1Digest).
const PLAYNO1 = {
    list: parsePlayno1List, post: (html, known) => parsePlayno1Post(html, known), page: playno1PageUrl, startPage: playno1Page, screen: jkforumScreen,
    read: readPlayno1, wait: 6000, needsSince: true, digest: true, domain: 'avno1tw.com', language: 'zh',
    author: 'PLAYNO1', isList: path => path.startsWith('/topics/'), postUrl: playno1PostUrl,
};

// postUrl: 글 주소를 저장하는 모양으로 맞춘다. postId: 주소의 제목(이토랜드)이나 지역 번호(바쿠사이)가 달라도 같은 글이면 같은 글 번호.
export const FORUMS = {
    'etoland.co.kr': {
        list: (html, url) => ({ urls: parseEtolandList(html, url).map(item => item.url), lastPage: 1 }), post: etolandPost,
        page: (base, n) => `${base}${base.includes('?') ? '&' : '?'}page=${n}`,
        author: '이토랜드', onlyTagged: true, browser: true, koNames: true, isList: path => /\/list$/.test(path),
        postUrl: etolandPostUrl, postId: url => url.match(/\/b\/([\w-]+)\/view\/.*-(\d+)$/)?.slice(1).join('-'),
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
        postUrl: bakusaiThreadUrl, postId: url => url.match(/\/tid=(\d+)\/$/)?.[1],
    },
    'jkforum.net': {
        list: parseJkforumList, post: (html, known) => parseJkforumPost(html, known), page: jkforumPageUrl, startPage: jkforumPage, screen: jkforumScreen,
        // ready: 화면이 그려졌는지 볼 요소. wait: 다음 쪽을 읽기 전에 쉬는 시간(분당 5쪽 이하).
        ready: { list: 'a[href*="/p/thread-"] h2', post: '.jkf-editor-viewer' }, wait: 12500,
        // translate: 요약 대신 본문 번역과 원문을 함께 저장한다.
        author: 'JKF', postAuthor: true, browser: true, translate: true, isList: path => path.startsWith('/p/type-'),
        postUrl: jkforumPostUrl,
    },
    'avno1tw.com': PLAYNO1,
    'playno1.com': PLAYNO1,
};
