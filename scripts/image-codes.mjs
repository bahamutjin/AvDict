// 글에 저장한 이미지의 글자를 읽어(macOS Vision) 품번을 찾고, 규칙을 통과한 품번만 그 글의 품번 태그와 요약(본문)에 더한다.
// 사용: node scripts/image-codes.mjs <글 주소> <이미지 번호(1부터)> [--dry]   글 하나의 이미지 한 장
//       node scripts/image-codes.mjs --all [--dry]                          품번 없는 코네 글의 받아 둔 이미지 전부
// 규칙: DB에 이미 있는 품번(게시글 품번 태그, 작품정보)에 같은 앞글자(SSIS-313의 SSIS)와 같은 숫자 자릿수가 있어야 한다.
//       그래픽카드 이름(RTX·GTX·RX)은 빼고, DMM식 0 채움(SONE-00991)은 3자리로 줄이고, 6~7자리 PPV-번호는 FC2-PPV-번호로 본다.
//       통과 못 한 후보는 DB에 넣지 않고 data/ocr-후보.csv에 모아 사람이 본다(같은 글·품번은 한 번만).
// 첫 실행은 인식 프로그램 컴파일과 모델 준비로 수십 초, 그다음은 장당 1초 안쪽이다.
// 이미지는 수집 때 받아 둔 data/feed/<도메인>/<글 ID>/<번호>.* 를 쓴다(사이트에서 다시 받지 않는다). 맥에서만 된다.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { toCsv, toRows } from '../web/history.js';
import { extractCodes, koreaToday } from '../web/kone.js';
import { tursoRun, tursoTarget } from '../web/turso.js';

const ROOT = new URL('..', import.meta.url).pathname;
const CANDIDATES = join(ROOT, 'data', 'ocr-후보.csv');
const HEADER = ['글 주소', '제목', '이미지', '후보 품번', '읽은 줄', '찾은 날'];
const IMAGE = /^\d+\.(webp|jpe?g|png|gif)$/i;
const all = process.argv.includes('--all');
const dry = process.argv.includes('--dry');
const [url, number] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (!all && (!URL.canParse(url ?? '') || !/^\d+$/.test(number ?? ''))) {
    console.error('사용: node scripts/image-codes.mjs <글 주소> <이미지 번호> [--dry]\n      node scripts/image-codes.mjs --all [--dry]');
    process.exit(1);
}
if (process.platform !== 'darwin') {
    console.error('글자 인식은 macOS Vision을 쓰므로 맥에서만 됩니다.');
    process.exit(1);
}

const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));
const run = statements => tursoRun(tursoTarget(env.TURSO_URL), env.TURSO_TOKEN, statements);
const values = result => result.rows.map(row => row.map(cell => cell.value ?? ''));

const POST = 'SELECT 주소, 도메인, "글 ID", 제목, 요약, LTX FROM 게시글';
const [found, known] = await run([
    all
        ? [`${POST} g WHERE 도메인 = 'kone.gg' AND 상태 = '읽음'
            AND NOT EXISTS (SELECT 1 FROM 게시글_태그 t WHERE t."게시글 주소" = g.주소 AND t.종류 = '품번') ORDER BY "글 날짜" DESC`]
        : [`${POST} WHERE 주소 = ?`, [url]],
    [`SELECT 값 FROM 게시글_태그 WHERE 종류 = '품번' UNION SELECT 품번 FROM 작품정보`],
]);
// 앞글자 → 그 앞글자에서 본 숫자 자릿수들
const digits = new Map();
for (const [code] of values(known)) {
    const m = code.match(/^(.+)-(\d+)$/);
    if (m) digits.set(m[1], (digits.get(m[1]) ?? new Set()).add(m[2].length));
}
function normalize(code) {
    let [, prefix, number] = code.match(/^(.+)-(\d+)$/);
    if (prefix === 'PPV' && number.length >= 6) prefix = 'FC2-PPV';
    if (number.length === 5 && number.startsWith('00')) number = number.slice(2);
    return `${prefix}-${number}`;
}
// 그래픽카드 이름(RTX-3090 등)은 DB에 잘못 들어간 것이 있어도 품번으로 보지 않는다.
const allowed = (code) => !/^(RTX|GTX|RX)-/.test(code) && (digits.get(code.replace(/-\d+$/, ''))?.has(code.split('-').at(-1).length) ?? false);
const posts = values(found)
    .map(([address, domain, id, title, summary, ltx]) => ({ address, title, summary, ltx, folder: join(ROOT, 'data', 'feed', domain, id) }))
    .filter(post => existsSync(post.folder));
