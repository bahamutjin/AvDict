// 샘플 폴더의 글 원문을 원문 보관 폴더에 넣는다.
// 사용: node scripts/import-raw.mjs <샘플 폴더> [보관 폴더=data/feed-raw]
// 샘플 폴더의 index.json: [{ url, file }] (file은 샘플 폴더 기준 경로)
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRawStore } from '../web/feed-raw.js';

const [samples, dir = 'data/feed-raw'] = process.argv.slice(2);
if (!samples) {
    console.error('사용: node scripts/import-raw.mjs <샘플 폴더> [보관 폴더=data/feed-raw]');
    process.exit(1);
}
const store = createRawStore(dir);
let saved = 0, skipped = 0;
for (const { url, file } of JSON.parse(await readFile(join(samples, 'index.json'), 'utf8'))) {
    await store.save(url, await readFile(join(samples, file), 'utf8'));
    if (await store.has(url)) saved++;
    else skipped++;   // 코네 글처럼 남기지 않는 주소
}
console.log(`넣은 글 ${saved}개, 건너뛴 글 ${skipped}개`);
