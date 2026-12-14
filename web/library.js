// '배우별 모아보기' 탭의 자료. 여러 드라이브의 폴더 이름에서 품번, 제목, 배우를 읽어 배우별로 볼 수 있게 한다.
import { existsSync, readFileSync } from 'fs';
import { readdir, stat } from 'fs/promises';
import { basename, dirname, join } from 'path';
import { fullName, headOf, peopleIn, titleInFolder } from './naming.js';
import { movePath, upperDrive } from './paths.js';
import { replaceFile } from './save.js';
import { actualPath, extractCode, scanFolders } from './scan.js';

const VIDEO = /^(?!\._).*\.(mp4|mkv|avi|wmv|mov|m4v|ts|iso|rmvb|flv|webm)$/i;
const SUBTITLE = /^(?!\._).*\.(srt|smi|ass|ssa|vtt|sub|sup)$/i;

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー・';
// '스즈모리 레무 涼森れむ AAAAA (얼굴9 …)'처럼 #이 없는 배우 폴더
const LEAD = new RegExp(`^([가-힣]+(?: [가-힣]+)?)\\s+([${CJK}]{2,})(?=[\\s(]|$)`, 'u');
// '… 乃木絢愛 노기 아야메'처럼 제목 끝에 적힌 일본어명과 한국어명
const TAIL = new RegExp(`(?<![${CJK}])([${CJK}]{2,})\\s+([가-힣]+ [가-힣]+)\\s*$`, 'u');
const nfc = (path) => basename(path).normalize('NFC');

