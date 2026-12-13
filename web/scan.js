import { readdir } from 'fs/promises';
import { basename, join, relative, resolve } from 'path';

// 하이픈이 있는 품번을 우선한다. 예: hhd800.com@SSIS-001 → SSIS-001
// 하이픈이 없으면 part01 같은 이름을 피하려고 숫자 3자리 이상만 인정한다.
const PATTERNS = [
    /(?<![A-Za-z])([A-Za-z]{2,})-(\d{2,})/,
    /(?<![A-Za-z])([A-Za-z]{2,})(\d{3,})/,
];

export function extractCode(name) {
    if (/FC2/i.test(name)) {
        const number = name.match(/FC2[-_ ]*(?:PPV[-_ ]*)?(\d{5,})/i)?.[1];
        return number ? `FC2-PPV-${number}` : null;
    }
    for (const pattern of PATTERNS) {
        const match = name.match(pattern);
        if (match) return `${match[1].toUpperCase()}-${match[2]}`;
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
        yield* await readdir(join(dir, entry.name.normalize('NFC'))).catch(() => []);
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

// 하위 폴더를 재귀적으로 읽는다. 숨김 폴더와 심볼릭 링크는 제외한다.
export async function scanFolders(path) {
    const root = resolve(path);   // 폴더 선택 창이 붙이는 끝의 /를 뗀다.
    const items = [];
    const skipped = [];
    const unreadable = [];

    async function walk(dir) {
        let entries;
        try {
            entries = await readdir(dir, { withFileTypes: true });
        } catch (err) {
            if (dir === root) throw err;
            unreadable.push(relative(root, dir));
            return;
        }
        for (const entry of entries) {
            if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
            // Mac은 SMB의 긴 한글 이름을 NFD로 돌려주고 그 경로로는 열지 못하므로 NFC로 바꿔 쓴다.
            const path = join(dir, entry.name.normalize('NFC'));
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
