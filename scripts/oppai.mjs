// oppaimeikan.com(おっぱい名鑑)에서 배우의 가슴 정보·사진·평가를 읽어 가슴 표들에 넣는다.
// 사용: node scripts/oppai.mjs <일본어명> [<일본어명> ...] [--dry]
// 배우는 사이트 API(/wp-json/wp/v2/oppai?search=)로 찾고, 배우 페이지 HTML을 web/oppai.js로 해석한다.
// 사진(가슴·얼굴·플레이별 갤러리)은 data/feed/oppai/<사이트 slug>/에 받는다. 요청 사이는 3초(분당 20개 이하).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseEnv } from 'node:util';
import { feedSchema } from '../web/feed-schema.js';
import { koreaToday } from '../web/kone.js';
import { codeOfCid, parseOppai } from '../web/oppai.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const SITE = 'https://oppaimeikan.com';
const dry = process.argv.includes('--dry');
const names = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (!names.length) {
    console.error('사용: node scripts/oppai.mjs <일본어명> [<일본어명> ...] [--dry]');
    process.exit(1);
}

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

let last = 0;
async function get(url) {
    const wait = last + 3000 - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    last = Date.now();
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response;
}
// 이미지를 받아 data 아래 경로('/' 구분)를 돌려준다. 이미 받은 파일은 다시 받지 않는다.
async function save(url, folder, name) {
    const file = `${name}${extname(new URL(url).pathname) || '.jpg'}`;
    const path = join(ROOT, 'data', 'feed', 'oppai', folder, file);
    if (!existsSync(path)) {
        mkdirSync(join(path, '..'), { recursive: true });
        writeFileSync(path, Buffer.from(await (await get(url)).arrayBuffer()));
    }
    return `feed/oppai/${folder}/${file}`;
}

if (!dry) await run(feedSchema);
const [mains] = await run([['SELECT ja, main FROM 배우정보 WHERE ja IN (' + names.map(() => '?').join(',') + ')', names]]);
const mainOf = new Map(values(mains).map(([ja, main]) => [ja, main || ja]));

for (const name of names) {
    const found = await (await get(`${SITE}/wp-json/wp/v2/oppai?search=${encodeURIComponent(name)}&_fields=link,title`)).json();
    const hit = found.find(item => item.title.rendered.replace(/のおっぱい名鑑$/, '') === name) ?? (found.length === 1 ? found[0] : null);
    if (!hit) {
        console.log(`■ ${name}: 사이트에 없음${found.length ? `(비슷한 이름 ${found.length}명)` : ''}`);
        continue;
    }
    const o = parseOppai(await (await get(hit.link)).text(), hit.link);
    const ja = mainOf.get(name) ?? name;
    const s = o.spec;
    const total = o.natural.yes + o.natural.no;
    console.log(`■ ${ja} (${o.kana}, 데뷔 ${o.debut}, 즐겨찾기 ${o.favorites}) ${o.url}`);
    console.log(`  크기 ${s.bust_size?.ko} ${s.bust_size?.rating}/5 · 모양 ${s.bust_type?.ko} · 유륜 ${s.areola_size?.ko} ${s.areola_size?.rating}/5 ${s.areola_color?.ko}`
        + ` · 유두 ${s.nipple_size?.ko} ${s.nipple_size?.rating}/5 ${s.nipple_type?.ko} · 천연 ${o.natural.yes}표 / 인공 ${o.natural.no}표`);
    console.log(`  갤러리 ${o.gallery.length}장, 자주 보는 플레이 ${o.plays.length}개, 댓글 ${o.comments.length}개, 출연작 ${o.works.length}개(평점 ${o.works.filter(w => w.rating).length}개), 닮은 배우 ${o.similar.length}명`);
    if (dry) continue;

    const folder = o.slug || createHash('sha1').update(name).digest('hex').slice(0, 10);
    const images = [];
    if (o.chest) images.push({ kind: '가슴', group: '', order: 1, url: o.chest, path: await save(o.chest, folder, 'chest') });
    if (o.face) images.push({ kind: '얼굴', group: '', order: 1, url: o.face, path: await save(o.face, folder, 'face') });
    for (const [i, g] of o.gallery.entries()) {
        images.push({ kind: '갤러리', group: g.play, order: g.order, url: g.url, code: g.code, path: await save(g.url, folder, `gallery-${String(i + 1).padStart(2, '0')}`) });
    }
    for (const p of o.plays) p.images.forEach((url, i) => images.push({ kind: '자주 보는 플레이', group: p.name, order: i + 1, url, path: '' }));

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
            images.find(x => x.kind === '가슴')?.path ?? '', images.find(x => x.kind === '얼굴')?.path ?? '', koreaToday(),
        ]],
        ...images.map(x => ['INSERT OR REPLACE INTO 가슴_이미지 VALUES (?, ?, ?, ?, ?, ?, ?)',
            [ja, x.kind, x.group, x.order, x.url, x.code ?? codeOfCid(x.url.match(/\/video\/([^/]+)\//)?.[1]), x.path]]),
        ...o.plays.map(p => ['INSERT OR REPLACE INTO 가슴_플레이 VALUES (?, ?, ?, ?)', [ja, p.slug, p.name, p.works]]),
        ...o.comments.map(c => ['INSERT OR REPLACE INTO 가슴_댓글 VALUES (?, ?, ?, ?, ?)', [ja, c.id, c.who, c.date, c.text]]),
        ...o.works.map(w => ['INSERT OR REPLACE INTO 가슴_작품 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [ja, w.code, w.title, w.release, w.plays.join(', '), w.rating, w.reviews, w.article, w.image]]),
    ]);
    console.log(`  저장: 사진 ${images.filter(x => x.path).length}장 받음, 이미지 ${images.length}줄`);
}
