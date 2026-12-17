// 포털 배우 목록에서 컵이 없는 배우(web/feed-people.js gapsOf와 같은 판정)의 쓰리사이즈를 마스터 배우정보에 채운다.
// 사용: node scripts/fill-sizes.mjs [--dry] [--stage 1|2] [--limit N] [--ja 이름]
//   1단계(자료): 이미 가진 값만 쓴다(사이트 요청 없음). 배우정보_프로필, size_lookups.json(data·folder-renamer),
//               actress_sizes.csv, "배우 정보", 게시글_정리, 작품정보·"작품 목록"의 쓰리사이즈 순서로 고른다.
//   2단계(사이트): web/sizes.js의 사이트 목록·해석(readSizes)과 고르기(agreedSize → pickSize)를 그대로 쓴다.
//               Chrome이 필요 없게 일반 요청으로 읽고, 호스트마다 3.5초 이상 쉰다. 사람 확인 화면이 나오면 멈춘다.
//               결과는 .feed-samples/fill-sizes-cache.json에 두어 다시 돌려도 같은 배우를 다시 묻지 않는다.
//   --dry: DB를 바꾸지 않는다(2단계는 사이트도 읽지 않고 대상 수만 센다). --stage: 한 단계만. 기본은 1단계 다음 2단계
//   --limit N: 2단계에서 읽을 배우 수(언급 많은 순). --ja: 그 배우만
// 채우는 규칙(덮어쓰지 않는다):
// - 마스터 sizes가 빈 칸이면 컵이 있는 값으로 채운다(2단계는 컵이 없는 값이라도 빈 칸이면 채운다).
// - 마스터 sizes에 컵만 없으면 B·W·H 숫자가 똑같은 값의 컵만 더한다(예: B85-W58-H83 → B85(C컵)-W58-H83).
//   바뀐 줄은 트리거 "배우정보_기록"이 배우정보_변경이력에 이전 값을 남긴다.
// - 마스터 source는 한국어명의 출처라서(docs/db-sharing-design.md) 쓰지 않는다. 출처는 .feed-samples/fill-sizes-filled.tsv에 남긴다.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { parseSizes } from '../web/body-tags.js';
import { parseCsv } from '../web/history.js';
import { actressCsv } from '../web/platform.js';
import { agreedSize, pickSize, readSizes, SITES } from '../web/sizes.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SAMPLES = join(ROOT, '.feed-samples');
const SIZE = /B\d+(?:\([A-Z]컵\))?-W\d+-H\d+/g;

// ---- 순수 함수 ----

const numbers = (sizes) => {
    const p = parseSizes(sizes);
    return p ? `${p.b}-${p.w}-${p.h}` : '';
};
export const hasCup = (sizes) => Boolean(parseSizes(sizes ?? '')?.cup);

// 작품의 배우 칸('고조 렌(五条恋), 新ありな')과 쓰리사이즈 칸('B105(J컵)-W59-H80' 또는 '카에데 카렌 B82(D컵)-W59-H81, 아라타 아리나 B84-W56-H83')을
// [[ja, 값]]으로 짝짓는다. 배우가 한 명이면 값도 하나일 때만, 여럿이면 값 앞의 한국어명이 배우 칸과 같을 때만 짝짓는다.
export function castSizes(cast = '', sizes = '') {
    const actors = String(cast).split(', ').map(item => item.trim()).filter(Boolean).map((item) => {
        const m = item.match(/^(.*)\(([^()]+)\)$/);
        return m ? { ko: m[1].trim(), ja: m[2].trim() } : { ko: '', ja: item };
    });
    const values = String(sizes).match(SIZE) ?? [];
    if (actors.length === 1) return values.length === 1 ? [[actors[0].ja, values[0]]] : [];
    const pairs = [];
    for (const part of String(sizes).split(', ')) {
        const m = part.trim().match(/^(.+?)\s+(B\d+(?:\([A-Z]컵\))?-W\d+-H\d+)$/);
        const actor = m && actors.find(({ ko, ja }) => (ko && ko === m[1].trim()) || ja === m[1].trim());
        if (actor) pairs.push([actor.ja, m[2]]);
    }
    return pairs;
}

