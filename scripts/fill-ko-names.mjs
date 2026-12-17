// 가슴 표 배우 중 마스터 배우정보의 한국어명(ko)이 빈 배우를 가나 읽기로 채운다(web/kana-ko.js).
// 사용: node scripts/fill-ko-names.mjs [--dry]
//   --dry: DB는 읽기만 하고 목록만 .feed-samples/ko-names-dry.txt에 쓴다.
// - ko가 빈 칸일 때만 채운다. 배우정보에 줄이 없으면 새 줄을 넣는다(web/feed.js fillEmpty와 같은 방식).
// - 출처(source)가 빈 칸이면 '(읽기 변환)'(규칙만, 추정) 또는 '(커뮤니티 표기)'(배우_활동명이나 그 배우 태그 글 제목과 일치)를 적는다.
// - 띄어쓰기 미정·외래어 가타카나 등 이상한 결과는 채우지 않고 .feed-samples/ko-names-check.txt에 남긴다.
// - 가슴 수집이 더 진행된 뒤 다시 돌리면 ko가 빈 배우만 대상이므로 이어서 채운다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { decideKo, readingNames, SOURCE_RULE } from '../web/kana-ko.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const dry = process.argv.includes('--dry');
// 사용자가 직접 고를 배우(한국어명에 메모가 섞였거나 읽기가 어긋남)
const SKIP = new Set(['涼乃愛', '絵麗奈', '茉白', '城崎ゆず', '篠倉珠生']);

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const objects = result => result.rows.map(row => Object.fromEntries(result.cols.map((col, i) => [col.name, row[i].value ?? ''])));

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

if (!dry && fill.length) {
    // ko가 빈 칸일 때만 ko와 (빈) source를 채운다. SET의 식은 모두 바꾸기 전 값을 본다.
    const sql = `INSERT INTO 배우정보 (ja, ko, source) VALUES (?, ?, ?) ON CONFLICT(ja) DO UPDATE SET
        ko = CASE WHEN 배우정보.ko = '' THEN excluded.ko ELSE 배우정보.ko END,
        source = CASE WHEN 배우정보.ko = '' AND 배우정보.source = '' THEN excluded.source ELSE 배우정보.source END`;
    for (let i = 0; i < fill.length; i += 50) {
        await run(fill.slice(i, i + 50).map(r => [sql, [r.ja, r.ko, r.source]]));
        console.log(`저장 ${Math.min(i + 50, fill.length)}/${fill.length}`);
    }
}
