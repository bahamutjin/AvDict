// 원본 표와 변경 이력 설치: node scripts/turso-master.mjs [.env 경로]
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { tursoTarget } from '../web/turso.js';

const names = ['배우정보', '배우정보_변경이력', '작품정보', '작품정보_변경이력'];
const ok = step => ({ type: 'ok', step });
const not = cond => ({ type: 'not', cond });
const active = not({ type: 'is_autocommit' });
const and = conds => ({ type: 'and', conds });

async function apply() {
    const env = parseEnv(readFileSync(process.argv[2] || new URL('../.env', import.meta.url), 'utf8'));
    const target = tursoTarget(env.TURSO_URL);
    const token = env.TURSO_TOKEN?.trim();
    if (!target || !token) throw new Error('.env에 TURSO_URL과 TURSO_TOKEN이 있어야 합니다.');

    async function request(action) {
        const res = await fetch(`${target}/v3/pipeline`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ requests: [action, { type: 'close' }] }),
            signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) throw new Error(`Turso가 응답하지 않습니다(HTTP ${res.status}).`);
        const { results } = await res.json();
        if (results[0].response?.type !== action.type) throw new Error(`Turso 오류: ${results[0].error?.message ?? '알 수 없음'}`);
        return results[0].response.result;
    }

    // 트랜잭션을 열기 전에 동기화 표 유무만 확인한다.
    const schema = await request({
        type: 'execute',
        stmt: { sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('배우 정보', '작품 목록')" },
    });
    const tables = new Set(schema.rows.map(row => row[0].value));
    const statements = readFileSync(new URL('./turso-master.sql', import.meta.url), 'utf8')
        .split(/^-- ;;\s*$/m).map(sql => sql.trim()).filter(sql => {
            const source = sql.match(/^-- 동기화: (.+)/)?.[1];
            return !source || tables.has(source);
        });

    // 쓰기와 건수 확인을 한 번에 보낸다.
    const counts = names.map(name => `SELECT count(*) FROM "${name}"`).join(' UNION ALL ');
    const steps = [{ stmt: { sql: 'BEGIN IMMEDIATE' } }];
    for (const sql of [...statements, counts]) {
        steps.push({ stmt: { sql }, condition: and([active, ok(steps.length - 1)]) });
    }
    const commit = steps.length;
    steps.push({ stmt: { sql: 'COMMIT' }, condition: and([active, ...steps.map((_, i) => ok(i))]) });
    steps.push({ stmt: { sql: 'ROLLBACK' }, condition: not(ok(commit)) });
    const { step_results: results, step_errors: errors } = await request({ type: 'batch', batch: { steps } });
    const failed = errors.find(Boolean);
    if (!results[commit] || failed) throw new Error(`Turso 오류: ${failed?.message ?? 'COMMIT하지 못했습니다.'}`);
    const rows = results[commit - 1].rows;
    const values = names.map((_, i) => rows[i][0].value);
    if (values.some(value => !/^\d+$/.test(value))) throw new Error('건수를 읽지 못했습니다.');
    names.forEach((name, i) => console.log(`${name}: ${values[i]}줄`));
}

try {
    await apply();
} catch (err) {
    // 인증 정보는 출력하지 않는다(메시지는 위에서 만든 것과 SQL 오류뿐).
    console.error(`Turso 정보 표와 변경 이력 설치에 실패했습니다. ${err instanceof TypeError ? '연결하지 못했습니다.' : err.message}`);
    process.exitCode = 1;
}
