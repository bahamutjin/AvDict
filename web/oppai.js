// oppaimeikan.com(おっぱい名鑑) 배우 페이지 파서. 읽기는 scripts/oppai.mjs가 한다.
// 별점(「5段階中5」「3段階中2」)은 5점 만점으로 바꾼다(소수 첫째 자리).

const text = (html = '') => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?38;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const first = (html, pattern) => html.match(pattern)?.[1] ?? '';
const date = (value = '') => value.trim().replace(/\./g, '-');
// '5段階中3' → 3/5×5 = 3, '3段階中2' → 3.3
export function toFive(label = '') {
    const m = label.match(/(\d+)段階中(\d+)/);
    return m ? Math.round((Number(m[2]) / Number(m[1])) * 50) / 10 : null;
}
// DMM 이미지 주소의 cid(1start00415, h_706naac00025b)를 품번(START-415, NAAC-025)으로
export function codeOfCid(cid = '') {
    const m = cid.replace(/^h_\d+/, '').replace(/^\d+(?=[a-z])/, '').match(/^([a-z]+)(\d+)[a-z]?$/);
    return m ? `${m[1].toUpperCase()}-${String(Number(m[2])).padStart(3, '0')}` : '';
}
const cidOf = (url = '') => first(url, /\/digital\/video\/([^/]+)\//);

// 한 섹션(<section ...>…</section>)을 h2 글자로 찾는다.
function section(html, title) {
    const at = html.search(new RegExp(`>\\s*${title}`));
    if (at < 0) return '';
    const start = html.lastIndexOf('<section', at);
    const end = html.indexOf('</section>', at);
    return html.slice(start, end < 0 ? undefined : end);
}

// 사이트 분류 코드(slug) → 한국어 이름. 사이트 분류 이름은 /wp-json/wp/v2/<bust-size 등>에서 확인했다(2026-12-17).
export const OPPAI_KO = {
    huge: '폭유', big: '거유', middle: '보통', 'not-small': '미유', small: '빈유',
    'normal-type': '보통', rocket: '로켓', fake: '인공', relaxed: '처짐', heavy: '무거운 처짐', 'side-set': '벌어짐',
    'areola-big': '큼', 'areola-normalsize': '중간', 'areola-small': '작음',
    pink: '핑크', brown: '갈색', 'light-brown': '연갈색', 'red-brown': '적갈색', black: '검정',
    'nipple-big': '큼', 'nipple-normalsize': '중간', 'nipple-small': '작음',
    'nipple-normaltype': '보통', milk: '모유', 'nipple-kanbotsu': '함몰',
};

const SPEC = { 大きさ: 'bust_size', 形: 'bust_type', 乳輪サイズ: 'areola_size', 乳輪の色: 'areola_color', 乳首サイズ: 'nipple_size', 乳首タイプ: 'nipple_type' };

export function parseOppai(html, url = '') {
    const head = first(html, /<header class="ohead">([\s\S]*?)<\/header>/);
    const spec = {};
    for (const [, name, dd] of section(html, 'おっぱいの特徴').matchAll(/<dt>(.*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) {
        const key = SPEC[name];
        if (!key) continue;
        const stars = first(dd, /aria-label="(\d+段階中\d+)"/);
        const slugs = [...dd.matchAll(/\?[a-z_]+%5B%5D=([^"&]+)/g)].map(([, slug]) => decodeURIComponent(slug));
        spec[key] = {
            slug: slugs.join(','),
            ko: slugs.map(slug => OPPAI_KO[slug] ?? slug).join(', '),
            label: text(dd),
            stars,
            rating: toFive(stars),
            color: first(dd, /--swatch:(#[0-9a-f]+)/i),
        };
    }
    const truth = section(html, '天然度');
    const count = pattern => Number(first(truth, pattern).replace(/\D/g, '') || 0);

    const gallery = [];
    for (const [, group] of section(html, 'プレイ別ギャラリー').matchAll(/<div class="opgal__group">([\s\S]*?)(?=<div class="opgal__group">|$)/g)) {
        const play = text(first(group, /<p class="opgal__label">([\s\S]*?)<i>/));
        [...group.matchAll(/<img src="([^"]+)"/g)].forEach(([, src], i) => gallery.push({ play, order: i + 1, url: src, code: codeOfCid(cidOf(src)) }));
    }
    const plays = [...section(html, 'このおっぱいでよく見るプレイ').matchAll(/<a class="oplay" href="([^"]+)"[\s\S]*?<\/a>/g)].map(([block, href]) => ({
        slug: first(href, /oppaiplay\/([^/]+)/),
        name: text(first(block, /<span class="oplay__name">([\s\S]*?)<\/span>/)),
        works: Number(first(block, /<span class="oplay__n">(\d+)/) || 0),
        images: [...block.matchAll(/<img src="([^"]+)"/g)].map(([, src]) => src),
    }));

    const comments = [...section(html, 'このおっぱいについて').matchAll(/id="comment-(\d+)"[\s\S]*?<span class="tcom__who">([\s\S]*?)<\/span>[\s\S]*?datetime="([^"]+)"[\s\S]*?<div class="tcom__text">([\s\S]*?)<\/div>/g)]
        .map(([, id, who, when, body]) => ({ id: Number(id), who: text(who), date: when.slice(0, 10), text: text(body) }));

    // 출연작: 名鑑 글이 있는 작품(wcard, 플레이 태그)과 FANZA 목록(ocard, 평점)을 품번으로 합친다.
    const works = new Map();
    const work = code => works.get(code) ?? works.set(code, { code, title: '', release: '', plays: [], rating: null, reviews: 0, article: '', image: '' }).get(code);
    for (const [card] of section(html, '出演作品').matchAll(/<article class="wcard">[\s\S]*?<\/article>/g)) {
        const w = work(text(first(card, /<span class="wcard__hinban">([\s\S]*?)<\/span>/)));
        w.title = text(first(card, /<h3 class="wcard__ttl">([\s\S]*?)<\/h3>/));
        w.release = date(text(first(card, /<span class="wcard__release">([\s\S]*?)<small>/)));
        w.plays = [...card.matchAll(/<a class="wcard__play"[^>]*>([\s\S]*?)<\/a>/g)].map(([, p]) => text(p));
        w.article = first(card, /<a class="wcard__link" href="([^"]+)"/);
        w.image ||= first(card, /<img src="([^"]+)"/);
    }
    for (const [card] of section(html, '出演作品').matchAll(/<a class="ocard[ "][\s\S]*?<\/a>/g)) {
        const w = work(text(first(card, /<span class="ocard__hinban">([\s\S]*?)<\/span>/)));
        w.title ||= text(first(card, /<span class="ocard__ttl">([\s\S]*?)<\/span>/));
        w.release ||= date(first(card, /<span class="ocard__foot">\s*<span>([^<]+)<\/span>/));
        const star = card.match(/評価 ([\d.]+)（(\d+)件）/);
        if (star) [w.rating, w.reviews] = [Number(star[1]), Number(star[2])];
        w.image ||= first(card, /<img src="([^"]+)"/);
    }
    works.delete('');

    const similar = [...section(html, '似ているおっぱい').matchAll(/<a class="mcard__link" href="[^"]*\/oppai\/([^/"]+)\/"[\s\S]*?<span class="mcard__name">([\s\S]*?)<\/span>/g)]
        .map(([, slug, name]) => ({ slug, name: text(name) }));

    return {
        url,
        id: Number(first(html, /<article class="oppai" data-om-id="(\d+)"/) || 0),
        slug: first(url, /\/oppai\/([^/]+)/),
        name: text(first(head, /<h1 class="ohead__name">([\s\S]*?)<\/h1>/)),
        kana: text(first(head, /<span class="ohead__kana">([\s\S]*?)<\/span>/)),
        debut: date(first(head, /<span class="ohead__debut">\s*([\d.]+)/)),
        favorites: Number(first(head, /data-om-favn>(\d+)/) || 0),
        // 가슴 사진은 한 장이거나 여러 장(슬라이드)이다.
        chests: [...first(head, /<span class="ohead__real">([\s\S]*?)<\/span>\s*<\/div>/).matchAll(/<img src="([^"]+)"/g)].map(([, src]) => src),
        face: first(head, /<span class="ohead__face">\s*<img[^>]*src="([^"]+)"/),
        spec,
        natural: { yes: count(/data-om-yesn>([^<]+)/), no: count(/data-om-non>([^<]+)/) },
        gallery,
        plays,
        comments,
        works: [...works.values()],
        similarKey: text(first(section(html, '似ているおっぱい'), /<span class="osim__key">([\s\S]*?)<\/span>/)),
        similar,
    };
}

// 종합 평점(5점 만점). 항목마다 0~5점을 매기고 가중 평균한다. 근거는 docs/feed-portal-spec.md의 가슴 절.
// - 크기 25%: 크기 별점 그대로(폭유 5 … 빈유 1)
// - 천연 25%: 천연 표 비율. 표가 적으면 50%에 가깝게 본다(가상 표 10개를 반반 더함)
// - 모양 20%: 로켓 5, 보통 4, 벌어짐 3, 처짐 2.5, 무거운 처짐 2.5, 인공 1.5(여러 개면 평균), 함몰 유두는 -0.5
// - 인기 15%: 즐겨찾기 수를 지금 저장한 배우 중 가장 많은 수와 로그로 견줌
// - 작품 15%: 출연작 평점을 평가 수로 가중 평균. 평가가 적으면 3.5에 가깝게(가상 평가 3개)
const SHAPE = { rocket: 5, 'normal-type': 4, 'side-set': 3, relaxed: 2.5, heavy: 2.5, fake: 1.5 };
export const SCORE_PARTS = [['size', '크기', 0.25], ['natural', '천연', 0.25], ['shape', '모양', 0.2], ['popular', '인기', 0.15], ['works', '작품', 0.15]];
const round = (value) => Math.round(value * 10) / 10;
export function oppaiScore({ sizeRating, natural = 0, fake = 0, shape = '', nippleType = '', favorites = 0, works = [] }, maxFavorites = 0) {
    const shapes = shape.split(',').map(slug => SHAPE[slug]).filter(Boolean);
    const reviews = works.reduce((sum, w) => sum + (w.rating ? w.reviews : 0), 0);
    const points = works.reduce((sum, w) => sum + (w.rating ? w.rating * w.reviews : 0), 0);
    const parts = {
        size: sizeRating ?? 3,
        natural: ((natural + 5) / (natural + fake + 10)) * 5,
        shape: Math.max(0, (shapes.length ? shapes.reduce((a, b) => a + b) / shapes.length : 4) - (nippleType.includes('kanbotsu') ? 0.5 : 0)),
        popular: maxFavorites > 0 ? (Math.log1p(favorites) / Math.log1p(maxFavorites)) * 5 : 2.5,
        works: (points + 3.5 * 3) / (reviews + 3),
    };
    const score = SCORE_PARTS.reduce((sum, [key, , weight]) => sum + parts[key] * weight, 0);
    return { score: round(score), parts: Object.fromEntries(Object.entries(parts).map(([key, value]) => [key, round(value)])) };
}
