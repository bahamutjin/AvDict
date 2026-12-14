import { copyFileSync, readFileSync } from 'fs';
import { appendFile, readFile } from 'fs/promises';
import { movePath, nameOf, upperDrive } from './paths.js';
import { replaceFile, retry } from './save.js';

const COLUMNS = ['일시', '작업', '폴더', '품번', '결과', '제목', '배우', '발매일', '출처', '저장', '이미 있음', '실패', '메모'];

async function readText(file) {
    try {
        return (await readFile(file, 'utf-8')).replace(/^\uFEFF/, '');
    } catch (err) {
        if (err.code === 'ENOENT') return '';
        throw err;
    }
}

// 엑셀이 수식으로 실행하지 않도록 =, +, -, @로 시작하는 값 앞에 '를 붙이고, 읽을 때 뗀다.
function encode(value) {
    const text = String(value ?? '').replace(/^(?=[=+\-@])/, "'");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function parseCsv(text) {
    const rows = [];
    let row = [];
    for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
        row.push((quoted === undefined ? plain : quoted.replace(/""/g, '"')).replace(/^'(?=[=+\-@])/, ''));
        if (end === ',') continue;
        if (row.some(Boolean)) rows.push(row);
        row = [];
    }
    return rows;
}

export function toRows(text) {
    const [header = [], ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
    return rows.map(row => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ''])));
}

// BOM이 있어야 엑셀에서 한글이 깨지지 않는다.
export const toCsv = (header, rows) =>
    `\uFEFF${[header, ...rows.map(row => header.map(name => row[name]))].map(row => row.map(encode).join(',')).join('\r\n')}\r\n`;

// 매번 파일을 읽으므로 서버를 다시 켜거나 파일을 직접 고쳐도 그대로 반영된다. 오래된 순서.
export const readHistory = async (file) => toRows(await readText(file)).map(row => ({ ...row, 폴더: upperDrive(row.폴더 ?? '') }));

export async function addHistory(file, entries) {
    if (!entries.length) return;
    const now = new Date().toLocaleString('sv-SE');   // 2026-12-13 14:05:09
    const lines = entries.map(entry => COLUMNS.map(name => encode(name === '일시' ? now : entry[name])).join(','));
    const text = await readText(file);
    // BOM이 있어야 엑셀에서 한글이 깨지지 않는다.
    const prefix = !text ? `\uFEFF${COLUMNS.join(',')}\r\n` : text.endsWith('\n') ? '' : '\r\n';
    await retry(file, () => appendFile(file, `${prefix}${lines.join('\r\n')}\r\n`));
}

// 폴더명을 바꾸거나 되돌리거나 폴더를 옮긴 기록이면 이전 경로
export function renamedFrom(row) {
    if (!['폴더명 변경', '폴더명 되돌리기', '폴더 이동'].includes(row.작업) || row.결과 !== '완료') return undefined;
    const before = row.메모.match(/^이전 경로: ([^\r\n]*)/)?.[1];
    return before && upperDrive(before);
}

// 폴더별로 마지막으로 이미지를 저장한 기록. 나중에 바뀐 폴더명(상위 폴더 포함)을 따라간다.
export function savedImages(rows) {
    let saved = new Map();
    for (const row of rows) {
        if (row.작업 === '이미지 저장') saved.set(row.폴더, row);
        const before = renamedFrom(row);
        if (before) saved = new Map([...saved].map(([path, value]) => [movePath(path, before, row.폴더), value]));
    }
    return saved;
}

// 되돌릴 수 있는 이름 변경: [{ id, row, path: 지금 경로, name: 이전 이름 }]. 최근 순서이고, 여러 번 바꾼 폴더는 마지막 변경만 준다.
export function undoableRenames(rows) {
    const renames = [];
    for (const [id, row] of rows.entries()) {
        const before = renamedFrom(row);
        if (!before || (row.작업 !== '폴더 이동' && nameOf(before) === nameOf(row.폴더))) continue;   // 덮어쓴 이력에서는 앞뒤 이름이 같을 수 있다.
        const undone = row.작업 === '폴더명 되돌리기' ? renames.findLastIndex(({ path }) => path === before) : -1;
        if (undone >= 0) renames.splice(undone, 1);
        for (const item of renames) item.path = movePath(item.path, before, row.폴더);
        if (row.작업 === '폴더명 변경') renames.push({ id, row, path: row.폴더, name: nameOf(before) });
    }
    return [...new Map(renames.map(item => [item.path, item])).values()].sort((a, b) => b.id - a.id);
}

// 앱 밖에서 이름을 바꾸거나 옮긴 폴더를 품번으로 찾는다: [[이력의 경로, 지금 경로]]
// items: 지금 불러온 폴더 [{ code, path }], isGone(경로): 그 폴더가 정말 없는지
export async function movedOutside(rows, items, isGone) {
    // 기록마다 그 폴더의 마지막 경로. 앱에서 바꾼 이름은 이력으로 따라간다.
    const paths = [];
    for (const row of rows) {
        const before = renamedFrom(row);
        if (before) paths.forEach((path, i) => { paths[i] = movePath(path, before, row.폴더); });
        paths.push(row.폴더);
    }
    const used = {};   // { 품번: Map(경로 → [처음, 마지막 기록 번호]) }
    for (const [i, { 품번 }] of rows.entries()) {
        if (!품번 || !paths[i]) continue;
        const spans = (used[품번] ??= new Map());
        spans.set(paths[i], [spans.get(paths[i])?.[0] ?? i, i]);
    }

    const moves = [];
    for (const { code, path } of items) {
        const old = [...(used[code]?.keys() || [])].filter(p => p !== path);
        // 같은 품번 폴더가 여러 개면 어느 것인지 알 수 없다.
        if (!old.length || items.filter(item => item.code === code).length > 1) continue;
        // 기록된 시기가 겹치면 함께 있던 서로 다른 폴더다.
        const spans = [...used[code].values()].sort((a, b) => a[0] - b[0]);
        if (spans.some(([first], i) => i > 0 && first < spans[i - 1][1])) continue;
        if ((await Promise.all(old.map(isGone))).every(Boolean)) moves.push(...old.map(p => [p, path]));
    }
    return moves;
}

// 이력에 적힌 폴더 경로를 바꾼다. 원래 파일은 옆에 백업한다.
// 읽고 쓰는 사이에 다른 기록이 추가되지 않도록 동기 함수로 처리한다.
export function replacePaths(file, moves) {
    const rows = toRows(readFileSync(file, 'utf-8'));
    const ordered = [...moves].sort((a, b) => b[0].length - a[0].length);   // 하위 폴더 먼저
    const change = (path) => ordered.reduce((now, [before, after]) => movePath(now, before, after), path);
    for (const row of rows) {
        if (renamedFrom(row)) row.메모 = row.메모.replace(/^이전 경로: ([^\r\n]*)/, (_, path) => `이전 경로: ${change(path)}`);
        row.폴더 = change(row.폴더);
    }
    const stamp = new Date().toLocaleString('sv-SE').replace(/\D/g, '');
    copyFileSync(file, file.replace(/(\.\w+)?$/, `.backup-${stamp}$1`));
    replaceFile(file, toCsv(Object.keys(rows[0]), rows));
}
