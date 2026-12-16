// memory-lane.co.kr 일반 글(신인소개, 배우추천, 품번추천)을 읽는다.
// 배우형: 제목이 「한국어명(Roman, 일본어명)」이고, 아래에 사진, 프로필 표, 소개(표의 「소개」 칸이나 문단)가 있다.
// 품번형: 제목이 「품번 | 작품 제목」이고, 표의 「내용」에 줄거리, 「출연」에 배우, 「프로필」에 배우 정보가 있다.
import { load } from 'cheerio';
import { bodyOf, imageUrl, isoDate } from './memorylane-rank.js';

const ACTOR = /^(?:\d{1,3}위\s+)?(.+?)\s*\(([A-Za-z][A-Za-z .'-]*),\s*([^()]+)\)$/;
const CODE = /(?<![A-Za-z0-9-])\d{0,3}[A-Z]{2,6}-\d{2,5}(?![A-Za-z0-9])/;
// 마지막 제목 뒤의 맺음말은 「이런 글도 추천합니다」 상자 다음에 나온다.
const SECTION_END = 'h2, h3, aside.javrel-bottom';

const clean = text => text.replace(/\s+/g, ' ').trim();
const codeOf = text => text.match(CODE)?.[0] || '';

// '2027.01.05', '2027년 1월 8일' → '2027-01-05'. 연도만 있으면 빈 값.
const dateOf = text => text.match(/(\d{4})\.(\d{2})\.(\d{2})/)?.slice(1).join('-') || isoDate(text);

function tableRows($, table) {
    const rows = {};
    table.find('tr').each((_, tr) => {
        const [key, value] = $(tr).find('td').map((__, td) => clean($(td).text())).get();
        if (key) rows[key] = value || '';
    });
    return rows;
}

function profileOf(rows) {
    const profile = rows.프로필 || '';
    // 'W56cm'처럼 사이즈에 cm가 붙은 글이 있다.
    const body = bodyOf((rows.신체사이즈 || profile).replace(/([BWH]\d{2,3})cm/g, '$1'));
    return { birth: dateOf(rows.생년월일 || profile.match(/생년월일\s*:\s*(\d{4}년 \d{1,2}월 \d{1,2}일)/)?.[1] || ''), ...body };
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

    content.find('h2, h3').each((_, h) => {
        const head = clean($(h).text());
        const part = $(h).nextUntil(SECTION_END);
        const rows = tableRows($, part.filter('table').add(part.find('table')).first());
        const paragraphs = part.filter('p').map((__, p) => clean($(p).text())).get();
        const comment = [rows.소개 || rows.내용, ...paragraphs].filter(Boolean).join('\n');

        const name = head.match(ACTOR);
        const code = codeOf(head);
        if (code) {
            const cast = [...(rows.출연 || '').matchAll(/([^(),/]+)\(([A-Za-z][A-Za-z .'-]*),\s*([^()]+)\)/g)]
                .map(m => ({ ko: m[1].trim(), roman: m[2].trim(), ja: m[3].trim() }));
            works.push({
                code, title: clean(head.slice(head.indexOf(code) + code.length).replace(/^[\s|｜:–-]+/, '')),
                actors: cast.map(a => a.ja), image: imageUrl(part.find('img').first().attr('src')), comment,
            });
            // 프로필은 한 명분이라 여럿이 나오면 누구 것인지 알 수 없다. 사진은 작품 커버라서 넣지 않는다.
            const profile = cast.length === 1 ? rows : {};
            // 데뷔일은 프로필 끝에 '2020년 3월 19일 데뷔'로 적고, '데뷔'를 빠뜨린 글도 있다. 연월만 있으면 빈 값.
            const debut = (profile.프로필 || '').match(/(?<!:\s*)(\d{4}년 \d{1,2}월 \d{1,2}일)(?:\s*데뷔)?$/)?.[1] || '';
            for (const a of cast) addActor({ ...a, ...profileOf(profile), debut: dateOf(debut), debutWork: '', image: '', comment: '' });
        } else if (name) {
            // 신인소개 글은 데뷔작의 품번과 출시일을 적는다.
            addActor({
                ko: name[1].trim(), roman: name[2].trim(), ja: name[3].trim(), ...profileOf(rows),
                debut: dateOf(rows.데뷔일 || rows.출시일 || ''), debutWork: codeOf(rows['데뷔 품번'] || rows.품번 || ''),
                image: imageUrl(part.find('img').first().attr('src')), comment,
            });
        }
    });

    content.find('aside').remove();
    const text = content.find('h2, h3, h4, p, li, td').filter((_, el) => !$(el).find('p, li').length)
        .map((_, el) => clean($(el).text())).get().filter(Boolean).join('\n');
    return {
        title: clean($('h1').first().text()) || meta('og:title'),
        date: meta('article:published_time').slice(0, 10),
        image: meta('og:image'),
        category: meta('article:section'),
        codes: [...new Set(text.match(new RegExp(CODE, 'g')) || [])],
        actors: [...actors.values()], works, text,
    };
}
