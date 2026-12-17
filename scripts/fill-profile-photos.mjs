// 대표 사진이 없는 배우에게 FANZA 배우 사진을 프로필로 넣는다.
// 사용: node scripts/fill-profile-photos.mjs [--dry] [--limit N] [--ja 일본어명]
//   --dry: 받지 않고 대상 수와 시도할 주소만 보인다(사이트에 묻지 않음).
//   --limit N: 앞에서 N명만. --ja: 그 배우만(대표 사진이 이미 있으면 건너뜀).
// 대상: 마스터 배우정보의 대표 줄(main 빈 칸) 중 배우_이미지에 프로필·갤러리·순위 사진이 없는 배우.
//   ('글' 사진만 있는 배우도 화면(web/feed-tab.js mainPhoto)에는 ?로 보이므로 대상이다.)
// 출처: pics.dmm.co.jp/mono/actjpgs/<성_이름>.jpg. 로마자는 배우정보_프로필.로마자('Minami Aizawa' → aizawa_minami).
//   없는 배우는 FANZA가 now_printing 이미지로 돌려보내므로(302) 받지 않는다. 로마자가 없으면 건너뛴다.
// 저장은 web/feed.js actorImage와 같다: data/feed/actors/<배우>/profile.<확장자>, 이미지 표(원본 주소·해시)와
//   배우_이미지(ja, '프로필', 출처 주소 '', 순서 0, 경로, 날짜). 이미 프로필이 있으면 덮어쓰지 않는다.
// 요청은 호스트마다 3초 간격(분당 20개 이하).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { koreaToday } from '../web/kone.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const DATA = process.env.AVDICT_DATA || join(ROOT, 'data');
const AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] ?? '' : '');
const limit = Number(option('--limit')) || 0;
const only = option('--ja');

// 'Minami Aizawa' → ['aizawa_minami']. 장음 기호(ō 등)는 'ou'/'o' 두 가지로. 영문자가 아닌 것이 섞이면 빈 목록
function dmmNames(roman = '') {
    const words = String(roman).trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length || words.length > 2) return [];
    const ordered = (words.length === 2 ? [words[1], words[0]] : words).join('_');
    const plain = ordered.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const long = ordered.replace(/[ōô]/g, 'ou').replace(/[ūû]/g, 'uu').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return [...new Set([long, plain])].filter(name => /^[a-z]+(_[a-z]+)?$/.test(name));
}

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

const last = new Map();   // 호스트 → 마지막 요청 시각
// 사진을 받는다. 옮겨 보내면(없는 배우의 now_printing) null. 작은 파일(기본 이미지)도 null
async function download(url) {
    const host = new URL(url).host;
    const wait = (last.get(host) ?? 0) + 3000 - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    last.set(host, Date.now());
    const response = await fetch(url, { headers: { 'User-Agent': AGENT, Referer: 'https://www.dmm.co.jp/' }, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        return null;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const ext = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type];
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!ext || bytes.length < 2000) return null;
    return { ext, bytes };
}

const folder = ja => `feed/actors/${ja.replace(/[\\/:*?"<>|]/g, '_')}`;   // web/feed.js actorFolder와 같은 규칙

// 이미지 표와 파일: 같은 내용(해시)이 이미 있으면 그 경로를 쓴다(web/feed.js keepImage와 같음).
async function keep(ja, url, image) {
    const hash = createHash('sha256').update(image.bytes).digest('hex');
    const [same] = await run([['SELECT 경로 FROM 이미지 WHERE 해시 = ? LIMIT 1', [hash]]]);
    let path = values(same)[0]?.[0] ?? `${folder(ja)}/profile.${image.ext}`;
    if (!values(same).length) {
        if (existsSync(join(DATA, path))) path = `${folder(ja)}/profile_${hash.slice(0, 8)}.${image.ext}`;
        const file = join(DATA, ...path.split('/'));
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, image.bytes);
    }
    const today = koreaToday();
    await run([
        ['INSERT OR REPLACE INTO 이미지 ("원본 주소", "원본 파일명", 해시, 크기, 형식, 경로, "받은 날") VALUES (?, ?, ?, ?, ?, ?, ?)',
            [url, url.split('/').pop(), hash, image.bytes.length, image.ext, path, today]],
        // 그 사이 다른 곳에서 프로필을 넣었으면 덮어쓰지 않는다.
        ['INSERT OR IGNORE INTO 배우_이미지 (ja, 종류, "출처 주소", 순서, 경로, 날짜) VALUES (?, \'프로필\', \'\', 0, ?, ?)', [ja, path, today]],
    ]);
    return path;
}

const [rows] = await run([[`SELECT m.ja, COALESCE(p.로마자, '') FROM 배우정보 m LEFT JOIN 배우정보_프로필 p ON p.ja = m.ja
    WHERE COALESCE(m.main, '') = '' ${only ? 'AND m.ja = ?' : ''}
    AND NOT EXISTS (SELECT 1 FROM 배우_이미지 i WHERE i.ja = m.ja AND i.종류 IN ('프로필', '갤러리', '순위'))
    ORDER BY m.ja`, only ? [only] : []]]);
let targets = values(rows);
if (limit) targets = targets.slice(0, limit);
const named = targets.filter(([, roman]) => dmmNames(roman).length);
console.log(`대표 사진이 없는 배우 ${targets.length}명, 그중 로마자가 있어 FANZA에서 찾을 배우 ${named.length}명(로마자 없음 ${targets.length - named.length}명)`);
if (only && !targets.length) console.log(`${only}: 대표 줄이 아니거나 이미 대표 사진이 있습니다.`);
if (dry) {
    for (const [ja, roman] of named.slice(0, 20)) console.log(`  ${ja} ${roman} → ${dmmNames(roman).join(', ')}`);
    const tries = named.reduce((sum, [, roman]) => sum + dmmNames(roman).length, 0);
    console.log(`시도할 주소 최대 ${tries}개(약 ${Math.ceil(tries * 3 / 60)}분)`);
    process.exit(0);
}

const tally = { done: 0, none: 0, failed: 0 };
for (const [i, [ja, roman]] of named.entries()) {
    try {
        let path = '';
        for (const name of dmmNames(roman)) {
            const url = `https://pics.dmm.co.jp/mono/actjpgs/${name}.jpg`;
            const image = await download(url);
            if (image) {
                path = await keep(ja, url, image);
                break;
            }
        }
        if (path) {
            tally.done++;
            console.log(`  채움: ${ja} (${roman}) → ${path}`);
        } else {
            tally.none++;
            console.log(`  없음: ${ja} (${roman}) FANZA에 사진이 없습니다.`);
        }
    } catch (err) {
        tally.failed++;
        console.log(`  실패: ${ja} (${roman}) ${err.message}`);
    }
    if ((i + 1) % 20 === 0) console.log(`진행 ${i + 1}/${named.length} · 채움 ${tally.done} · 없음 ${tally.none} · 실패 ${tally.failed}`);
}
console.log(`끝: 채움 ${tally.done}명, FANZA에 없음 ${tally.none}명, 실패 ${tally.failed}명, 로마자 없어 건너뜀 ${targets.length - named.length}명`);
