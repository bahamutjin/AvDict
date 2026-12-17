// fill-profile-photos.mjs로 못 채운 배우의 프로필 사진을 한 번 더 찾는다.
// 사용: node scripts/fill-profile-photos-2.mjs [--dry] [--limit N] [--ja 일본어명] [--no-minnano]
//   --dry: 받지 않고 대상과 시도할 FANZA 이름만 보인다(사이트에 묻지 않음).
// 1순위 FANZA(pics.dmm.co.jp/mono/actjpgs/<성_이름>.jpg). FANZA는 가나를 훈령식으로 적으므로(web/dmm-romaji.js)
//   가나 읽기(가슴.읽기) → 한국어명(배우정보.ko) → 헵번식 로마자 순으로 이름 후보를 만든다. 배우당 FANZA 요청 최대 4번.
//   첫 스크립트가 이미 시도한 이름(헵번식 그대로)은 다시 묻지 않는다.
// 2순위 minnano-av(みんなのAV): 배우 이름 검색이 배우 페이지 하나로 바로 가면, 제목의 일본어명이 같을 때만 쓴다.
//   페이지 제목의 가나 읽기로 FANZA 이름이 새로 나오고 요청이 남았으면 FANZA를 먼저 묻고, 없으면 그 페이지 사진(125px)을 쓴다.
//   (JAVDB는 한국에서 451로 막혀 쓰지 않는다.)
// 엉뚱한 사진 막기: 같은 FANZA 이름 후보가 여러 배우에 걸리면 그 이름은 묻지 않고, 받은 사진의 해시가 이미 이미지 표에 있으면
//   넣지 않는다. 둘 다 .feed-samples/profile-photos-check.txt에 적는다. now_printing(302)과 2KB 미만은 버린다.
// 저장은 scripts/fill-profile-photos.mjs와 같다(web/feed.js actorImage·keepImage 규칙). 요청은 호스트마다 3초 간격.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { dmmCandidates } from '../web/dmm-romaji.js';
import { koreaToday } from '../web/kone.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const DATA = process.env.AVDICT_DATA || join(ROOT, 'data');
const CHECK = join(ROOT, '.feed-samples', 'profile-photos-check.txt');
const AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const MAX_DMM = 4;
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const useMinnano = !args.includes('--no-minnano');
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] ?? '' : '');
const limit = Number(option('--limit')) || 0;
const only = option('--ja');

// 첫 스크립트(fill-profile-photos.mjs dmmNames)가 시도한 이름
function triedBefore(roman = '') {
    const words = String(roman).trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length || words.length > 2) return [];
    const ordered = (words.length === 2 ? [words[1], words[0]] : words).join('_');
    const plain = ordered.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const long = ordered.replace(/[ōô]/g, 'ou').replace(/[ūû]/g, 'uu').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return [long, plain];
}

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

const last = new Map();   // 호스트 → 마지막 요청 시각
async function request(url, headers = {}, redirect = 'manual') {
    const host = new URL(url).host;
    const wait = (last.get(host) ?? 0) + 3000 - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    last.set(host, Date.now());
    return fetch(url, { headers: { 'User-Agent': AGENT, ...headers }, redirect, signal: AbortSignal.timeout(20000) });
}

// 사진을 받는다. 옮겨 보내면(없는 배우의 now_printing) null. 작은 파일(기본 이미지)도 null
async function download(url, referer) {
    const response = await request(url, { Referer: referer });
    if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        return null;
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const ext = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type];
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!ext || bytes.length < 2000) return null;
    return { ext, bytes, hash: createHash('sha256').update(bytes).digest('hex') };
}

