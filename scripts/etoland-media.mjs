// 이토랜드 글의 사진·움짤·본문을 새 규칙(web/etoland.js, web/media.js)으로 다시 처리한다. 맥(수집용)에서만 쓴다.
//
// 1) 다시 수집: node scripts/etoland-media.mjs [글 주소...] [--all]
//    AvDict 서버(4310)가 켜져 있고 Chrome 확장이 로그인된 상태여야 한다. 글마다 /api/feed-collect(again)로 다시 읽어
//    사진 전체(작은 사진·배너 제외)와 움짤(mp4)을 data/feed/etoland.co.kr/<글>/에 저장하고, 정보 줄만 요약한다.
//    --all: 피드에 있는 이토랜드 글 전체. '/b/r_board/article/<번호>' 주소는 피드의 같은 번호 글로 바꾼다.
//    한 글씩 읽고 글 사이에 3초 쉰다(서버도 쪽마다 3초 쉬므로 분당 20개를 넘지 않는다).
// 2) 시험: node scripts/etoland-media.mjs --html <저장한 글.html> <글 주소> --out <폴더>
//    DB를 쓰지 않는다. 저장한 HTML을 읽어 거른 사진·움짤을 <폴더>에 받고, 살린 본문과 출시일·제작사를 보인다.
import { request } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEtolandPost } from '../web/etoland.js';
import { probeClip, savePostMedia } from '../web/media.js';

const PORT = Number(process.env.AVDICT_PORT) || 4310;
const args = process.argv.slice(2);
const option = name => (args.includes(name) ? args[args.indexOf(name) + 1] : '');
const urls = args.filter((arg, i) => !arg.startsWith('--') && !['--html', '--out'].includes(args[i - 1]));
const log = line => console.log(new Date().toTimeString().slice(0, 8), line);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const api = (path, body) => new Promise((resolve, reject) => {
    request(`http://localhost:${PORT}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' } }, async (response) => {
        try { resolve(JSON.parse((await response.setEncoding('utf8').toArray()).join(''))); } catch (err) { reject(err); }
    }).on('error', reject).end(JSON.stringify(body));
});

const AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const TYPES = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' };

// 시험: 저장한 HTML 하나를 처리해 out 폴더에 받는다.
async function tryHtml(file, url, out) {
    const post = parseEtolandPost(await readFile(file, 'utf8'), url);
    log(`제목: ${post.title}`);
    log(`사진 ${post.images.length}장(꾸밈 이미지 ${post.dropped.images}장 뺌), 동영상 ${post.videos.length}개, 버린 본문 줄 ${post.dropped.lines}`);
    const referer = 'https://etoland.co.kr/';
    const store = async (src, base, accept) => {
        const response = await fetch(src, { headers: { 'User-Agent': AGENT, Referer: referer }, signal: AbortSignal.timeout(15000) });
        const ext = TYPES[response.headers.get('content-type')?.split(';')[0]];
        if (!response.ok || !ext) return null;
        const bytes = Buffer.from(await response.arrayBuffer());
        if (!accept(bytes)) return null;
        await mkdir(join(out, base, '..'), { recursive: true });
        await writeFile(join(out, `${base}.${ext}`), bytes);
        await sleep(500);
        return { path: `${base}.${ext}` };
    };
    const media = await savePostMedia({ images: post.images, videos: post.videos, folder: 'clip', dataDir: out, store, referer, log });
    log(`저장 ${media.paths.length}개(움짤 ${media.clips}), 작아서 뺀 사진 ${media.small}, 받지 못함 ${media.failed}${media.clipErrors.length ? `, 움짤 오류 ${media.clipErrors.join(' / ')}` : ''}`);
    for (const path of media.paths.filter(p => p.endsWith('.mp4'))) {
        const info = await probeClip(join(out, path));
        log(`움짤 ${path}: ${info.width}x${info.height}, ${info.duration.toFixed(1)}초`);
    }
    console.log('--- 살린 본문 ---');
    console.log(post.text || '(없음)');
    if (post.works.length) console.log('--- 작품_글정보 ---\n' + post.works.map(w => `${w.code} 출시일 ${w.date || '-'} 제작사 ${w.maker || '-'}`).join('\n'));
}

async function recollect() {
    const listed = (await api('feed-posts', { limit: 500, filter: { site: 'etoland.co.kr' } })).posts?.filter(p => /etoland\.co\.kr/.test(p.url)) ?? [];
    const number = url => url.match(/(?:-|\/article\/)(\d+)(?:[/?#]|$)/)?.[1];
    const wanted = args.includes('--all') ? listed.map(p => p.url) : urls.map((url) => {
        const found = listed.find(p => number(p.url) === number(url));
        return /\/article\//.test(url) ? found?.url ?? '' : url;
    });
    if (!wanted.length || wanted.some(url => !url)) {
        console.error('사용: node scripts/etoland-media.mjs [글 주소...] [--all]  (피드에 없는 /article/ 주소는 /view/ 주소로 주세요)');
        process.exit(1);
    }
    let done = 0;
    for (const url of wanted) {
        const result = await api('feed-collect', { url, again: true });
        done++;
        const media = result.media?.[0];
        const errors = [result.error, ...(result.failed ?? []).map(item => item.error)].filter(Boolean);
        log(`[${done}/${wanted.length}] ${url}`);
        if (media) log(`  저장 ${media.saved}개(움짤 ${media.clips}), 작아서 뺀 사진 ${media.small}, 받지 못함 ${media.failed}${media.clipErrors.length ? `, 움짤 오류 ${media.clipErrors.join(' / ')}` : ''}`);
        else if (!errors.length) log('  사진·움짤 결과가 없습니다. 서버가 새 web/feed.js(savePostMedia)로 켜졌는지 확인하세요.');
        if (errors.length) {
            log(`  오류: ${errors.join(' / ')}`);
            if (errors.some(error => /로그인/.test(error))) { log('Chrome에서 이토랜드에 로그인한 뒤 다시 실행하세요.'); process.exit(2); }
        }
        await sleep(3000);
    }
}

if (args.includes('--html')) {
    const out = option('--out');
    if (!option('--html') || !urls[0] || !out) {
        console.error('사용: node scripts/etoland-media.mjs --html <저장한 글.html> <글 주소> --out <폴더>');
        process.exit(1);
    }
    await tryHtml(option('--html'), urls[0], out);
} else await recollect();

