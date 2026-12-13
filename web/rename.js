import { appendFile, readdir, rename, stat } from 'fs/promises';
import { basename, dirname, join } from 'path';
import { isLocked } from './save.js';

// 같은 상위 폴더 안에서 이름만 바꾸고 새 경로를 돌려준다. backup이 있으면 바꾸기 전에 폴더 안에 저장한다.
export async function renameFolder(path, name, backup) {
    const parent = dirname(path);
    const old = basename(path).normalize('NFC');
    // rename은 비어 있는 폴더를 덮어쓰므로 먼저 확인한다. Windows는 대소문자를 구분하지 않는다.
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const names = (await readdir(parent)).map(entry => entry.normalize('NFC'));
    if (names.some(entry => same(entry, name) && entry !== old)) throw new Error('같은 이름의 폴더가 이미 있습니다.');

    if (backup) await appendFile(join(path, backup.file), backup.text);
    const target = join(parent, name);
    try {
        await rename(path, target);
    } catch (err) {
        if (!isLocked(err)) throw err;
        throw new Error('다른 프로그램이 이 폴더를 쓰고 있어 이름을 바꾸지 못했습니다. 재생 프로그램이나 탐색기를 닫고 다시 시도하세요.');
    }
    await stat(target);
    return target;
}
