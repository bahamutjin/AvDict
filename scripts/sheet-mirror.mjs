// AvDict DB(Turso)의 최신 자료를 구글 시트에 내보내고, 포털 탭은 data/feed/_portal/portal.json에도 쓴다(web/sheet-mirror.js). 서버 없이 .env를 읽어 바로 한다.
// 사용: node scripts/sheet-mirror.mjs [--dry]
//   --dry: 시트와 portal.json을 바꾸지 않고 탭별 새 줄·바뀔 줄·같은 줄 수만 센다. 시트 내용은 data/backup/sheets-YYYYMMDD/에 남는다.
//   AVDICT_ENV로 .env 위치, AVDICT_DATA로 data 위치를 바꾼다(기본: .env 옆 data).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mirrorSheets } from '../web/sheet-mirror.js';

const envFile = process.env.AVDICT_ENV || fileURLToPath(new URL('../.env', import.meta.url));
const dataDir = process.env.AVDICT_DATA || join(dirname(envFile), 'data');
const dry = process.argv.includes('--dry');

try {
    const result = await mirrorSheets({ envFile, dataDir, dry });
    console.log(`${dry ? '시험(시트 바꾸지 않음)' : '내보냄'} ${result.time}`);
} catch (err) {
    console.error(`시트 내보내기 실패: ${err.message}`);
    process.exitCode = 1;
}
