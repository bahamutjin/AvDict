// memory-lane.co.kr 「AV판매순위」 글: 월별·연간 배우 순위를 읽는다.
// 1~10위는 「N위 한국어명(Roman, 일본어명)」 제목 아래 사진, 프로필 표, 평가 코멘트, 갤러리(배우 페이지) 링크가 있고,
// 11위 아래는 표(table.av-ranking)에 순위·사진·이름만 있다.
import { load } from 'cheerio';

const ORIGIN = 'https://memory-lane.co.kr';
const HEAD = /^(\d{1,3})위\s+(.+?)\(([A-Za-z][A-Za-z .'-]*),\s*([^()]+)\)\s*$/;

// '2026년 11월 FANZA DVD 판매 랭킹, …' → { period: '2026-11', source: 'FANZA DVD' }
export function rankingKind(title) {
    const month = title.match(/(\d{4})년\s*(\d{1,2})월/) || title.match(/(\d{4})년.*?(\d{1,2})월/);
    const half = title.match(/(\d{4})년\s*(상반기|하반기|\d분기)/);
    const year = title.match(/(\d{4})년\s*(?:연간|AV 시장 총결산)/);
    const period = month ? `${month[1]}-${month[2].padStart(2, '0')}` : half ? `${half[1]}-${half[2]}` : year ? `${year[1]}-연간` : '';
    const sources = [
        [/FANZA.*(스트리밍|다운로드|온라인)/i, 'FANZA 스트리밍'], [/FANZA/i, 'FANZA DVD'], [/BOOKMATE/i, 'BOOKMATE'],
        [/MissAV/i, 'MissAV'], [/Google Trends|검색 순위/i, '검색'], [/작품 수/, '작품 수'],
    ];
    return { period, source: sources.find(([pattern]) => pattern.test(title))?.[1] || '' };
}

// '153cm B82-W54-H84 E컵' → { height: '153cm', sizes: 'B82(E컵)-W54-H84' }
export function bodyOf(text) {
    const m = text.match(/B(\d{2,3})-W(\d{2,3})-H(\d{2,3})/);
    const cup = text.match(/([A-Z])컵/)?.[1];
    return {
        height: text.match(/(1[3-9]\d)\s*cm/)?.[1] ? text.match(/(1[3-9]\d)\s*cm/)[1] + 'cm' : '',
        sizes: m ? `B${m[1]}${cup ? `(${cup}컵)` : ''}-W${m[2]}-H${m[3]}` : '',
    };
}

const isoDate = text => {
    const m = text.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/);
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
};

// 사진 주소: i0.wp.com의 크기 조절(resize)을 떼어 원본을 받는다.
function imageUrl(src) {
    if (!src || !URL.canParse(src)) return '';
    const url = new URL(src);
    if (!/(^|\.)wp\.com$|memory-lane\.co\.kr$/.test(url.hostname)) return '';
    url.searchParams.delete('resize');
    return url.href;
}

function profileTable($, table) {
    const rows = {};
    table.find('tr').each((_, tr) => {
        const [key, value] = $(tr).find('td').map((__, td) => $(td).text().trim()).get();
        if (key) rows[key] = value || '';
    });
    const body = bodyOf(rows.신체사이즈 || '');
    return { birth: isoDate(rows.생년월일 || ''), ...body, debut: isoDate(rows.데뷔일 || ''), debutWork: rows['데뷔 품번'] || '' };
}

export function parseMemoryLaneRanking(html) {
    const $ = load(html);
    const title = $('h1').first().text().trim() || $('title').text().replace(/\s*[-|].*$/, '').trim();
    const date = ($('meta[property="article:published_time"]').attr('content') || '').slice(0, 10);
    const content = $('.entry-content').first();
    const entries = new Map();
    content.find('h2').each((_, h) => {
        const m = $(h).text().trim().match(HEAD);
        if (!m) return;
        const part = $(h).nextUntil('h2');
        const ko = m[2].trim();
        const comment = part.filter('p').map((__, p) => $(p).text().trim()).get().filter(Boolean).join('\n');
        // 갤러리 버튼(배우 페이지). 사이트가 다른 배우 페이지를 거는 때가 있어, 받을 때 일본어명을 다시 맞춰 본다.
        const gallery = part.find(`a[href^="${ORIGIN}/"]`).map((__, a) => $(a).attr('href')).get()
            .find(href => !/\/(category|tag)\//.test(href)) || '';
        entries.set(Number(m[1]), {
            rank: Number(m[1]), ko, roman: m[3].trim(), ja: m[4].trim(),
            image: imageUrl(part.find('img').first().attr('src')), comment, gallery,
            ...profileTable($, part.filter('table').add(part.find('table')).first()),
        });
    });
    // 11위 아래: 순위 줄, 사진 줄, 이름 줄이 차례로 반복된다.
    let ranks = [];
    content.find('table.av-ranking tr').each((_, tr) => {
        const cells = $(tr).find('td');
        const first = cells.first().text().trim();
        if (/^\d+위$/.test(first)) {
            ranks = cells.map((__, td) => Number($(td).text().trim().replace('위', ''))).get();
            return;
        }
        cells.each((i, td) => {
            const rank = ranks[i];
            if (!rank || (entries.has(rank) && entries.get(rank).ja)) return;
            const entry = entries.get(rank) ?? { rank, ko: '', roman: '', ja: '', image: '', comment: '', gallery: '', birth: '', height: '', sizes: '', debut: '', debutWork: '' };
            const cell = $(td);
            if (cell.find('img').length) entry.image ||= imageUrl(cell.find('img').attr('src'));
            if (cell.find('.av-name-jp').length) {
                entry.ja = cell.find('.av-name-jp').text().trim();
                entry.roman = cell.find('.av-name-en').text().trim();
                entry.ko = cell.find('a').first().text().trim() || cell.contents().first().text().trim();
                entry.gallery ||= cell.find('a').attr('href') || '';
            }
            entries.set(rank, entry);
        });
    });
    return { title, date, ...rankingKind(title), entries: [...entries.values()].filter(e => e.ja).sort((a, b) => a.rank - b.rank) };
}

// 배우 페이지(갤러리): 일본어명과 원본 사진 주소
export function parseMemoryLaneGallery(html) {
    const $ = load(html);
    const head = $('.entry-content h4').first().text().trim();
    const ja = head.match(/,\s*([^()]+)\)\s*$/)?.[1].trim() || '';
    const images = [...new Set($('.envira-gallery-item a.envira-gallery-link').map((_, a) => imageUrl($(a).attr('href'))).get().filter(Boolean))];
    return { ja, images };
}
