// 구글 시트 「뮤즈-사이트」의 줄을 사이트(도메인)와 사이트_주소(하위 주소)로 나눈다. 시트는 읽기만 한다.

// 수집기가 있는 주소: 경로 앞부분이 맞으면 그 수집기로 읽는다.
const COLLECTORS = [
    ['kone.gg', /^\/s\/pornvideo/, 'kone'],
    ['blog.kskjapan-store.com', /^\/ko\/category\//, 'ksk'],
    ['memory-lane.co.kr', /^\/category\//, 'memorylane'],
    ['av-kenkyukai.com', /^\/av-kenkyukai\/popular-av-work\/$/, 'kenkyukai'],
    ['eenuki.ldblog.jp', /^\/$/, 'eenuki'],
    // 목록 주소면 목록의 글을, 글 주소면 그 글 하나를 읽는다(web/feed.js collectBlog).
    ['avloveko.com', /^\//, 'blog'],
    ['nanjotona.blog.jp', /^\//, 'blog'],
    ['mayonakabin.com', /^\//, 'blog'],
    ['inven.co.kr', /^\/board\/webzine\/2097(\/\d+)?$/, 'blog'],
    // 사용자 Chrome으로 읽는 게시판(web/forum-sites.js)
    // 이토랜드는 이토성게(r_board)만 읽는다. 연예인(star02)·해외연예인(star_pop)은 추출 대상이 아니다(2026-12-18).
    ['etoland.co.kr', /^\/b\/r_board\/(list|view\/)/, 'blog'],
    // 바쿠사이는 여배우 게시판(bid=49)만 읽는다. AV총합(bid=245)은 수집 보류(2026-12-18): 다시 읽으려면 49를 (49|245)로 바꾼다.
    ['bakusai.com', /^\/thr_(tl|res)\/([^/]+\/)*bid=49(\/|$)/, 'blog'],
    // JKF는 AV女優 - 最新作品(type-535-640)만 읽는다.
    ['jkforum.net', /^\/p\/(type-535-640|thread-\d+-\d+-\d+)\.html$/, 'blog'],
    // PLAYNO1(web/playno1.js): 새 주소의 분류 목록과 글, 옛 주소의 글
    ['avno1tw.com', /^\/(topics\/.+|archives\/\d+\/?)$/, 'blog'],
    ['playno1.com', /^\/(article-\d+-\d+\.html|portal\.php)$/, 'blog'],
];

// 주소를 직접 줄 때만 읽는 사이트. 시트에 있어도 수집기를 비워 「새 글 가져오기」 목록에 넣지 않는다.
// PLAYNO1은 모을 범위를 사용자가 정하면 뺀다(2026-12-19).
const MANUAL = new Set(['avno1tw.com', 'playno1.com']);

export function collectorOf(url) {
    // 옛 PLAYNO1 주소만 http다.
    if (!URL.canParse(url) || (new URL(url).protocol !== 'https:' && !/^http:\/\/(www\.)?playno1\.com\//.test(url))) return '';
    return COLLECTORS.find(([host, pattern]) => host === domainOf(url) && pattern.test(new URL(url).pathname))?.[2] ?? '';
}

// 요약 언어. 시트 지침대로 외국어 글은 한국어로 요약한다.
const LANGUAGES = {
    'etoland.co.kr': 'ko', 'kone.gg': 'ko', 'avdbs.com': 'ko', 'memory-lane.co.kr': 'ko', 'avloveko.com': 'ko',
    'blog.kskjapan-store.com': 'ko', 'bakusai.com': 'ja', 'av-kenkyukai.com': 'ja', 'eenuki.ldblog.jp': 'ja',
    'mayonakabin.com': 'ja', 'yoruoshikatsu.com': 'ja', 'nanjotona.blog.jp': 'ja', 'lihkg.com': 'zh', 'disp.cc': 'zh', 'jkforum.net': 'zh', 'avno1tw.com': 'zh', 'playno1.com': 'zh',
};

const domainOf = url => new URL(url).hostname.replace(/^www\./, '');

function readablePath(url) {
    const { pathname, search } = new URL(url);
    try {
        return decodeURIComponent(pathname + search);
    } catch {
        return pathname + search;   // 시트에서 잘린 주소(%ec%9 등)
    }
}

// rows: 시트 내용(첫 줄은 머리글). 반환: { sites: [...], addresses: [...] }
export function sitesFromSheet(rows) {
    const [header, ...body] = rows;
    const at = name => header.indexOf(name);
    const cell = (row, name) => String(row[at(name)] ?? '').trim();
    const sites = new Map();
    const addresses = new Map();
    for (const row of body) {
        const url = cell(row, 'URL');
        if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) continue;
        const domain = domainOf(url);
        const name = cell(row, '이름');
        const memo = cell(row, '메모');
        const login = /로그인/.test(memo + cell(row, '지침'));
        const site = sites.get(domain) ?? { 도메인: domain, 이름: name.split('-')[0].trim(), 로그인: false, 언어: LANGUAGES[domain] ?? '' };
        site.로그인 ||= login;
        sites.set(domain, site);
        // 같은 주소가 두 줄이면(시트에서 잘린 주소) 앞 줄을 쓴다.
        if (!addresses.has(url)) {
            addresses.set(url, {
                주소: url, 도메인: domain, 경로: readablePath(url), 구분: cell(row, '구분'), 이름: name, 메모: memo,
                지침: cell(row, '지침'), 수집기: MANUAL.has(domain) ? '' : collectorOf(url), '참고 건수': cell(row, '참고 건수'), 추가일: cell(row, '추가일'),
                '최종 참고일': cell(row, '최종 참고일'),
            });
        }
    }
    return { sites: [...sites.values()], addresses: [...addresses.values()] };
}
