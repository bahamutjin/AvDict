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
