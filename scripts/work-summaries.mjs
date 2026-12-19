// 글이 여러 개인 작품의 소개·반응 요약을 만든다(작품_요약 표, web/work-summary.js). 서버가 켜져 있어야 한다.
// 사용: node scripts/work-summaries.mjs [--min 3] [--limit N] [--dry]
//   --min: 글이 이만큼 이상인 작품, --limit: 이번에 할 작품 수, --dry: 만들지 않고 대상 수만 센다.
//   다른 포트의 서버(시험 서버)는 PORT로 정한다.
// 글 많은 작품부터 하며, 이미 했고 재료가 그대로인 작품은 서버가 빼 주므로 멈춰도 다시 실행하면 이어서 한다.
import { request } from 'node:http';

const PARALLEL = 2;   // 동시에 만드는 작품 수
const MISSES = 3;     // 연달아 이만큼 실패하면 멈춘다(AI 한도 등)

const args = process.argv.slice(2);
const option = (name, fallback) => {
    const at = args.indexOf(name);
    if (at < 0) return fallback;
    const value = Number(args[at + 1]);
    if (!Number.isSafeInteger(value) || value < 1) { console.error(`${name} 뒤에 1 이상의 정수를 적으세요.`); process.exit(1); }
    return value;
};
const min = option('--min', 3);
const limit = option('--limit', Infinity);
const log = line => console.log(new Date().toTimeString().slice(0, 8), line);

// fetch는 응답을 5분까지만 기다리지만, AI 셋을 차례로 부르면 더 걸릴 수 있다.
async function post(path, body) {
    const data = await new Promise((resolve, reject) => {
        request(`http://localhost:${Number(process.env.PORT) || 4310}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' } }, async (response) => {
            try { resolve(JSON.parse((await response.setEncoding('utf8').toArray()).join(''))); } catch (err) { reject(err); }
        }).on('error', reject).end(JSON.stringify(body));
    });
    if (data.error) throw new Error(data.error);
    return data;
}

const todo = await post('feed-work-summary-todo', { min }).catch(err => { log(`서버 오류: ${err.message}`); process.exit(1); });
log(`글 ${min}개 이상인 작품 ${todo.total}개: 이미 함 ${todo.done}, 내용 있는 글 없음 ${todo.empty}, 할 것 ${todo.codes.length}(AI ${todo.codes.length - todo.excluded}, 규칙으로 거름 ${todo.excluded})`);
if (args.includes('--dry')) process.exit(0);

const queue = todo.codes.slice(0, limit);
const total = queue.length;
const counts = { 저장: 0, 제외: 0, 실패: 0 };
let misses = 0;
let stop = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop = true; log('지금 작품까지 하고 멈춥니다.'); });

async function worker() {
    while (queue.length && !stop) {
        const { code, posts, materials } = queue.shift();
        const began = Date.now();
        let state;
        try {
            const result = await post('feed-work-summary', { code });
            state = result.state + (result.state === '저장' && !result.reaction ? '(반응 없음)' : '');
            counts[state.startsWith('저장') ? '저장' : '제외']++;
            misses = 0;
        } catch (err) {
            state = `실패: ${err.message}`;
            counts.실패++;
            if (++misses >= MISSES) stop = true;
        }
        log(`${counts.저장 + counts.제외 + counts.실패}/${total} ${code} ${state} (글 ${posts}, 재료 ${materials}) ${Math.round((Date.now() - began) / 1000)}초`);
    }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));
log(`${misses >= MISSES ? `연달아 ${MISSES}번 실패해 멈췄습니다(AI 사용량 확인). 다시 실행하면 이어서 합니다.` : queue.length ? '멈췄습니다. 다시 실행하면 이어서 합니다.' : '모두 끝났습니다.'} 저장 ${counts.저장}, 제외 ${counts.제외}, 실패 ${counts.실패}, 남음 ${queue.length}`);
process.exit(misses >= MISSES ? 1 : 0);
