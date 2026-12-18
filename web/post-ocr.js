// 코네 글 사진(표지 + 아래 글자)의 글자를 읽어 품번·제목·배우·출시일·재생시간을 뽑고, DB와 대조한다.
// 사진 형식: 'MIMK-154 <일본어 제목> - <한국어 제목>' (여러 줄), '출연 : 新井リマ(아라이 리마)', '출시일 : 2024-07-16', '재생시간 : 120분'
// 글자 인식은 macOS Vision(scripts/ocr.swift)으로 일본어 우선·한국어 우선 두 번 읽는다. 한 번에 읽으면 한쪽 글자가 깨진다.
// 채우기는 빈 칸만 한다(값이 있으면 덮지 않음). 다른 값은 고치지 않고 data/ocr-대조.csv에 남긴다. 설명은 docs/feed-portal-spec.md.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { extractCodes, koreaToday } from './kone.js';
import { toCsv, toRows } from './history.js';

const run = promisify(execFile);
const DATE = /(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/;
const DATE_LINE = new RegExp(`[:：]\\s*${DATE.source}`);
const CODE_START = /^\s*(?:FC2|(?:\d{3})?[a-z]{2,})[-_\s]*\d/i;
const DASH = /[-－―ー—–‐一]/;
const KANA_KANJI = /[\u3040-\u30ff\u3400-\u9fff]/;
const HANGUL = /[\uac00-\ud7a3]/g;
// 한국어 제목에 나올 수 있는 글자. 이 밖의 글자(기호, 가나·한자)가 섞이면 인식이 깨진 것으로 본다.
const KOREAN_TEXT = /^[\uac00-\ud7a3\u3131-\u318e0-9a-z\s!?,.~()[\]'"%&·…:+\-！？，。「」『』【】〈〉《》♥♡]+$/i;

const lines = text => String(text ?? '').split('\n').map(line => line.trim()).filter(Boolean);

function block(rows) {
    // 맨 아래 출시일 줄을 기준으로, 그 위의 마지막 품번 줄부터 출연 줄 앞까지가 제목이다(표지 글자는 그 위에 있다).
    // 출시일 줄은 '출시일 : 2024-07-16'처럼 ':' 바로 뒤에 날짜가 온다(날짜만 늘어놓은 목록 사진은 아님).
    let date = rows.findLastIndex(line => DATE_LINE.test(line));
    if (date < 0) date = rows.length;
    const start = rows.slice(0, date).findLastIndex(line => CODE_START.test(line) && extractCodes(line).length);
    if (start < 0) return null;
    // 출연 줄은 출시일 바로 위의 ':' 있는 줄이다. 배우가 많으면 두 줄 이상으로 이어진다.
    let cast = -1;
    for (let i = date - 1; i > start && i >= date - 3; i--) if (/[:：]/.test(rows[i])) { cast = i; break; }
    return {
        start, date: date < rows.length ? date : -1, title: rows.slice(start, cast >= 0 ? cast : date),
        cast: cast >= 0 ? rows.slice(cast, date).join('') : '',
    };
}

const withoutCode = (text, code) => {
    const [prefix, number] = [code.replace(/-\d+$/, ''), code.split('-').at(-1)];
    return text.replace(new RegExp(`^\\s*${prefix.replace(/-/g, '[-_\\s]*')}[-_\\s]*0*${number}\\s*`, 'i'), '');
};

// 일본어 우선으로 읽은 제목. 한국어 제목이 뒤에 붙어 있으면 구분 기호(' - ')가 'ーL幸O'처럼 깨지기 쉬워서,
// 제목 끝에 붙는 배우 이름까지 자르고, 없으면 ' - '(일본어 쪽에서는 'ー '로도 읽힘) 앞까지 자른다.
// 어디서 끊을지 모르면(한국어 제목은 있는데 구분 기호가 없으면) 빈 값으로 둔다(깨진 글자로 채우지 않게).
function japaneseTitle(text, actors, korean) {
    const ends = actors.filter(({ ja }) => text.includes(ja)).map(({ ja }) => text.lastIndexOf(ja) + ja.length);
    if (ends.length) return text.slice(0, Math.max(...ends)).trim();
    const cut = text.search(/\s+[-－―ー—–]\s+|[-－―ー—–]\s+/);
    if (cut >= 0) return text.slice(0, cut).trim();
    return korean ? '' : text.trim();
}

// 한국어 우선으로 읽은 제목: 앞쪽(깨진 일본어)을 지나, 그 뒤가 모두 한국어 글자인 첫 '-' 다음부터
function koreanTitle(text) {
    const clean = part => KOREAN_TEXT.test(part) && (part.match(HANGUL)?.length ?? 0) >= 4;
    for (let i = 0; i < text.length; i++) {
        if (!DASH.test(text[i]) || text[i] === '一') continue;
        const rest = text.slice(i + 1).trim();
        if (clean(rest)) return rest;
    }
    return clean(text.trim()) ? text.trim() : '';
}

// '출연 : 新井リマ(아라이 리마), …'. 'A(a)=B(b)'처럼 예전 이름을 함께 적은 것은 앞 이름만 쓴다.
function castOf(line) {
    const body = line.split(/[:：]/).slice(1).join(':').trim();
    const name = part => {
        const m = part.match(/^([^（(]*)[（(]([^）)]*)[）)]?/);
        return { ja: (m ? m[1] : part).trim(), ko: (m ? m[2] : '').trim() };
    };
    return body ? body.split(/[,、，]\s*/).map(part => {
        const [first, ...others] = part.split(/(?<=[)）])\s*[=＝]/).map(name);
        return { ...first, aliases: others.map(other => other.ja) };
    }) : [];
}

const isJapaneseName = name => /^[\u3040-\u30ff\u3400-\u9fff・\s]+$/.test(name) && KANA_KANJI.test(name);
const isKoreanName = name => /^[\uac00-\ud7a3\s]+$/.test(name);

// { ja, ko }: 일본어 우선·한국어 우선으로 읽은 글자 → { info, codes, titleJa, titleKo, actors, date, runtime }
export function parseOcr({ ja = '', ko = '' }) {
    const jaRows = lines(ja), koRows = lines(ko);
    const jaBlock = block(jaRows), koBlock = block(koRows);
    // DMM식 0 채움(SONE-00615)은 3자리로 줄인다(scripts/image-codes.mjs와 같음).
    const codes = [...new Set([jaBlock, koBlock].filter(Boolean).flatMap((b, i) => extractCodes([jaRows, koRows][i][b.start]))
        .map(code => code.replace(/-00(\d{3})$/, '-$1')))];
    // 아래쪽 글자(출연 줄 + 출시일 줄)가 없는 사진은 표지나 목록이라 품번만 돌려준다(그 글자는 제목이 아니다).
    const info = [jaBlock, koBlock].some(b => b?.date >= 0 && b.cast);
    const result = { info, codes, titleJa: '', titleKo: '', actors: [], date: '', runtime: '' };
    if (!info || !codes.length) return result;
    // 배우: 일본어명은 일본어 우선, 한국어명은 한국어 우선으로 읽은 출연 줄에서
    const jaCast = castOf(jaBlock?.cast ?? '');
    const koCast = castOf(koBlock?.cast ?? '');
    result.actors = jaCast.map((actor, i) => ({
        ja: isJapaneseName(actor.ja) ? actor.ja : '',
        ko: [koCast[i]?.ko, actor.ko].find(name => name && isKoreanName(name)) ?? '',
        ...(actor.aliases.some(isJapaneseName) ? { aliases: actor.aliases.filter(isJapaneseName) } : {}),
    })).filter(actor => actor.ja);
    if (koBlock) result.titleKo = koreanTitle(withoutCode(koBlock.title.join(' '), codes[0]));
    if (jaBlock) result.titleJa = japaneseTitle(withoutCode(jaBlock.title.join(''), codes[0]), result.actors, Boolean(result.titleKo));
    for (const [rows, b] of [[koRows, koBlock], [jaRows, jaBlock]]) {
        const m = b?.date >= 0 && rows[b.date].match(DATE);
        if (m && !result.date) result.date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        const after = b?.date >= 0 ? rows.slice(b.date + 1, b.date + 3) : [];
        const time = after.join('\n').match(/(\d{2,3})\s*(?:분|分|min)/i) ?? after[0]?.match(/[:：]\s*(\d{2,3})\D*$/);
        if (time && !result.runtime) result.runtime = time[1];
    }
    return result;
}

// 비교용: 전각·반각, 공백, 기호, 장음(ー)과 비슷하게 읽히는 一를 무시한다.
export const normalizeTitle = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}ー一]/gu, '');

