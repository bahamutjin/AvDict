// 구글 시트 대신 Turso(클라우드 SQLite)에 같은 내용을 둔다. web/sheets.gs(doGet, doPost)와 같은 요청을 받아 같은 모양으로 답하므로,
// web/gsheet.js는 보내는 곳만 바꾸면 된다. 시트 하나가 표 하나이고, 시트의 머리글이 표의 열이다(모두 TEXT).
// _r은 줄 순서이며 시트의 줄 번호 대신 쓴다. 열이 실제로 있으므로 Turso 웹 화면에서 표처럼 고칠 수 있다.
// 연결은 HTTP API(POST <주소>/v3/pipeline, 조건 is_autocommit 때문에 Hrana 3)로 하며 추가 패키지가 필요 없다.

// .env의 TURSO_URL을 HTTP 주소로 바꾼다. 자료가 다른 곳으로 나가지 않게 Turso 주소(시험용으로 이 PC의 turso dev)만 받는다.
export function tursoTarget(value) {
    const url = String(value ?? '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (/^(libsql|https):\/\/[\w-]+(\.[\w-]+)*\.turso\.io$/.test(url)) return url.replace(/^libsql:/, 'https:');
    if (/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) return url;
    throw new Error('.env의 TURSO_URL이 Turso 주소(libsql://<DB 이름>-<조직>.turso.io)가 아닙니다.');
}

import { AsyncLocalStorage } from 'node:async_hooks';

// 무료 요금제 한도를 넘지 않게 읽은 행 수를 곳별로 센다. 이름은 서버가 요청마다 붙인다(없으면 '요청 밖').
export const readLabel = new AsyncLocalStorage();
export const readCounts = new Map();
function countReads(results) {
    const steps = results.flatMap(result => result?.step_results ?? [result]);
    const rows = steps.reduce((sum, step) => sum + (Number(step?.rows_read) || 0), 0);
    if (!rows) return;
    const label = readLabel.getStore() ?? '요청 밖(자동 동기화 등)';
    readCounts.set(label, (readCounts.get(label) ?? 0) + rows);
}

const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;
const text = (value) => ({ type: 'text', value: String(value) });
const cell = (value) => (value.type === 'null' ? '' : String(value.value ?? ''));

const stmt = ([sql, args = []]) => ({ sql, args: args.map(text) });
const execute = statement => ({ type: 'execute', stmt: stmt(statement) });
const tableResult = result => ({
    cols: result.cols.map(col => col.name),
    rows: result.rows.map(row => row.map(cell)),
});

async function pipeline(target, token, requests, options, stream, keep = false) {
    if (token && (typeof token !== 'string' || !/^[A-Za-z0-9._~+/-]+=*$/.test(token))) {
        throw new Error('.env의 TURSO_TOKEN 형식을 확인하세요.');
    }
    if (!keep) requests.push({ type: 'close' });
    const send = options.fetch ?? fetch;
    let res;
    try {
        res = await send(`${target}/v3/pipeline`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify({ baton: stream?.baton, requests }),
            signal: AbortSignal.timeout(90000),
        });
    } catch {
        // 전송 오류에는 인증 헤더가 들어갈 수 있다.
        throw new Error('Turso에 연결하지 못했습니다.');
    }
    if (res.status === 401 || res.status === 403) throw new Error('Turso가 토큰을 받지 않습니다. .env의 TURSO_TOKEN을 확인하세요.');
    const result = await res.json().catch(() => null);
    if (!res.ok || !result) throw new Error(`Turso가 응답하지 않습니다(HTTP ${res.status}).`);
    // SQL 오류가 있어도 다음 요청에는 새 baton을 써야 한다.
    if (stream && result.baton) stream.baton = result.baton;
    const results = result.results;
    if (!keep && results?.at(-1)?.response?.type === 'close' && stream) stream.baton = null;
    const failed = results?.find(item => item.type === 'error');
    if (failed) throw new Error(`Turso 오류: ${failed.error?.message ?? '알 수 없음'}`);
    if (keep && (!result.baton || typeof result.baton !== 'string')) throw new Error('Turso 연결을 이어갈 baton이 없습니다.');
    if (!results || requests.some((req, i) => results[i]?.response?.type !== req.type)) throw new Error('Turso 응답이 올바르지 않습니다.');
    const out = results.map(item => item.response.result);
    countReads(out);
    return out;
}

const ok = step => ({ type: 'ok', step });
const not = cond => ({ type: 'not', cond });
const active = not({ type: 'is_autocommit' });
const and = conds => ({ type: 'and', conds });

