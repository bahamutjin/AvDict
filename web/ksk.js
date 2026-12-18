// blog.kskjapan-store.com(The JAV Actress Wire) 신인 데뷔 글을 읽는다.
// 단독 글은 제목의 배우 한 명과 「데뷔: … 소속사: …」 프로필 줄이 있고,
// 월별 총정리는 「11월 1일 공개」(h2) 아래 배우 이름(h3, 여러 명이면 ・로 이음)마다 문단이 이어진다.
import { load } from 'cheerio';

const ORIGIN = 'https://blog.kskjapan-store.com';
// 한국어명(일본어명/로마자)
const NAME = /([가-힣]+(?: [가-힣]+)*)\(([^()/]+)\/([A-Za-z][A-Za-z .'-]*)\)/g;
const LABELS = ['데뷔', '발매일', '레이블', '계약', '소속사', '생년월일', '나이', '출신지', '혈액형', '프로필', '취미·특기', '취미', '특기', '작품명', '캐치프레이즈', '데뷔 설정', '애칭'];

// 목록 페이지(/ko/category/<분류>/): 그 분류의 글 주소와 마지막 페이지
export function parseKskList(html, listUrl) {
    const $ = load(html);
    const category = new URL(listUrl).pathname.match(/^\/ko\/category\/([\w-]+)\//)?.[1];
    if (!category) throw new Error('kskjapan 분류 목록 주소를 확인하세요.');
    const urls = new Set();
    $('a[href]').each((_, a) => {
        const href = $(a).attr('href');
        if (!URL.canParse(href)) return;
        const url = new URL(href);
        if (url.origin === ORIGIN && new RegExp(`^/ko/${category}/[\\w-]+/$`).test(url.pathname)) urls.add(ORIGIN + url.pathname);
    });
    const pages = $('a[href*="/page/"]').map((_, a) => Number($(a).attr('href').match(/\/page\/(\d+)\//)?.[1] || 0)).get();
    return { urls: [...urls], lastPage: Math.max(1, ...pages) };
}

// 'B103(K)-W67-H90' → 'B103(K컵)-W67-H90'. 배우 정보에 저장한 형식과 같게 맞춘다.
export function parseSizes(text) {
    const m = text.match(/B(\d{2,3})(?:\(([A-Z])\))?-W(\d{2,3})-H(\d{2,3})/);
    if (!m) return '';
    return `B${m[1]}${m[2] ? `(${m[2]}컵)` : ''}-W${m[3]}-H${m[4]}`;
}

const isoDate = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// 날짜를 YYYY-MM-DD로. 연도가 없으면 글의 연도를 쓰고, 일이나 월이 없으면 아는 데까지만 적는다(1995, 2006-05).
function firstDate(text, year) {
    const full = text.match(/(\d{4})년 (\d{1,2})월 (\d{1,2})일/);
    if (full) return isoDate(full[1], full[2], full[3]);
    const short = text.match(/(\d{1,2})월 (\d{1,2})일/);
    if (short && year) return isoDate(year, short[1], short[2]);
    const month = text.match(/(\d{4})년 (\d{1,2})월/);
    if (month) return `${month[1]}-${month[2].padStart(2, '0')}`;
    return text.match(/(\d{4})년/)?.[1] || '';
}

// 「소속사: LINX생년월일: …」처럼 붙어 있는 라벨을 나눈다.
function labelled(text) {
    const pattern = new RegExp(`(${LABELS.join('|')}): ?`, 'g');
    const found = [...text.matchAll(pattern)];
    const fields = {};
    found.forEach((m, i) => {
        const end = i + 1 < found.length ? found[i + 1].index : text.length;
        fields[m[1]] ??= text.slice(m.index + m[0].length, end).trim();
    });
    return fields;
}

// 본인 SNS 주소만 남긴다(게시물 하나를 가리키는 주소, 공유 버튼은 버림).
export function snsLinks(text) {
    const links = [];
    for (const m of text.matchAll(/(?:(X|Instagram|TikTok)(?:\((메인|서브)\))? )?(?:@[\w.]+\()?(https?:\/\/[^\s()]+)/g)) {
        if (!URL.canParse(m[3])) continue;
        const url = new URL(m[3]);
        const host = url.hostname.replace(/^www\./, '');
        const path = url.pathname.replace(/\/$/, '');
        let kind = '', account = '';
        if (['x.com', 'twitter.com'].includes(host) && /^\/\w+$/.test(path) && !/^\/(intent|share|home)$/.test(path)) {
            kind = 'X'; account = path.slice(1);
        } else if (host === 'instagram.com' && /^\/[\w.]+$/.test(path) && path !== '/p') {
            kind = 'Instagram'; account = path.slice(1);
        } else if (host === 'tiktok.com' && /^\/@[\w.]+$/.test(path)) {
            kind = 'TikTok'; account = path.slice(2);
        } else if (host === 'twitcasting.tv' && /^\/\w+$/.test(path)) {
            kind = 'TwitCasting'; account = path.slice(1);
        } else if (/blog/.test(host) && path === '') {
            kind = '블로그'; account = host;
        }
        if (!kind) continue;
        const address = kind === 'X' ? `https://x.com/${account}` : `${url.origin.replace('://instagram', '://www.instagram')}${path}`;
        if (!links.some(link => link.url === address)) links.push({ kind, account, url: address, role: m[2] || '' });
    }
    return links;
}

// 배우 한 명의 글에서 프로필을 뽑는다. 총정리의 문장(「소속사는 LINX.」, 「1990년 11월 11일생」)도 읽는다.
function profileOf(text, year) {
    const fields = labelled(text);
    const birth = (fields.생년월일 || '').match(/(\d{4})년 (\d{1,2})월 (\d{1,2})일/) || text.match(/(\d{4})년 (\d{1,2})월 (\d{1,2})일생/);
    const height = text.match(/(?:신장 |프로필: |^|\s)(1[3-9]\d)cm/);
    const said = text.match(/소속사(?:는|도) ([A-Za-z가-힣’'&*. -]{2,40}?)(?:\.|,|\(|였습니다|입니다|이었다|였다|이다| 그대로| 공식)/)?.[1];
    const agency = (fields.소속사?.split(/[\n.。(]/)[0].replace(/ ?공식 X.*$/, '').replace(/(?:였습니다|입니다|이다)$/, '').trim()
        || said?.trim() || '').slice(0, 40);
    const home = fields.출신지?.match(/^[가-힣]{2,5}?(?:도|현|부)(?![가-힣])/)?.[0]
        || text.match(/(?:출신지는 |, |생 )([가-힣]{2,5}?(?:도|현|부)?) 출신/)?.[1]
        || text.match(/([가-힣]{2,4}(?:도|현|부)) 출신/)?.[1] || '';
    return {
        debut: firstDate(fields.데뷔 || fields.발매일 || '', year),
        label: (fields.레이블 || '').replace(/\s*\(.*$/, '').trim(),
        agency, birth: birth ? isoDate(birth[1], birth[2], birth[3]) : '',
        home, height: height ? height[1] + 'cm' : '',
        sizes: parseSizes(text),
    };
}

// 「河北彩花・河北彩伽」처럼 일본어명에 다른 표기가 붙으면 첫 이름을 키로 쓴다.
function names(text) {
    return [...text.matchAll(NAME)].map(m => ({ ko: m[1], ja: m[2].split(/[・／,、]/)[0].trim(), roman: m[3].trim() }));
}

function bodyText($, root) {
    return root.children().filter((_, e) => !['script', 'style'].includes(e.tagName) && !$(e).is('.toc, .sharedaddy, .jp-relatedposts'))
        .map((_, e) => $(e).text().trim().replace(/\s+/g, ' ')).get().filter(Boolean);
}

// 글 하나: { title, date, category, image, actors: [{ ko, ja, roman, debut, label, agency, birth, home, height, sizes, sns, tweets }], codes, text }
// tweets: 그 배우 부분에 임베드된 X 게시물 번호
export function parseKskPost(html) {
    const $ = load(html);
    const title = $('article h1, h1.entry-title').first().text().trim();
    const date = ($('meta[property="article:published_time"]').attr('content') || '').slice(0, 10);
    const category = $('meta[property="article:section"]').map((_, m) => $(m).attr('content')).get().join(', ');
    const image = $('meta[property="og:image"]').attr('content') || '';
    const content = $('article .entry-content').first();
    const year = title.match(/(\d{4})년 \d{1,2}월/)?.[1] || date.slice(0, 4);
    const actors = [];
    const add = (person, text, debut = '', agency = '') => {
        const profile = profileOf(text, year);
        const tweets = [...new Set([...text.matchAll(/(?:twitter|x)\.com\/\w+\/status\/(\d+)/g)].map(m => m[1]))];
        actors.push({ ...person, ...profile, debut: profile.debut || debut, agency: profile.agency || agency, sns: snsLinks(text), tweets });
    };

    const [single] = names(title);
    if (single) {
        // 단독 글: 제목의 배우, 본문 전체
        add(single, bodyText($, content).join('\n'));
    } else {
        // 총정리·랭킹: 배우 이름이 든 제목(h2, h3)마다 그 아래 문단이 그 배우의 것이다.
        let day = '';
        content.children('h2, h3').each((_, e) => {
            const node = $(e);
            const head = node.text().trim();
            const people = names(head);
            if (!people.length) {
                if (e.tagName === 'h2') day = firstDate(head, year);
                return;
            }
            const parts = node.nextUntil('h2, h3').filter((_, p) => p.tagName !== 'script')
                .map((_, p) => $(p).text().trim().replace(/\s+/g, ' ')).get().filter(Boolean);
            // 「1위: 이름 (캡슐 에이전시 소속)」, 「이름 (4월 10일 / 패키지 발매 4월 14일)」
            const extra = head.replace(NAME, '');
            const agency = extra.match(/\(([^()]+?) (?:소속|전속)\)/)?.[1] || '';
            for (const person of people) {
                // 여러 명이면 「이름: …」, 「이름 게시물: …」로 시작하는 문단만 그 배우의 것이다.
                const own = people.length === 1 ? parts : parts.filter(p => p.startsWith(person.ko));
                add(person, own.join('\n'), firstDate(extra, year) || day, agency);
            }
        });
    }
    const text = bodyText($, content).join('\n');
    const codes = [...new Set([...text.matchAll(/\b(\d{3}[A-Z]{2,6}|[A-Z]{2,6})-(\d{2,5})\b/g)].map(m => `${m[1]}-${m[2]}`))];
    return { title, date, category, image, actors, codes, text };
}
