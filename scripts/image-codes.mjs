// 글에 저장한 이미지 한 장의 글자를 읽어(macOS Vision) 품번을 찾고, 그 글의 품번 태그와 요약(본문)에 더한다.
// 사용: node scripts/image-codes.mjs <글 주소> <이미지 번호(1부터)> [--dry]
// 첫 실행은 인식 프로그램 컴파일과 모델 준비로 수십 초, 그다음은 장당 1초 안쪽이다.
// 이미지는 수집 때 받아 둔 data/feed/<도메인>/<글 ID>/<번호>.* 를 쓴다(사이트에서 다시 받지 않는다). 맥에서만 된다.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { extractCodes, koreaToday } from '../web/kone.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const [url, number] = process.argv.slice(2);
const dry = process.argv.includes('--dry');
if (!URL.canParse(url ?? '') || !/^\d+$/.test(number ?? '')) {
    console.error('사용: node scripts/image-codes.mjs <글 주소> <이미지 번호> [--dry]');
    process.exit(1);
}
if (process.platform !== 'darwin') {
    console.error('글자 인식은 macOS Vision을 쓰므로 맥에서만 됩니다.');
    process.exit(1);
}

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const [found] = await run([['SELECT 도메인, "글 ID", 요약, LTX FROM 게시글 WHERE 주소 = ?', [url]]]);
if (!found.rows.length) {
    console.error('DB에 없는 글입니다. 먼저 수집하세요.');
    process.exit(1);
}
const [domain, id, summary, ltx] = found.rows[0].map(cell => cell.value ?? '');
const folder = join(ROOT, 'data', 'feed', domain, id);
const file = readdirSync(folder).find(name => name.split('.')[0] === number);
if (!file) {
    console.error(`${folder}에 ${number}번 이미지가 없습니다.`);
    process.exit(1);
}

// ocr.swift를 한 번 컴파일해 두고 다시 쓴다(소스가 바뀌면 다시 컴파일). 컴파일 없이 swift로 돌리면 장마다 30초쯤 걸린다.
const source = join(ROOT, 'scripts', 'ocr.swift');
const binary = join(ROOT, 'node_modules', '.cache', 'avdict', 'ocr');
if (!existsSync(binary) || statSync(binary).mtimeMs < statSync(source).mtimeMs) {
    console.log('글자 인식 프로그램을 준비합니다(처음 한 번).');
    mkdirSync(join(binary, '..'), { recursive: true });
    execFileSync('swiftc', ['-O', source, '-o', binary], { stdio: 'inherit' });
}
const text = execFileSync(binary, [join(folder, file)], { encoding: 'utf8' });
const codes = [...new Set(text.split('\n').flatMap(extractCodes))];
console.log(`읽은 글자:\n${text}\n찾은 품번: ${codes.join(', ') || '없음'}`);
if (!codes.length || dry) process.exit(0);

const line = `이미지 ${number}에서 읽은 품번: ${codes.join(', ')}`;
await run([
    ...codes.map(code => [`INSERT OR IGNORE INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES (?, '품번', ?)`, [url, code]]),
    ...(ltx ? codes.map(code => [`INSERT OR IGNORE INTO 품번_속성 VALUES (?, 'LTX', ?, ?)`, [code, url, koreaToday()]]) : []),
    ...(summary.includes(line) ? [] : [['UPDATE 게시글 SET 요약 = ? WHERE 주소 = ?', [summary ? `${summary}\n${line}` : line, url]]]),
]);
console.log(`품번 태그 ${codes.length}개와 요약 한 줄을 더했습니다.`);