async function transaction(target, token, name, header, options, prepare) {
    const stream = {};
    const send = (requests, keep) => pipeline(target, token, requests, options, stream, keep);
    async function batch(statements, commit) {
        // 자동으로 되돌려진 뒤에는 다음 문장이 따로 저장되지 않게 한다.
        const steps = statements.map((statement, i) => ({
            stmt: stmt(statement),
            condition: i ? and([active, ok(i - 1)]) : active,
        }));
        const count = steps.length;
        if (commit) {
            steps.push({ stmt: stmt(['COMMIT']), condition: and([active, ...steps.map((_, i) => ok(i))]) });
            steps.push({ stmt: stmt(['ROLLBACK']), condition: not(ok(count)) });
        }
        const [result] = await send([{ type: 'batch', batch: { steps } }], !commit);
        for (let i = 0; i < count + Number(commit); i++) {
            const error = result?.step_errors?.[i];
            if (error || !result?.step_results?.[i]) {
                const action = i === count ? 'COMMIT' : `${i + 1}번째 문장`;
                throw new Error(`Turso ${action} 실패: ${error?.message ?? '실행되지 않았습니다.'}`);
            }
        }
        return result.step_results[count - 1];
    }
    try {
        const start = [['BEGIN IMMEDIATE'], create(name, header), select(name)];
        const [, , table] = await send(start.map(execute), true);
        const { statements, verify, value } = prepare(tableResult(table));
        if (verify) {
            const readback = await batch([...statements, select(name)], false);
            verify(tableResult(readback));
        }
        await batch(verify ? [] : statements, true);
        return value;
    } catch (err) {
        if (stream.baton) await send([execute(['ROLLBACK'])]).catch(() => {});
        throw err;
    }
}

// 시트 내용: 머리글이 첫 줄인 2차원 배열(_r 뺌). 열도 줄도 없으면 빈 배열(시트가 없을 때와 같음).
function grid({ cols, rows }) {
    const keep = cols.map((name, i) => (name === '_r' ? -1 : i)).filter(i => i >= 0);
    const header = keep.map(i => cols[i]);
    if (!header.length && !rows.length) return { header, data: [], ids: [] };
    return { header, data: rows.map(row => keep.map(i => row[i])), ids: rows.map(row => Number(row[cols.indexOf('_r')])) };
}

const create = (name, header = []) => [`CREATE TABLE IF NOT EXISTS ${quote(name)} (_r INTEGER PRIMARY KEY${header.map(title => `, ${quote(title)} TEXT`).join('')})`];
const select = (name) => [`SELECT * FROM ${quote(name)} ORDER BY _r`];

// doGet과 같다: { ok, version, url, rows }.
async function read(target, token, name, options) {
    const [, table] = await pipeline(target, token, [create(name), select(name)].map(execute), options);
    const { header, data } = grid(tableResult(table));
    return header.length || data.length ? [header, ...data] : [];
}

// doPost와 같은 규칙으로 바꿀 문장을 만든다. 두 PC가 함께 쓰지 않게 읽기부터 쓰기까지 한 트랜잭션으로 한다.
// - 열은 제목으로 맞추고 표에 없는 열은 뒤에 붙인다.
// - groups: 첫 열 값이 같은 줄을 묶음으로 보고, 받은 묶음의 줄만 고치거나 추가하며 남는 줄은 지운다.
// - changes: 줄 ID(rowIds)로 줄을 찾아 values의 칸 중 다른 것만 쓰고, 없으면 새 줄로 붙인다. 줄을 지우지 않는다.
export function plan({ header: top, data, ids }, { header, groups, key, changes }, rowIds) {
    const updates = new Map();   // 같은 칸을 두 번 쓰면 나중 값
    const columns = [...top];
    for (const title of header) if (!columns.includes(title)) columns.push(title);
    const added = [];
    const removed = [];
    let changed = 0;
    const set = (r, title, value) => { updates.set(`${ids[r]}\u0000${title}`, [ids[r], title, value]); changed++; };

    if (changes) {
        const k = top.indexOf(key);
        const at = Object.create(null);
        if (k >= 0) rowIds(data.map(row => row[k])).forEach((id, r) => { if (id) at[id] = r; });
        for (const { id, values } of changes) {
            if (!(id in at)) {
                added.push(Object.fromEntries(header.map(title => [title, values[title] || ''])));
                continue;
            }
            for (const title of header) {
                const c = top.indexOf(title);
                if (!(title in values) || (c >= 0 ? data[at[id]][c] : '') === values[title]) continue;
                set(at[id], title, values[title]);
            }
        }
    } else {
        const first = top.indexOf(header[0]);
        const index = Object.create(null);
        data.forEach((row, r) => (index[first >= 0 ? row[first] : ''] ??= []).push(r));
        for (const [group, rows] of Object.entries(groups)) {
            const at = index[group] || [];
            rows.forEach((row, n) => {
                if (n >= at.length) return added.push(Object.fromEntries(header.map((title, i) => [title, row[i] ?? ''])));
                header.forEach((title, i) => {
                    const c = top.indexOf(title);
                    if ((c >= 0 ? data[at[n]][c] : '') !== (row[i] ?? '')) set(at[n], title, row[i] ?? '');
                });
            });
            removed.push(...at.slice(rows.length));
        }
    }
    return { columns: columns.slice(top.length), updates: [...updates.values()], added, removed: removed.map(r => ids[r]), changed };
}