// minnano-av 검색. 배우 페이지 하나로 바로 가고 제목이 「일본어명（읽기）」이면 { reading, photo }
const MINNANO = 'https://www.minnano-av.com';
async function minnano(ja) {
    const response = await request(`${MINNANO}/search_result.php?search_scope=actress&search_word=${encodeURIComponent(ja)}`, {}, 'follow');
    if (!response.ok) throw new Error(`minnano HTTP ${response.status}`);
    const html = await response.text();
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
    const found = title.match(/^(.+?)（([^）]*)）AV女優プロフィール/);
    if (!found || found[1].trim() !== ja) return { page: response.url, many: /search_result/.test(response.url) && html.includes(`>${ja}<`) };
    const photo = html.match(/src="(\/p_actress_125_125\/\d+\/\d+\.jpg)[^"]*"[^>]*title="([^"]*)"/);
    return {
        page: response.url,
        reading: /^[\u3041-\u309fー]+$/.test(found[2]) ? found[2] : '',
        photo: photo && photo[2] === ja ? MINNANO + photo[1] : '',
    };
}

const folder = ja => `feed/actors/${ja.replace(/[\\/:*?"<>|]/g, '_')}`;   // web/feed.js actorFolder와 같은 규칙

// 이미지 표와 파일. 같은 해시가 이미 있으면(다른 배우 사진일 수 있음) 넣지 않고 그 경로를 돌려준다.
async function keep(ja, url, image) {
    const [same] = await run([['SELECT 경로 FROM 이미지 WHERE 해시 = ? LIMIT 1', [image.hash]]]);
    if (values(same).length) return { duplicate: values(same)[0][0] };
    let path = `${folder(ja)}/profile.${image.ext}`;
    if (existsSync(join(DATA, path))) path = `${folder(ja)}/profile_${image.hash.slice(0, 8)}.${image.ext}`;
    const file = join(DATA, ...path.split('/'));
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, image.bytes);
    const today = koreaToday();
    await run([
        ['INSERT OR REPLACE INTO 이미지 ("원본 주소", "원본 파일명", 해시, 크기, 형식, 경로, "받은 날") VALUES (?, ?, ?, ?, ?, ?, ?)',
            [url, url.split('/').pop(), image.hash, image.bytes.length, image.ext, path, today]],
        ['INSERT OR IGNORE INTO 배우_이미지 (ja, 종류, "출처 주소", 순서, 경로, 날짜) VALUES (?, \'프로필\', \'\', 0, ?, ?)', [ja, path, today]],
    ]);
    return { path };
}

// 모든 대표 배우(사진 있는 배우 포함)의 이름 후보로 "이름 → 배우들"을 만든다.
const [all] = await run([[`SELECT m.ja, COALESCE(m.ko, ''), COALESCE(p.로마자, ''), COALESCE(g.읽기, ''),
    EXISTS (SELECT 1 FROM 배우_이미지 i WHERE i.ja = m.ja AND i.종류 IN ('프로필', '갤러리', '순위'))
    FROM 배우정보 m LEFT JOIN 배우정보_프로필 p ON p.ja = m.ja LEFT JOIN 가슴 g ON g.ja = m.ja
    WHERE COALESCE(m.main, '') = '' ORDER BY m.ja`, []]]);
const actors = values(all).map(([ja, ko, roman, reading, has]) => ({ ja, ko, roman, reading, has: Number(has) === 1 }));
const owners = new Map();
for (const actor of actors) {
    for (const { name } of dmmCandidates(actor, MAX_DMM)) {
        if (!owners.has(name)) owners.set(name, new Set());
        owners.get(name).add(actor.ja);
    }
}
let targets = actors.filter(a => !a.has && (!only || a.ja === only));
if (limit) targets = targets.slice(0, limit);
console.log(`대표 사진이 없는 배우 ${targets.length}명(가나 읽기 있음 ${targets.filter(a => a.reading).length}, 한국어명 있음 ${targets.filter(a => a.ko).length}, 로마자 있음 ${targets.filter(a => a.roman).length})`);
if (only && !targets.length) console.log(`${only}: 대표 줄이 아니거나 이미 대표 사진이 있습니다.`);

const plan = (actor) => {
    const before = new Set(triedBefore(actor.roman));
    return dmmCandidates(actor, MAX_DMM + before.size).filter(c => !before.has(c.name)).slice(0, MAX_DMM);
};
if (dry) {
    for (const actor of targets.slice(0, 30)) console.log(`  ${actor.ja} (${actor.ko || '-'} / ${actor.reading || '-'} / ${actor.roman || '-'}) → ${plan(actor).map(c => c.name).join(', ') || '(후보 없음)'}`);
    const tries = targets.reduce((sum, a) => sum + plan(a).length, 0);
    console.log(`FANZA 요청 최대 ${tries}개, 후보 없음 ${targets.filter(a => !plan(a).length).length}명`);
    process.exit(0);
}

