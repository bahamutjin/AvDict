// 글 본문의 사진·동영상을 거르고 움짤을 만든다(이토랜드 수집에서 씀).
// - 사진: 사이트 꾸밈 이미지(배너·이모티콘·등급 아이콘)는 주소로, 작은 사진(한 변 150px 미만)은 받은 내용의 크기로 뺀다.
// - 동영상: 본문의 <video>, <source>, mp4·webm·m3u8 주소를 찾아 ffmpeg로 앞 6초, 소리 없음, 폭 480~640px의 mp4 움짤을 만든다.
//   원본 영상은 받지 않는다(ffmpeg가 앞부분만 읽고 움짤만 쓴다). 맥(수집용)에서만 만든다.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

export const MIN_SIDE = 150;
export const CLIP_SECONDS = 6;

// 사이트 꾸밈 이미지 주소: 아이콘·이모티콘·등급·배너·광고·svg
const DECOR = /\/icon\/|\/icons?\/|emoticon|emoji|member-icon|\/rank\/|\/level\/|\/lv\d|banner|\/ads?\/|\/adv\/|advert|\/static\/media\/images\/|\.svg(?:\?|$)/i;

export const isDecor = src => DECOR.test(src);

// 주소 목록에서 꾸밈 이미지를 뺀다. { kept, dropped }
export function splitImages(urls) {
    const kept = [], dropped = [];
    for (const src of urls) (isDecor(src) ? dropped : kept).push(src);
    return { kept, dropped };
}

// 이미지 바이트에서 가로·세로를 읽는다(jpeg, png, gif, webp). 모르면 null
export function imageSize(bytes) {
    const b = Buffer.from(bytes);
    if (b.length < 30) return null;
    // PNG: IHDR
    if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    // GIF
    if (b.toString('ascii', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    // WEBP: VP8 / VP8L / VP8X
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
        const kind = b.toString('ascii', 12, 16);
        if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
        if (kind === 'VP8L') {
            const bits = b.readUInt32LE(21);
            return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
        }
        if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
        return null;
    }
    // JPEG: SOF 표시를 찾는다.
    if (b[0] === 0xff && b[1] === 0xd8) {
        let at = 2;
        while (at + 9 < b.length) {
            if (b[at] !== 0xff) { at++; continue; }
            const marker = b[at + 1];
            if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) { at += marker === 0xff ? 1 : 2; continue; }
            const length = b.readUInt16BE(at + 2);
            if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
                return { width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) };
            }
            at += 2 + length;
        }
    }
    return null;
}

// 작은 사진인지(한 변이라도 150px 미만). 크기를 못 읽으면 작지 않은 것으로 본다.
export function isSmall(bytes, min = MIN_SIDE) {
    const size = imageSize(bytes);
    return Boolean(size) && Math.min(size.width, size.height) < min;
}

