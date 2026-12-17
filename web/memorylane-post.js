// memory-lane.co.kr 일반 글(신인소개, 배우추천, 품번추천)을 읽는다.
// 배우형: 제목이 「한국어명(Roman, 일본어명)」이고, 아래에 사진, 프로필 표, 소개(표의 「소개」 칸이나 문단)가 있다.
// 예전 배우형: 제목이 h4·h5이고(h4 안에 한 칸짜리 표로 넣은 글도 있다), 프로필을 「생년월일 : …」 같은 목록으로 적는다.
// 품번형: 제목이 「품번 | 작품 제목」이고, 표의 「내용」에 줄거리, 「출연」에 배우, 「프로필」에 배우 정보가 있다.
import { load } from 'cheerio';
import { bodyOf, imageUrl, isoDate } from './memorylane-rank.js';

const ACTOR = /^(?:\d{1,3}위\s+)?(.+?)\s*\(([A-Za-z][A-Za-z .,'-]*),\s*([^(),]+)\)$/;
// 'JULIA'처럼 로마자가 활동명이면 '줄리아(JULIA)'로만 적는다.
const ROMAN_ONLY = /^(?:\d{1,3}위\s+)?(.+?)\s*\(([A-Za-z][A-Za-z .'-]*)\)$/;
const CODE = /(?<![A-Za-z0-9-])\d{0,3}[A-Z]{2,6}-\d{2,5}(?![A-Za-z0-9])/;
// 마지막 제목 뒤의 맺음말은 「이런 글도 추천합니다」 상자 다음에 나온다.
const SECTION_END = 'h2, h3, aside.javrel-bottom';

const clean = text => text.replace(/\s+/g, ' ').trim();
const codeOf = text => text.match(CODE)?.[0] || '';

// '2027.01.05', '2027년 1월 8일' → '2027-01-05'. 연도만 있으면 빈 값.
const dateOf = text => text.match(/(\d{4})\.(\d{2})\.(\d{2})/)?.slice(1).join('-') || isoDate(text);
// 출시일은 일까지 있어야 쓴다.
const dayOf = text => dateOf(text).length === 10 ? dateOf(text) : '';

// 출시 정보: 품번 칸 다음에 출시일·제작사 칸이 온다. 'JUR-083(2026.05.12)', 'IDPC-001(IDEAPOCKET)'처럼 괄호에 적기도 한다.
const RELEASE_CODE = /품번(?:\(출시일\))?$|^데뷔작$/;
const RELEASE_DATE = ['출시일', '출시', '복귀일'];
const RELEASE_MAKER = ['제작', '제작사', '제작 / 레이블'];

function releasesOf(records) {
    const releases = new Map();
    for (const rows of records) {
        // 품번보다 먼저 나온 칸('복귀일' 다음 '복귀 품번')은 다음 품번 것이다.
        let last = null;
        const before = { date: '', maker: '' };
        for (const [key, value] of rows) {
            if (RELEASE_CODE.test(key)) {
                // '추천 품번 : IPX-811(2022.02) / IPX-580(2020.12)'처럼 여럿일 수 있다.
                const first = !last;
                last = [...value.matchAll(new RegExp(CODE, 'g'))].map(m => {
                    const paren = value.slice(m.index + m[0].length).match(/^\s*\(([^()]*)\)/)?.[1] || '';
                    // 숫자로 시작하면 날짜다. '25.7.16'은 2025년, '3.24'처럼 연도가 없으면 빈 값.
                    const short = paren.trim().match(/^(\d{2})\.(\d{1,2})\.(\d{1,2})$/);
                    if (short) return { code: m[0], date: ['20' + short[1], short[2].padStart(2, '0'), short[3].padStart(2, '0')].join('-'), maker: '' };
                    return /^\s*\d|\d{4}/.test(paren) ? { code: m[0], date: dayOf(paren), maker: '' } : { code: m[0], date: '', maker: clean(paren) };
                });
                if (first && last.length === 1) Object.assign(last[0], { date: last[0].date || before.date, maker: last[0].maker || before.maker });
                // 앞에서 이름만 나온 품번이면 빈 값을 채우고, 다음 칸도 그 품번에 붙인다.
                last = last.map(r => {
                    const known = releases.get(r.code);
                    if (!known) return releases.set(r.code, r).get(r.code);
                    known.date ||= r.date;
                    known.maker ||= r.maker;
                    return known;
                });
            } else {
                const r = !last ? before : last.length === 1 && releases.get(last[0].code) === last[0] ? last[0] : {};
                if (RELEASE_DATE.includes(key)) r.date ||= dayOf(value);
                if (RELEASE_MAKER.includes(key)) r.maker ||= value;
            }
        }
    }
    return [...releases.values()].filter(r => r.date || r.maker);
}

// 활동 기간: '2013 – 2022', '2016년 4월 ~ 2026년 3월', '2009년 1월 ~ 2017년 9월 2024년 10월 ~'(끝이 열려 있으면 to는 빈 값)
const ACTIVE = ['활동시기', '활동 시기', '활동기간', '활동기', '활동'];
function activeOf(rows) {
    const text = rows[ACTIVE.find(key => rows[key]?.match(/\d{4}/))] || '';
    const dates = [...text.matchAll(/(?<!\d)(\d{4})(?!\d)(?:\s*년)?(?:\s*(\d{1,2})\s*월)?/g)]
        .map(m => [m[1], m[2]].filter(Boolean).map(n => n.padStart(2, '0')).join('-'));
    const open = /~\s*$/.test(text) || dates.length < 2;
    return { from: dates[0] || '', to: open ? '' : dates.at(-1), back: dayOf(rows.복귀일 || ''), text };
}

// 이전 예명: '하나자와 히나리(Hinari Hanazawa, 花沢ひまり) 니카이도 유메(…)', '마키 이즈나 (槙まきい, Izuna Maki)'
const aliasesOf = rows => [...(rows['이전 예명'] || rows['이전 활동명'] || '').matchAll(/([^()]+?)\s*\(([^()]+)\)/g)].map(m => {
    const parts = m[2].split(',').map(part => part.trim());
    return { ko: m[1].replace(/^[\s,/、·]+/, '').trim(), roman: parts.find(part => /^[A-Za-z]/.test(part)) || '', ja: parts.find(part => !/^[A-Za-z]/.test(part)) || '' };
}).filter(alias => alias.ja);

function tableRows($, table) {
    const rows = {};
    table.find('tr').each((_, tr) => {
        const [key, value] = $(tr).find('td').map((__, td) => clean($(td).text())).get();
        if (key) rows[key] = value || '';
    });
    return rows;
}

// 목록 프로필: '생년월일 : 1999-06-11', '품번 : SNOS-248', '2026년 6월 데뷔'
function listRows($, items) {
    const rows = {};
    items.each((_, li) => {
        const line = clean($(li).text());
        const [, key, value] = line.match(/^([^:：]{2,8}?)\s*[:：]\s*(.*)$/) || [];
        if (key) rows[key] ??= value;
        else if (/데뷔$/.test(line)) rows.데뷔일 ??= line;
    });
    return rows;
}

function profileOf(rows) {
    const profile = rows.프로필 || '';
    // 'W56cm'처럼 사이즈에 cm가 붙은 글이 있다.
    const body = bodyOf((rows.신체사이즈 || profile).replace(/([BWH]\d{2,3})cm/g, '$1'));
    return {
        birth: dateOf(rows.생년월일 || profile.match(/생년월일\s*:\s*(\d{4}년 \d{1,2}월 \d{1,2}일)/)?.[1] || ''), ...body,
        active: activeOf(rows), aliases: aliasesOf(rows),
    };
}

export function parseMemoryLanePost(html) {
    const $ = load(html);
    const meta = property => $(`meta[property="${property}"]`).first().attr('content')?.trim() || '';
    const content = $('.entry-content').first();
    // 목차, 광고, 관련 글, 배우 페이지 링크는 본문이 아니다.
    content.find('#ez-toc-container, .code-block, script, style, aside.javrel-top').remove();
    content.find('a').filter((_, a) => /^MORE/.test($(a).text().trim())).remove();

    const actors = new Map();
    const works = [];
    const addActor = actor => { if (!actors.has(actor.ja)) actors.set(actor.ja, actor); };

    const addWork = (code, title, rows, part, comment) => {
        const cast = [...(rows.출연 || '').matchAll(/([^(),/]+)\(([A-Za-z][A-Za-z .'-]*),\s*([^()]+)\)/g)]
            .map(m => ({ ko: m[1].trim(), roman: m[2].trim(), ja: m[3].trim() }));
        works.push({
            code, title,
            actors: cast.map(a => a.ja), image: imageUrl(part.find('img').first().attr('src')), comment,
        });
        // 프로필은 한 명분이라 여럿이 나오면 누구 것인지 알 수 없다. 사진은 작품 커버라서 넣지 않는다.
        const profile = cast.length === 1 ? rows : {};
        // 데뷔일은 프로필 끝에 '2020년 3월 19일 데뷔'로 적고, '데뷔'를 빠뜨린 글도 있다. 연월만 있으면 빈 값.
        const debut = (profile.프로필 || '').match(/(?<!:\s*)(\d{4}년 \d{1,2}월 \d{1,2}일)(?:\s*데뷔)?$/)?.[1] || '';
        for (const a of cast) addActor({ ...a, ...profileOf(profile), debut: dateOf(debut), debutWork: '', image: '', comment: '' });
    };

    // 제목이 배우 이름인 항목. 신인소개 글의 품번·출시일은 데뷔작이다.
    // 다른 글의 품번은 추천 작품이라 사진도 작품 커버이고, 출시일도 데뷔일이 아니다.
    const addNamed = (name, rows, part, comment) => {
        const debuting = meta('article:section') === '신인소개';
        const work = debuting ? '' : codeOf(rows.품번 || rows['품번(출시일)'] || '');
        const image = part.filter('img').add(part.find('img')).map((_, img) => imageUrl($(img).attr('src'))).get()
            .find(src => src && !/\/button\.png/.test(src)) || '';
        const actor = { ko: name[1].trim(), roman: name[2].trim(), ja: name[3].trim() };
        if (work) works.push({ code: work, title: '', actors: [actor.ja], image, comment });
        addActor({
            ...actor, ...profileOf(rows),
            debut: dateOf((debuting && (rows.출시일 || rows.출시)) || rows.데뷔일 || ''),
            debutWork: codeOf(rows['데뷔 품번'] || (debuting && rows.품번) || ''),
            image: work ? '' : image, comment: work ? '' : comment,
        });
    };

    content.find('h2, h3').each((_, h) => {
        const head = clean($(h).text());
        const part = $(h).nextUntil(SECTION_END);
        const rows = tableRows($, part.filter('table').add(part.find('table')).first());
        const paragraphs = part.filter('p').map((__, p) => clean($(p).text())).get();
        const comment = [rows.소개 || rows.내용, ...paragraphs].filter(Boolean).join('\n');

        const name = head.match(ACTOR);
        const code = codeOf(head);
        if (code) {
            addWork(code, clean(head.slice(head.indexOf(code) + code.length).replace(/^[\s|｜:–-]+/, '')), rows, part, comment);
        } else if (name) {
            addNamed(name, rows, part, comment);
        }
    });

    content.find('h4, h5').each((_, h) => {
        // '코이부치 모모나(Momona Koibuchi, 恋渕ももな)｜지방공무원 출신'의 뒷말은 뗀다.
        const head = clean($(h).text()).replace(/(?<=\))\s*｜.*$/, '');
        const part = $(h).nextUntil('h2, h3, h4, h5, aside.javrel-bottom');
        const tables = part.filter('table').add(part.find('table'));
        const rows = { ...listRows($, part.filter('ul').add(part.find('ul')).children('li')), ...tableRows($, tables.first()) };
        const roman = !head.match(ACTOR) && (rows.생년월일 || rows.신체사이즈) && head.match(ROMAN_ONLY);
        // 배우 한 명을 다룬 글은 프로필 제목이 '스즈모리 레무 프로필'이고 이름은 표의 활동명에 있다.
        const name = head.match(ACTOR) || (roman && [...roman, roman[2]]) || (rows.생년월일 && clean(rows.활동명 || '').match(ACTOR));
        const comment = [rows.소개 || rows.내용, ...part.filter('p').map((__, p) => clean($(p).text())).get()].filter(Boolean).join('\n');
        const code = codeOf(head) || codeOf(rows.품번 || '');
        // '요시자와 아키호 & 키자키 제시카', '10위 IPX-726(2021-09-14)': 작품 제목이 아니라서 품번이 없는 제목만 쓴다.
        if (!name && code && rows.출연) return addWork(code, codeOf(head) ? '' : head, rows, part, comment);
        if (!name || codeOf(head)) return;
        addNamed(name, rows, part, comment);
    });

    content.find('aside').remove();
    // 배우 한 명을 다룬 글(품번 추천 글 제외): 소제목 아래 사진도 그 배우 사진이다. 첫 제목 앞 머리말, 작품 표가 있는 부분,
    // 다른 곳으로 가는 링크 사진(배우 페이지, X 계정, OTT), 버튼은 뺀다. 12장까지.
    if (actors.size === 1 && meta('article:section') !== '품번추천') {
        const [actor] = actors.values();
        const images = [actor.image];
        content.find('h2, h3, h4, h5').each((_, h) => {
            const part = $(h).nextUntil('h2, h3, h4, h5');
            const cells = part.filter('table').add(part.find('table')).find('td').map((__, td) => clean($(td).text())).get();
            if (codeOf(clean($(h).text())) || cells.some(text => CODE.test(text))) return;
            part.filter('img').add(part.find('img')).each((__, img) => {
                const href = $(img).closest('a').attr('href') || '';
                if (href && !/\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(href)) return;
                images.push(imageUrl($(img).attr('src')));
            });
        });
        actor.images = [...new Set(images.filter(src => src && !/\/button\.png/.test(src)))].slice(0, 12);
    }
    // 출시 정보는 표(td 두 칸)와 목록('키 : 값')마다 따로 읽는다.
    const records = [
        ...content.find('table').map((_, table) => [$(table).find('tr').filter((__, tr) => $(tr).closest('table').is(table))
            .map((__, tr) => [$(tr).children('td').map((___, td) => clean($(td).text())).get()]).get()
            .filter(cells => cells.length === 2)]).get(),
        ...content.find('ul').map((_, ul) => [$(ul).children('li').map((__, li) => [clean($(li).text()).match(/^([^:：]{2,14}?)\s*[:：]\s*(.*)$/)?.slice(1)])
            .get().filter(Boolean)]).get(),
    ];
    const releases = releasesOf(records);
    const release = new Map(releases.map(r => [r.code, r]));
    const text = content.find('h2, h3, h4, p, li, td').filter((_, el) => !$(el).find('p, li').length)
        .map((_, el) => clean($(el).text())).get().filter(Boolean).join('\n');
    return {
        title: clean($('h1').first().text()) || meta('og:title'),
        date: meta('article:published_time').slice(0, 10),
        image: meta('og:image'),
        category: meta('article:section'),
        codes: [...new Set(text.match(new RegExp(CODE, 'g')) || [])],
        actors: [...actors.values()],
        works: works.map(work => ({ ...work, date: release.get(work.code)?.date || '', maker: release.get(work.code)?.maker || '' })),
        releases, text,
    };
}
