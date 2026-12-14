import { createReadStream, createWriteStream } from 'fs';
import { mkdir, readdir, rename, rm, stat, statfs, utimes } from 'fs/promises';
import { basename, dirname, join, relative } from 'path';
import { pipeline } from 'stream/promises';
import { isLocked } from './save.js';

const exists = (path) => stat(path).then(() => true, () => false);

// 폴더 안의 모든 하위 폴더와 파일: { dirs: [상대 경로], files: [{ name: 상대 경로, size, atime, mtime }] }
async function contents(root) {
    const dirs = [];
    const files = [];
    for (const entry of await readdir(root, { withFileTypes: true, recursive: true })) {
        const path = join(entry.parentPath, entry.name);
        const name = relative(root, path);
        if (entry.isDirectory()) dirs.push(name);
        else if (entry.isFile()) {
            const { size, atime, mtime } = await stat(path);
            files.push({ name, size, atime, mtime });
        } else throw new Error(`바로 가기 폴더(링크)가 들어 있어 옮기지 않았습니다: ${name}`);
    }
    return { dirs: dirs.sort((a, b) => a.length - b.length), files };
}

export const freeSpace = async (path) => {
    const { bavail, bsize } = await statfs(path);
    return bavail * bsize;
};

// 폴더를 parent 안으로 옮기고 { path: 새 경로, left: 원본을 못 지운 이유 }를 준다. parent가 없으면 만든다(한 단계만).
// 다른 드라이브면 임시 이름으로 모두 복사해 크기를 확인한 뒤에만 원본을 지운다. onProgress(옮긴 바이트, 전체 바이트)
export async function moveInto(path, parent, onProgress = () => {}) {
    const name = basename(path);
    const target = join(parent, name);
    if (dirname(path) === parent) throw new Error('이미 이 폴더에 있습니다.');
    if (!relative(path, parent).startsWith('..') && relative(path, parent) !== parent) throw new Error('자기 안으로는 옮길 수 없습니다.');
    await mkdir(parent).catch((err) => { if (err.code !== 'EEXIST') throw err; });
    const same = (entry) => entry.normalize('NFC').toLowerCase() === name.normalize('NFC').toLowerCase();
    if ((await readdir(parent)).some(same)) throw new Error('옮길 곳에 같은 이름의 폴더가 이미 있습니다.');

    try {
        await rename(path, target);
        return { path: target, left: '' };
    } catch (err) {
        if (isLocked(err)) throw new Error('다른 프로그램이 이 폴더를 쓰고 있어 옮기지 못했습니다. 재생 프로그램이나 탐색기를 닫고 다시 시도하세요.');
        if (err.code !== 'EXDEV') throw err;
    }

    const { dirs, files } = await contents(path);
    const total = files.reduce((sum, { size }) => sum + size, 0);
    const free = await freeSpace(parent);
    if (total >= free) throw new Error(`옮길 드라이브의 공간이 부족합니다(필요 ${gb(total)}, 남은 공간 ${gb(free)}).`);

    // 점으로 시작하는 폴더는 읽지 않으므로 도중에 꺼져도 작품이 둘로 보이지 않는다.
    const temp = join(parent, `.avdict-moving-${name}`);
    try {
        await rm(temp, { recursive: true, force: true });
        await mkdir(temp);
        for (const dir of dirs) await mkdir(join(temp, dir));
        let done = 0;
        for (const { name: file, atime, mtime } of files) {
            const reading = createReadStream(join(path, file), { highWaterMark: 4 * 1024 * 1024 });
            reading.on('data', (chunk) => { done += chunk.length; onProgress(done, total); });
            await pipeline(reading, createWriteStream(join(temp, file)));
            await utimes(join(temp, file), atime, mtime);
        }
        // 복사하는 동안 원본이 바뀌었거나 덜 복사됐으면 원본을 지우지 않는다.
        const listOf = async (dir) => JSON.stringify((await contents(dir)).files.map(({ name, size }) => [name.normalize('NFC'), size]).sort());
        if (await listOf(path) !== await listOf(temp)) throw new Error('복사한 파일이 원본과 달라 옮기지 않았습니다. 원본은 그대로 있습니다.');
        await rename(temp, target);
    } catch (err) {
        await rm(temp, { recursive: true, force: true }).catch(() => {});
        throw err;
    }
    const left = await rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 })
        .then(() => '', err => `새 위치에 모두 복사했지만 원본을 다 지우지 못했습니다(${err.code}). 원본 폴더를 직접 지우세요: ${path}`);
    return { path: target, left: await exists(path) ? left : '' };
}

const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)}GB`;
