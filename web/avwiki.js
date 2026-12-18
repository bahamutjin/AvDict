import * as cheerio from 'cheerio';
import { cleanName } from '../lib/actress.js';

// av-wiki.net에서 품번이 정확히 같은 작품의 일본어 배우명을 찾는다. 없으면 [].
export async function findActressesOnWiki(code) {
    const res = await fetch(`https://av-wiki.net/?s=${encodeURIComponent(code)}&post_type=product`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`av-wiki.net 페이지를 읽지 못했습니다. HTTP ${res.status}`);
    const $ = cheerio.load(await res.text());
    // 259LUXU-1257처럼 앞에 숫자가 붙은 품번도 같은 작품이다. 찾는 품번에 숫자가 붙어 있어도(web/scan.js extractCode) 양쪽 숫자를 떼고 비교한다.
    const bare = text => text.trim().toUpperCase().replace(/^\d+(?=[A-Z])/, '');
    const article = $('article.archive-list').filter((_, el) =>
        $(el).find('.post-meta li').get().some(li => bare($(li).text()) === bare(code))).first();
    return article.find('.actress-name a').map((_, a) => cleanName($(a).text().replace(/^[\s#]+/, ''))).get().filter(Boolean);
}
