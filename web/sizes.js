import * as cheerio from 'cheerio';

// 쓰리사이즈를 찾을 사이트. name은 size_lookups.json의 키이므로 바꾸지 않는다.
// plain: Chrome 없이 읽는다. follow: 검색 결과의 첫 항목으로 들어가서 읽는다.
export const SITES = [
    { name: 'www.minnano-av.com', url: 'https://www.minnano-av.com/search_result.php?search_scope=actress&search_word=%s&search=+Go+' },
    { name: 'ja.wikipedia.org', url: 'https://ja.wikipedia.org/wiki/%s', plain: true },
    { name: 'av-kenkyukai.com', url: 'https://av-kenkyukai.com/av-kenkyukai/?s=%s', follow: true },
    { name: 'avwikidb.com', url: 'https://avwikidb.com/search?q=%s' },
    { name: 'erodougazo.com', url: 'https://erodougazo.com/actress/av/%s/' },
];

// 값이 3곳 이상 일치하지 않을 때 저장할 순서
const PRIORITY = ['avwikidb.com', 'erodougazo.com', 'www.minnano-av.com', 'ja.wikipedia.org', 'av-kenkyukai.com'];
// 모든 사이트의 값이 일치할 때 그대로 쓸 사이트. 없으면 컵까지 합친 값을 쓴다.
const AGREED_PRIORITY = ['ja.wikipedia.org', 'erodougazo.com'];

const rankIn = (list, name) => (list.includes(name) ? list.indexOf(name) : list.length);
const format = (bust, cup, waist, hip) => `B${bust}${cup ? `(${cup}컵)` : ''}-W${waist}-H${hip}`;

// ─── 페이지 글에서 값 읽기 ───────────────────────────────

// 'T170 / B90(Fカップ) / W60 / H94' → 'B90(F컵)-W60-H94'
export function parseStrict(text) {
    const m = text.match(/B(\d+)\s*(?:\(\s*([A-Za-z])\s*カップ\s*\))?\s*\/\s*W(\d+)\s*\/\s*H(\d+)/);
    return m && format(...m.slice(1));
}

const CUPS = [
    /ブラサイズ[は\s:：]*([A-Z])/,                      // 위키: ブラサイズ H
    /カップ数[は\s:：]*([A-Z])\s*カップ/,               // カップ数はGカップ
    /カップサイズ[は\s:：]*([A-Z])\s*カップ/,
    /バスト[^。\n]{0,12}?([A-Z])\s*カップ/,
    /B\s*\d{2,3}\s*(?:cm)?\s*[（(]\s*([A-Z])\s*カップ/,
    /([A-Z])\s*カップ/,
];

export function findCup(text) {
    for (const pattern of CUPS) {
        const found = text.match(pattern);
        if (found) return found[1];
    }
    return null;
}

// 위키 정보 상자처럼 형식이 다양한 글에서 'スリーサイズ' 뒤의 세 숫자를 읽는다. 인치 값은 건너뛴다.
export function parseLoose(raw) {
    // 전각 숫자도 읽고, 자리 수를 글자 단위로 세도록 두 칸짜리 문자(이모지 등)를 한 칸으로 줄인다.
    const text = raw.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\u{10000}-\u{10FFFF}]/gu, '\uFFFD');
    for (const label of text.matchAll(/スリーサイズ|[3３]サイズ|三圍|三围/g)) {
        const end = label.index + label[0].length;
        const numbers = /B?\s*(\d{2,3})\s*(?:cm)?[^\d]{1,6}(?:W\s*)?(\d{2,3})\s*(?:cm)?[^\d]{1,6}(?:H\s*)?(\d{2,3})/g;
        for (const found of text.slice(end, end + 80).matchAll(numbers)) {
            const [bust, waist, hip] = found.slice(1).map(Number);
            if (bust < 65 || bust > 135 || waist < 40 || waist > 95 || hip < 60 || hip > 135) continue;
            // 같은 페이지에 있는 다른 배우 광고의 컵을 읽지 않도록 라벨 주변에서만 찾는다.
            return format(bust, findCup(text.slice(Math.max(0, label.index - 200), end + 200)), waist, hip);
        }
    }
    return null;
}

// 'T159 B84(F) W58 H88'. 키(T) 뒤의 값만 읽는다.
export function parseAvwikidb(text) {
    const m = text.match(/T\d+\s+B(\d+)(?:\s*[（(]\s*([A-Z])\s*[)）])?\s+W(\d+)\s+H(\d+)/);
    return m && format(...m.slice(1));
}

// 'おっぱい：Iカップ　スリーサイズ：B102 / W60 / H90'. 다른 배우 광고가 섞여 있어 'おっぱい' 라벨의 컵만 읽는다.
export function parseErodougazo(text) {
    const m = text.match(/スリーサイズ\s*[：:]\s*B\s*(\d{2,3})\s*\/\s*W\s*(\d{2,3})\s*\/\s*H\s*(\d{2,3})/);
    return m && format(m[1], text.match(/おっぱい\s*[：:]\s*([A-Z])\s*カップ/)?.[1], m[2], m[3]);
}

