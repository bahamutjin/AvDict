import * as cheerio from 'cheerio';
import { LoginRequired } from './login.js';

const HOME = 'https://www.avdbs.com';
const LOGIN_LINK = 'a[href*="member/login"]';

// 검색 결과는 나중에 채워지므로 목록 안에 내용이 생길 때까지 기다린다.
async function search(keyword, tab, fetchPage) {
    const url = `${HOME}/menu/search.php?kwd=${encodeURIComponent(keyword)}&seq=1&tab=${tab}`;
    return load(await fetchPage(url, `li.page_${tab} *, ${LOGIN_LINK}`));
}

function load(html) {
    const $ = cheerio.load(html);
    if (!$('a[href*="logout"]').length) throw new LoginRequired('avdbs');
    return $;
}

// 품번으로 대표 배우의 일본어명과 한국어명을 찾는다. 없으면 null.
export async function findActressByCode(code, fetchPage) {
    const $ = await search(code, 2, fetchPage);
    const link = $('li[data-idx]').filter((_, el) => $(el).find('.snum').text().trim().toUpperCase() === code).first();
    const id = link.attr('data-idx');
    if (!/^\d+$/.test(id || '')) return null;

    const $d = load(await fetchPage(`${HOME}/menu/dvd.php?dvd_idx=${id}`, `h1.title, ${LOGIN_LINK}`));
    // 제목 구조: 품번 / 한국어명 / 일본어명 / 로마자
    const [ko, ja] = $d('h1.title span span').map((_, el) => $d(el).text().trim()).get();
    const name = (ja || '').replace(/\s*[（(].*$/, '');   // 별칭 괄호 제거
    return name && ko ? { ja: name, ko } : null;
}

// 일본어명이 정확히 같은 배우의 한국어명을 찾는다. 없으면 null.
export async function findKoreanName(ja, fetchPage) {
    const $ = await search(ja, 1, fetchPage);
    const match = $('li[data-idx]').filter((_, el) =>
        $(el).find('.e_name').text().split(/[（()）,、/]/).some(name => name.trim() === ja)).first();
    return match.find('.k_name').text().trim() || null;
}

// 배우 페이지의 이름: { ja, ko, birth, x, aliases: [{ ja, ko, kind }] }. ja는 지금 쓰는 이름, kind는 '예전 활동명'이나 '표기 차이'
export function parseActorNames(html) {
    const $ = cheerio.load(html);
    const text = selector => $(selector).first().text().replace(/\s+/g, ' ').trim();
    const split = names => names.split(/[（()）/]/).map(name => name.trim()).filter(Boolean);
    const ko = text('.inner_name_kr').replace(/\s*[(/].*$/, '');
    const [ja = '', ...spellings] = split(text('.inner_name_cn'));
    const same = name => name.replace(/\s/g, '') === ko.replace(/\s/g, '');
    const aliases = new Map(spellings.map(name => [name, { ja: name, ko, kind: '표기 차이' }]));
    // 예: #아스카 아카(有栖花あか), #세이나 아리사(聖菜アリサ/聖奈ありさ). 일본어명을 모르면 건너뛴다.
    // '본명: …', '애칭: …', '중국어표기: …'는 활동명이 아니므로 저장하지 않는다.
    $('.actor_onm').each((_, el) => {
        const name = $(el).text().replace(/^\s*#/, '').trim();
        if (/[:：]/.test(name)) return;
        const [, aliasKo, names] = name.match(/^(.*?)\s*\((.+)\)$/) ?? ['', '', name];
        for (const alias of split(names)) {
            if (/[가-힣]/.test(alias) || alias === ja || aliases.has(alias)) continue;
            aliases.set(alias, { ja: alias, ko: aliasKo, kind: aliasKo && !same(aliasKo) ? '예전 활동명' : '표기 차이' });
        }
    });
    const x = html.match(/"https:\/\/(?:www\.)?(?:twitter|x)\.com\/(\w+)"/)?.[1] ?? '';
    return { ja, ko, birth: text('.profile_birth').match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '', x, aliases: [...aliases.values()] };
}

// 지금 이름이나 예전 이름이 ja인 배우의 이름들과 페이지 주소. 없으면 null.
// 이름이 같은 배우가 여럿이면 생년월일(birth)이 같은 배우를 쓰고, 그래도 모르면 null.
export async function findActorNames(ja, birth, fetchPage) {
    const $ = await search(ja, 1, fetchPage);
    const found = $('li[data-idx]').map((_, el) => ({
        id: $(el).attr('data-idx'),
        exact: $(el).find('.e_name').text().split(/[（()）,、/]/).some(name => name.trim() === ja),
    })).get().filter(({ id }) => /^\d+$/.test(id));
    const exact = found.filter(item => item.exact);
    const actors = [];
    for (const { id } of exact.length ? exact.slice(0, 3) : found.slice(0, 3)) {
        const url = `${HOME}/menu/actor.php?actor_idx=${id}`;
        const html = await fetchPage(url, `.inner_name_cn, ${LOGIN_LINK}`);
        load(html);
        const actor = parseActorNames(html);
        if ([actor, ...actor.aliases].some(name => name.ja === ja)) actors.push({ ...actor, url });
    }
    if (actors.length < 2) return actors[0] ?? null;
    const born = actors.filter(actor => birth && actor.birth === birth);
    return born.length === 1 ? born[0] : null;
}
