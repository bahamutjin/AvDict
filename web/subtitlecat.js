import * as cheerio from 'cheerio';
import { readFileSync, renameSync, writeFileSync } from 'fs';

const RECHECK_DAYS = 7;   // 자막이 없던 품번을 다시 찾기까지의 날수

export const searchUrl = (code) => `https://www.subtitlecat.com/index.php?search=${encodeURIComponent(code)}`;

// subtitlecat.com에서 품번이 정확히 같은 자막의 이름을 찾는다.
export async function findSubtitles(code) {
    const res = await fetch(searchUrl(code), { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`subtitlecat.com 페이지를 읽지 못했습니다. HTTP ${res.status}`);
    const $ = cheerio.load(await res.text());
    // 차단 화면을 '자막 없음'으로 보지 않는다.
    if (!/\d+ subtitles? found/.test($('.sub-table').text())) throw new Error('subtitlecat.com에서 검색 결과를 읽지 못했습니다.');
    // 사이트는 단어가 흩어져 있어도 찾으므로 품번이 같은 것만 남긴다. 예: SONE-17 → sone-748_..._17-01
    const same = new RegExp(`(?<![A-Z])${code}(?!\\d)`, 'i');
    return $('.sub-table tbody td:first-child a').map((_, a) => $(a).text().trim()).get().filter(name => same.test(name));
}

// 검색 결과를 file에 남긴다: { 품번: { names: [자막 이름], checked: 'YYYY-MM-DD' } }
export function createSubtitleStore(file) {
    // 다시 검색하면 되는 자료이므로 파일이 없거나 깨졌으면 빈 값으로 시작한다.
    function load() {
        try {
            return JSON.parse(readFileSync(file, 'utf-8'));
        } catch {
            return {};
        }
    }
    const toSite = (code, saved) => ({ url: searchUrl(code), ...saved });

    // 저장된 결과가 있는 품번만: { 품번: { url, names, checked } }
    function saved(codes) {
        const all = load();
        return Object.fromEntries([...new Set(codes)].filter(code => all[code]).map(code => [code, toSite(code, all[code])]));
    }

    // 저장된 결과를 쓰고, 없거나 오래된 '자막 없음'이거나 again이면 사이트에서 찾아 저장한다.
    async function find(code, again) {
        const old = load()[code];
        if (old && !again && (old.names.length || Date.now() - Date.parse(old.checked) < RECHECK_DAYS * 86400000)) return toSite(code, old);
        const result = { names: await findSubtitles(code), checked: new Date().toLocaleDateString('sv-SE') };
        writeFileSync(`${file}.tmp`, JSON.stringify({ ...load(), [code]: result }, null, 2), 'utf-8');
        renameSync(`${file}.tmp`, file);
        return toSite(code, result);
    }

    return { saved, find };
}
