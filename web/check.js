// '정리한 폴더 점검' 탭: 폴더명에 빠진 배우명·쓰리사이즈를 채우고, 사진이 없는 폴더에 사진만 저장한다.
import { completeName, nameProblem, peopleIn, refreshName, usage } from '/naming.js';
import { nameOf } from '/paths.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props) => Object.assign(document.createElement(tag), props);
// FC2는 배우 자료와 사진을 주는 사이트가 없다. 배우를 이미 알면 이름은 채울 수 있다.
const isFc2 = (item) => item.code.startsWith('FC2');
const hasAlias = (item) => Object.keys(item.aliases).length > 0;
const lacksName = (item) => item.noActress || item.noSizes.length > 0 || hasAlias(item);
const canFill = (item) => lacksName(item) && !(isFc2(item) && item.noActress && !item.known);
const canSave = (item) => !item.hasImages && !isFc2(item);
const FILTERS = {
    all: (item) => item.censored || lacksName(item) || !item.hasImages,
    every: () => true,
    actress: (item) => item.noActress,
    sizes: (item) => item.noSizes.length > 0,
    alias: hasAlias,
    censored: (item) => item.censored,
    images: (item) => !item.hasImages,
    // 자막은 검사해야 알 수 있으므로 검사하지 않은 폴더도 보여 준다.
    subtitles: (item) => !item.subtitles?.files?.length,
};

