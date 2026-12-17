// oppaimeikan.com(おっぱい名鑑)에서 배우의 가슴 정보·사진·평가를 읽어 가슴 표들에 넣는다.
// 사용: node scripts/oppai.mjs <일본어명> [<일본어명> ...] [--dry]   이름으로 찾아 읽기
//       node scripts/oppai.mjs --sample <수> [--dry]                크기 분류(폭유·거유·보통·미유·빈유)마다 <수>명씩
//       node scripts/oppai.mjs --images                             아직 안 받은 갤러리 사진 받기(오래 걸려 따로 돌린다)
// 배우는 사이트 API(/wp-json/wp/v2/oppai)로 찾고, 배우 페이지 HTML을 web/oppai.js로 해석한다.
// 가슴·얼굴 사진은 바로, 플레이별 갤러리(DMM)는 --images로 data/feed/oppai/<사이트 slug>/에 받는다.
// 요청 사이는 사이트(호스트)마다 3초(분당 20개 이하).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseEnv } from 'node:util';
import { feedSchema } from '../web/feed-schema.js';
import { koreaToday } from '../web/kone.js';
import { codeOfCid, parseOppai } from '../web/oppai.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const SITE = 'https://oppaimeikan.com';
const API = `${SITE}/wp-json/wp/v2`;
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const sample = args.includes('--sample') ? Number(args[args.indexOf('--sample') + 1]) : 0;
const images = args.includes('--images');
const names = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--sample');
if (!names.length && !sample && !images) {
    console.error('사용: node scripts/oppai.mjs <일본어명...> [--dry] | --sample <수> [--dry] | --images');
    process.exit(1);
}

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

const last = new Map();   // 호스트 → 마지막 요청 시각
async function get(url) {
    const host = new URL(url).host;
    const wait = (last.get(host) ?? 0) + 3000 - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    last.set(host, Date.now());
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response;
}
const fileOf = (url, folder, name) => `feed/oppai/${folder}/${name}${extname(new URL(url).pathname) || '.jpg'}`;
// 이미지를 받아 data 아래 경로('/' 구분)를 돌려준다. 이미 받은 파일은 다시 받지 않는다.
async function save(url, path) {
    const file = join(ROOT, 'data', ...path.split('/'));
    if (!existsSync(file)) {
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, Buffer.from(await (await get(url)).arrayBuffer()));
    }
    return path;
}
const galleryPath = (url, folder, i) => fileOf(url, folder, `gallery-${String(i + 1).padStart(2, '0')}`);
const title = item => item.title.rendered.replace(/のおっぱい名鑑$/, '');

if (images) {
    // 파일 이름 번호는 배우의 갤러리 전체 순서(rowid)로 매긴다(받다가 멈춰도 같은 이름).
    const [rows] = await run([[`SELECT i.ja, i.분류, i.순서, i."원본 주소", g.주소, i.경로 FROM 가슴_이미지 i JOIN 가슴 g ON g.ja = i.ja
        WHERE i.종류 = '갤러리' ORDER BY i.ja, i.rowid`]]);
    const all = values(rows);
    const list = all.filter(row => !row[5]);
    console.log(`받을 갤러리 사진 ${list.length}장(약 ${Math.ceil(list.length * 3 / 60)}분)`);
    const index = new Map();   // ja → 그 배우의 몇 번째 사진인지
    let done = 0;
    for (const [ja, group, order, url, page, saved] of all) {
        const i = index.get(ja) ?? 0;
        index.set(ja, i + 1);
        if (saved) continue;
        try {
            const path = await save(url, galleryPath(url, page.match(/\/oppai\/([^/]+)/)[1], i));
            await run([['UPDATE 가슴_이미지 SET 경로 = ? WHERE ja = ? AND 종류 = \'갤러리\' AND 분류 = ? AND 순서 = ?', [path, ja, group, Number(order)]]]);
            if (++done % 50 === 0) console.log(`  ${done}/${list.length}`);
        } catch (err) { console.log(`  실패: ${ja} ${url} (${err.message})`); }
    }
    console.log(`갤러리 사진 ${done}장을 받았습니다.`);
    process.exit(0);
}

// 읽을 배우: [이름, 배우 페이지 주소]
const targets = [];
if (sample) {
    const sizes = await (await get(`${API}/bust-size?_fields=id,slug,name`)).json();
    for (const size of sizes) {
        const list = await (await get(`${API}/oppai?bust-size=${size.id}&per_page=${sample}&_fields=title,link`)).json();
        console.log(`${size.name}(${size.slug}): ${list.map(title).join(', ')}`);
        targets.push(...list.map(item => [title(item), item.link]));
    }
}
for (const name of names) {
    const found = await (await get(`${API}/oppai?search=${encodeURIComponent(name)}&_fields=link,title`)).json();
    const hit = found.find(item => title(item) === name) ?? (found.length === 1 ? found[0] : null);
    if (hit) targets.push([name, hit.link]);
    else console.log(`■ ${name}: 사이트에 없음${found.length ? `(비슷한 이름 ${found.length}명)` : ''}`);
}

