import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, watchFile, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { parseEnv } from 'util';
import { parseCsv, toCsv } from './history.js';
import { replaceFile } from './save.js';
import { topName } from './stage-names.js';
import { tursoRequest, tursoTarget } from './turso.js';

const DELAY = 60 * 1000;         // 바뀐 뒤 보내기까지. 작업 중에 줄마다 보내지 않게 모은다.
const RETRY = 5 * 60 * 1000;
const SCRIPT_VERSION = 3;        // web/sheets.gs의 VERSION과 같아야 한다.
const KEY = 'ja';                // 양방향 시트에서 줄을 찾는 열

// 줄 ID: ja의 앞뒤 공백을 지우고 NFC로 맞춘 값 + 같은 ja 안에서 몇 번째 줄인지(0부터). ja가 비면 ''(맞추지 않음).
// web/sheets.gs의 rowIds와 똑같아야 한다.
export function rowIds(values) {
    const seen = Object.create(null);
    return values.map((value) => {
        const ja = String(value == null ? '' : value).trim().normalize('NFC');
        if (!ja) return '';
        seen[ja] = (seen[ja] || 0) + 1;
        return ja + '\u0001' + (seen[ja] - 1);
    });
}

const toObjects = ([header = [], ...rows]) => rows.map(row => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ''])));
const mainsOf = rows => new Map(rows.filter(row => row.main).map(row => [row[KEY], row.main]));
const byId = (rows) => new Map(rowIds(rows.map(row => row[KEY])).map((id, i) => [id, rows[i]]).filter(([id]) => id));

function sizeRank(value) {
    if (/^B\d+\(([A-Z])컵\)-W\d+-H\d+$/.test(value)) return 2;
    return /^B\d+-W\d+-H\d+$/.test(value) ? 1 : 0;
}

