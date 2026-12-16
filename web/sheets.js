// 구글 시트 동기화 창. 두 탭이 함께 쓴다.
const $ = (id) => document.getElementById(id);

export function createSheets({ api }) {
    // 이 PC의 첫 동기화에서 값이 달라 덮지 않은 칸. { 시트 이름: [{ ja, nth, column, csv, sheet }] }
    function showConflicts(conflicts = {}) {
        const cells = Object.values(conflicts).flat();
        $('sheetsConflicts').hidden = !cells.length;
        $('sheetsConflictsNote').textContent = `첫 동기화에서 CSV와 시트의 값이 다른 칸 ${cells.length}개는 시트 값을 그대로 두었습니다. `
            + '다음 동기화부터 이 칸에는 CSV 값이 시트에 쓰입니다. 시트 값이 맞으면 CSV를 그 값으로 고치세요. 이 목록은 서버를 끌 때까지 남습니다.';
        $('sheetsConflictRows').replaceChildren(...cells.map(({ ja, nth, column, csv, sheet }) => {
            const row = document.createElement('tr');
            for (const text of [nth ? `${ja} (${nth + 1}번째 줄)` : ja, column, csv, sheet]) row.insertCell().textContent = text;
            return row;
        }));
    }

    // remote: 연결한 곳('구글 시트' 또는 'Turso'). .env에 TURSO_URL이 있으면 Turso다.
    function show({ ready, rows, time, error, sheet, remote, conflicts }) {
        showConflicts(conflicts);
        $('sheetsTitle').textContent = `${remote} 동기화`;
        $('sheetsLink').textContent = `${remote} 열기`;
        $('sheetsSetup').hidden = remote === 'Turso';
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
    $('sheetsRun').onclick = () => run('sheets-sync', '맞추는 중입니다.');
    $('sheetsCopy').onclick = async () => {
        await navigator.clipboard.writeText(await (await fetch('/sheets.gs')).text());
        $('sheetsCopy').textContent = '복사했습니다';
    };
    $('closeSheets').onclick = () => $('sheets').close();
}
