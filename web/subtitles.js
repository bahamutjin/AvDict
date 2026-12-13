// 자막 검사. 두 탭이 함께 쓴다. 사이트 검색 결과는 품번이 같으면 두 탭에 함께 보인다.
// 폴더 검사 결과는 각 탭이 item.subtitles에 { files } 또는 { error }로 보관한다.
// onChecked(품번, 서버 응답): 두 탭이 폴더 검사 결과를 받아 그 품번의 줄을 다시 그린다.
export function createSubtitles({ api, say, job, onChecked }) {
    const sites = new Map();   // 품번 → { url, names(검색했을 때만), checked: 검색한 날짜, error }
    const make = (tag, props) => Object.assign(document.createElement(tag), props);

    const isDone = ({ code, subtitles }) => Boolean(subtitles?.files && (subtitles.files.length || sites.get(code)?.names));

    function folderNote({ error, files }) {
        if (error) return make('span', { className: 'error', textContent: `폴더를 읽지 못함 (${error})` });
        return make('span', {
            className: files.length ? 'found' : '', title: files.join('\n'),
            textContent: files.length ? `폴더에 자막 ${files.length}개` : '폴더에 자막 없음',
        });
    }

    function siteNote({ url, names, checked, error }) {
        if (error) return make('span', { className: 'error', textContent: `사이트 검사 실패: ${error}` });
        return make('a', {
            href: url, target: '_blank', rel: 'noreferrer', title: (names || []).join('\n'),
            className: names?.length ? 'found' : '',
            textContent: !names ? '사이트에서 찾기'
                : `${names.length ? `사이트에 자막 ${names.length}개` : '사이트에 자막 없음'} (${checked.slice(5)} 검사)`,
        });
    }

    // 목록에 붙일 결과. 아직 검사하지 않았으면 빈 문자열
    function note({ code, subtitles }) {
        const site = sites.get(code);
        if (!subtitles && !site) return '';
        const line = document.createElement('small');
        if (subtitles) line.append(folderNote(subtitles));
        if (subtitles && site) line.append(' · ');
        if (site) line.append(siteNote(site));
        return line;
    }

    // again: 이미 검사한 폴더도 다시 검사한다.
    async function check(items, scanId, again) {
        const targets = items.filter(item => again || !isDone(item));
        if (!targets.length) return say('이미 모두 검사했습니다. 다시 검사하려면 폴더를 선택하세요.');
        const first = [...new Map(targets.map(item => [item.code, item])).values()];   // 같은 품번은 한 번에 검사한다.
        const count = { folder: 0, site: 0, none: 0, failed: 0 };
        await job(async (each) => {
            await each(first, async ({ code, index }, label) => {
                say(`${code} 자막 검사 중 (${label})`);
                try {
                    const { site, ...folders } = await api('subtitles', { scanId, index, again });
                    sites.set(code, site);
                    onChecked(code, folders);
                } catch (err) {
                    sites.set(code, { error: err.message });
                    onChecked(code, {});
                }
                for (const { subtitles } of targets.filter(item => item.code === code)) {
                    const { names, error } = sites.get(code);
                    if (subtitles?.files?.length) count.folder++;
                    else if (error || !subtitles?.files) count.failed++;
                    else count[names.length ? 'site' : 'none']++;
                }
            });
            say(`자막 검사: 폴더에 있음 ${count.folder}, 사이트에만 있음 ${count.site}, 없음 ${count.none}`
                + (count.failed ? `, 실패 ${count.failed}` : ''), count.failed > 0);
        });
    }

    // 폴더를 불러올 때 서버가 준, 전에 저장한 검색 결과를 쓴다.
    const load = (saved) => Object.entries(saved).forEach(([code, site]) => sites.set(code, site));

    return { note, check, load };
}
