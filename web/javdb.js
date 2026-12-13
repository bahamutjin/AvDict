import * as cheerio from 'cheerio';
import { LoginRequired } from './login.js';

const HOME = 'https://javdb.com';

// 300MIUM-123처럼 앞에 붙는 숫자는 폴더에서 읽은 품번에 없으므로 무시한다.
const normalize = (code) => code.trim().toUpperCase().replace(/^\d+(?=[A-Z])/, '').replace(/[-_]/g, '');

function load(html) {
    const $ = cheerio.load(html);
    // 로그인하지 않아도 되는 페이지에도 숨은 로그인 칸이 있으므로, 작품 정보가 없을 때만 로그인이 필요하다고 본다.
    const hasContent = $('.movie-list, .empty-message, .video-detail, .preview-images').length;
    if (!hasContent && $('input[type="password"]').length) throw new LoginRequired('javdb');
    return $;
}

// 검색 결과에서 같은 품번을 찾아 상세 페이지의 큰 이미지를 돌려준다. 없으면 null.
export async function findJavdbScreenshots(code, fetchPage) {
    const $ = load(await fetchPage(`${HOME}/search?q=${encodeURIComponent(code)}&f=all`));
    const match = $('.movie-list .item a.box').filter((_, el) =>
        normalize($(el).find('.video-title strong').text()) === normalize(code)).first();
    const path = match.attr('href');
    if (!/^\/v\/\w+$/.test(path || '')) return null;

    await new Promise(resolve => setTimeout(resolve, 2000));   // 연속 요청 차단 방지
    const $d = load(await fetchPage(HOME + path));
    const urls = $d('.preview-images a.tile-item').map((_, el) => $d(el).attr('href')).get()
        .filter(url => /^https:\/\/\w+\.jdbstatic\.com\/samples\/[\w/]+\.jpg$/.test(url));

    // 원래 파일명에는 품번이 없어 새로 붙인다. 예: LUXU-1927_01.jpg
    return [...new Set(urls)].map((url, i) => ({ url, name: `${code}_${String(i + 1).padStart(2, '0')}.jpg` }));
}
