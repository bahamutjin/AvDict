import { readdir, stat } from 'fs/promises';
import { basename, dirname, join, relative, resolve } from 'path';
import { rootOf, upperDrive } from './paths.js';

// 하이픈이 있는 품번을 우선한다. 예: hhd800.com@SSIS-001 → SSIS-001
// 하이픈이 없으면 part01 같은 이름을 피하려고 숫자 3자리 이상만 인정한다.
// 앞 숫자 접두(MGS 素人 품번 300NTK-387, 259LUXU-1497 등): 하이픈이 있는 꼴에서 영문 바로 앞에 붙은 숫자 3자리만 품번에 넣는다.
// 접두 앞에 영문·숫자가 오면(20240510SSIS-001, 1080SSIS-001) 접두로 보지 않고 예전처럼 영문부터 품번으로 본다.
// 하이픈 없는 꼴(118abp00123 같은 FANZA cid)은 접두를 넣지 않는다(예전 그대로 ABP-00123).
const PATTERNS = [
    /(?:(?<![A-Za-z\d])(?<num>\d{3}))?(?<![A-Za-z])(?<letters>[A-Za-z]{2,})-(?<digits>\d{2,})/,
    /(?<![A-Za-z])(?<letters>[A-Za-z]{2,})(?<digits>\d{3,})/,
];

export function extractCode(name) {
    if (/FC2/i.test(name)) {
        const number = name.match(/FC2[-_ ]*(?:PPV[-_ ]*)?(\d{5,})/i)?.[1];
        return number ? `FC2-PPV-${number}` : null;
    }
    for (const pattern of PATTERNS) {
        const { num = '', letters, digits } = name.match(pattern)?.groups ?? {};
        if (letters) return `${num}${letters.toUpperCase()}-${digits}`;
    }
    return null;
}

const IMAGE = /^(?!\._).*\.(jpe?g|png|webp)$/i;

const SUBTITLE = /^(?!\._).*\.(srt|smi|ass|ssa|vtt|sub|sup)$/i;

// 폴더 바로 안의 파일 이름, 이어서 품번이 없는 하위 폴더 안의 이름
async function* namesIn(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) if (entry.isFile()) yield entry.name;
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.') || extractCode(entry.name)) continue;
        yield* await readdir(join(dir, entry.name)).catch(() => []);
    }
}

export async function hasImages(dir) {
    for await (const name of namesIn(dir)) if (IMAGE.test(name)) return true;
    return false;
}

export async function subtitleFiles(dir) {
    const files = [];
    for await (const name of namesIn(dir)) if (SUBTITLE.test(name)) files.push(name.normalize('NFC'));
    return files;
}

// 이력에는 NFC로 적으므로 실제 이름이 NFD인 폴더는 그 경로로 열리지 않는다. 실제 경로를 찾고, 없으면 null을 준다.
export async function actualPath(path) {
    try {
        await stat(path);
        return path;
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
    }
    const parent = dirname(path);
    const dir = parent === path ? null : await actualPath(parent);
    if (!dir) return null;
    const name = basename(path).normalize('NFC');
    const found = (await readdir(dir)).find(entry => entry.normalize('NFC') === name);
    return found ? join(dir, found) : null;
}

// 폴더가 없을 때만 true. 드라이브나 공유 폴더 연결이 끊겨 안 보이는 것은 없는 것으로 보지 않는다.
export async function isGone(path) {
    const root = rootOf(path);
    if (!root || !(await readdir(root).catch(() => [])).length) return false;
    return actualPath(path).then(found => !found, () => false);
}

const SYSTEM = /^(\$RECYCLE\.BIN|System Volume Information)$/i;

// 하위 폴더를 재귀적으로 읽는다. 숨김 폴더, Windows 시스템 폴더, 심볼릭 링크는 제외한다.
// path는 파일에 접근할 때 쓰는 실제 이름이고, folder는 화면과 비교에 쓰는 NFC 이름이다.
export async function scanFolders(path) {
    const root = upperDrive(resolve(path));   // 끝의 \\를 뗀다.
    const items = [];
    const skipped = [];
    const unreadable = [];

    async function walk(dir) {
        let entries;
        try {
            entries = await readdir(dir, { withFileTypes: true });
        } catch (err) {
            if (dir === root) throw err;
            unreadable.push(relative(root, dir).normalize('NFC'));
            return;
        }
        for (const entry of entries) {
            if (!entry.isDirectory() || entry.name.startsWith('.') || SYSTEM.test(entry.name)) continue;
            const path = join(dir, entry.name);
            const folder = relative(root, path).normalize('NFC');
            const code = extractCode(entry.name);
            if (code) items.push({ folder, code, path });
            else skipped.push(folder);
            await walk(path);
        }
    }

    await walk(root);
    // 하위에 품번 폴더가 없으면 선택한 폴더 자신을 품번 폴더로 본다.
    if (!items.length) {
        const name = basename(root);
        const code = extractCode(name);
        if (code) items.push({ folder: name.normalize('NFC'), code, path: root });
    }
    items.sort((a, b) => a.folder.localeCompare(b.folder, 'ko', { numeric: true }));
    return { root, items, skipped, unreadable };
}
