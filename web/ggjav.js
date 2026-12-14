import * as cheerio from 'cheerio';

const HOME = 'https://ggjav.com';
const HEADERS = { 'User-Agent': 'Mozilla/5.0' };

async function load(path) {
    const res = await fetch(HOME + path, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`GGJAV 페이지를 읽지 못했습니다. HTTP ${res.status}`);
    const $ = cheerio.load(await res.text());
    // 차단 화면을 '작품 없음'으로 보지 않는다.
    if (!$('.title_text').length) throw new Error('GGJAV 페이지에서 작품 정보를 읽지 못했습니다.');
    return $;
}

// 검색 결과에서 같은 품번을 찾아 커버와 스크린샷을 돌려준다. 같은 품번이 없으면 null.
export async function findGgjavImages(code) {
    const $ = await load(`/main/search?string=${encodeURIComponent(code)}`);
    // 제목은 '[中文字幕]MIDE-112 …'처럼 시작하기도 한다. 검색어가 일부만 맞는 다른 작품은 제외한다.
    const same = new RegExp(`^(\\[[^\\]]*\\]\\s*)*\\d*${code}(?!\\d)`, 'i');
    const found = $('.item_title a').toArray().map(el => ({ title: $(el).text().trim(), path: $(el).attr('href') || '' }))
        .filter(({ title, path }) => same.test(title) && /^\/main\/video\?id=\d+$/.test(path));
    const match = found.find(({ title }) => !title.startsWith('[')) || found[0];
    if (!match) return null;

    const $d = await load(match.path);
    const id = match.path.split('=')[1];
    const isImage = (url, path) => new RegExp(`^https://cdn-\\d+\\.ggjav\\.com/media/${path}\\.jpg$`).test(url || '');
    const cover = $d('meta[property="og:image"]').attr('content');
    const shots = $d('.previews img').map((_, el) => $d(el).attr('src')).get().filter(url => isImage(url, `preview/${id}_\\d+`));
    return {
        cover: isImage(cover, `video/large_${id}`) ? [{ url: cover, name: `${code}_cover.jpg`, headers: HEADERS }] : [],
        screenshots: [...new Set(shots)].map((url, i) => ({ url, name: `${code}_${String(i + 1).padStart(2, '0')}.jpg`, headers: HEADERS })),
    };
}