// size_lookups.json의 한 배우 기록에서 값: 직접 고른 값(chosen) → 모두 같은 값 → web/sizes.js pickSize
export function lookupSize(entry) {
    if (entry?.chosen?.sizes) return entry.chosen.sizes;
    const found = Object.entries(entry?.sites ?? {}).filter(([, sizes]) => sizes);
    return (agreedSize(found) ?? pickSize(found))?.sizes ?? '';
}

// 넣을 값. current: 마스터 sizes, candidates: 우선순위 순 [[출처, 값]].
// 빈 칸이면 컵이 있는 첫 값, 컵만 없으면 숫자가 같고 컵이 있는 첫 값. 없으면 null
export function chooseFill(current, candidates) {
    const base = numbers(current);
    if (current && (!base || hasCup(current))) return null;
    const found = candidates.find(([, sizes]) => hasCup(sizes) && (!base || numbers(sizes) === base));
    return found ? { source: found[0], sizes: found[1] } : null;
}

// 2단계: 사이트별 값 found([[사이트, 값]])에서 고른다. 빈 칸이면 people.js findSizes와 같은 고르기,
// 컵만 없으면 숫자가 같고 컵이 있는 값만 모아 고른다.
export function chooseFound(current, found) {
    const base = numbers(current);
    if (!base) {
        if (current) return null;
        const picked = agreedSize(found) ?? pickSize(found);
        return picked && { source: picked.site, sizes: picked.sizes };
    }
    if (hasCup(current)) return null;
    const same = found.filter(([, sizes]) => hasCup(sizes) && numbers(sizes) === base);
    const picked = agreedSize(same) ?? pickSize(same);
    return picked && { source: picked.site, sizes: picked.sizes };
}

// 사람 확인·차단 화면
// (보통 페이지에도 Cloudflare 감시 스크립트 challenge-platform/jsd와 위키의 hcaptcha 설정 글이 있어 그것으로는 보지 않는다.)
export const isBlocked = (html) => /<title>\s*(Just a moment|Attention Required|しばらくお待ちください)|_cf_chl_opt|id="challenge-form"|cf-turnstile/i.test(html);

// ---- 실행 ----

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const log = (...parts) => console.log(`[${new Date().toLocaleTimeString('sv-SE')}]`, ...parts);
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

function readJson(file) {
    try {
        return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    } catch {
        return {};
    }
}