function distance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = next;
    }
    return prev[b.length];
}

// 같은 제목인지: 정규화해서 같거나, 한쪽이 다른 쪽을 품거나(사이트가 줄인 제목), 몇 글자만 다르면(인식 오류) 같다고 본다.
export function sameTitle(a, b) {
    const [x, y] = [normalizeTitle(a), normalizeTitle(b)];
    if (x === y) return true;
    if (Math.min(x.length, y.length) >= 8 && (x.includes(y) || y.includes(x))) return true;
    return distance(x, y) <= Math.max(1, Math.floor(Math.max(x.length, y.length) * 0.1));
}

// 글 끝의 이름을 뗀다(공백·기호 차이는 무시). 끝에 없으면 그대로.
function withoutEnd(text, name) {
    const end = normalizeTitle(name);
    if (!end || !normalizeTitle(text).endsWith(end)) return text;
    for (let i = text.length - 1; i >= 0; i--) if (normalizeTitle(text.slice(i)) === end) return text.slice(0, i);
    return text;
}

const castText = actors => actors.map(({ ja, ko }) => (ko ? `${ko}(${ja})` : ja)).join(', ');

// 사진에서 읽은 값(parsed)을 DB 값과 대조한다.
// db: { tags: 글의 품번 태그, work: 작품정보 줄 { '한국어 제목', '일본어 제목', 배우, 발매일 } | null, note: 작품_글정보 줄 { 출시일 } | null }
// → { code, fills: [{ table, column, value }], diffs: [{ 항목, 'DB 값', '사진 값' }] }  code가 ''이면 글의 품번과 맞지 않아 채우지 않는다.
// 표지만 있는 사진(parsed.info가 false)은 대조하지 않는다.
export function compareOcr(parsed, { tags = [], work = null, note = null }) {
    const code = parsed.codes.find(c => tags.includes(c)) ?? '';
    if (!parsed.info) return { code, fills: [], diffs: [] };
    if (!code) {
        return { code, fills: [], diffs: parsed.codes.length ? [{ 항목: '품번', 'DB 값': tags.join(', '), '사진 값': parsed.codes.join(', ') }] : [] };
    }
    const fills = [], diffs = [];
    const check = (table, column, value, current, same) => {
        if (!value) return;
        if (!current) fills.push({ table, column, value });
        else if (!same(current, value)) diffs.push({ 항목: column, 'DB 값': current, '사진 값': value });
    };
    const w = work ?? {};
    // 사진 제목은 끝에 배우 이름이 붙는다. DB 제목에는 없을 때가 많아 비교할 때만 뗀다.
    const trim = (title, key) => parsed.actors.map(actor => actor[key]).filter(Boolean).reduce(withoutEnd, title);
    const titleSame = key => (current, value) => sameTitle(current, value) || sameTitle(current, trim(value, key));
    check('작품정보', '일본어 제목', parsed.titleJa, w['일본어 제목'], titleSame('ja'));
    // 한국어 제목은 DB가 다른 번역이라 차이가 의미 없다. 빈 칸만 채우고 다른 값 목록에는 남기지 않는다.
    check('작품정보', '한국어 제목', parsed.titleKo, w['한국어 제목'], () => true);
    // 배우: DB는 주연만 적으므로 사진의 배우 중 한 명이라도 DB에 있으면 같다고 본다.
    // 'ko(ja), ko(ja)'의 일본어명과 한 글자 정도까지 다른 것(ナオ를 ナ才로 읽는 등)과 예전 이름(=)도 같은 배우로 본다.
    const names = current => current.split(/,\s*/).map(part => part.match(/\(([^)]*)\)/)?.[1] ?? part);
    check('작품정보', '배우', castText(parsed.actors), w.배우, current => parsed.actors.some(actor =>
        [actor.ja, ...(actor.aliases ?? [])].some(ja => names(current).some(name => sameTitle(name, ja)))));
    check('작품정보', '발매일', parsed.date, w.발매일, (a, b) => a === b);
    if (parsed.date) {
        if (!note?.출시일) fills.push({ table: '작품_글정보', column: '출시일', value: parsed.date });
        else if (note.출시일 !== parsed.date) diffs.push({ 항목: '글 출시일', 'DB 값': note.출시일, '사진 값': parsed.date });
    }
    return { code, fills, diffs };
}

