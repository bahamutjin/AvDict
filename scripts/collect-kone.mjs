// 코네 글을 하나씩 모은다. 언제 멈춰도 같은 명령을 다시 실행하면 이어서 한다.
// 사용: node scripts/collect-kone.mjs [목록 주소]   (AvDict 서버가 켜져 있어야 한다)
// 상태 파일 data/kone-collect.json: 글을 읽기 전에 now에 적고, 끝나면 done에 옮긴다. now가 남아 있으면 중간에 끊긴 글이다.
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';

const LIST = 'https://kone.gg/s/pornvideo?q=title%3Altx';
const GAP = 3000;   // 글을 시작하는 간격. 분당 20개를 넘지 않는다.

export const newState = list => ({ list, page: 0, last: 0, queue: [], now: null, done: [], failed: [], noWork: [], retried: false });

// 읽을 글을 차례로 읽는다. 결과: 'done' 끝남, 'stopped' 멈추라고 함, 'human' 사용자가 확인할 일이 있음, 'errors' 연속 3번 실패
export async function drain(state, { read, save, log = () => {}, stopped = () => false, wait = () => {}, time = () => new Date().toISOString() }) {
    let bad = 0;
    // 작품 정보를 넣기 전에 끊겼을 수 있으므로 처음부터 다시 읽는다.
    if (state.now) {
        state.queue = [{ url: state.now.url, again: true }, ...state.queue.filter(item => item.url !== state.now.url)];
        state.now = null;
        save();
    }
    for (;;) {
        if (stopped()) return 'stopped';
        if (!state.queue.length) {
            // 못 읽은 글과 작품 정보를 찾지 못한 글은 끝에 한 번 더 읽는다.
            const rest = [...new Set([...state.failed.map(item => item.url), ...state.noWork])];
            if (state.retried || !rest.length) return 'done';
            Object.assign(state, { retried: true, queue: rest.map(url => ({ url, again: true })), failed: [], noWork: [] });
            save();
        }
        const item = state.queue[0];
        state.now = { url: item.url, start: time() };
        save();
        const began = Date.now();
        try {
            const post = await read(item);
            state.queue.shift();
            state.done.push({ url: item.url, end: time() });
            if (post.codes.length > (post.works?.length ?? 0)) state.noWork.push(item.url);
            bad = 0;
            log(`완료 (남음 ${state.queue.length}) ${post.codes.join()} 이미지 ${post.saved}/${post.images} 작품 ${post.works?.length ?? 0} ${Math.round((Date.now() - began) / 1000)}초`);
        } catch (err) {
            log(`오류 ${item.url} ${err.message}`);
            // 글은 대기열에 그대로 둔다.
            if (/사람 확인|로그인이 필요/.test(err.message)) return 'human';
            state.queue.shift();
            state.failed.push({ url: item.url, error: err.message });
            // 지워진 글은 연속 실패로 세지 않는다.
            if (!/없는 글/.test(err.message)) bad++;
        }
        state.now = null;
        save();
        if (bad >= 3) return 'errors';
        await wait(GAP - (Date.now() - began));
    }
}

async function main() {
    const file = fileURLToPath(new URL('../data/kone-collect.json', import.meta.url));
    const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : newState(process.argv[2] || LIST);
    const save = () => { writeFileSync(`${file}.tmp`, JSON.stringify(state)); renameSync(`${file}.tmp`, file); };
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
    let stop = false;
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop = true; log('지금 글까지 읽고 멈춥니다.'); });

    while (!stop && (!state.last || state.page < state.last)) {
        const page = await post('feed-page', { url: state.list, page: state.page + 1 });
        Object.assign(state, { page: page.page, last: page.lastPage });
        state.queue.push(...page.newOnPage.map(({ url }) => ({ url })));
        save();
        log(`목록 ${state.page}/${state.last}쪽 새 글 ${page.added}`);
        await wait(GAP);
    }
    const result = await drain(state, { read: item => post('feed-post', item), save, log, wait, stopped: () => stop });
    log({
        done: '모두 끝났습니다.', stopped: '멈췄습니다.', errors: '연속 3번 실패해 멈췄습니다.',
        human: 'Chrome에서 사람 확인이나 로그인을 마친 뒤 다시 실행하세요.',
    }[result] + ` 완료 ${state.done.length}, 남음 ${state.queue.length}, 실패 ${state.failed.length}, 작품 정보 없음 ${state.noWork.length}`);
    process.exit({ done: 0, stopped: 0, errors: 1, human: 2 }[result]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
