// memory-lane.co.kr 「AV판매순위」 글: 월별·연간 배우 순위를 읽는다.
// 1~10위는 「N위 한국어명(Roman, 일본어명)」 제목 아래 사진, 프로필, 평가 코멘트, 갤러리(배우 페이지) 링크가 있고,
// 11위 아래는 표에 순위·사진·이름만 있다. 제목은 글에 따라 h2~h5이거나 한 칸짜리 표이고, 프로필은 표이거나 목록(li)이다.
// 품번 순위 글은 순위마다 품번이 하나씩 있다(code).
import { load } from 'cheerio';

const ORIGIN = 'https://memory-lane.co.kr';
const HEAD = /^(\d{1,3})위\s+(.+\))$/;
const CODE = /^(?:\d{3})?[A-Z]{2,6}-\d{2,5}$/;

// '한국어명(Roman, 일본어명)'. 'JULIA'처럼 로마자가 활동명이면 '줄리아(JULIA)'로만 적는다.
function nameOf(text) {
    const m = text.match(/^(.+?)\(([A-Za-z][A-Za-z .'-]*)(?:,\s*([^()]+))?\)/);
    return m && { ko: m[1].trim(), roman: m[2].trim(), ja: (m[3] || m[2]).trim() };
}

// '2026년 11월 FANZA DVD 판매 랭킹, …' → { period: '2026-11', source: 'FANZA DVD' }
export function rankingKind(title, date = '') {
    const month = title.match(/(\d{4})년\s*(\d{1,2})월/) || title.match(/(\d{4})년.*?(\d{1,2})월/);
    const half = title.match(/(\d{4})년\s*(상반기|하반기|\d분기)/);
    const year = title.match(/(\d{4})년\s*(?:연간|AV 시장 총결산)/);
    const only = !month && !half && !year && title.match(/(\d{1,2})월/);
    // 'BOOKMATE 10월 …'처럼 연도가 없으면 글 날짜의 연도(1월에 쓴 12월 순위는 전해)
    const onlyYear = only && date ? Number(date.slice(0, 4)) - (Number(only[1]) > Number(date.slice(5, 7)) ? 1 : 0) : 0;
    const period = onlyYear ? `${onlyYear}-${only[1].padStart(2, '0')}` : month ? `${month[1]}-${month[2].padStart(2, '0')}` : half ? `${half[1]}-${half[2]}` : year ? `${year[1]}-연간` : '';
    const sources = [
        [/종합 순위|시장 총결산/, '종합'],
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

export // '2020년 9월 3일' → '2020-09-03', 일이 없으면 '2020-09'
const isoDate = text => {
    const m = text.match(/(\d{4})(?:년\s*|-)(\d{1,2})(?:월|-)?(?:\s*(\d{1,2})일?)?/);
    return m ? [m[1], m[2], m[3]].filter(Boolean).map(n => n.padStart(2, '0')).join('-') : '';
};

// 사진 주소: i0.wp.com의 크기 조절(resize)을 떼어 원본을 받는다.
export function imageUrl(src) {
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
    return { birth: isoDate(rows.생년월일 || ''), ...body, debut: isoDate(rows.데뷔일 || ''), debutWork: rows['데뷔 품번'] || '', code: '' };
}

// 목록 프로필: '생년월일 : 1999-06-11', '신체사이즈 : 152cm B85-W58-H86 F컵', '2020년 09월 데뷔', '품번 : IPZZ-492'
function profileList(lines) {
    const after = label => lines.find(line => line.startsWith(label))?.replace(/^[^:：]*[:：]\s*/, '') || '';
    return {
        birth: isoDate(after('생년월일')), ...bodyOf(after('신체사이즈')),
        debut: isoDate(lines.find(line => /데뷔$/.test(line)) || ''), debutWork: '', code: after('품번'),
    };
}

const EMPTY = { ko: '', roman: '', ja: '', image: '', comment: '', gallery: '', birth: '', height: '', sizes: '', debut: '', debutWork: '', code: '' };

export function parseMemoryLaneRanking(html) {
    const $ = load(html);
    const title = $('h1').first().text().trim() || $('title').text().replace(/\s*[-|].*$/, '').trim();
    const date = ($('meta[property="article:published_time"]').attr('content') || '').slice(0, 10);
    const content = $('.entry-content').first();
    const entries = new Map();
    const headOf = el => {
        if (!/^(h[2-5]|table)$/.test(el.tagName) || (el.tagName === 'table' && $(el).find('td').length !== 1)) return null;
        const m = $(el).text().trim().match(HEAD);
        if (!m) return null;
        // 품번 순위의 '1위 MIDA-039(카에데 카렌, 아라타 아리나)'
        const work = m[2].match(/^((?:\d{3})?[A-Z]{2,6}-\d{2,5})\(([^(),]+)/);
        const name = work ? { code: work[1], ko: work[2].trim() } : nameOf(m[2]);
        return name && { rank: Number(m[1]), ...name };
    };
    content.find('h2, h3, h4, h5, table').each((_, h) => {
        const head = headOf(h);
        // 제목 안에 표가 든 글은 바깥 제목에서 이미 읽었다.
        if (!head || entries.has(head.rank)) return;
        const rest = $(h).nextAll().get();
        const end = rest.findIndex(el => /^h[2-5]$/.test(el.tagName) || headOf(el));
        const part = $(end < 0 ? rest : rest.slice(0, end));
        const comment = part.filter('p').map((__, p) => $(p).text().trim()).get().filter(Boolean).join('\n');
        // 갤러리 버튼(배우 페이지). 사이트가 다른 배우 페이지를 거는 때가 있어, 받을 때 일본어명을 다시 맞춰 본다.
        const gallery = part.find(`a[href^="${ORIGIN}/"]`).map((__, a) => $(a).attr('href')).get()
            .find(href => !/\/(category|tag)\//.test(href)) || '';
        const table = part.filter('table.profile-table').add(part.find('table.profile-table')).first();
        const profile = table.length ? profileTable($, table) : profileList(part.find('li').map((__, li) => $(li).text().trim()).get());
        entries.set(head.rank, {
            ...EMPTY, ...head, ...profile, code: profile.code || head.code || '',
            image: imageUrl(part.find('img').first().attr('src')), comment, gallery,
        });
    });
    // 11위 아래: 순위 줄 다음에 사진 줄, 이름 줄이 오거나(가로), 한 줄에 순위·사진·이름이 있다(세로).
    content.find('table').each((_, table) => {
        let ranks = [];
        $(table).find('tr').each((__, tr) => {
            const cells = $(tr).find('td').get();
            const numbers = cells.map(td => Number($(td).text().trim().match(/^(\d{1,3})위$/)?.[1] || 0));
            if (numbers.length && numbers.every(Boolean)) {
                ranks = numbers;
                return;
            }
            let rank = 0;
            cells.forEach((td, i) => {
                if (numbers.some(Boolean)) ranks = [rank = numbers[i] || rank];
                else rank = ranks[i];
                if (!rank || numbers[i] || entries.get(rank)?.comment) return;
                const entry = entries.get(rank) ?? { rank, ...EMPTY };
                entries.set(rank, entry);
                const cell = $(td);
                cell.find('.av-name-en, .av-name-jp').before('\n');
                const text = cell.text().trim();
                if (cell.find('img').length) entry.image ||= imageUrl(cell.find('img').attr('src'));
                if (CODE.test(text)) entry.code = text;
                else if (text && !/^\d+\s*작품$/.test(text) && !entry.ko) {
                    // 여러 명이면 첫 배우만
                    const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
                    Object.assign(entry, nameOf(lines[0]) || { ko: lines[0], roman: lines[1] || '', ja: lines[2] || lines[1] || '' });
                    entry.gallery ||= cell.find('a').attr('href') || '';
                }
            });
        });
    });
    return { title, date, ...rankingKind(title, date), entries: [...entries.values()].filter(e => e.ko).sort((a, b) => a.rank - b.rank) };
}

// 배우 페이지(갤러리): 일본어명과 원본 사진 주소
export function parseMemoryLaneGallery(html) {
    const $ = load(html);
    const head = $('.entry-content h4').first().text().trim();
    const ja = head.match(/,\s*([^()]+)\)\s*$/)?.[1].trim() || '';
    const images = [...new Set($('.envira-gallery-item a.envira-gallery-link').map((_, a) => imageUrl($(a).attr('href'))).get().filter(Boolean))];
    return { ja, images };
}
