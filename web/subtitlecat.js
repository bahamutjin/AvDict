import * as cheerio from 'cheerio';

// subtitlecat.com에서 품번이 정확히 같은 자막을 찾는다: { url: 검색 결과 주소, names: [자막 이름] }
export async function findSubtitles(code) {
    const url = `https://www.subtitlecat.com/index.php?search=${encodeURIComponent(code)}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`subtitlecat.com 페이지를 읽지 못했습니다. HTTP ${res.status}`);
    const $ = cheerio.load(await res.text());
    // 차단 화면을 '자막 없음'으로 보지 않는다.
    if (!/\d+ subtitles? found/.test($('.sub-table').text())) throw new Error('subtitlecat.com에서 검색 결과를 읽지 못했습니다.');
    // 사이트는 단어가 흩어져 있어도 찾으므로 품번이 같은 것만 남긴다. 예: SONE-17 → sone-748_..._17-01
    const same = new RegExp(`(?<![A-Z])${code}(?!\\d)`, 'i');
    const names = $('.sub-table tbody td:first-child a').map((_, a) => $(a).text().trim()).get().filter(name => same.test(name));
    return { url, names };
}
