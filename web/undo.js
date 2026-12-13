// 이름 변경 되돌리기 창. 두 탭이 함께 쓴다.
import { nameOf, parentOf } from '/paths.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props) => Object.assign(document.createElement(tag), props);

// onUndone: 하나를 되돌릴 때마다 서버가 준 두 탭의 폴더명을 받는다.
export function createUndo({ api, say, job, onUndone }) {
    let renames = [];
    const picked = () => renames.filter(item => item.box.checked);

    function count() {
        const { length } = picked();
        $('undoRun').textContent = `선택한 폴더 ${length}개 되돌리기`;
        $('undoRun').disabled = !length;
        $('undoAll').checked = length > 0 && length === renames.length;
    }

    function addRow(item) {
        item.box = make('input', { type: 'checkbox', onchange: count });
        const text = make('span', { textContent: nameOf(item.path) });
        text.append(make('small', { textContent: `→ ${item.name}` }), make('small', { textContent: `${item.time} · ${parentOf(item.path)}` }));
        const label = document.createElement('label');
        label.append(item.box, text);
        const row = document.createElement('li');
        row.append(label);
        return row;
    }

    async function open() {
        renames = [];
        $('undoList').replaceChildren();
        $('undoMessage').textContent = '바꾼 폴더를 확인하는 중입니다.';
        $('undoAllLabel').hidden = true;
        count();
        $('undo').showModal();
        try {
            const result = await api('renames');
            renames = result.renames;
            $('undoList').replaceChildren(...renames.map(addRow));
            $('undoAllLabel').hidden = !renames.length;
            $('undoMessage').textContent = (renames.length ? '최근에 바꾼 순서입니다. 선택한 폴더를 → 뒤의 이전 이름으로 되돌립니다.' : '되돌릴 이름 변경이 없습니다.')
                + (result.missing ? ` 지금 찾을 수 없는 폴더 ${result.missing}개는 뺐습니다(공유 폴더 연결이 끊겼거나, 이동·삭제했거나, 다른 프로그램에서 이름을 바꾼 경우).` : '');
        } catch (err) {
            $('undoMessage').textContent = err.message;
        }
        count();
    }

    async function run() {
        const list = picked();
        $('undo').close();
        const errors = [];
        let done = 0;
        await job(async (each) => {
            await each(list, async ({ id, name, code }, label) => {
                say(`${code} 폴더명 되돌리는 중 (${label})`);
                try {
                    onUndone(await api('undo', { id, name }));
                    done++;
                } catch (err) {
                    errors.push(`${code}: ${err.message}`);
                }
            });
            say(`폴더 ${list.length}개 중 ${done}개 이름을 되돌렸습니다.` + (errors.length ? ` 실패 ${errors.length}개 (${errors[0]})` : ''), errors.length > 0);
        });
    }

    $('openUndo').onclick = open;
    $('closeUndo').onclick = () => $('undo').close();
    $('undoRun').onclick = run;
    $('undoAll').onchange = ({ target }) => {
        renames.forEach(item => { item.box.checked = target.checked; });
        count();
    };
}
