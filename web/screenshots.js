import { unlink, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { extname, join } from 'path';

const COVER_HOSTS = /^(www\.javbus\.com|\w+\.jdbstatic\.com|static\.javcdn\.vip|pics\.dmm\.(co\.jp|com))$/;

// 커버 주소를 저장할 이미지 정보로 바꾼다. 예: SSIS-001_cover.jpg
export function coverImage(code, coverUrl) {
    if (!coverUrl) return null;
    const { protocol, host, pathname } = new URL(coverUrl);
    const ext = extname(pathname).toLowerCase();
    if (protocol !== 'https:' || !COVER_HOSTS.test(host) || !/^\.(jpe?g|png|webp)$/.test(ext)) return null;
    // JAVBUS는 Referer가 없으면 403을 반환한다.
    const headers = { 'User-Agent': 'Mozilla/5.0', ...(host === 'www.javbus.com' && { Referer: 'https://www.javbus.com/' }) };
    return { url: coverUrl, name: `${code}_cover${ext}`, headers };
}

async function download(url, headers) {
    // 없는 이미지는 안내 이미지로 리다이렉트되므로 따라가지 않는다.
    const res = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    const type = res.headers.get('content-type') || '';
    if (res.status !== 200 || !type.startsWith('image/')) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

// 이미 있는 파일은 덮어쓰지 않는다.
export async function saveImages(dir, images, onProgress = () => {}) {
    if (!existsSync(dir)) throw new Error('저장할 폴더가 없습니다. 품번을 다시 읽어 주세요.');
    const result = { total: images.length, saved: 0, existing: 0, failed: [] };

    for (const [index, { url, name, headers }] of images.entries()) {
        onProgress(index, images.length);
        const path = join(dir, name);
        if (existsSync(path)) {
            result.existing++;
            continue;
        }
        try {
            const image = await download(url, headers);
            try {
                await writeFile(path, image, { flag: 'wx' });
            } catch (err) {
                if (err.code !== 'EEXIST') await unlink(path).catch(() => {});   // 쓰다 만 파일 제거
                throw err;
            }
            result.saved++;
        } catch (err) {
            result.failed.push(`${name}: ${err.message}`);
        }
    }
    onProgress(images.length, images.length);
    return result;
}
