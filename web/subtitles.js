// 자막 검사. 두 탭이 함께 쓰며, 한 탭에서 검사한 결과는 같은 품번이면 다른 탭에도 보인다.
// onChecked(품번): 결과가 생긴 품번의 줄을 다시 그린다.
export function createSubtitles({ api, say, job, onChecked }) {
    const results = new Map();   // 품번 → { url, names } 또는 { error }

    // 목록에 붙일 결과. 아직 검사하지 않았으면 빈 문자열
    function note(code) {
        const result = results.get(code);
        if (!result) return '';
        const line = document.createElement('small');
        if (result.error) return Object.assign(line, { className: 'error', textContent: `자막 검사 실패: ${result.error}` });
        line.append(Object.assign(document.createElement('a'), {
            href: result.url, target: '_blank', rel: 'noreferrer', title: result.names.join('\n'),
            className: result.names.length ? 'found' : '',
            textContent: result.names.length ? `자막 ${result.names.length}개` : '자막 없음',
        }));
        return line;
    }

    // again: 이미 검사한 품번도 다시 검사한다.
    async function check(items, again) {
        const codes = [...new Set(items.map(item => item.code))].filter(code => again || !results.get(code)?.names);
        if (!codes.length) return say('이미 모두 검사했습니다. 다시 검사하려면 폴더를 선택하세요.');
        const count = { found: 0, none: 0, failed: 0 };
        await job(async (each) => {
            await each(codes, async (code, label) => {
                say(`${code} 자막 검사 중 (${label})`);
                try {
                    const result = await api('subtitles', { code });
                    results.set(code, result);
                    count[result.names.length ? 'found' : 'none']++;
                } catch (err) {
                    results.set(code, { error: err.message });
                    count.failed++;
                }
                onChecked(code);
            });
            say(`자막 검사: 있음 ${count.found}, 없음 ${count.none}` + (count.failed ? `, 실패 ${count.failed}` : ''), count.failed > 0);
        });
    }

    return { note, check };
}