// 채울 값 → SQL. 값이 있는 칸은 WHERE 조건으로 건너뛴다(그사이 다른 곳이 채웠어도 덮지 않음).
export function fillStatements(code, url, fills, today = koreaToday()) {
    const statements = [];
    const master = fills.filter(fill => fill.table === '작품정보');
    if (master.length) {
        statements.push(['INSERT OR IGNORE INTO 작품정보 (품번) VALUES (?)', [code]]);
        for (const { column, value } of master) {
            statements.push([`UPDATE 작품정보 SET "${column}" = ? WHERE 품번 = ? AND "${column}" = ''`, [value, code]]);
        }
    }
    for (const { value } of fills.filter(fill => fill.table === '작품_글정보')) {
        statements.push([`INSERT INTO 작품_글정보 (품번, "출처 주소", 출시일, "찾은 날") VALUES (?, ?, ?, ?)
            ON CONFLICT (품번, "출처 주소") DO UPDATE SET 출시일 = CASE WHEN 작품_글정보.출시일 = '' THEN excluded.출시일 ELSE 작품_글정보.출시일 END`,
        [code, url, value, today]]);
    }
    return statements;
}

// 글자 인식 프로그램(scripts/ocr.swift)을 한 번 컴파일해 두고 쓴다(scripts/image-codes.mjs와 같은 파일). 맥이 아니면 null.
export function ocrReader(root) {
    if (process.platform !== 'darwin') return null;
    const source = join(root, 'scripts', 'ocr.swift');
    const binary = join(root, 'node_modules', '.cache', 'avdict', 'ocr');
    let ready;
    const prepare = () => ready ??= (async () => {
        if (existsSync(binary) && statSync(binary).mtimeMs >= statSync(source).mtimeMs) return;
        mkdirSync(join(binary, '..'), { recursive: true });
        await run('swiftc', ['-O', source, '-o', binary], { timeout: 300000 });
    })();
    const once = async (file, languages) => (await run(binary, [file, ...languages], { timeout: 30000 })).stdout;
    return async (file) => {
        await prepare();
        let target = file;
        let text = await once(target, ['ja-JP', 'ko-KR', 'en-US']).catch(() => '');
        // Vision이 webp 등을 못 읽으면 png로 바꿔 다시 읽는다.
        if (!text.trim()) {
            target = join(tmpdir(), `avdict-ocr-${process.pid}-${Date.now()}.png`);
            await run('sips', ['-s', 'format', 'png', file, '--out', target]);
            text = await once(target, ['ja-JP', 'ko-KR', 'en-US']);
        }
        return { ja: text, ko: await once(target, ['ko-KR', 'ja-JP', 'en-US']) };
    };
}