if (!dry) await run(feedSchema);
const [mains] = targets.length ? await run([[`SELECT ja, main FROM 배우정보 WHERE ja IN (${targets.map(() => '?').join(',')})`, targets.map(([name]) => name)]]) : [{ rows: [] }];
const mainOf = new Map(values(mains).map(([ja, main]) => [ja, main || ja]));

for (const [name, link] of targets) {
    let o;
    try { o = parseOppai(await (await get(link)).text(), link); } catch (err) { console.log(`■ ${name}: 읽기 실패(${err.message})`); continue; }
    const ja = mainOf.get(name) ?? name;
    const s = o.spec;
    const total = o.natural.yes + o.natural.no;
    console.log(`■ ${ja} 크기 ${s.bust_size?.ko} · 모양 ${s.bust_type?.ko} · 유륜 ${s.areola_size?.ko} ${s.areola_color?.ko} · 유두 ${s.nipple_size?.ko} ${s.nipple_type?.ko}`
        + ` · 천연 ${o.natural.yes}/${total} · 갤러리 ${o.gallery.length} · 댓글 ${o.comments.length} · 작품 ${o.works.length}`);
    if (dry) continue;

    const folder = o.slug;
    const rows = [];
    for (const [i, url] of o.chests.entries()) rows.push({ kind: '가슴', group: '', order: i + 1, url, path: await save(url, fileOf(url, folder, i ? `chest-${i + 1}` : 'chest')) });
    if (o.face) rows.push({ kind: '얼굴', group: '', order: 1, url: o.face, path: await save(o.face, fileOf(o.face, folder, 'face')) });
    o.gallery.forEach((g, i) => {
        const path = galleryPath(g.url, folder, i);
        rows.push({ kind: '갤러리', group: g.play, order: g.order, url: g.url, code: g.code, path: existsSync(join(ROOT, 'data', ...path.split('/'))) ? path : '' });
    });
    for (const p of o.plays) p.images.forEach((url, i) => rows.push({ kind: '자주 보는 플레이', group: p.name, order: i + 1, url, path: '' }));

    const col = key => [s[key]?.ko ?? '', s[key]?.slug ?? ''];
    await run([
        ...['가슴_이미지', '가슴_플레이', '가슴_댓글', '가슴_작품'].map(table => [`DELETE FROM ${table} WHERE ja = ?`, [ja]]),
        [`INSERT OR REPLACE INTO 가슴 VALUES (${Array(31).fill('?').join(',')})`, [
            ja, o.name, o.kana, o.url, o.id || null, o.debut, o.favorites,
            ...col('bust_size'), s.bust_size?.rating ?? null, ...col('bust_type'),
            ...col('areola_size'), s.areola_size?.rating ?? null, ...col('areola_color'), s.areola_color?.color ?? '',
            ...col('nipple_size'), s.nipple_size?.rating ?? null, ...col('nipple_type'),
            o.natural.yes, o.natural.no, total ? Math.round((o.natural.yes / total) * 100) / 100 : null,
            o.similarKey, o.similar.map(x => x.name).join(', '),
            rows.find(x => x.kind === '가슴')?.path ?? '', rows.find(x => x.kind === '얼굴')?.path ?? '', koreaToday(),
        ]],
        ...rows.map(x => ['INSERT OR REPLACE INTO 가슴_이미지 VALUES (?, ?, ?, ?, ?, ?, ?)',
            [ja, x.kind, x.group, x.order, x.url, x.code ?? codeOfCid(x.url.match(/\/video\/([^/]+)\//)?.[1]), x.path]]),
        ...o.plays.map(p => ['INSERT OR REPLACE INTO 가슴_플레이 VALUES (?, ?, ?, ?)', [ja, p.slug, p.name, p.works]]),
        ...o.comments.map(c => ['INSERT OR REPLACE INTO 가슴_댓글 VALUES (?, ?, ?, ?, ?)', [ja, c.id, c.who, c.date, c.text]]),
        ...o.works.map(w => ['INSERT OR REPLACE INTO 가슴_작품 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [ja, w.code, w.title, w.release, w.plays.join(', '), w.rating, w.reviews, w.article, w.image]]),
    ]);
}
console.log(`배우 ${targets.length}명을 읽었습니다.${dry ? ' (--dry: 쓰지 않음)' : ' 갤러리 사진은 --images로 받습니다.'}`);
