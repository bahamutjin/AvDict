// 구글 시트의 작업 이력, 작품 목록, 배우 정보를 Turso로 처음 한 번 옮긴다. 순서는 docs/turso-migration-plan.md 4장.
// 쓰기: node scripts/sheets-to-turso.mjs [.env 경로]   (기본: 이 저장소의 .env)
// .env에 SHEETS_URL, TURSO_URL, TURSO_TOKEN이 모두 있어야 한다. Turso에 이미 줄이 있는 표는 건너뛴다.
// 내용은 화면에 쓰지 않고 줄 수만 쓴다.
import { readFileSync } from 'fs';
import { parseEnv } from 'util';
import { fileURLToPath } from 'url';
import { rowIds } from '../web/gsheet.js';
import { tursoImport, tursoRequest, tursoTarget } from '../web/turso.js';

const NAMES = ['작업 이력', '작품 목록', '배우 정보'];
const envFile = process.argv[2] || fileURLToPath(new URL('../.env', import.meta.url));
const env = parseEnv(readFileSync(envFile, 'utf-8'));
const sheetsUrl = env.SHEETS_URL?.trim();
const target = tursoTarget(env.TURSO_URL);
const token = env.TURSO_TOKEN;
if (!sheetsUrl || !target || !token) {
    console.error(`${envFile}에 SHEETS_URL, TURSO_URL, TURSO_TOKEN이 모두 있어야 합니다.`);
    process.exit(1);
}

let failed = false;
for (const name of NAMES) {
    try {
        const res = await fetch(`${sheetsUrl}?name=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(90000) });
        const sheet = await res.json();
        if (!sheet.ok) throw new Error(`구글 시트 읽기 실패: ${sheet.error}`);
        const added = await tursoImport(target, token, name, sheet.rows);
        const { rows } = await tursoRequest(target, token, { name }, rowIds);
        const same = JSON.stringify(rows) === JSON.stringify(sheet.rows);
        console.log(`${name}: 시트 ${Math.max(sheet.rows.length - 1, 0)}줄 → Turso ${added}줄 넣음, 저장 후 다시 읽어 비교 ${same ? '같음' : '다름!'}`);
        if (!same) failed = true;
    } catch (err) {
        console.error(`${name}: ${err.message.replaceAll(token, '[숨김]')}`);
        failed = true;
    }
}
process.exit(failed ? 1 : 0);
