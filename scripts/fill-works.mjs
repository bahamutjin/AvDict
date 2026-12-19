// 피드 글에 나왔는데 작품 정보(일본어 제목)가 없는 품번을, 여러 글에 나온 것부터 하나씩 채운다.
// 사용: node scripts/fill-works.mjs [최대 개수]   (AvDict 서버가 켜져 있어야 한다)
// 상태 파일 data/fill-works.json: 품번을 조회하기 전에 now에 적고, 끝나면 done(찾음)이나 notFound(못 찾음)로 옮긴다.
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';

const GAP = 3000;     // 품번을 시작하는 간격. 분당 20개를 넘지 않는다.
const LIMIT = 1000;   // 최대 개수를 주지 않았을 때

export const newState = codes => ({ queue: codes, now: null, done: [], notFound: [], failed: [] });

// 조회할 품번만 남긴다. 이미 끝낸 품번(찾음·못 찾음·실패)과 서버가 조회하지 않는 FC2를 뺀다(FC2가 이어지면 연속 실패로 멈춤).
export function wanted(codes, state) {
    const tried = new Set([...(state?.notFound ?? []), ...[...(state?.done ?? []), ...(state?.failed ?? [])].map(item => item.code)]);
    return codes.filter(code => !tried.has(code) && !/^FC2-/.test(code));
}

// 대기열의 품번을 차례로 조회한다. 결과: 'done' 끝남, 'stopped' 멈추라고 함, 'human' 사람 확인·로그인이 필요함, 'errors' 연속 3번 실패
export async function run(state, { read, save, log = () => {}, stopped = () => false, wait = () => {} }) {
    let bad = 0;
    // 끊긴 품번은 처음에 다시 조회한다.
    if (state.now) {
        state.queue = [state.now, ...state.queue.filter(code => code !== state.now)];
        state.now = null;
        save();
    }
    while (state.queue.length) {
        if (stopped()) return 'stopped';
        const code = state.queue[0];
        state.now = code;
        save();
        const began = Date.now();
        try {
            const work = await read(code);
            state.queue.shift();
            if (work.found) state.done.push({ code, title: work.title });
            else state.notFound.push(code);
            bad = 0;
            log(`${code} ${work.found ? `찾음 ${work.title}` : '못 찾음'} (남음 ${state.queue.length}) ${Math.round((Date.now() - began) / 1000)}초`);
        } catch (err) {
            log(`${code} 오류 ${err.message}`);
            // 품번은 대기열에 그대로 둔다. 사람 확인은 대신 풀지 않는다.
            if (/사람 확인|로그인이 필요/.test(err.message)) { state.now = null; save(); return 'human'; }
            state.queue.shift();
            state.failed.push({ code, error: err.message });
            bad++;
        }
        state.now = null;
        save();
        if (bad >= 3) return 'errors';
        if (state.queue.length) await wait(GAP - (Date.now() - began));
    }
    return 'done';
}

async function main() {
    const file = fileURLToPath(new URL('../data/fill-works.json', import.meta.url));
    const log = line => console.log(new Date().toTimeString().slice(0, 8), line);
    const wait = ms => new Promise(resolve => setTimeout(resolve, Math.max(ms, 0)));
    // fetch는 응답을 5분까지만 기다리지만, 사람 확인은 10분까지 걸린다.
    const post = async (path, body) => {
        const data = await new Promise((resolve, reject) => {
            request(`http://localhost:4310/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' } }, async (response) => {
                try { resolve(JSON.parse((await response.setEncoding('utf8').toArray()).join(''))); } catch (err) { reject(err); }
            }).on('error', reject).end(JSON.stringify(body));
        });
        if (data.error) throw new Error(data.error);
        return data;
    };
    let state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : null;
    if (state) {
        state.queue = wanted(state.queue, state);
        if (state.now && !wanted([state.now], state).length) state.now = null;
    }
    // 지난번 묶음을 다 했으면 새로 받는다. 찾았거나 못 찾았거나 실패한 품번은 다시 넣지 않는다.
    if (!state || (!state.queue.length && !state.now)) {
        const limit = Number(process.argv[2]) || LIMIT;
        const tried = (state?.done.length ?? 0) + (state?.notFound.length ?? 0) + (state?.failed.length ?? 0);
        const todo = await post('feed-work-todo', { limit: limit + tried });
        const codes = wanted(todo.codes.map(item => item.code), state).slice(0, limit);
        state = { ...newState(codes), done: state?.done ?? [], notFound: state?.notFound ?? [], failed: state?.failed ?? [] };
        log(`조회할 품번 ${state.queue.length}개`);
    }
    const save = () => { writeFileSync(`${file}.tmp`, JSON.stringify(state)); renameSync(`${file}.tmp`, file); };
    save();
    let stop = false;
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop = true; log('지금 품번까지 조회하고 멈춥니다.'); });

    const result = await run(state, { read: code => post('feed-work', { code }), save, log, wait, stopped: () => stop });
    log({
        done: '모두 끝났습니다.', stopped: '멈췄습니다.', errors: '연속 3번 실패해 멈췄습니다.',
        human: 'Chrome에서 사람 확인이나 로그인을 마친 뒤 다시 실행하세요.',
    }[result] + ` 찾음 ${state.done.length}, 못 찾음 ${state.notFound.length}, 실패 ${state.failed.length}, 남음 ${state.queue.length}`);
    process.exit({ done: 0, stopped: 0, errors: 1, human: 2 }[result]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
