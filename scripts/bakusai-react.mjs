// 바쿠사이 스레드의 레스를 모든 쪽에서 읽어 반응 묶음(약 18가지)과 배우별 평가로 요약하고 피드 글에 넣는다.
// 사용: node scripts/bakusai-react.mjs <스레드 주소...> [--tsv 파일] [--dry] [--fresh]   (AvDict 서버가 켜져 있어야 한다)
//   --tsv: 머리글에 '주소' 열이 있는 TSV의 글을 모두(같은 주소는 한 번) 차례로 처리한다.
//   --dry: DB와 상태 파일(data/bakusai-react/<tid>.json, data/bakusai-redo.json)을 바꾸지 않고 결과만 보인다(AI는 부른다).
//   --fresh: 모아 둔 레스 전체를 처음부터 다시 묶는다(사이트에서는 새 레스만 읽는다). 누구 이야기인지 나누지 않은 예전 요약은 이 옵션이 없어도 다시 묶는다.
// 글이 여러 개이거나 --tsv면 시작·완료를 data/bakusai-redo.json에 적고, 다시 실행하면 끝난 글을 건너뛴다.
// AI 한도 오류나 사람 확인이 나오면 바로 멈춘다(종료 코드 1, 2).
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';

// TSV의 '주소' 열에서 겹치지 않는 주소
export function tsvUrls(text) {
    const [head, ...rows] = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(line => line.split('\t'));
    const at = head?.indexOf('주소') ?? -1;
    if (at < 0) throw new Error("TSV 머리글에 '주소' 열이 없습니다.");
    return [...new Set(rows.map(row => row[at]).filter(Boolean))];
}

export const newState = () => ({ now: null, done: [], failed: [] });

// 응답의 오류 글. 없으면 ''
export const errorOf = data => [data.error, ...(data.failed ?? []).map(item => item.error), data.reactionError].filter(Boolean).join(' / ');
const human = error => /사람 확인|로그인이 필요/.test(error);
const limited = error => /한도|사용량|quota|rate.?limit|usage limit|hit your .*limit|limit reached|\b429\b/i.test(error);

// 글을 차례로 처리한다. 결과: 'done' 모두 함, 'human' 사람 확인, 'limit' AI 한도, 'errors' 연속 3번 실패
export async function redoAll(urls, state, { react, save, log = () => {}, time = () => new Date().toISOString() }) {
    const finished = new Set(state.done.map(item => item.url));
    const todo = urls.filter(url => !finished.has(url));
    log(`글 ${urls.length}개 중 남은 글 ${todo.length}개`);
    let bad = 0;
    for (const [i, url] of todo.entries()) {
        state.now = { url, start: time() };
        state.failed = state.failed.filter(item => item.url !== url);
        save();
        log(`[${i + 1}/${todo.length}] ${url}`);
        const error = await react(url).then(errorOf, err => err.message || String(err));
        // 멈출 때는 now를 남겨 어느 글에서 멈췄는지 알 수 있게 한다. 다시 실행하면 그 글부터 한다.
        if (human(error)) return 'human';
        if (limited(error)) return 'limit';
        state.now = null;
        if (error) state.failed.push({ url, error });
        else state.done.push({ url, end: time() });
        save();
        bad = error ? bad + 1 : 0;
        if (bad >= 3) return 'errors';
    }
    return 'done';
}

async function main() {
    const PORT = Number(process.env.AVDICT_PORT) || 4310;
    const args = process.argv.slice(2);
    const dry = args.includes('--dry');
    const tsv = args.includes('--tsv') ? args[args.indexOf('--tsv') + 1] : '';
    const urls = [...new Set([...args.filter(arg => !arg.startsWith('--') && arg !== tsv), ...(tsv ? tsvUrls(readFileSync(tsv, 'utf-8')) : [])])];
    if (!urls.length) {
        console.error('사용: node scripts/bakusai-react.mjs <스레드 주소...> [--tsv 파일] [--dry] [--fresh]');
        process.exit(1);
    }
    const log = line => console.log(new Date().toTimeString().slice(0, 8), line);

    // fetch는 응답을 5분까지만 기다리지만, 쪽을 모두 읽고 AI로 묶는 데 그보다 오래 걸린다.
    const post = (path, body) => new Promise((resolve, reject) => {
        request(`http://localhost:${PORT}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' } }, async (response) => {
            try { resolve(JSON.parse((await response.setEncoding('utf8').toArray()).join(''))); } catch (err) { reject(err); }
        }).on('error', reject).end(JSON.stringify(body));
    });

    async function react(url) {
        log(`${url} 읽는 중${dry ? '(저장하지 않음)' : ''}`);
        const data = await post('feed-bakusai-react', { url, dry, fresh: args.includes('--fresh') });
        const reactions = data.groups ? data : data.reactions;
        if (reactions) {
            log(`읽은 쪽 ${reactions.pages}, 새 레스 ${reactions.newReplies}, AI 호출 ${reactions.calls}${reactions.cleaned ? `, 정리한 레스 ${reactions.cleaned}` : ''}`);
            console.log(reactions.summary || '(전체 요약 없음)');
            for (const { ja, text } of reactions.actors ?? []) console.log(`\n■ ${ja}\n${text}`);
        }
        for (const { title, reason } of data.filtered ?? []) log(`피드에 넣지 않았습니다: ${title} (${reason})`);
        if (errorOf(data)) log(`오류: ${errorOf(data)}`);
        return data;
    }

    let result;
    if (urls.length === 1 && !tsv) {
        const error = errorOf(await react(urls[0]));
        result = human(error) ? 'human' : error ? 'errors' : 'done';
    } else {
        const file = fileURLToPath(new URL('../data/bakusai-redo.json', import.meta.url));
        const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : newState();
        const save = () => { if (!dry) { writeFileSync(`${file}.tmp`, JSON.stringify(state)); renameSync(`${file}.tmp`, file); } };
        result = await redoAll(urls, state, { react, save, log });
        const finished = new Set(state.done.map(item => item.url));
        log(`완료 ${urls.filter(url => finished.has(url)).length}/${urls.length}, 실패 ${state.failed.length}`);
        for (const { url, error } of state.failed) log(`실패 ${url} ${error}`);
        if (result === 'limit') log('AI 한도에 걸려 멈췄습니다. 한도가 풀린 뒤 같은 명령을 다시 실행하면 이어서 합니다.');
        if (result === 'done' && state.failed.length) result = 'errors';
    }
    if (result === 'human') log('Chrome에서 사람 확인을 마친 뒤 다시 실행하세요.');
    process.exit({ done: 0, limit: 1, errors: 1, human: 2 }[result]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
