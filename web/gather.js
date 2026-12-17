// '배우별 모아보기' 탭: 여러 드라이브에 흩어진 작품을 배우별로 보여 주고, 고른 작품을 배우 폴더 하나로 옮긴다.
import { nameOf, parentOf, rootOf, separatorOf } from '/paths.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
};
const sizeText = (bytes) => (bytes >= 1024 ** 4 ? `${(bytes / 1024 ** 4).toFixed(2)}TB` : bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)}GB` : `${Math.ceil(bytes / 1024 ** 2)}MB`);
const sum = (items) => items.reduce((total, { size }) => total + size, 0);
const trimEnd = (path) => path.replace(/[\\/]$/, '');
// 맥에서 /Volumes 밖의 경로는 모두 시동 디스크(/)에 있다.
const driveOf = (path) => trimEnd(rootOf(path)) || (path.startsWith('/') ? '/' : path);
const within = (path, folder) => path.toLowerCase().startsWith(`${trimEnd(folder).toLowerCase()}${separatorOf(folder)}`);
const grade = ({ rating }) => rating.match(/^A+/)?.[0].length ?? 0;
const UNKNOWN = { ja: '', ko: '배우를 모르는 작품', sizes: '', homes: [] };

const VIEWS = {
    all: () => true,
    scattered: ({ ja, drives }) => Boolean(ja) && drives.length > 1,
    folders: ({ ja, folders }) => Boolean(ja) && folders.size > 1,
    copies: ({ items }) => items.some(({ others }) => others.length),
    unknown: ({ ja }) => !ja,
};
const SORTS = {
    count: (a, b) => b.items.length - a.items.length,
    name: () => 0,
    size: (a, b) => b.size - a.size,
    grade: (a, b) => b.best - a.best || b.items.length - a.items.length,
};

// pickFolder(처음 보여줄 폴더): 폴더 선택 창에서 고른 경로
export function createGather({ api, say, job, watchProgress, pickFolder }) {
    let data = { id: 0, places: [], items: [], actors: [] };
    let groups = [];
    let open = null;      // 펼친 배우의 일본어명
    let target = '';      // 모을 폴더
    let added = '';       // 직접 고른 모을 폴더
    let free = null;      // 모을 드라이브의 남은 공간
    let boxes = [];       // 펼친 배우의 작품 선택 칸
    let isBusy = false;

    async function load(request = {}) {
        data = await api('library', request);
        data.items.forEach((item, index) => Object.assign(item, { index, others: [] }));
        for (const [code, items] of Map.groupBy(data.items, item => item.code)) if (code && items.length > 1) merge(items);
        draw();
    }

    // 품번이 같으면 최신 폴더 하나로 합친다. 지울 폴더, 영상이 없는 폴더, 연결이 끊긴 폴더는 뒤로 미룬다.
    function merge(items) {
        const [latest, ...others] = items.sort((a, b) => a.deleted - b.deleted || !a.videos - !b.videos || b.online - a.online || b.time - a.time);
        latest.others = others;
        for (const item of others) {
            item.isOld = true;
            if (!latest.cast.length) latest.cast = item.cast;
            latest.title ||= item.title;
        }
    }

    function group() {
        const words = $('gatherSearch').value.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
        const visible = data.items.filter(item => !item.isOld && !($('gatherNoDeleted').checked && item.deleted));
        const byActor = new Map([...data.actors, UNKNOWN].map(actor => [actor.ja, { ...actor, items: [] }]));
        for (const item of visible) for (const ja of item.cast.length ? item.cast : ['']) byActor.get(ja).items.push(item);
        return [...byActor.values()].filter(({ items }) => items.length).map(actor => ({
            ...actor, size: sum(actor.items), best: Math.max(...actor.items.map(grade)),
            drives: [...Map.groupBy(actor.items, ({ path }) => driveOf(path))].sort(([a], [b]) => a.localeCompare(b)),
            folders: new Set(actor.items.map(({ path }) => parentOf(path))),
        })).filter((actor) => {
            const text = [actor.ko, actor.ja, ...actor.items.flatMap(({ code, title, path, others }) => [code, title, path, ...others.map(other => other.path)])].join('\n').toLowerCase();
            return VIEWS[$('gatherView').value](actor) && words.every(word => text.includes(word));
        }).sort((a, b) => !a.ja - !b.ja || SORTS[$('gatherSort').value](a, b) || a.ko.localeCompare(b.ko, 'ko'));
    }

    function draw() {
        groups = group();
        $('gatherResult').hidden = !data.places.length;
        $('gatherPlaces').replaceChildren(...data.places.map(({ root, time, online, unreadable, count }) => make('li', {},
            make('span', {
                className: online ? '' : 'error',
                textContent: `${root} · 작품 ${count}개 · ${online ? `${time}에 읽음` : `연결 안 됨(${time}에 읽은 목록)`}${unreadable ? ` · 읽지 못한 폴더 ${unreadable}개` : ''}`,
            }),
            make('button', { type: 'button', textContent: '목록에서 빼기', title: '실제 폴더는 그대로 둡니다', onclick: () => removePlace(root) }))));
        const shown = [...new Set(groups.flatMap(({ items }) => items))];
        $('gatherCount').textContent = `배우 ${groups.filter(({ ja }) => ja).length}명, 작품 ${shown.length}개, ${sizeText(sum(shown))}. 여러 드라이브에 흩어진 배우 ${groups.filter(VIEWS.scattered).length}명.`;
        boxes = [];
        $('gatherRows').replaceChildren(...groups.flatMap(actor => (actor.ja === open ? [row(actor), detail(actor)] : [row(actor)])));
        refresh(isBusy);
    }

    function row(actor) {
        const isOpen = actor.ja === open;
        const toggle = make('button', {
            type: 'button', className: 'actor', ariaExpanded: String(isOpen), textContent: `${isOpen ? '▾' : '▸'} ${actor.ko || actor.ja}`,
            onclick: () => {
                open = isOpen ? null : actor.ja;
                added = '';
                choose(isOpen ? '' : homeOf(actor));
            },
        });
        const drives = actor.drives.map(([drive, items]) => make('span', {
            className: 'drive', title: [...new Set(items.map(({ path }) => parentOf(path)))].join('\n'), textContent: `${drive} ${items.length}개`,
        }));
        const copies = actor.items.filter(({ others }) => others.length).length;
        const scores = [...new Set(actor.homes.map(({ score }) => score).filter(Boolean))];
        return make('tr', {},
            make('td', {}, toggle, make('small', { textContent: [actor.ko && actor.ja, actor.sizes].filter(Boolean).join(' · ') })),
            make('td', { textContent: `${actor.items.length}개` }),
            make('td', {}, ...drives),
            make('td', { textContent: sizeText(actor.size) }),
            make('td', {}, 'A'.repeat(actor.best), ...scores.map(textContent => make('small', { textContent }))),
            make('td', { className: copies ? 'error' : '', textContent: copies ? `중복 품번 ${copies}개` : '' }));
    }

    // 작품이 가장 많이 모여 있는 배우 폴더
    const homeOf = ({ homes, items }) => homes.filter(({ online }) => online)
        .map(({ path }) => [path, items.filter(item => within(item.path, path)).length]).sort((a, b) => b[1] - a[1])[0]?.[0] || '';

    async function choose(path) {
        target = path;
        free = null;
        draw();
        if (!path) return;
        const result = await api('space', { path }).catch(() => null);
        if (path !== target || !result) return;
        free = result.free;
        refresh(isBusy);
    }

    // 고른 곳이 이 배우의 폴더면 그대로 쓰고, 아니면 그 안에 배우 폴더를 만든다.
    async function pickTarget(actor) {
        try {
            const path = await pickFolder(target && parentOf(target));
            if (!path || open !== actor.ja) return;
            added = nameOf(path).normalize('NFC').includes(actor.ja) ? path : `${trimEnd(path)}${separatorOf(path)}${actor.folder}`;
            choose(added);
        } catch (err) {
            say(err.message, true);
        }
    }

    function targetBar(actor) {
        const homes = [...new Set([...actor.homes.filter(({ online }) => online).map(({ path }) => path), added].filter(Boolean))];
        const select = make('select', { id: 'gatherTarget', ariaLabel: '모을 폴더', onchange: () => choose(select.value) },
            make('option', { value: '', textContent: homes.length ? '모을 폴더를 고르세요' : '배우 폴더가 없습니다. 모을 위치를 고르세요' }),
            ...homes.map(path => make('option', { value: path, textContent: path + (path === added ? ' (직접 고름)' : '') })));
        select.value = target;
        return make('div', { className: 'bar' }, select,
            make('button', { type: 'button', textContent: '다른 위치 고르기', onclick: () => pickTarget(actor) }),
            make('button', { type: 'button', id: 'gatherRun', className: 'main', onclick: () => gather(actor) }));
    }

    function workRow(actor, item) {
        const placed = target && within(item.path, target);
        const others = item.cast.filter(ja => ja !== actor.ja).map(ja => data.actors.find(a => a.ja === ja).ko || ja);
        const cell = make('td');
        if (actor.ja && item.movable && !placed) {
            // 함께 나온 배우가 있거나 지울 작품은 직접 골라야 옮긴다.
            const box = make('input', { type: 'checkbox', ariaLabel: `${item.code || item.title} 선택`, checked: !others.length && !item.deleted, onchange: () => refresh(isBusy) });
            box.item = item;
            boxes.push(box);
            cell.append(box);
        }
        const notes = [placed && '모을 폴더에 있음', !item.online && '드라이브 연결 안 됨', item.others.length && `같은 품번 ${item.others.length + 1}곳`, !item.videos && '영상 없음',
            item.videos > 1 && `영상 ${item.videos}개`, item.subtitles && '자막 있음', others.length && `함께 나온 배우: ${others.join(', ')}`].filter(Boolean);
        return make('tr', {}, cell,
            make('td', { textContent: item.code }),
            make('td', {}, item.title || nameOf(item.path), make('small', { textContent: item.date })),
            make('td', { textContent: item.rating }),
            make('td', {}, parentOf(item.path), ...item.others.map(other => make('small', {},
                `다른 폴더: ${other.path}${other.online ? '' : ' (연결 안 됨)'} `, openButton(other, '열기')))),
            make('td', { textContent: sizeText(item.size) }),
            make('td', { className: !item.videos || item.others.length || !item.online ? 'error' : '', textContent: notes.join(' / ') }),
            make('td', {}, openButton(item, '폴더 열기')));
    }

    const openButton = (item, textContent) => make('button', {
        type: 'button', textContent, className: item.online ? '' : 'offline',
        onclick: () => api('open', { id: data.id, index: item.index }).catch(err => say(err.message, true)),
    });

    function detail(actor) {
        const works = [...actor.items].sort((a, b) => a.path.localeCompare(b.path, 'ko', { numeric: true })).map(item => workRow(actor, item));
        const head = make('tr', {}, ...['', '품번', '제목', '평가', '위치', '용량', '비고', ''].map(textContent => make('th', { textContent })));
        return make('tr', { className: 'detail' }, make('td', { colSpan: 6 },
            ...(actor.ja ? [targetBar(actor), make('p', { id: 'gatherPlan' })] : []),
            make('table', {}, make('thead', {}, head), make('tbody', {}, ...works))));
    }

    const picked = () => boxes.filter(box => box.checked).map(box => box.item);

    // 버튼과, 옮길 개수·용량·남은 공간 안내를 맞춘다.
    function refresh(busy = false) {
        isBusy = busy;
        $('gatherStop').disabled = !busy;
        for (const button of document.querySelectorAll('#gatherRows .offline')) button.disabled = true;
        const run = $('gatherRun');
        if (!run) return;
        const items = picked();
        // 같은 드라이브에서는 위치만 바뀌므로 공간이 필요 없다.
        const copied = sum(items.filter(({ path }) => driveOf(path) !== driveOf(target)));
        const lacks = Boolean(target) && free !== null && copied >= free;
        run.textContent = `선택한 ${items.length}개 모으기`;
        run.disabled = busy || !target || !items.length || lacks;
        $('gatherPlan').className = lacks ? 'error' : '';
        $('gatherPlan').textContent = !target ? '모을 폴더를 고르면 옮길 용량과 남은 공간을 보여 줍니다.'
            : `선택한 ${items.length}개(${sizeText(sum(items))})를 ${target} 폴더로 옮깁니다.`
                + (copied ? ` 다른 드라이브에서 ${sizeText(copied)}를 복사하고, 확인한 뒤 원본을 지웁니다.` : '')
                + (free === null ? '' : ` ${driveOf(target)} 남은 공간은 ${sizeText(free)}입니다.`)
                + (lacks ? ' 공간이 부족합니다. 선택을 줄이거나 다른 위치를 고르세요.' : '');
    }

    async function gather(actor) {
        const list = picked();
        const to = target;
        const errors = [];
        let done = 0;
        await job(async (each) => {
            await each(list, async (item, label, index) => {
                const name = item.code || item.title;
                say(`${name} 옮기는 중 (${label}). 다른 드라이브로 옮기면 몇 분 걸릴 수 있습니다.`);
                const stopWatching = watchProgress(index, list.length, (moved, total) => (total ? `${sizeText(moved)} / ${sizeText(total)}` : '옮기는 중'));
                try {
                    const { left } = await api('gather', { id: data.id, index: item.index, to });
                    done++;
                    if (left) errors.push(left);
                } catch (err) {
                    errors.push(`${name}: ${err.message}`);
                } finally {
                    stopWatching();
                }
            });
            // 옮긴 곳과 옮겨 온 곳을 다시 읽는다.
            if (done) {
                const roots = data.places.filter(({ root }) => list.some(({ path }) => within(path, root))).map(({ root }) => root);
                await load({ paths: [...roots, to] });
            }
            say(`${actor.ko || actor.ja} 작품 ${list.length}개 중 ${done}개를 ${to} 폴더로 옮겼습니다.${errors.length ? ` 확인할 것 ${errors.length}건: ${errors.join(' / ')}` : ''}`, errors.length > 0);
        });
        choose(to);
    }

    const removePlace = (root) => job(async () => {
        await load({ remove: root });
        say(`${root} 위치를 목록에서 뺐습니다. 실제 폴더는 그대로 있습니다.`);
    });

    const read = (request) => job(async () => {
        say('폴더 이름에서 작품과 배우를 읽는 중입니다.');
        await load(request);
        const merged = data.items.filter(({ isOld }) => isOld).length;
        say(`작품 ${data.items.length - merged}개에서 배우 ${new Set(data.items.flatMap(({ cast }) => cast)).size}명을 찾았습니다.${merged ? ` 품번이 같은 폴더 ${merged}개는 최신 폴더에 합쳐 표시합니다.` : ''} 배우 이름을 누르면 작품이 있는 위치를 보여 줍니다.${data.sheetNote}`);
    });

    $('gatherAll').onclick = () => read({ drives: true });
    for (const id of ['gatherSort', 'gatherView', 'gatherNoDeleted']) $(id).onchange = draw;
    $('gatherSearch').oninput = draw;
    return { scan: (path) => read({ paths: [path] }), show: () => load().catch(err => say(err.message, true)), refresh };
}