// 본문 HTML 조각에서 동영상 주소를 찾는다. $: cheerio, body: 본문 요소, base: 글 주소
const VIDEO_FILE = /\.(?:mp4|webm|m4v|mov|m3u8)(?:[?#]|$)/i;
export function videoUrls($, body, base) {
    const found = [];
    const add = (value) => {
        const src = (value || '').trim();
        if (!src || src.startsWith('blob:') || !URL.canParse(src, base)) return;
        const url = new URL(src, base);
        if (/^https?:$/.test(url.protocol)) found.push(url.href);
    };
    body.find('video').each((_, video) => {
        add($(video).attr('src') || $(video).attr('data-src'));
        $(video).find('source').each((__, source) => add($(source).attr('src') || $(source).attr('data-src')));
    });
    body.find('a[href], iframe[src], embed[src], [data-video], [data-src]').each((_, el) => {
        for (const name of ['href', 'src', 'data-video', 'data-src']) {
            const value = $(el).attr(name);
            if (value && VIDEO_FILE.test(value)) add(value);
        }
    });
    // 글자로만 적힌 동영상 주소(플레이어 설정 등)
    for (const m of (body.html() || '').matchAll(/https?:\/\/[^\s"'<>()\\]+?\.(?:mp4|webm|m4v|mov|m3u8)(?:\?[^\s"'<>\\]*)?/gi)) add(m[0].replace(/&amp;/g, '&'));
    return [...new Set(found)];
}

// ffmpeg 인자: 앞 seconds초, 소리 없음, 폭 min~max(짝수, 원본보다 키우지 않음), 반복 재생용 mp4(H.264, 앞에 색인)
export function clipArgs(src, out, { referer = '', seconds = CLIP_SECONDS, width = 560 } = {}) {
    const remote = /^https?:\/\//.test(src);
    const headers = remote && referer ? ['-headers', `Referer: ${referer}\r\nUser-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36\r\n`] : [];
    return [
        '-hide_banner', '-loglevel', 'error', '-y',
        ...(remote ? ['-rw_timeout', '30000000'] : []),
        ...headers, '-t', String(seconds), '-i', src,
        '-t', String(seconds), '-an',
        '-vf', `scale='min(${width},iw)':-2,fps=24`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', out,
    ];
}

export const FFMPEG = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(existsSync) || 'ffmpeg';

function runFfmpeg(bin, args, timeoutMs) {
    return new Promise((resolve, reject) => {
        const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        child.stderr.on('data', (chunk) => { err += chunk; });
        const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
        child.on('error', (error) => { clearTimeout(timer); reject(error); });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (code === 0) resolve();
            else reject(new Error(`ffmpeg 실패(${code}): ${err.trim().split('\n').slice(-2).join(' ')}`));
        });
    });
}

// 동영상 주소에서 움짤(mp4)을 만들어 out에 쓴다. 반환: { path, bytes(파일 크기) } 또는 null(동영상이 아니거나 실패)
export async function makeClip(src, out, { referer = '', seconds = CLIP_SECONDS, width = 560, bin = FFMPEG, timeoutMs = 120000 } = {}) {
    await mkdir(dirname(out), { recursive: true });
    const temp = `${out}.${process.pid}.part.mp4`;
    try {
        await runFfmpeg(bin, clipArgs(src, temp, { referer, seconds, width }), timeoutMs);
        const { size } = await stat(temp);
        if (!size) throw new Error('빈 움짤');
        await rename(temp, out);
        return { path: out, bytes: size };
    } catch (error) {
        await rm(temp, { force: true });
        throw error;
    }
}

// 만든 움짤의 길이(초)·폭·높이(ffprobe). 시험·보고용
export function probeClip(file, bin = FFMPEG.replace(/ffmpeg$/, 'ffprobe')) {
    return new Promise((resolve, reject) => {
        const child = spawn(bin, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file]);
        let out = '';
        child.stdout.on('data', (chunk) => { out += chunk; });
        child.on('error', reject);
        child.on('close', (code) => {
            if (code) return reject(new Error(`ffprobe 실패(${code})`));
            const json = JSON.parse(out);
            resolve({ duration: Number(json.format?.duration), width: json.streams?.[0]?.width, height: json.streams?.[0]?.height });
        });
    });
}

// 글 하나의 사진·움짤을 글 폴더(folder, data 아래 'feed/<호스트>/<글>')에 1, 2, 3… 순으로 저장한다.
// store(src, base, accept): 사진을 받아 base(확장자 없는 경로)에 저장하고 { path } 또는 null을 준다. accept(bytes)가 false면 저장하지 않는다
//   (web/feed.js의 storeImage. 같은 원본·같은 내용이면 이미 있는 파일을 준다).
// clips: 움짤을 만들지(수집용 맥만 true). 이미 만든 움짤 파일이 있으면 다시 만들지 않는다.
// 반환: { paths(저장한 순서, 사진 뒤에 움짤), small(작아서 뺀 수), failed, clips(만든 움짤 수), clipErrors }
export async function savePostMedia({ images = [], videos = [], folder, dataDir, store, referer = '', clips = true, make = makeClip, log = () => {} }) {
    const result = { paths: [], small: 0, failed: 0, clips: 0, clipErrors: [] };
    let n = 0;
    for (const src of images) {
        let small = false;
        const stored = await store(src, `${folder}/${n + 1}`, (bytes) => { small = isSmall(bytes); return !small; }).catch(() => null);
        // 내용이 같은 사진은 처음 저장한 파일을 가리킨다(한 번만 넣는다).
        if (stored && result.paths.includes(stored.path)) result.same = (result.same ?? 0) + 1;
        else if (stored) {
            n++;
            result.paths.push(stored.path);
        } else if (small) result.small++;
        else result.failed++;
    }
    if (!clips) return result;
    for (const src of videos) {
        const path = `${folder}/${n + 1}.mp4`;
        const file = `${dataDir}/${path}`;
        try {
            if (!existsSync(file)) {
                await make(src, file, { referer });
                result.clips++;
            }
            n++;
            result.paths.push(path);
        } catch (error) {
            result.clipErrors.push(error.message);
            log(`움짤을 만들지 못했습니다 ${src}: ${error.message}`);
        }
    }
    return result;
}