if (!all && !posts.length) {
    console.error(values(found).length ? '이 글의 이미지 폴더가 없습니다.' : 'DB에 없는 글입니다. 먼저 수집하세요.');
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
function read(file) {
    try { return execFileSync(binary, [file], { encoding: 'utf8', timeout: 30000 }); } catch { return ''; }
}

const old = existsSync(CANDIDATES) ? toRows(readFileSync(CANDIDATES, 'utf8')) : [];
const seen = new Set(old.map(row => `${row['글 주소']} ${row['후보 품번']}`));
const fresh = [];
const statements = [];
let accepted = 0;
let images = 0;
for (const post of posts) {
    const files = readdirSync(post.folder).filter(name => IMAGE.test(name))
        .filter(name => all || name.split('.')[0] === number)
        .sort((a, b) => parseInt(a) - parseInt(b));
    if (!all && !files.length) {
        console.error(`${post.folder}에 ${number}번 이미지가 없습니다.`);
        process.exit(1);
    }
    const pass = new Map();   // 품번 → 이미지 번호
    for (const file of files) {
        images++;
        const image = parseInt(file);
        const text = read(join(post.folder, file));
        if (!all) console.log(`읽은 글자:\n${text}`);
        for (const line of text.split('\n')) for (const code of extractCodes(line).map(normalize)) {
            if (allowed(code)) {
                if (!pass.has(code)) pass.set(code, image);
            } else if (!seen.has(`${post.address} ${code}`)) {
                seen.add(`${post.address} ${code}`);
                fresh.push({ '글 주소': post.address, 제목: post.title, 이미지: image, '후보 품번': code, '읽은 줄': line.trim(), '찾은 날': koreaToday() });
            }
        }
    }
    if (!pass.size) continue;
    const codes = [...pass.keys()];
    accepted += codes.length;
    console.log(`■ ${post.title.slice(0, 50)}: ${[...pass].map(([code, image]) => `${code}(이미지 ${image})`).join(', ')}`);
    const line = `이미지 ${[...new Set(pass.values())].join(', ')}에서 읽은 품번: ${codes.join(', ')}`;
    statements.push(
        ...codes.map(code => [`INSERT OR IGNORE INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES (?, '품번', ?)`, [post.address, code]]),
        ...(post.ltx ? codes.map(code => [`INSERT OR IGNORE INTO 품번_속성 VALUES (?, 'LTX', ?, ?)`, [code, post.address, koreaToday()]]) : []),
        ...(post.summary.includes(line) ? [] : [['UPDATE 게시글 SET 요약 = ? WHERE 주소 = ?', [post.summary ? `${post.summary}\n${line}` : line, post.address]]]),
    );
}
for (const row of fresh) console.log(`  후보(규칙 밖): ${row['후보 품번']} ← ${row['읽은 줄'].slice(0, 50)}`);
console.log(`\n글 ${posts.length}개, 이미지 ${images}장: 규칙 통과 품번 ${accepted}개, 규칙 밖 후보 ${fresh.length}개${dry ? ' (--dry: 쓰지 않음)' : ''}`);
if (dry) process.exit(0);
if (statements.length) await run(statements);
if (fresh.length) writeFileSync(CANDIDATES, toCsv(HEADER, [...old, ...fresh]));
console.log(`DB에 품번 ${accepted}개를 더했고, 후보 ${fresh.length}개를 ${CANDIDATES}에 적었습니다.`);