async function write(target, token, body, rowIds, options) {
    const { name, header, groups, key, changes } = body;
    if (!header || !(groups || changes)) throw new Error('AvDict를 최신 버전으로 업데이트하세요.');
    if (changes && !header.includes(key)) throw new Error(`머리글에 ${key} 열이 없습니다.`);
    return transaction(target, token, name, header, options, table => {
        const todo = plan(grid(table), body, rowIds);
        const statements = [];
        const t = quote(name);
        for (const title of todo.columns) statements.push([`ALTER TABLE ${t} ADD COLUMN ${quote(title)} TEXT`]);
        for (const [r, title, value] of todo.updates) statements.push([`UPDATE ${t} SET ${quote(title)} = ? WHERE _r = ?`, [value, r]]);
        for (const row of todo.added) {
            const titles = Object.keys(row);
            statements.push([`INSERT INTO ${t} (${titles.map(quote).join(', ')}) VALUES (${titles.map(() => '?').join(', ')})`, titles.map(title => row[title])]);
        }
        for (const r of todo.removed) statements.push([`DELETE FROM ${t} WHERE _r = ?`, [r]]);
        return { statements, value: { changed: todo.changed, added: todo.added.length, removed: todo.removed.length } };
    });
}

// web/gsheet.js의 request가 부른다. body가 없으면 name 시트를 읽는다.
export async function tursoRequest(target, token, { name, body }, rowIds, options = {}) {
    const url = 'https://app.turso.tech';
    if (!body) return { ok: true, url, rows: await read(target, token, name, options) };
    return { ok: true, url, ...await write(target, token, body, rowIds, options) };
}

// 처음 옮길 때 한 번 쓴다(scripts/sheets-to-turso.mjs). 시트 내용(머리글이 첫 줄인 2차원 배열)을 줄 순서 그대로 빈 표에 넣는다.
// 이미 줄이 있는 표에는 넣지 않는다. 넣은 줄 수를 돌려준다.
export async function tursoImport(target, token, name, [header, ...rows], options = {}) {
    if (!header?.length) return 0;
    const blank = header.findIndex((title, i) => !title || header.indexOf(title) !== i);
    if (blank >= 0) throw new Error(`${name} 시트 ${blank + 1}번째 열의 제목이 비었거나 겹칩니다. 시트에서 고친 뒤 다시 하세요.`);
    return transaction(target, token, name, header, options, table => {
        if (table.rows.length) throw new Error(`Turso의 ${name} 표에 이미 줄이 ${table.rows.length}개 있어 넣지 않았습니다.`);
        const t = quote(name);
        const expected = ['_r', ...header];
        if (table.cols.some((title, i) => title !== expected[i]) || header.includes('_r')) {
            throw new Error(`Turso의 ${name} 표 열이 시트와 다릅니다.`);
        }
        const statements = expected.slice(table.cols.length).map(title => [`ALTER TABLE ${t} ADD COLUMN ${quote(title)} TEXT`]);
        const insert = `INSERT INTO ${t} (${header.map(quote).join(', ')}) VALUES (${header.map(() => '?').join(', ')})`;
        for (const row of rows) statements.push([insert, header.map((_, i) => row[i] ?? '')]);
        const verify = result => {
            const actual = grid(result);
            if (JSON.stringify([actual.header, ...actual.data]) !== JSON.stringify([header, ...rows])) {
                throw new Error(`Turso의 ${name} 표가 시트와 달라 저장하지 않았습니다.`);
            }
        };
        return { statements, verify, value: rows.length };
    });
}

// 한 페이지를 한 번에 보내고 문장별 결과를 돌려준다.
export async function tursoRun(target, token, statements, options = {}) {
    const steps = [{ stmt: stmt(['BEGIN IMMEDIATE']) }];
    for (const statement of [...statements, ['COMMIT']]) {
        steps.push({ stmt: stmt(statement), condition: and([active, ok(steps.length - 1)]) });
    }
    const commit = steps.length - 1;
    steps.push({ stmt: stmt(['ROLLBACK']), condition: and([active, not(ok(commit))]) });
    const [result] = await pipeline(target, token, [{ type: 'batch', batch: { steps } }], options);
    for (let i = 0; i <= commit; i++) {
        const error = result?.step_errors?.[i];
        if (error || !result?.step_results?.[i]) {
            throw new Error(`Turso ${i + 1}번째 문장 실패: ${error?.message ?? '실행되지 않았습니다.'}`);
        }
    }
    return result.step_results.slice(1, commit);
}
