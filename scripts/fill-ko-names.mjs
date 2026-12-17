// 가슴 표 배우 중 마스터 배우정보의 한국어명(ko)이 빈 배우를 가나 읽기로 채운다(web/kana-ko.js).
// 사용: node scripts/fill-ko-names.mjs [--dry] [--ai]
//   --dry: DB는 읽기만 하고 목록만 .feed-samples/ko-names-dry.txt에 쓴다.
//   --ai: 가슴 표에 읽기가 없는 배우(배우정보 ko 빈 칸)를 AI(agy, 실패하면 Grok CLI)에게 20명씩 묻고,
//         AI가 준 가나 읽기를 kanaToKo로 바꿔 AI 한글과 맞으면 source '(AI 발음)'으로 채운다.
//         목록은 ko-names-ai-dry.txt, 확인 목록은 ko-names-ai-check.txt. AI 답은 ko-names-ai-cache.json에 두어
//         --dry 뒤 실제 실행에서 다시 묻지 않는다.
// - ko가 빈 칸일 때만 채운다. 배우정보에 줄이 없으면 새 줄을 넣는다(web/feed.js fillEmpty와 같은 방식).
// - 출처(source)가 빈 칸이면 '(읽기 변환)'(규칙만, 추정) 또는 '(커뮤니티 표기)'(배우_활동명이나 그 배우 태그 글 제목과 일치)를 적는다.
// - 띄어쓰기 미정·외래어 가타카나 등 이상한 결과는 채우지 않고 .feed-samples/ko-names-check.txt에 남긴다.
// - 가슴 수집이 더 진행된 뒤 다시 돌리면 ko가 빈 배우만 대상이므로 이어서 채운다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { agyCli, ask } from '../web/agy.js';
import { askCli, grokCli } from '../web/grok.js';
import { aiNamesPrompt, decideAiKo, decideKo, isNameJa, parseAiNames, readingNames, SOURCE_AI, SOURCE_RULE } from '../web/kana-ko.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const dry = process.argv.includes('--dry');
// 사용자가 직접 고를 배우(한국어명에 메모가 섞였거나 읽기가 어긋남)
const SKIP = new Set(['涼乃愛', '絵麗奈', '茉白', '城崎ゆず', '篠倉珠生']);

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const objects = result => result.rows.map(row => Object.fromEntries(result.cols.map((col, i) => [col.name, row[i].value ?? ''])));

// ko가 빈 칸일 때만 ko와 (빈) source를 채운다. SET의 식은 모두 바꾸기 전 값을 본다.
async function save(fill) {
    const sql = `INSERT INTO 배우정보 (ja, ko, source) VALUES (?, ?, ?) ON CONFLICT(ja) DO UPDATE SET
        ko = CASE WHEN 배우정보.ko = '' THEN excluded.ko ELSE 배우정보.ko END,
        source = CASE WHEN 배우정보.ko = '' AND 배우정보.source = '' THEN excluded.source ELSE 배우정보.source END`;
    for (let i = 0; i < fill.length; i += 50) {
        await run(fill.slice(i, i + 50).map(r => [sql, [r.ja, r.ko, r.source]]));
        console.log(`저장 ${Math.min(i + 50, fill.length)}/${fill.length}`);
    }
}

// 여러 이름을 한 번에 묻는다. agy가 실패하면 Grok CLI. Gemini API는 배우명 함수가 없어 쓰지 않는다.
const calls = { agy: 0, grok: 0 };
async function askNames(names) {
    const prompt = aiNamesPrompt(names);
    const check = (text) => { if (!/\|/.test(text || '')) throw new Error('답에 이름 줄이 없습니다.'); return text; };
    const errors = [];
    if (agyCli()) {
        calls.agy++;
        try { return { by: 'agy', answer: await ask(prompt, agyCli(), { check, seconds: 180 }) }; } catch (err) {
            if (/쉬는 중/.test(err.message)) calls.agy--;   // 한도로 쉬는 중이면 부르지 않았다.
            errors.push(err.message);
        }
    }
    if (grokCli()) {
        calls.grok++;
        try { return { by: 'grok', answer: await askCli(prompt, grokCli(), check, 180000) }; } catch (err) { errors.push(err.message); }
    }
    throw new Error(`AI 응답 실패: ${errors.join(' / ') || 'agy와 Grok CLI가 없습니다.'}`);
}