// 이름이 배우로 시작하는 폴더(배우별로 모아 둔 폴더)면 그 배우: { ja, ko }
export function actorFolder(name) {
    if (extractCode(name)) return null;
    const [person] = peopleIn(name);
    if (person) return person.start === 0 ? { ja: person.ja, ko: name.slice(0, person.end).replace(/\s*#.*$/, '') } : null;
    const lead = name.match(LEAD);
    return lead && { ko: lead[1], ja: lead[2] };
}

// 폴더 경로에서 배우를 찾는다: [{ ja(대표 이름), ko }]. 폴더명의 #이름, 상위 배우 폴더, 제목에 적힌 이름 순서로 본다.
// people: { 일본어명: { ko, main } }
export function actorsIn(path, people) {
    const name = nfc(path);
    const known = Object.keys(people).sort((a, b) => b.length - a.length);
    const named = (list) => [...new Map(list.map(({ ja, ko }) => {
        const main = people[ja]?.main || ja;
        return [main, { ja: main, ko: people[ja]?.ko || ko }];
    })).values()];

    // '#DM' 같은 짧은 영문은 배우 이름이 아니다.
    const written = peopleIn(name).filter(({ ja }) => !/^[A-Za-z]{1,2}$/.test(ja)).map(({ ja, start, end }) => {
        // 'Ayano Purple'처럼 띄어 쓴 이름은 아는 배우에서 찾는다.
        const at = name.indexOf('#', start) + 1;
        const full = people[ja] ? ja : known.find(k => k.startsWith(ja) && name.slice(at).trimStart().startsWith(k));
        // '村上悠華B(…'처럼 이름에 붙은 메모는 뗀다.
        const noted = known.find(k => ja.startsWith(k) && /^[A-Za-z]+$/.test(ja.slice(k.length)) && !/[A-Za-z]$/.test(k));
        return { ja: full || noted || ja, ko: name.slice(start, end).replace(/\s*#.*$/, '') };
    });
    if (written.length) return named(written);

    for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
        const actor = actorFolder(nfc(dir));
        if (actor) return named([actor]);
    }

    // 짧은 이름은 제목의 다른 말과 겹칠 수 있어 세 글자부터 찾는다.
    const inTitle = known.filter(ja => ja.length >= 3 && name.includes(ja)
        && !new RegExp(`[${CJK}A-Za-z]`, 'u').test((name[name.indexOf(ja) - 1] ?? '') + (name[name.indexOf(ja) + ja.length] ?? '')));
    if (inTitle.length) return named(inTitle.map(ja => ({ ja, ko: '' })));
    const tail = name.match(TAIL);
    return tail ? named([{ ja: tail[1], ko: tail[2] }]) : [];
}

// 폴더 안의 용량, 영상 수, 자막 유무. deep이 아니면 바로 안의 파일만 센다.
async function contentsOf(dir, deep = true) {
    const total = { size: 0, videos: 0, subtitles: false, time: await stat(dir).then(({ mtimeMs }) => mtimeMs, () => 0) };
    for (const entry of await readdir(dir, { withFileTypes: true, recursive: deep }).catch(() => [])) {
        if (!entry.isFile()) continue;
        total.size += await stat(join(entry.parentPath, entry.name)).then(({ size }) => size, () => 0);
        if (VIDEO.test(entry.name)) total.videos++;
        if (SUBTITLE.test(entry.name)) total.subtitles = true;
    }
    return total;
}

// 한국어명 앞에 제목의 낱말이 붙을 수 있어, 여러 폴더명에 공통인 뒷부분을 쓴다: '데뷔 사야카', '언니 사야카' → '사야카'
function commonEnd(a, b) {
    const [x, y] = [a.split(' '), b.split(' ')];
    let n = 0;
    while (n < Math.min(x.length, y.length) && x.at(-n - 1) === y.at(-n - 1)) n++;
    return n ? x.slice(-n).join(' ') : a;
}

// 'G:\\'처럼 구분자로 끝나는 드라이브도 그 안의 폴더를 알아본다.
const inside = (path, root) => movePath(path, root.replace(/[\\/]$/, ''), '') !== path;

// file: 마지막으로 읽은 목록. 연결을 끊은 드라이브의 작품도 어디에 있는지 볼 수 있게 남긴다.
// getPeople(): 배우 자료, knownActress(품번, 폴더명): 저장된 배우, titles(): Map(품번 → { title, date })
export function createLibrary(file, { getPeople, knownActress, titles }) {
    // { 읽은 위치: { time, items: [{ code, path, size, videos, subtitles, time(폴더가 바뀐 때) }], homes: [배우 폴더 경로] } }
    const roots = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : {};
    // 겹친 위치를 따로 저장한 예전 목록은 상위 위치만 남긴다.
    for (const root of Object.keys(roots)) if (Object.keys(roots).some(other => other !== root && inside(root, other))) delete roots[root];
    const save = () => replaceFile(file, JSON.stringify(roots));
    let listed = { id: 0, items: [] };   // 화면에 보낸 목록. 번호로 폴더를 고른다.
    let count = 0;

    async function readRoot(path) {
        const { root, items: found, skipped, unreadable } = await scanFolders(path);
        const people = getPeople();
        const items = [];
        for (const { code, path } of found) {
            // 품번 폴더 안에 품번이 같은 폴더가 또 있으면 한 작품이다.
            if (found.some(other => other.code === code && other.path !== path && inside(path, other.path))) continue;
            const contents = await contentsOf(path);
            // 프로그램 폴더에도 품번처럼 보이는 이름이 있다. 영상이나 배우, 한글 제목이 있는 것만 작품으로 본다.
            if (contents.videos || actorsIn(path, people).length || titleInFolder(nfc(path), code, [])) items.push({ code, path, ...contents });
        }
        const homes = actorFolder(nfc(root)) ? [root] : [];
        for (const folder of skipped) {
            const name = basename(folder);
            const isHome = Boolean(actorFolder(name));
            if (!isHome && !peopleIn(name).length) continue;
            const path = await actualPath(join(root, folder));
            if (!path) continue;
            if (isHome) homes.push(path);
            // 품번 없이 배우 이름만 있는 폴더의 영상
            const contents = await contentsOf(path, !isHome);
            if (contents.videos) items.push({ code: '', path, ...contents });
        }
        // 새로 읽은 위치에 들어 있는 예전 위치는 합친다.
        for (const old of Object.keys(roots)) if (old === root || inside(old, root)) delete roots[old];
        roots[root] = { time: new Date().toLocaleString('sv-SE').slice(0, 16), items, homes, unreadable: unreadable.length };
    }

    // 이미 읽은 위치의 하위 폴더를 주면 그 위치 전체를 다시 읽는다.
    async function read(paths) {
        const targets = new Set(paths.map(path => Object.keys(roots).find(root => inside(upperDrive(path), root)) || path));
        for (const path of targets) await readRoot(path);
        // 이번에 읽지 않은 위치에서도 옮기거나 지운 폴더를 뺀다. 연결하지 않은 드라이브는 확인할 수 없어 그대로 둔다.
        for (const [root, saved] of Object.entries(roots)) {
            if (targets.has(root) || !existsSync(root)) continue;
            saved.items = saved.items.filter(({ path }) => existsSync(path));
            saved.homes = saved.homes.filter(path => existsSync(path));
        }
        save();
    }

    function remove(root) {
        delete roots[root];
        save();
    }

    async function list() {
        const people = getPeople();
        const names = Object.entries(people).flatMap(([ja, { ko, from }]) => [ja, ko, from]);
        const works = titles();
        const items = [];
        const actors = new Map();   // 대표 일본어명 → { ja, ko, sizes, homes }
        const actorOf = ({ ja, ko }) => {
            if (!actors.has(ja)) actors.set(ja, { ja, ko: '', sizes: people[ja]?.sizes || '', homes: [] });
            const actor = actors.get(ja);
            actor.ko = people[ja]?.ko || (actor.ko && ko ? commonEnd(actor.ko, ko) : actor.ko || ko);
            return actor;
        };
        listed = { id: ++count, items: [] };
        const places = [];
        for (const [root, { time, items: saved, homes, unreadable }] of Object.entries(roots)) {
            const online = await readdir(root).then(() => true, () => false);
            places.push({ root, time, online, unreadable, count: saved.length });
            for (const path of homes) {
                const name = nfc(path);
                const [{ ja, ko }] = actorsIn(join(path, '_'), people);
                actorOf({ ja, ko }).homes.push({ path: path.normalize('NFC'), online, score: name.match(/\((얼굴[^()]*)\)/)?.[1] || '' });
            }
            for (const item of saved) {
                const name = nfc(item.path);
                let cast = homes.includes(item.path) ? actorsIn(join(item.path, '_'), people) : actorsIn(item.path, people);
                if (!cast.length && item.code) cast = [knownActress(item.code, name.trim())].filter(Boolean);
                cast.forEach(actorOf);
                const { title = '', date = '' } = works.get(item.code) || {};
                listed.items.push(item);
                items.push({
                    code: item.code, path: item.path.normalize('NFC'), size: item.size, videos: item.videos, subtitles: item.subtitles, time: item.time || 0, online,
                    cast: cast.map(({ ja }) => ja), date, rating: headOf(name, ''), deleted: name.includes('[삭제]'),
                    title: (item.code && titleInFolder(name, item.code, names)) || title || (item.code ? '' : name),
                    movable: online && !homes.includes(item.path),
                });
            }
        }
        return {
            id: listed.id, places, items,
            // folder: 배우 폴더를 새로 만들 때 쓸 이름
            actors: [...actors.values()].map(actor => ({ ...actor, folder: fullName('', '', actor) || actor.ja })),
        };
    }

    function itemOf(id, index) {
        const item = id === listed.id && Number.isInteger(index) ? listed.items[index] : null;
        if (!item) throw new Error('목록이 바뀌었습니다. 탭을 다시 열어 주세요.');
        return item;
    }

    // 다른 탭에서 이름을 바꾸거나 폴더를 옮기면 저장한 목록도 따라간다.
    function follow(before, after) {
        for (const root of Object.values(roots)) {
            for (const item of root.items) item.path = movePath(item.path, before, after);
            root.homes = root.homes.map(path => movePath(path, before, after));
        }
        save();
    }

    return { read, remove, list, itemOf, follow };
}