mkdirSync(join(ROOT, '.feed-samples'), { recursive: true });
writeFileSync(CHECK, `# 프로필 사진 확인 목록(scripts/fill-profile-photos-2.mjs, ${new Date().toISOString()})\n`);
const check = (line) => { appendFileSync(CHECK, line + '\n'); console.log(`  확인: ${line}`); };

const tally = { dmm: 0, dmmMinnanoReading: 0, minnano: 0, none: 0, check: 0, failed: 0 };
for (const [i, actor] of targets.entries()) {
    const { ja } = actor;
    try {
        let done = '', tries = 0, blocked = false, flagged = false;
        const tried = new Set(triedBefore(actor.roman));
        // FANZA 이름 하나를 묻는다. 받았으면 저장, 같은 사진이 이미 있으면 확인 목록
        const tryDmm = async (name, how) => {
            if (tried.has(name) || tries >= MAX_DMM) return false;
            tried.add(name);
            const others = [...(owners.get(name) ?? [])].filter(x => x !== ja);
            if (others.length) {
                check(`${ja}\t이름 겹침(묻지 않음)\t${name}\t${others.join(', ')}`);
                flagged = true;
                return false;
            }
            tries++;
            const url = `https://pics.dmm.co.jp/mono/actjpgs/${name}.jpg`;
            const image = await download(url, 'https://www.dmm.co.jp/');
            if (!image) return false;
            const saved = await keep(ja, url, image);
            if (saved.duplicate) {
                check(`${ja}\t같은 사진\t${url}\t${saved.duplicate}`);
                blocked = true;
                return true;   // 같은 이름의 다른 변형은 더 묻지 않는다
            }
            done = `FANZA ${name} (${how}) → ${saved.path}`;
            return true;
        };
        for (const { name, how } of plan(actor)) if (await tryDmm(name, how)) break;

        if (!done && !blocked && useMinnano) {
            const found = await minnano(ja);
            if (found.many) check(`${ja}\tminnano 여러 명\t${found.page}`);
            if (found.reading) {
                for (const { name, how } of dmmCandidates({ ...actor, reading: found.reading }, MAX_DMM)) {
                    if (how.startsWith('가나') && await tryDmm(name, `minnano 읽기 ${found.reading}`)) {
                        if (done) tally.dmmMinnanoReading++;
                        break;
                    }
                }
            }
            if (!done && !blocked && found.photo) {
                const image = await download(found.photo, found.page);
                if (image) {
                    const saved = await keep(ja, found.photo, image);
                    if (saved.duplicate) { check(`${ja}\t같은 사진\t${found.photo}\t${saved.duplicate}`); blocked = true; }
                    else { done = `minnano → ${saved.path}`; tally.minnano++; }
                }
            }
        }
        if (done) {
            if (done.startsWith('FANZA')) tally.dmm++;
            console.log(`  채움: ${ja} ${done}`);
        } else if (blocked || flagged) {
            tally.check++;
            console.log(`  없음(확인 목록): ${ja}`);
        } else {
            tally.none++;
            console.log(`  없음: ${ja} (FANZA ${tries}번)`);
        }
    } catch (err) {
        tally.failed++;
        console.log(`  실패: ${ja} ${err.message}`);
    }
    if ((i + 1) % 20 === 0) console.log(`진행 ${i + 1}/${targets.length} · FANZA ${tally.dmm}(minnano 읽기로 ${tally.dmmMinnanoReading}) · minnano ${tally.minnano} · 확인 ${tally.check} · 없음 ${tally.none} · 실패 ${tally.failed}`);
}
console.log(`끝: FANZA ${tally.dmm}명(그중 minnano 읽기로 ${tally.dmmMinnanoReading}), minnano 사진 ${tally.minnano}명, 확인 목록 ${tally.check}명, 사진 없음 ${tally.none}명, 실패 ${tally.failed}명`);
