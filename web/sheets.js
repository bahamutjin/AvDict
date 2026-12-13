// 구글 시트 동기화 창. 두 탭이 함께 쓴다.
const $ = (id) => document.getElementById(id);

export function createSheets({ api }) {
    function show({ ready, rows, time, error, sheet }) {
        $('sheetsSetup').open = !ready;
        $('sheetsRun').disabled = !ready;
        const counts = Object.entries(rows).map(([name, count]) => `${name} ${count}줄`).join(', ');
        $('sheetsMessage').textContent = error || (!ready ? '아직 연결하지 않았습니다. 아래 순서대로 한 번만 설정하세요.'
            : time ? `${time}에 동기화했습니다. ${counts}` : '연결했습니다. 곧 자동으로 동기화합니다.');
        $('sheetsMessage').className = error ? 'bad' : '';
        $('sheetsLink').hidden = !sheet;
        if (sheet) $('sheetsLink').href = sheet;
    }

    async function run(name, text) {
        $('sheetsMessage').textContent = text;
        $('sheetsMessage').className = '';
        $('sheetsRun').disabled = true;
        try {
            show(await api(name));
        } catch (err) {
            $('sheetsMessage').textContent = err.message;
            $('sheetsMessage').className = 'bad';
        }
    }

    $('openSheets').onclick = () => {
        $('sheets').showModal();
        run('sheets', '상태를 확인하는 중입니다.');
    };
    $('sheetsRun').onclick = () => run('sheets-sync', '구글 시트로 보내는 중입니다.');
    $('sheetsCopy').onclick = async () => {
        await navigator.clipboard.writeText(await (await fetch('/sheets.gs')).text());
        $('sheetsCopy').textContent = '복사했습니다';
    };
    $('closeSheets').onclick = () => $('sheets').close();
}