// CSV(local)와 시트(sheet)를 기준 사본(base, 마지막으로 맞춘 시트 내용)과 비교해 합친다. 모두 머리글이 첫 줄인 2차원 배열이며,
// base가 null이면 첫 동기화다. 규칙은 docs/sheets-two-way-plan.md 2장.
// - 한쪽에서만 바뀐 칸은 바뀐 값을, 양쪽에서 바뀐 칸은 CSV 값을 쓴다. 기준에 없는 줄은 빈 줄이 기준이다.
// - CSV에 없는 열은 시트 값을 받고, 시트에 없는 열은 CSV 값을 쓴다(빈 값이면 쓰지 않음).
// - 줄은 지우지 않는다. 시트에서 사라진 줄은 다시 쓰고, CSV에서 사라진 줄(기준에 있음)은 CSV로 가져오지 않는다.
// - 첫 동기화는 빈 칸 채우기와 새 줄 추가만 하고, 값이 다른 칸은 시트 값을 둔 채 conflicts로 돌려준다.
//   기준 사본에는 시트 값이 남으므로 다음 동기화에서는 CSV만 바뀐 칸이 되어 CSV 값을 쓴다.
// - 배우 표(ko, sizes)는 첫 동기화부터 빈 이름보다 있는 이름을, 컵 포함 치수 > 일반 치수 > 기타 순으로 우선한다.
//   치수가 달라 한쪽을 골랐다면 source, updated, used도 그쪽 값을 쓴다.
// - 대표 이름(main)은 칸마다 합치면 서로를 가리킬 수 있다(한쪽은 A→B, 다른 쪽은 B→A인데 빈 칸만 채운 때). 그런 배우의 main은
//   한쪽 값으로 통일한다: CSV, 첫 동기화는 시트. 그쪽에서도 서로를 가리키면 다른 쪽을 쓴다.
// 돌려주는 값: rows는 CSV에 쓸 줄(객체, 바뀌지 않았으면 null), changes는 시트에 보낼 { id, values },
// table은 합친 뒤의 시트 내용(다음 기준 사본), pulled는 CSV로 받은 칸과 줄 수.
export function mergeTable({ local, sheet, base }) {
    const localHeader = local[0] ?? [];
    const sheetHeader = sheet[0] ?? [];
    const header = [...localHeader, ...sheetHeader.filter(name => name && !localHeader.includes(name))];
    const actress = header.includes('ko') && header.includes('sizes');
    const sheetRows = toObjects(sheet);
    const sheetById = byId(sheetRows);
    const baseById = base && byId(toObjects(base));
    const localRows = toObjects(local);
    const sides = base ? [mainsOf(localRows), mainsOf(sheetRows)] : [mainsOf(sheetRows), mainsOf(localRows)];
    const ids = rowIds(localRows.map(row => row[KEY]));
    const changes = [];
    const conflicts = [];
    const added = [];
    let pulled = 0;

    const rows = localRows.map((row, i) => {
        const id = ids[i];
        const now = id && sheetById.get(id);
        if (!now) {
            // CSV에만 있는 줄(새 줄이거나 시트에서 사라진 줄)은 시트 맨 아래에 쓴다.
            if (id) {
                changes.push({ id, values: { ...row } });
                added.push({ ...row });
            }
            return Object.fromEntries(header.map(name => [name, row[name] ?? '']));
        }
        const before = baseById?.get(id) ?? {};
        function choose(name) {
            const mine = row[name];
            const theirs = now[name];
            if (mine === undefined) return now;
            if (theirs === undefined) return row;
            if (actress && name === 'ko' && (!mine || !theirs)) return mine ? row : now;
            if (actress && name === 'sizes') {
                const diff = sizeRank(mine) - sizeRank(theirs);
                if (diff) return diff > 0 ? row : now;
            }
            if (!baseById) {
                if (!mine) return now;
                return theirs ? null : row;
            }
            return mine === (before[name] ?? '') ? now : row;
        }

        // 열 순서와 무관하게 치수를 먼저 고른다.
        const sizesDiffer = actress && (row.sizes ?? '') !== (now.sizes ?? '');
        const sizeSide = sizesDiffer ? choose('sizes') : null;
        const merged = {};
        const values = {};
        for (const name of header) {
            const mine = row[name];
            const theirs = now[name];
            merged[name] = mine;
            if (name === KEY) continue;   // 표기만 다른 ja는 어느 쪽도 고치지 않는다.
            if (sizesDiffer && !sizeSide && ['source', 'updated', 'used'].includes(name)) continue;
            if (mine === undefined) {   // CSV에 없는 열
                merged[name] = theirs;
                if (theirs) pulled++;
            } else if (theirs === undefined) {   // 시트에 없는 열
                if (mine) values[name] = mine;
            } else if (mine === theirs) {
                continue;
            } else {
                const side = ['sizes', 'source', 'updated', 'used'].includes(name) && sizeSide
                    ? sizeSide : choose(name);
                if (side === now) {
                    merged[name] = theirs;
                    pulled++;
                } else if (side === row) {
                    values[name] = mine;
                } else {
                    conflicts.push({ ja: row[KEY], nth: Number(id.split('\u0001')[1]), column: name, csv: mine, sheet: theirs });
                }
            }
        }
        if (Object.keys(values).length) {
            changes.push({ id, values });
            Object.assign(now, values);
        }
        return merged;
    });

    // 시트에만 있는 줄: 기준에도 있으면 CSV에서 지운 줄이므로 가져오지 않는다.
    const known = new Set(ids);
    const newOnes = [...sheetById].filter(([id]) => !known.has(id) && !baseById?.has(id));
    const fromSheet = newOnes
        .map(([, row]) => Object.fromEntries(header.map(name => [name, row[name] ?? ''])));
    pulled += fromSheet.length;

    const all = [...rows, ...fromSheet];
    const allIds = [...ids, ...newOnes.map(([id]) => id)];
    const mains = mainsOf(all);
    for (const [at, row] of all.entries()) {
        const side = topName(row[KEY], mains) === '' && allIds[at] && sides.find(names => topName(row[KEY], names) !== '');
        if (!side) continue;
        const id = allIds[at];
        const main = side.get(row[KEY]) ?? '';
        if ((localRows[at]?.main ?? '') !== main) pulled++;
        row.main = main;
        const now = sheetById.get(id) ?? added.find(item => item[KEY] === row[KEY]);
        if ((now.main ?? '') === main) continue;
        now.main = main;
        const change = changes.find(item => item.id === id);
        if (change) change.values.main = main;
        else changes.push({ id, values: { main } });
    }

    const tableHeader = [...sheetHeader, ...localHeader.filter(name => !sheetHeader.includes(name))];
    return {
        rows: pulled || header.length > localHeader.length ? [...rows, ...fromSheet] : null,
        changes,
        conflicts,
        pulled,
        table: [tableHeader, ...[...sheetRows, ...added].map(row => tableHeader.map(name => row[name] ?? ''))],
    };
}

