import { appendFile, readFile } from 'fs/promises';
import { basename } from 'path';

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

// 매번 파일을 읽으므로 서버를 다시 켜거나 파일을 직접 고쳐도 그대로 반영된다. 오래된 순서.
export async function readHistory(file) {
    const [header = [], ...rows] = parseCsv(await readText(file));
    return rows.map(row => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ''])));
}

export async function addHistory(file, entries) {
    if (!entries.length) return;
    const now = new Date().toLocaleString('sv-SE');   // 2026-12-13 14:05:09
    const lines = entries.map(entry => COLUMNS.map(name => encode(name === '일시' ? now : entry[name])).join(','));
    const text = await readText(file);
    // BOM이 있어야 엑셀에서 한글이 깨지지 않는다.
    const prefix = !text ? `\uFEFF${COLUMNS.join(',')}\r\n` : text.endsWith('\n') ? '' : '\r\n';
    await appendFile(file, `${prefix}${lines.join('\r\n')}\r\n`);
}

// 폴더명을 바꾸거나 되돌린 기록이면 이전 경로
const renamedFrom = (row) => (['폴더명 변경', '폴더명 되돌리기'].includes(row.작업) && row.결과 === '완료'
    && row.메모.match(/^이전 경로: ([^\r\n]*)/)?.[1]);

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
        if (!before) continue;
        const undone = row.작업 === '폴더명 되돌리기' ? renames.findLastIndex(({ path }) => path === before) : -1;
        if (undone >= 0) renames.splice(undone, 1);
        for (const item of renames) item.path = movePath(item.path, before, row.폴더);
        if (row.작업 === '폴더명 변경') renames.push({ id, row, path: row.폴더, name: basename(before) });
    }
    return [...new Map(renames.map(item => [item.path, item])).values()].sort((a, b) => b.id - a.id);
}

export const movePath = (path, before, after) =>
    (path === before || path.startsWith(`${before}/`) ? after + path.slice(before.length) : path);