// 페이지의 글에서 배우 ja의 값을 읽는다. 없으면 null.
export function parseSite({ name, plain }, raw, ja) {
    const hasName = raw.includes(ja);
    if (!plain && !hasName) return null;   // 다른 배우의 페이지
    if (name === 'avwikidb.com') return parseAvwikidb(raw);
    if (name === 'erodougazo.com') return parseErodougazo(raw);
    return parseStrict(raw) || (hasName ? parseLoose(raw) : null);
}

// 페이지에 보이는 글. 글 조각 사이에 separator를 넣는다.
// 숫자 사이의 간격을 세어 읽으므로, 들여쓰기처럼 빈칸뿐인 조각은 한 칸으로 줄인다.
export function textOf(html, separator = '') {
    const parts = [];
    const collect = (nodes, keepSpaces) => {
        for (const { type, name, data, children } of nodes) {
            if (type === 'text') parts.push(!keepSpaces && /^[ \t\n\f\r]+$/.test(data) ? (data.includes('\n') ? '\n' : ' ') : data);
            else if (children && !['script', 'style', 'template'].includes(name)) collect(children, keepSpaces || ['pre', 'textarea'].includes(name));
        }
    };
    collect(cheerio.load(html, { scriptingEnabled: false }).root().get(), false);
    return parts.join(separator);
}

// ─── 사이트 값 고르기 ────────────────────────────────────
// found: [[사이트, 값 또는 null]]

const FORMAT = /^B(\d+)(?:\(([A-Z])컵\))?-W(\d+)-H(\d+)$/;

// 모든 값이 같으면 { site, sizes }, 다르거나 값이 없으면 null. 컵이 빠진 값은 어느 컵과도 같은 것으로 본다.
export function agreedSize(found) {
    const values = found.filter(([, sizes]) => sizes);
    if (!values.length) return null;
    const parsed = values.map(([, sizes]) => sizes.match(FORMAT));
    const cups = new Set(parsed.map(m => m?.[2]).filter(Boolean));
    const same = parsed.every(Boolean)
        ? cups.size <= 1 && new Set(parsed.map(([, bust, , waist, hip]) => `${bust}-${waist}-${hip}`)).size === 1
        : new Set(values.map(([, sizes]) => sizes)).size === 1;
    if (!same) return null;

    const [first] = values.toSorted((a, b) => rankIn(AGREED_PRIORITY, a[0]) - rankIn(AGREED_PRIORITY, b[0]));
    if (AGREED_PRIORITY.includes(first[0]) || !parsed[0]) return { site: first[0], sizes: first[1] };
    const [site, sizes] = values.find(([, value]) => value.includes('컵')) || first;
    return { site, sizes };
}

// 저장할 값. 3곳 이상 일치한 값을 먼저 쓰고, 없으면 PRIORITY 순서로 고른다.
export function pickSize(found) {
    const ranked = found.filter(([, sizes]) => sizes).sort((a, b) => rankIn(PRIORITY, a[0]) - rankIn(PRIORITY, b[0]));
    const result = (entry) => entry && { site: entry[0], sizes: entry[1] };
    for (const candidate of ranked) {
        const same = ranked.filter(other => agreedSize([candidate, other]));
        if (same.length >= 3 && agreedSize(same)) return result(same.find(([, sizes]) => sizes.includes('컵')) || same[0]);
    }
    return result(ranked[0]) || null;
}

// ─── 사이트 읽기 ─────────────────────────────────────────

// 사람 확인 화면이나 빈 탭에는 없는 요소
const PAGE_READY = 'li a[href], article a[href], main a[href]';

// 검색 결과에서 배우명이 들어간 같은 사이트의 첫 링크
function firstResult(html, pageUrl, ja) {
    const $ = cheerio.load(html);
    for (const el of $('a[href]').get()) {
        if (!$(el).text().includes(ja) || !URL.canParse($(el).attr('href'), pageUrl)) continue;
        const url = new URL($(el).attr('href'), pageUrl);
        const listing = /[?&]s=|\/(category|tag|page|author|search)\//.test(url.href);
        if (url.origin === new URL(pageUrl).origin && !url.hash && !listing) return url.href;
    }
    return null;
}

// 페이지가 없으면(404 등) 빈 문자열, 접속하지 못하거나 차단되면 오류
async function fetchPlain(url) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(15000) });
    if (res.ok) return res.text();
    if (res.status >= 400 && res.status < 500 && ![403, 429].includes(res.status)) return '';
    throw new Error(`HTTP ${res.status}`);
}

// 사이트를 모두 읽는다. 읽지 못한 사이트는 found에 넣지 않고 failed에 이름을 남긴다.
export async function readSizes(ja, fetchPage, fetchText = fetchPlain) {
    const found = [];
    const failed = [];
    for (const site of SITES) {
        const url = site.url.replace('%s', encodeURIComponent(ja));
        try {
            let html = await (site.plain ? fetchText(url) : fetchPage(url, PAGE_READY));
            if (site.follow) {
                const next = firstResult(html, url, ja);
                html = next ? await fetchPage(next, PAGE_READY) : '';
            }
            found.push([site.name, parseSite(site, textOf(html, site.plain ? '' : ' '), ja)]);
        } catch (err) {
            console.error(`${site.name}: ${err.message}`);
            failed.push(site.name);
        }
    }
    return { found, failed };
}