// CSV에서 바뀐 줄만 구글 시트에 옮긴다(CSV → 시트 한 방향, twoWay로 준 시트만 양방향). 시트에는 web/sheets.gs가 붙어 있어야 한다.
// 첫 열 값이 같은 줄을 한 묶음으로 보고, 지난번에 보낸 뒤 바뀐 묶음만 보낸다. 시트는 그 묶음의 줄만
// 고치거나 추가하며, CSV에 없는 줄과 열(다른 곳에서 시트에 넣은 것)은 그대로 둔다.
// files: { 시트 이름: CSV 경로 }. 주소는 envFile의 SHEETS_URL이며, 없으면 아무것도 보내지 않는다.
// envFile에 TURSO_URL이 있으면 구글 시트 대신 Turso에 같은 방식으로 보낸다(web/turso.js, 토큰은 TURSO_TOKEN).
// twoWay: { 시트 이름: { write } }. 양방향으로 맞출 시트(배우 정보)만 준다. 묶음 대신 시트를 받아 CSV, 기준 사본과
// 비교해 합치고(mergeTable), CSV에 받을 것이 있으면 write(줄 객체 목록)로 쓰며, 바뀐 칸과 새 줄만 보낸다.
// 기준 사본은 envFile 옆 .sheets-base/시트 이름.csv이며 동기화에 성공했을 때만 바꾼다.
export function createSheetSync(envFile, files, twoWay = {}) {
    // 마지막으로 보낸 묶음의 해시. 서버를 다시 켜도 바뀐 것만 보내도록 파일에 남긴다.
    const stateFile = join(dirname(envFile), '.sheets-sent.json');
    let state = { target: '', sheets: {} };
    try {
        state = JSON.parse(readFileSync(stateFile, 'utf-8'));
    } catch { /* 처음이면 모두 보낸다 */ }
    const baseDir = join(dirname(envFile), '.sheets-base');
    // conflicts: { 시트 이름: 첫 동기화에서 값이 달라 덮지 않은 칸 }. 서버를 끌 때까지 남긴다.
    const status = { rows: {}, time: '', error: '', sheet: '', conflicts: {} };
    let timer;
    let running = Promise.resolve();   // 한 번에 하나씩 보낸다.

    const env = () => (existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf-8')) : {});

    function url() {
        const turso = tursoTarget(env().TURSO_URL);
        if (turso) return turso;
        const value = env().SHEETS_URL?.trim();
        // 자료가 다른 곳으로 나가지 않게 Apps Script 주소만 받는다.
        if (value && !/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(value)) {
            throw new Error('.env의 SHEETS_URL이 Apps Script 웹 앱 주소(https://script.google.com/macros/s/…/exec)가 아닙니다.');
        }
        return value;
    }

    // name: 읽을 시트(body가 없을 때).
    async function request(target, body, name) {
        if (!target.startsWith('https://script.google.com/')) {
            const token = env().TURSO_TOKEN;
            const result = await tursoRequest(target, token, { name, body }, rowIds).catch(err => {
                throw new Error(token ? err.message.replaceAll(token, '[숨김]') : err.message);
            });
            status.sheet = result.url;
            return result;
        }
        if (!body) target = `${target}?name=${encodeURIComponent(name)}`;
        const res = await fetch(target, body ? { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(90000) }
            : { signal: AbortSignal.timeout(90000) });
        const result = await res.json().catch(() => {
            throw new Error(`구글 시트가 응답하지 않습니다(HTTP ${res.status}). 웹 앱 배포의 액세스 권한이 '모든 사용자'인지 확인하세요.`);
        });
        if (result.version !== SCRIPT_VERSION) {
            throw new Error('구글 시트의 Apps Script가 예전 버전입니다. 동기화 창에서 스크립트를 다시 복사해 붙여넣고, 배포 관리에서 새 버전으로 배포하세요.');
        }
        if (!result.ok) throw new Error(`구글 시트 ${body ? '저장' : '읽기'} 실패: ${result.error}`);
        status.sheet = result.url;
        return result;
    }

    // again: 바뀌지 않은 묶음도 모두 보낸다.
    async function push(again) {
        const target = url();
        if (!target) throw new Error('.env에 SHEETS_URL이나 TURSO_URL이 없습니다.');
        if (state.target !== target) {
            // 다른 스프레드시트의 기준 사본과 비교하지 않도록 지우고 첫 동기화부터 한다.
            state = { target, sheets: {} };
            rmSync(baseDir, { recursive: true, force: true });
            writeFileSync(stateFile, JSON.stringify(state));
        }
        for (const [name, file] of Object.entries(files)) {
            if (!existsSync(file)) continue;
            if (twoWay[name]) {
                await both(target, name, file, twoWay[name].write);
                continue;
            }
            const rows = parseCsv(readFileSync(file, 'utf-8').replace(/^﻿/, ''));
            if (!rows.length) continue;   // 빈 파일로 시트를 지우지 않는다.
            const [header, ...body] = rows.map(row => rows[0].map((_, i) => row[i] ?? ''));
            const groups = {};
            for (const row of body) (groups[row[0]] ??= []).push(row);
            const hashes = Object.fromEntries(Object.entries(groups).map(([key, group]) =>
                [key, createHash('sha256').update(JSON.stringify([header, group])).digest('hex')]));
            const old = state.sheets[name] ?? {};
            const changed = Object.keys(groups).filter(key => again || old[key] !== hashes[key]);
            if (changed.length) await request(target, { name, header, groups: Object.fromEntries(changed.map(key => [key, groups[key]])) });
            // CSV에서 사라진 묶음은 시트에서 지우지 않으므로 기억에서도 뺀다.
            state.sheets[name] = hashes;
            writeFileSync(stateFile, JSON.stringify(state));
            status.rows[name] = body.length;
        }
    }

    async function both(target, name, file, write) {
        const { rows: sheet } = await request(target, undefined, name);
        // 시트를 받는 동안 CSV가 바뀌었을 수 있으므로 지금 읽고, 합친 줄을 쓸 때까지 기다리지 않는다.
        const local = parseCsv(readFileSync(file, 'utf-8').replace(/^\uFEFF/, '')).map((row, _, [header]) => header.map((__, i) => row[i] ?? ''));
        if (!local.length) return;   // 빈 파일로 시트를 지우지 않는다.
        const baseFile = join(baseDir, `${name}.csv`);
        const saved = existsSync(baseFile) ? parseCsv(readFileSync(baseFile, 'utf-8').replace(/^\uFEFF/, '')) : [];
        const base = saved.length ? saved : null;   // 비어 있으면 첫 동기화로 본다.
        const merged = mergeTable({ local, sheet, base });
        if (merged.rows) await write(merged.rows);
        if (merged.changes.length) await request(target, { name, key: KEY, header: local[0], changes: merged.changes });
        const [header, ...rows] = merged.table;
        mkdirSync(baseDir, { recursive: true });
        replaceFile(baseFile, toCsv(header, rows.map(row => Object.fromEntries(header.map((column, i) => [column, row[i]])))));
        if (!base) status.conflicts[name] = merged.conflicts;
        status.rows[name] = (merged.rows ?? local.slice(1)).length;
    }

    // again: 바뀌지 않은 파일도 다시 보낸다. 실패하면 나중에 다시 시도한다.
    async function sync(again = false) {
        clearTimeout(timer);
        timer = null;
        running = running.then(() => push(again)).then(() => {
            Object.assign(status, { time: new Date().toLocaleString('sv-SE'), error: '' });
        }, (err) => {
            status.error = err.message;
            console.error(err.message);
            schedule(RETRY);
        });
        await running;
        return report();
    }

    function schedule(delay = DELAY) {
        timer ??= setTimeout(() => { if (report().ready) sync(); else timer = null; }, delay);
    }

    // remote: 화면에 보여줄 연결 이름.
    function report() {
        const remote = env().TURSO_URL?.trim() ? 'Turso' : '구글 시트';
        try {
            return { ...status, remote, ready: Boolean(url()) };
        } catch (err) {
            return { ...status, remote, ready: false, error: err.message };
        }
    }

    // Excel 등에서 고친 것도 알 수 있게 파일을 지켜본다. 서버가 꺼져 있던 동안의 변경은 켤 때 보낸다.
    function start() {
        for (const file of [envFile, ...Object.values(files)]) watchFile(file, { interval: 5000 }, () => schedule());
        schedule(5000);
    }

    return { start, sync, report };
}