async function fillAi() {
    const [targets] = (await run([[`SELECT b.ja FROM 배우정보 b WHERE coalesce(b.ko, '') = ''
        AND NOT EXISTS (SELECT 1 FROM 가슴 g WHERE g.ja = b.ja AND g.읽기 <> '') ORDER BY b.ja`]])).map(objects);
    const names = targets.map(t => t.ja).filter(ja => !SKIP.has(ja));
    const skipped = names.filter(ja => !isNameJa(ja));
    const asking = names.filter(isNameJa);
    const cacheFile = join(ROOT, '.feed-samples/ko-names-ai-cache.json');
    const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
    const todo = asking.filter(ja => !cache[ja]);
    console.log(`대상 ${targets.length}명(건너뜀 ${skipped.length}), 새로 물을 ${todo.length}명`);
    for (let i = 0; i < todo.length; i += 20) {
        const batch = todo.slice(i, i + 20);
        try {
            const { by, answer } = await askNames(batch);
            for (const [at, value] of parseAiNames(answer)) if (batch[at]) cache[batch[at]] = { ...value, by };
        } catch (err) {
            console.log(err.message);
        }
        mkdirSync(join(ROOT, '.feed-samples'), { recursive: true });
        writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
        console.log(`AI ${Math.min(i + 20, todo.length)}/${todo.length} (agy ${calls.agy}회, Grok ${calls.grok}회)`);
    }
    const rows = [
        ...asking.map(ja => ({ ja, by: cache[ja]?.by ?? '-', reading: cache[ja]?.reading ?? '', ...(cache[ja] ? decideAiKo({ ja, ...cache[ja] }) : { ko: '', rule: '', check: 'AI 답 없음' }), source: SOURCE_AI })),
        ...skipped.map(ja => ({ ja, by: '-', reading: '', ko: '', rule: '', check: '사람 이름이 아닌 값(건너뜀)', source: '' })),
    ];
    const fill = rows.filter(r => !r.check);
    const check = rows.filter(r => r.check);
    const line = r => [r.ja, r.reading, r.ko, r.rule, r.by, r.check || '채움'].join(' | ');
    const head = 'ja | AI 읽기 | 한국어명 | 읽기 변환 | AI | 결과';
    writeFileSync(join(ROOT, '.feed-samples/ko-names-ai-dry.txt'), [head, ...rows.map(line)].join('\n') + '\n');
    writeFileSync(join(ROOT, '.feed-samples/ko-names-ai-check.txt'), [head, ...check.map(line)].join('\n') + '\n');
    console.log(`채울 ${fill.length}명, 확인 ${check.length}명`);
    if (!dry && fill.length) await save(fill);
}

if (process.argv.includes('--ai')) await fillAi();
else await fillReadings();

async function fillReadings() {
    const [targets, master, readings, aliases, tagged] = (await run([
        [`SELECT g.ja, g.읽기 AS reading FROM 가슴 g LEFT JOIN 배우정보 b ON b.ja = g.ja WHERE coalesce(b.ko, '') = '' AND g.읽기 <> '' ORDER BY g.ja`],
        // 규칙으로 채운 값은 나누기 사전에 넣지 않는다(틀린 값이 퍼지지 않게).
        [`SELECT ja, trim(ko) AS ko FROM 배우정보 WHERE ko <> '' AND source <> ?`, [SOURCE_RULE]],
        [`SELECT ja, 읽기 AS reading FROM 가슴 WHERE 읽기 <> ''`],
        [`SELECT 이름 AS ja, 한국어명 AS ko FROM 배우_활동명 WHERE 한국어명 <> ''`],
        [`SELECT t.값 AS ja, p.제목 AS title FROM 게시글_태그 t JOIN 게시글 p ON p.주소 = t."게시글 주소"
            WHERE t.종류 = '배우' AND t.값 IN (SELECT g.ja FROM 가슴 g LEFT JOIN 배우정보 b ON b.ja = g.ja WHERE coalesce(b.ko, '') = '')`],
    ])).map(objects);

    const known = [...master, ...readingNames(readings)];
    const aliasOf = new Map(aliases.map(({ ja, ko }) => [ja, ko]));
    const titlesOf = new Map();
    for (const { ja, title } of tagged) titlesOf.set(ja, [...(titlesOf.get(ja) ?? []), title]);

    const rows = targets.filter(({ ja }) => !SKIP.has(ja))
        .map(({ ja, reading }) => ({ ja, reading, ...decideKo({ ja, reading, known, alias: aliasOf.get(ja), titles: titlesOf.get(ja) ?? [] }) }));
    const fill = rows.filter(row => !row.check);
    const check = rows.filter(row => row.check);

    const line = r => [r.ja, r.reading, r.ko, r.sure, r.source, r.how, r.note || '-', r.check || '채움'].join(' | ');
    const head = 'ja | 읽기 | 후보 | 확신 | 출처 | 나누기 | 커뮤니티 표기 | 결과';
    mkdirSync(join(ROOT, '.feed-samples'), { recursive: true });
    writeFileSync(join(ROOT, '.feed-samples/ko-names-dry.txt'), [head, ...rows.map(line)].join('\n') + '\n');
    writeFileSync(join(ROOT, '.feed-samples/ko-names-check.txt'), [head, ...check.map(line)].join('\n') + '\n');
    const high = fill.filter(r => r.sure === '높음').length;
    console.log(`대상 ${rows.length}명: 채울 ${fill.length}명(확신 높음 ${high}, 추정 ${fill.length - high}), 확인 ${check.length}명`);

    if (!dry && fill.length) await save(fill);
}