async function main() {
    const dry = args.includes('--dry');
    const stage = option('--stage');
    const limit = Number(option('--limit')) || Infinity;
    const only = option('--ja');
    const envFile = join(ROOT, '.env');
    const env = parseEnv(readFileSync(envFile, 'utf8'));
    const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
    mkdirSync(SAMPLES, { recursive: true });

    // 포털 배우 목록과 같은 대상(web/feed.js actorList): 언급된 배우를 대표 이름으로 묶은 것
    const [counts, master, names, profiles, sheet, digests, works, list] = (await run([
        [`SELECT COALESCE(NULLIF(m.main, ''), v.값), SUM(v."전체 글 수"), SUM(v."최근 30일 글 수") FROM 언급_순위 v
            LEFT JOIN 배우정보 m ON m.ja = v.값 WHERE v.종류 = '배우' GROUP BY 1 ORDER BY 3 DESC, 2 DESC`],
        ['SELECT ja, sizes, main FROM 배우정보'],
        ["SELECT 대표, 이름 FROM 배우_활동명 WHERE 상태 = '확인'"],
        ["SELECT ja, 쓰리사이즈 FROM 배우정보_프로필 WHERE 쓰리사이즈 <> ''"],
        [`SELECT ja, sizes FROM "배우 정보" WHERE sizes <> '' ORDER BY coalesce(used, '') = 'true' DESC, _r`],
        [`SELECT 값, 쓰리사이즈 FROM 게시글_정리 WHERE 종류 = '배우' AND 쓰리사이즈 <> ''`],
        [`SELECT 배우, 쓰리사이즈 FROM 작품정보 WHERE 쓰리사이즈 <> ''`],
        [`SELECT 배우, 쓰리사이즈 FROM "작품 목록" WHERE 쓰리사이즈 <> '' ORDER BY _r DESC`],
    ])).map(values);

    const masterOf = new Map(master.map(([ja, sizes, main]) => [ja, { sizes, main }]));
    const mainOf = new Map(master.filter(([, , main]) => main).map(([ja, , main]) => [ja, main]));
    for (const [main, name] of names) if (!mainOf.has(name) && name !== main) mainOf.set(name, mainOf.get(main) ?? main);
    const keyOf = ja => mainOf.get(ja) ?? ja;
    const profileOf = new Map(profiles);

    // 포털과 같이 화면 값은 마스터 sizes, 없으면 프로필 쓰리사이즈
    const targets = counts.map(([ja]) => ja)
        .filter(ja => !hasCup(masterOf.get(ja)?.sizes || profileOf.get(ja) || ''))
        .filter(ja => !only || ja === only);
    log(`포털 배우 ${counts.length}명 중 컵 없음 ${targets.length}명${only ? `(--ja ${only})` : ''}`);

    // 1단계 후보: 대표 이름별 [[출처, 값]] 우선순위 순
    const candidates = new Map();
    const add = (source, ja, sizes) => {
        const key = keyOf(String(ja).trim());
        if (!sizes || !key) return;
        // 본인 이름의 값을 같은 사람의 다른 이름 값보다 앞에 둔다.
        const own = key === String(ja).trim();
        const list = candidates.get(key) ?? [];
        list.push({ source, sizes: sizes.trim(), own, order: list.length });
        candidates.set(key, list);
    };
    for (const [ja, sizes] of profiles) add('배우정보_프로필', ja, sizes);
    // 맥은 배우 CSV(folder-renamer) 옆에도 size_lookups.json이 있다.
    const csv = actressCsv(envFile, join(ROOT, 'data'));
    for (const file of new Set([join(ROOT, 'data/size_lookups.json'), join(dirname(csv), 'size_lookups.json')])) {
        for (const [ja, entry] of Object.entries(readJson(file))) add('size_lookups.json', ja, lookupSize(entry));
    }
    if (existsSync(csv)) {
        const [header = [], ...rows] = parseCsv(readFileSync(csv, 'utf8').replace(/^﻿/, ''));
        const [ja, sizes, used] = ['ja', 'sizes', 'used'].map(name => header.indexOf(name));
        rows.sort((a, b) => (b[used] === 'true') - (a[used] === 'true'));
        for (const row of rows) add('actress_sizes.csv', row[ja] ?? '', row[sizes] ?? '');
    }
    for (const [ja, sizes] of sheet) add('배우 정보', ja, sizes);
    for (const [ja, sizes] of digests) add('게시글_정리', ja, sizes);
    for (const [table, rows] of [['작품정보', works], ['작품 목록', list]]) {
        for (const [cast, sizes] of rows) for (const [ja, value] of castSizes(cast, sizes)) add(table, ja, value);
    }

    const filledFile = join(SAMPLES, 'fill-sizes-filled.tsv');
    const save = async (rows, stageName) => {
        if (!existsSync(filledFile)) writeFileSync(filledFile, '날짜\t단계\tja\t이전 값\t새 값\t출처\n');
        const sql = `INSERT INTO 배우정보 (ja, sizes) VALUES (?, ?) ON CONFLICT(ja) DO UPDATE SET
            sizes = CASE WHEN 배우정보.sizes = ? THEN excluded.sizes ELSE 배우정보.sizes END`;
        for (let i = 0; i < rows.length; i += 50) {
            const batch = rows.slice(i, i + 50);
            await run(batch.map(r => [sql, [r.ja, r.sizes, r.current]]));
            appendFileSync(filledFile, batch.map(r => [new Date().toISOString(), stageName, r.ja, r.current, r.sizes, r.source].join('\t')).join('\n') + '\n');
            log(`저장 ${Math.min(i + 50, rows.length)}/${rows.length}`);
        }
    };

    // ---- 1단계 ----
    const left = [];
    if (stage !== '2') {
        const fill = [];
        for (const ja of targets) {
            const current = masterOf.get(ja)?.sizes ?? '';
            const list = (candidates.get(ja) ?? []).sort((a, b) => Number(b.own) - Number(a.own) || a.order - b.order);
            const picked = chooseFill(current, list.map(c => [c.source, c.sizes]));
            if (picked) fill.push({ ja, current, ...picked });
            else left.push(ja);
        }
        const bySource = {};
        for (const { source } of fill) bySource[source] = (bySource[source] ?? 0) + 1;
        const cupOnly = fill.filter(r => r.current).length;
        log(`1단계(자료): 채울 ${fill.length}명(빈 칸 ${fill.length - cupOnly}, 컵만 더함 ${cupOnly}), 못 찾음 ${left.length}명`, bySource);
        writeFileSync(join(SAMPLES, 'fill-sizes-dry.txt'), ['ja | 이전 값 | 새 값 | 출처', ...fill.map(r => [r.ja, r.current || '-', r.sizes, r.source].join(' | '))].join('\n') + '\n');
        if (!dry && fill.length) await save(fill, '1단계');
    } else {
        left.push(...targets);
    }
    if (stage === '1') return;

    // ---- 2단계 ----
    // 1단계를 실제로 반영했으면 마스터를 다시 읽는다.
    const [fresh] = (await run([['SELECT ja, sizes FROM 배우정보 WHERE ja IN (SELECT value FROM json_each(?))', [JSON.stringify(left)]]])).map(values);
    const now = new Map(fresh);
    const todo = left.filter(ja => !hasCup(now.get(ja) ?? '') && (!now.get(ja) || numbers(now.get(ja))));
    const cacheFile = join(SAMPLES, 'fill-sizes-cache.json');
    const cache = readJson(cacheFile);
    const asking = todo.filter(ja => !cache[ja]).slice(0, limit);
    log(`2단계(사이트): 대상 ${todo.length}명, 이미 읽음 ${todo.length - todo.filter(ja => !cache[ja]).length}명, 이번에 읽을 ${asking.length}명`);
    if (dry) return;

    // 호스트마다 3.5초 이상 쉰다. 차단(403·429·503)이나 사람 확인 화면이 나온 호스트는 이번 실행에서 다시 묻지 않고(우회하지 않음),
    // 모든 사이트가 막히면 멈춘다.
    const last = new Map();
    const blocked = new Map();
    async function get(url) {
        const host = new URL(url).host;
        if (blocked.has(host)) throw new Error(`이번 실행에서 쓰지 않음: ${blocked.get(host)}`);
        const wait = (last.get(host) ?? 0) + 3500 - Date.now();
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        last.set(host, Date.now());
        const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(15000) });
        const html = await res.text().catch(() => '');
        if ([403, 429, 503].includes(res.status) || isBlocked(html)) {
            blocked.set(host, `HTTP ${res.status}${isBlocked(html) ? ' 사람 확인' : ''}`);
            log(`${host}: 사람 확인이나 차단(${blocked.get(host)}). 이번 실행에서 이 사이트는 건너뜁니다.`);
            throw new Error(`사람 확인이나 차단: ${blocked.get(host)}`);
        }
        if (res.status >= 400 && res.status < 500) return '';
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return html;
    }

    const counted = { filled: 0, none: 0, failed: 0 };
    const bySite = {};
    const results = [];
    for (const [i, ja] of asking.entries()) {
        const { found, failed } = await readSizes(ja, get, get);
        if (blocked.size === SITES.length) {
            log('멈춤: 모든 사이트가 차단이나 사람 확인을 보였습니다. 로그인·사람 확인은 우회하지 않습니다.');
            break;
        }
        cache[ja] = { found, failed, at: new Date().toISOString() };
        writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
        const current = now.get(ja) ?? '';
        const picked = chooseFound(current, found);
        if (picked) {
            results.push({ ja, current, ...picked });
            await save([{ ja, current, ...picked }], '2단계');
            counted.filled++;
            bySite[picked.source] = (bySite[picked.source] ?? 0) + 1;
        } else if (failed.length === SITES.length) counted.failed++;
        else counted.none++;
        log(`${i + 1}/${asking.length} ${ja}: ${picked ? `${current || '(빈 칸)'} → ${picked.sizes} (${picked.source})` : '못 찾음'}${failed.length ? ` / 실패 ${failed.join(', ')}` : ''}`);
    }
    log(`2단계 끝: 채움 ${counted.filled}(컵 있음 ${results.filter(r => hasCup(r.sizes)).length}), 못 찾음 ${counted.none}, 모두 실패 ${counted.failed}`, bySite);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