export const DIFF_HEADER = ['품번', '항목', 'DB 값', '사진 값', '글 주소', '찾은 날'];

// 다른 값 목록(data/ocr-대조.csv)에 더한다. 같은 글·항목은 한 번만.
export function addDiffs(file, url, code, diffs, today = koreaToday()) {
    if (!diffs.length) return 0;
    const old = existsSync(file) ? toRows(readFileSync(file, 'utf8')) : [];
    const seen = new Set(old.map(row => `${row['글 주소']} ${row.항목}`));
    const fresh = diffs.filter(diff => !seen.has(`${url} ${diff.항목}`))
        .map(diff => ({ 품번: code || '', ...diff, '글 주소': url, '찾은 날': today }));
    if (fresh.length) writeFileSync(file, toCsv(DIFF_HEADER, [...old, ...fresh]));
    return fresh.length;
}

// 처리한 글 기록(data/ocr-대조-완료.json): 주소 → 읽은 값(재생시간 등 표에 열이 없는 값도 여기에 남는다)
export function markDone(file, url, record) {
    const done = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    done[url] = record;
    writeFileSync(file, JSON.stringify(done, null, 1));
}

// 글 하나: 사진을 읽고 DB와 대조해 빈 칸을 채운다. read는 ocrReader의 결과, query(statements)는 tursoRun 결과(값 배열).
export async function checkPost({ read, query, url, image, dataDir, dry = false }) {
    const parsed = parseOcr(await read(image));
    const [tags, works, notes] = await query([
        ['SELECT 값 FROM 게시글_태그 WHERE "게시글 주소" = ? AND 종류 = \'품번\'', [url]],
        ['SELECT 품번, "한국어 제목", "일본어 제목", 배우, 발매일 FROM 작품정보 WHERE 품번 IN (SELECT 값 FROM 게시글_태그 WHERE "게시글 주소" = ? AND 종류 = \'품번\')', [url]],
        ['SELECT 품번, 출시일 FROM 작품_글정보 WHERE "출처 주소" = ?', [url]],
    ]);
    const tagList = tags.map(([value]) => value);
    const code = parsed.codes.find(c => tagList.includes(c));
    const row = works.find(([c]) => c === code);
    const note = notes.find(([c]) => c === code);
    const result = compareOcr(parsed, {
        tags: tagList,
        work: row ? { '한국어 제목': row[1], '일본어 제목': row[2], 배우: row[3], 발매일: row[4] } : null,
        note: note ? { 출시일: note[1] } : null,
    });
    if (!dry) {
        const statements = fillStatements(result.code, url, result.fills);
        if (statements.length) await query(statements);
        addDiffs(join(dataDir, 'ocr-대조.csv'), url, result.code || tagList.join(', '), result.diffs);
        markDone(join(dataDir, 'ocr-대조-완료.json'), url, { ...parsed, 품번: result.code, 채움: result.fills.length, 다름: result.diffs.length, 날짜: koreaToday() });
    }
    return { parsed, ...result };
}
