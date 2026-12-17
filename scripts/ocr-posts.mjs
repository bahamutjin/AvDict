// 코네 글의 대표 이미지(표지 + 아래 글자)를 읽어 품번·제목·배우·출시일을 DB와 대조하고, 빈 칸만 채운다(맥).
// 사용: node scripts/ocr-posts.mjs [--dry] [--limit N] [--code 품번]
//   품번 태그와 대표 이미지가 있는 코네 글을 최근 글부터 처리한다. 처리한 글은 data/ocr-대조-완료.json에 적어 다시 하지 않는다(--code는 다시 함).
//   다른 값은 고치지 않고 data/ocr-대조.csv에 남긴다. --dry는 DB·파일에 쓰지 않고 결과만 보여 준다.
// 이미지는 수집 때 받아 둔 data/ 아래 파일을 쓴다(사이트에서 다시 받지 않는다). 규칙은 web/post-ocr.js.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { checkPost, ocrReader } from '../web/post-ocr.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const DATA = join(ROOT, 'data');
const DONE = join(DATA, 'ocr-대조-완료.json');
const args = process.argv.slice(2);
const option = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dry = args.includes('--dry');
const limit = Number(option('--limit')) || Infinity;
const code = option('--code')?.toUpperCase();

const read = ocrReader(ROOT);
if (!read) {
    console.error('글자 인식은 macOS Vision을 쓰므로 맥에서만 됩니다.');
    process.exit(1);
}
const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const query = async statements => (await tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements))
    .map(result => result.rows.map(row => row.map(cell => cell.value ?? '')));

const [posts] = await query([[`SELECT g.주소, g."대표 이미지", g.제목 FROM 게시글 g
    WHERE g.도메인 = 'kone.gg' AND g."대표 이미지" <> ''
      AND EXISTS (SELECT 1 FROM 게시글_태그 t WHERE t."게시글 주소" = g.주소 AND t.종류 = '품번' ${code ? 'AND t.값 = ?' : ''})
    ORDER BY g."글 날짜" DESC`, code ? [code] : []]]);
const done = existsSync(DONE) ? JSON.parse(readFileSync(DONE, 'utf8')) : {};
const todo = posts.filter(([url, image]) => (code || !done[url]) && existsSync(join(DATA, image))).slice(0, limit);
console.log(`대상 글 ${todo.length}개 (품번·대표 이미지가 있는 코네 글 ${posts.length}개 중)${dry ? ' --dry: 쓰지 않음' : ''}`);

const total = { read: 0, info: 0, fills: 0, diffs: 0, noCode: 0, mismatch: 0, failed: 0 };
for (const [i, [url, image, title]] of todo.entries()) {
    const head = `[${i + 1}/${todo.length}] ${title.slice(0, 40)}`;
    try {
        const result = await checkPost({ read, query, url, image: join(DATA, image), dataDir: DATA, dry });
        const { parsed } = result;
        total.read++;
        total.fills += result.fills.length;
        total.diffs += result.diffs.length;
        if (parsed.info) {
            total.info++;
            if (!parsed.codes.length) total.noCode++;
            else if (!result.code) total.mismatch++;
        }
        console.log(`${head}\n  읽음${parsed.info ? '' : '(표지만)'}: ${parsed.codes.join(', ') || '(품번 없음)'} | ${parsed.date || '-'} | ${parsed.runtime ? `${parsed.runtime}분` : '-'} | ${parsed.actors.map(a => `${a.ja}(${a.ko})`).join(', ') || '-'}`);
        if (dry && code) console.log(`  일본어 제목: ${parsed.titleJa}\n  한국어 제목: ${parsed.titleKo}`);
        for (const fill of result.fills) console.log(`  채움: ${fill.table}.${fill.column} = ${fill.value}`);
        for (const diff of result.diffs) console.log(`  다름: ${diff.항목} DB「${diff['DB 값']}」 사진「${diff['사진 값']}」`);
    } catch (err) {
        total.failed++;
        console.log(`${head}\n  실패: ${err.message.split('\n')[0]}`);
    }
}
console.log(`\n읽은 글 ${total.read}개(실패 ${total.failed}) 중 글자 정보가 있는 사진 ${total.info}개: 품번 맞음 ${total.info - total.noCode - total.mismatch}, 품번 못 읽음 ${total.noCode}, 글 품번과 다름 ${total.mismatch}`);
console.log(`채울 칸 ${total.fills}개, 다른 값 ${total.diffs}개${dry ? ' (--dry: 쓰지 않음)' : ` (다른 값: ${join(DATA, 'ocr-대조.csv')})`}`);
