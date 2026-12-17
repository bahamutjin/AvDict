// 피드 글을 AI로 정리한다(글 × 배우·품번의 메모·요약·평가 태그). 서버가 켜져 있어야 한다. 멈춰도 다시 실행하면 이어서 한다.
// node scripts/fill-notes.mjs [글 수, 기본 전부]
const total = Number(process.argv[2]) || Infinity;
const time = () => new Date().toTimeString().slice(0, 8);
let done = 0;
let misses = 0;
let drops = 0;
while (done < total) {
    const response = await fetch('http://localhost:4310/api/feed-notes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ limit: Math.min(5, total - done) }),
    }).catch(() => null);
    const result = response ? await response.json().catch(() => null) : null;
    // 연결 실패는 서버 재시작이나 긴 묶음(fetch는 5분까지만 기다림)일 수 있어 30초 뒤 3번까지 다시 한다.
    if (!response && drops < 3) { drops++; console.log(`${time()} 연결 실패, 30초 뒤 다시 합니다(${drops}/3).`); await new Promise(r => setTimeout(r, 30000)); continue; }
    if (!response?.ok || !result) { console.log(`${time()} 서버 오류: ${result?.error ?? '연결 실패'}. 다시 실행하면 이어서 합니다.`); process.exit(1); }
    drops = 0;
    done += result.posts;
    console.log(`${time()} 글 ${result.posts}개, 항목 ${result.items}개 정리(누적 글 ${done})${result.failed.length ? `, 실패 ${result.failed.map(f => f.error).join(' / ')}` : ''}`);
    // 실패한 글은 '실패'로 적히므로 한 번은 넘어가고, 두 묶음 연달아 하나도 못 하면 멈춘다(AI 한도 등).
    misses = result.failed.length && !result.posts ? misses + 1 : 0;
    if (misses >= 2) { console.log(`${time()} 두 번 연달아 정리하지 못해 멈춥니다(AI 사용량 확인).`); process.exit(1); }
    if (!result.posts && !result.failed.length) break;
}
console.log(`${time()} 모두 끝났습니다. 정리한 글 ${done}개`);