export function createCheck({ api, apiWithLogin, say, job, watchProgress, subtitles }) {
    let items = [];
    let scanId = 0;

    const shown = () => items.filter(item => item.row && !item.row.hidden);
    const picked = () => shown().filter(item => item.box.checked);
    // 선택한 폴더가 있으면 그것만, 없으면 목록에 보이는 폴더 전부
    const targets = () => (picked().length ? picked() : shown());
    const ready = () => shown().filter(item => item.apply.checked);
    const currentName = (item) => nameOf(item.folder);

    // 작업이 끝나거나 선택이 바뀔 때마다 버튼 상태를 맞춘다.
    function refresh(busy = false) {
        if (!busy) items.forEach(item => item.row && updateName(item));
        const names = targets().filter(canFill).length;
        const images = targets().filter(canSave).length;
        const count = ready().length;
        $('checkFind').textContent = `빠진 배우명·사이즈 찾기 (${names})`;
        $('checkImages').textContent = `사진만 저장 (${images})`;
        $('checkRename').textContent = `이름 ${count}개 변경`;
        $('checkSubtitles').textContent = `자막 검사 (${targets().length})`;
        $('checkSubtitles').disabled = busy || !targets().length;
        const censored = targets().filter(item => item.censored).length;
        $('checkCensored').textContent = `검열된 제목 다시 번역 (${censored})`;
        $('checkCensored').disabled = busy || !censored;
        $('checkAgain').textContent = picked().length ? `다시 조회 (${picked().length})` : '다시 조회 (폴더 선택)';
        $('checkAgain').disabled = busy || !picked().length;
        $('checkFind').disabled = busy || !names;
        $('checkImages').disabled = busy || !images;
        $('checkRename').disabled = busy || !count;
        $('checkStop').disabled = !busy;
        const visible = shown();
        $('checkAll').checked = visible.length > 0 && picked().length === visible.length;
        $('checkPicked').textContent = picked().length ? `${picked().length}개 선택. 선택한 폴더만 작업합니다.`
            : `${visible.length}개 표시. 선택하지 않으면 표시된 폴더 전부를 작업합니다.`;
    }

    function updateName(item) {
        const name = item.field.value.normalize('NFC').replace(/\s+/g, ' ').trim();
        const problem = name && name !== currentName(item) ? nameProblem(item.code, name, true) : '';
        item.newName = name;
        item.apply.disabled = !name || name === currentName(item) || Boolean(problem);
        if (item.apply.disabled) item.apply.checked = false;
        item.length.textContent = name ? `${Math.ceil(usage(name) * 100)}% · ${name.length}자${problem && ` · ${problem}`}` : '';
        item.length.className = problem ? 'error' : '';
    }

    // 찾은 정보로 새 이름을 만든다. 바뀌는 것이 없으면 칸을 숨긴다.
    function suggest(item, sizes, actress) {
        const name = completeName(currentName(item), sizes, actress, item.aliases);
        return propose(item, name, name !== completeName(currentName(item), {}));
    }

    function propose(item, name, changed) {
        item.field.value = changed ? name : '';
        item.nameBox.hidden = !changed;
        item.apply.disabled = false;
        item.apply.checked = changed;
        updateName(item);
        return changed;
    }

    function draw(item) {
        item.folderCell.replaceChildren(item.folder, subtitles.note(item));
        const missing = [item.noActress && '배우명', (item.noActress || item.noSizes.length > 0) && '쓰리사이즈', hasAlias(item) && '대표 이름 아님', item.censored && '검열된 제목', !item.hasImages && '사진'].filter(Boolean);
        item.missing.textContent = missing.join(', ') || '없음';
        item.missing.className = missing.length ? 'error' : 'found';
        item.note.textContent = item.message || (isFc2(item) ? 'FC2는 자동으로 찾을 수 없음' : '');
        item.note.className = item.failed ? 'error' : '';
    }

    function applyFilter() {
        const test = FILTERS[$('checkFilter').value];
        const noDeleted = $('checkNoDeleted').checked;
        for (const item of items) {
            // 방금 처리한 폴더는 결과를 볼 수 있게 남겨 둔다.
            item.row.hidden = (noDeleted && /\[삭제\]/.test(item.folder)) || !(test(item) || item.done);
            if (item.row.hidden) item.box.checked = false;
        }
        refresh();
    }

    function addRow(item) {
        item.row = document.createElement('tr');
        item.box = make('input', { type: 'checkbox', ariaLabel: `${item.folder} 선택`, onchange: () => refresh() });
        item.row.insertCell().append(item.box);
        item.folderCell = item.row.insertCell();
        item.missing = item.row.insertCell();
        item.apply = make('input', { type: 'checkbox', disabled: true, onchange: () => refresh() });
        item.field = make('textarea', { rows: 2, spellcheck: false, ariaLabel: `${item.folder} 새 이름` });
        item.field.oninput = () => {
            updateName(item);
            if (!item.apply.disabled) item.apply.checked = true;
            refresh();
        };
        item.length = document.createElement('small');
        const label = make('label', { textContent: ' 이 이름으로 변경' });
        label.prepend(item.apply);
        item.nameBox = make('div', { hidden: true });
        item.nameBox.append(item.field, label, item.length);
        item.row.insertCell().append(item.nameBox);
        item.note = item.row.insertCell();
        draw(item);
        return item.row;
    }

    async function scan(path) {
        await job(async () => {
            say('정리한 폴더와 사진을 확인하는 중입니다.');
            const result = await api('check', { path });
            $('path').value = result.root;
            scanId = result.id;
            subtitles.load(result.subtitleSites);
            items = result.items.map((item, index) => ({ ...item, index }));
            $('checkRows').replaceChildren(...items.map(addRow));
            $('checkResult').hidden = false;
            const count = (test) => items.filter(test).length;
            say(`정리한 폴더 ${items.length}개: 배우명 없음 ${count(FILTERS.actress)}, 쓰리사이즈 없음 ${count(FILTERS.sizes)}, 사진 없음 ${count(FILTERS.images)}, 대표 이름 아님 ${count(FILTERS.alias)}, 검열된 제목 ${count(FILTERS.censored)}.`
                + (result.others ? ` 아직 정리하지 않은 폴더 ${result.others}개는 제외했습니다.` : '')
                + (result.unreadable.length ? ` 읽지 못한 폴더 ${result.unreadable.length}개.` : '') + result.historyNote + result.sheetNote);
        });
        applyFilter();
    }

    // 이름에 배우가 없으면 품번으로 배우를 찾는다. avdbs, av-wiki, 다른 작품 사이트 순서로 찾는다.
    async function findActress(code) {
        const result = await api('lookup', { code });
        if (result.status !== 'found') throw new Error(result.message || '품번을 찾을 수 없음');
        const known = ({ cast }) => cast.find(actress => actress.ko);
        if (known(result) && !result.needsName) return known(result);
        const found = await apiWithLogin('actresses', { code });
        if (known(found)) return known(found);
        // av-wiki에 접속하지 못해도 다음 사이트에서 찾는다.
        const onWiki = await apiWithLogin('wiki', { code }).catch(() => ({ cast: [] }));
        if (known(onWiki)) return known(onWiki);
        const more = await apiWithLogin('more', { code });
        const actress = known(more);
        if (!actress && more.cast.length) throw new Error(`일본어명 ${more.cast[0].ja}만 찾음`);
        return actress && { ...actress, guessed: more.guessed };
    }

    async function find() {
        const list = targets().filter(canFill);
        const sizes = {};   // 같은 배우는 한 번만 찾는다.
        const sizesOf = async (ja, known) => {
            if (!(ja in sizes)) sizes[ja] = known || (await apiWithLogin('sizes', { ja })).sizes || '';
            return sizes[ja];
        };
        let done = 0;
        await job(async (each) => {
            await each(list, async (item, label) => {
                say(`${item.code} 배우명·사이즈 찾는 중 (${label}). Chrome에 사람 확인이 뜨면 눌러 주세요.`);
                Object.assign(item, { message: '', failed: false, done: true });
                const notes = [];
                let actress;
                try {
                    if (item.noActress) {
                        // 배우 자료에 있는 배우를 먼저 쓰고, 없을 때만 검색한다.
                        actress = item.known || await findActress(item.code);
                        if (!actress) throw new Error('배우명을 찾지 못함');
                    }
                    if (actress?.guessed) notes.push(`한국어명 '${actress.ko}'은(는) AI가 발음으로 적은 이름이니 확인하세요`);
                    for (const person of actress ? [actress] : item.noSizes) {
                        const found = await sizesOf(person.ja, person.sizes)
                            .catch(err => { notes.push(`${person.ja}: ${err.message}`); return null; });
                        if (found === '') notes.push(`${person.ja} 쓰리사이즈를 찾지 못함`);
                    }
                } catch (err) {
                    notes.push(err.message);
                }
                const known = Object.fromEntries(Object.entries(sizes).filter(([, value]) => value));
                const changed = suggest(item, known, actress);
                if (hasAlias(item) && !Object.values(item.aliases).every(({ ja }) => item.newName.includes(`#${ja}`))) {
                    notes.push('폴더명의 한국어명이 등록된 이름과 달라 대표 이름으로 바꾸지 못함');
                }
                if (changed) {
                    done++;
                    notes.unshift('새 이름을 확인하세요');
                }
                Object.assign(item, { message: notes.join(' / '), failed: !item.newName });
                draw(item);
            });
            say(`${list.length}개 중 ${done}개의 빠진 정보를 찾았습니다. 새 이름을 확인한 뒤 변경하세요.`);
        });
    }

    // 선택한 폴더를 저장된 결과 없이 처음부터 다시 찾는다. 이미 정보가 다 있는 폴더도 한다.
    async function findAgain() {
        const list = picked();
        const withTitle = $('checkTitle').checked;
        const sized = new Set();   // 같은 배우의 쓰리사이즈는 한 번만 찾는다.
        let done = 0;
        let changes = 0;
        await job(async (each) => {
            await each(list, async (item, label) => {
                const { code } = item;
                say(`${code} 다시 조회 중 (${label}). Chrome에 사람 확인이 뜨면 눌러 주세요.`);
                Object.assign(item, { message: '', failed: false, done: true });
                const notes = [];
                // 하나가 실패해도 나머지는 계속 찾고, 이유를 남긴다.
                const attempt = (work) => work.catch((err) => { notes.push(err.message); return null; });
                try {
                    const result = await api('lookup', { code, again: true });
                    if (result.status !== 'found') throw new Error(result.message || '품번을 찾을 수 없음');
                    let actress;
                    if (!isFc2(item)) {
                        const found = await attempt(apiWithLogin('actresses', { code, again: true }));
                        actress = (found ?? result).cast.find(({ ko }) => ko) || await attempt(findActress(code));
                        if (!actress) notes.push('배우명을 찾지 못함');
                        if (actress?.guessed) notes.push(`한국어명 '${actress.ko}'은(는) AI가 발음으로 적은 이름이니 확인하세요`);
                    }
                    const inName = peopleIn(currentName(item)).map(({ ja }) => ja);
                    for (const ja of new Set([actress?.ja, ...(inName.length > 1 ? inName : [])].filter(Boolean))) {
                        if (!sized.has(ja) && await attempt(apiWithLogin('sizes', { ja }))) sized.add(ja);
                    }
                    const title = withTitle ? await attempt(api('translate', { code, again: true })) : null;
                    const people = await api('people');
                    const main = people.find(({ ja }) => ja === actress?.ja);
                    const updated = refreshName(currentName(item), code, { titleKo: title?.titleKo, actress: main ? { ...actress, sizes: main.sizes } : actress ?? null, people });
                    notes.push(...updated.notes);
                    const changed = propose(item, updated.name, updated.name !== currentName(item));
                    if (inName.length === 1 && actress && actress.ja !== inName[0] && changed) notes.unshift(`배우가 ${inName[0]}에서 ${actress.ja}(으)로 달라짐`);
                    notes.unshift(changed ? '다시 조회함. 새 이름을 확인하세요' : '다시 조회함. 바뀐 내용 없음');
                    done++;
                    if (changed) changes++;
                } catch (err) {
                    notes.push(err.message);
                    item.failed = true;
                }
                item.message = notes.join(' / ');
                draw(item);
            });
            say(`폴더 ${list.length}개 중 ${done}개를 다시 조회했고, ${changes}개는 이름이 달라졌습니다.${changes ? ' 새 이름을 확인한 뒤 변경하세요.' : ''}`, done < list.length);
        });
    }

    // 제목에서 ●로 가린 단어를 되살려 다시 번역한다. 제목만 바꾸고 배우와 평가는 그대로 둔다.
    async function retranslate() {
        const list = targets().filter(item => item.censored);
        let done = 0;
        await job(async (each) => {
            const people = await api('people');
            await each(list, async (item, label) => {
                const { code } = item;
                say(`${code} 검열된 제목 다시 번역하는 중 (${label}). Chrome에 사람 확인이 뜨면 눌러 주세요.`);
                Object.assign(item, { message: '', failed: false, done: true });
                try {
                    const { titleKo, stillCensored } = await api('translate', { code, again: true });
                    const { name, notes } = refreshName(currentName(item), code, { titleKo, people });
                    const changed = propose(item, name, name !== currentName(item));
                    if (stillCensored) notes.unshift('번역에 가린 글자가 남음. 새 이름을 직접 고치세요');
                    item.message = [changed ? '다시 번역함. 새 이름을 확인하세요' : '다시 번역함. 바뀐 내용 없음', ...notes].join(' / ');
                    if (changed) done++;
                    item.censored = stillCensored || (item.censored && !changed && /[●○◯〇＊■]/.test(item.folder));
                } catch (err) {
                    Object.assign(item, { message: err.message, failed: true });
                }
                draw(item);
            });
            say(`검열된 제목 ${list.length}개 중 ${done}개의 새 이름을 만들었습니다. 확인한 뒤 변경하세요.`, done < list.length);
        });
    }

    async function rename() {
        const list = ready();
        let done = 0;
        await job(async (each) => {
            await each(list, async (item, label) => {
                say(`${item.code} 폴더명 변경 중 (${label})`);
                try {
                    const { root, folders, missing } = await api('rename', { scanId, index: item.index, name: item.newName, keep: true });
                    items.forEach(i => { i.folder = folders[i.index]; });
                    Object.assign(item, missing, { message: '이름 변경 완료', failed: false, done: true });
                    item.nameBox.hidden = true;
                    item.field.value = '';
                    $('path').value = root;
                    done++;
                } catch (err) {
                    Object.assign(item, { message: err.message, failed: true });
                    item.apply.checked = false;
                }
                items.forEach(draw);
            });
            say(`폴더 ${list.length}개 중 ${done}개 이름을 변경했습니다.`, done < list.length);
        });
    }

    async function saveImages() {
        const list = targets().filter(canSave);
        let done = 0;
        await job(async (each) => {
            await each(list, async (item, label, index) => {
                say(`${item.code} 사진 저장 중 (${label}). Chrome에 사람 확인이 뜨면 눌러 주세요.`);
                const stopWatching = watchProgress(index, list.length);
                try {
                    const { cover, screenshots, error } = await apiWithLogin('images', { scanId, index: item.index });
                    const failed = [...cover.failed, ...(screenshots?.failed || [])];
                    const count = cover.saved + cover.existing + (screenshots ? screenshots.saved + screenshots.existing : 0);
                    item.hasImages = count > 0;
                    if (count) done++;
                    Object.assign(item, {
                        message: [count ? `사진 ${count}장` : '저장한 사진 없음', error, failed.length && `${failed.length}장 실패 (${failed[0]})`].filter(Boolean).join(' / '),
                        failed: !count || failed.length > 0 || Boolean(error),
                    });
                } catch (err) {
                    Object.assign(item, { message: err.message, failed: true });
                } finally {
                    stopWatching();
                }
                item.done = true;
                draw(item);
            });
            say(`폴더 ${list.length}개 중 ${done}개에 사진을 저장했습니다.`, done < list.length);
        });
    }

    $('checkFind').onclick = find;
    $('checkAgain').onclick = findAgain;
    $('checkCensored').onclick = retranslate;
    $('checkRename').onclick = rename;
    $('checkImages').onclick = saveImages;
    $('checkSubtitles').onclick = async () => {
        await subtitles.check(targets(), scanId, picked().length > 0);
        applyFilter();
    };
    $('checkFilter').onchange = applyFilter;
    $('checkNoDeleted').onchange = applyFilter;
    $('checkAll').onchange = ({ target }) => {
        shown().forEach(item => { item.box.checked = target.checked; });
        refresh();
    };
    // 다른 탭에서 폴더명이 바뀌면 이 목록의 이름은 옛것이므로 다시 읽게 한다.
    const reset = () => {
        items = [];
        $('checkRows').replaceChildren();
        $('checkResult').hidden = true;
    };
    // 이름을 되돌린 폴더의 이름과 빠진 정보를 고친다.
    const undone = ({ id, folders, missing }) => {
        if (id !== scanId) return;
        for (const item of items) {
            if (item.folder === folders[item.index]) continue;
            Object.assign(item, missing[item.index], { folder: folders[item.index], message: '이름을 되돌림', failed: false, done: true });
            item.nameBox.hidden = true;
            item.field.value = '';
            draw(item);
        }
        applyFilter();
    };
    const subtitlesChecked = (code, { id, folders } = {}) => items.filter(item => item.code === code).forEach((item) => {
        if (id === scanId) item.subtitles = folders[item.index];
        draw(item);
    });
    return { scan, refresh, reset, undone, subtitlesChecked };
}
