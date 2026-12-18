// 바쿠사이 스레드 하나의 레스를 모든 쪽에서 읽어 반응 묶음(약 10가지)으로 요약하고 피드 글의 요약에 넣는다.
// 사용: node scripts/bakusai-react.mjs <스레드 주소> [--dry] [--fresh]   (AvDict 서버가 켜져 있어야 한다)
//   --dry: DB와 상태 파일(data/bakusai-react/<tid>.json)을 바꾸지 않고 결과만 보인다.
//   --fresh: 모아 둔 레스 전체를 처음부터 다시 묶는다(사이트에서는 새 레스만 읽는다).
// 다시 실행하면 지난번 마지막 레스 뒤의 쪽만 읽고 새 레스만 AI에 넘긴다.
import { request } from 'node:http';

const PORT = Number(process.env.AVDICT_PORT) || 4310;
const args = process.argv.slice(2);
const url = args.find(arg => !arg.startsWith('--'));
if (!url) {
    console.error('사용: node scripts/bakusai-react.mjs <스레드 주소> [--dry] [--fresh]');
    process.exit(1);
}
const log = line => console.log(new Date().toTimeString().slice(0, 8), line);

// fetch는 응답을 5분까지만 기다리지만, 쪽을 모두 읽고 AI로 묶는 데 그보다 오래 걸린다.
const post = (path, body) => new Promise((resolve, reject) => {
    request(`http://localhost:${PORT}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' } }, async (response) => {
        try { resolve(JSON.parse((await response.setEncoding('utf8').toArray()).join(''))); } catch (err) { reject(err); }
    }).on('error', reject).end(JSON.stringify(body));
});

log(`${url} 읽는 중${args.includes('--dry') ? '(저장하지 않음)' : ''}`);
const data = await post('feed-bakusai-react', { url, dry: args.includes('--dry'), fresh: args.includes('--fresh') });
const errors = [data.error, ...(data.failed ?? []).map(item => item.error), data.reactionError].filter(Boolean);
const reactions = data.summary ? data : data.reactions;
if (reactions) {
    log(`읽은 쪽 ${reactions.pages}, 새 레스 ${reactions.newReplies}, AI 호출 ${reactions.calls}${reactions.cleaned ? `, 정리한 레스 ${reactions.cleaned}` : ''}`);
    console.log(reactions.summary);
}
if (data.empty?.length) log('배우·품번이 없는 스레드라 피드에 넣지 않았습니다.');
for (const { title, reason } of data.filtered ?? []) log(`피드에 넣지 않았습니다: ${title} (${reason})`);
if (errors.length) {
    log(`오류: ${errors.join(' / ')}`);
    if (errors.some(error => /사람 확인/.test(error))) log('Chrome에서 사람 확인을 마친 뒤 다시 실행하세요.');
}
process.exit(errors.some(error => /사람 확인/.test(error)) ? 2 : errors.length ? 1 : 0);
