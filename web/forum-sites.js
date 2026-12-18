// 로그인·사람 확인이 필요한 게시판(이토랜드, 바쿠사이)을 블로그 수집(web/feed.js collectBlog) 모양으로 바꾼다.
// 페이지는 사용자 Chrome(확장 프로그램)으로 읽고, 글 하나씩 차례로 읽는다.
import { parseBakusaiList, parseBakusaiThread } from './bakusai.js';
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

export function bakusaiPost(html, known = new Set()) {
    const thread = parseBakusaiThread(html);
    return {
        title: thread.title, date: thread.date, category: '', text: thread.text, images: thread.images, image: thread.images[0] || '',
        views: thread.views, comments: thread.comments,
        actors: actorsIn(`${thread.title}\n${thread.text}`, known), codes: codesIn(thread.title, thread.text),
    };
}

export const FORUMS = {
    'etoland.co.kr': {
        list: (html, url) => ({ urls: parseEtolandList(html, url).map(item => item.url), lastPage: 1 }), post: etolandPost,
        page: (base, n) => `${base}${base.includes('?') ? '&' : '?'}page=${n}`,
        author: '이토랜드', onlyTagged: true, browser: true, koNames: true, isList: path => /\/list$/.test(path),
    },
    'bakusai.com': {
        list: (html, url) => ({ urls: parseBakusaiList(html, url).map(item => item.url), lastPage: 1 }), post: bakusaiPost,
        page: base => base,
        // reactions: 스레드의 모든 쪽 레스를 반응 묶음으로 요약한다(web/feed.js threadReactions).
        author: '바쿠사이', onlyTagged: true, browser: true, reactions: true, isList: path => path.startsWith('/thr_tl/'),
    },
};
