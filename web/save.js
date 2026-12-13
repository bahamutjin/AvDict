import { renameSync, rmSync, writeFileSync } from 'fs';
import { open } from 'fs/promises';
import { basename } from 'path';
import { setTimeout as sleep } from 'timers/promises';

// Windows에서는 Excel 같은 프로그램이 연 파일에 쓰거나 덮어쓸 수 없다.
const LOCKED = ['EBUSY', 'EPERM', 'EACCES'];
const TRIES = 4;
const WAIT = 150;

export const isLocked = (err) => LOCKED.includes(err.code);

const explain = (file, err) => (isLocked(err)
    ? Object.assign(new Error(`${basename(file)}에 저장할 수 없습니다. Excel 등에서 이 파일을 닫고 다시 시도하세요.`), { code: err.code })
    : err);

// 잠깐 잠긴 것일 수 있으므로 짧게 다시 시도하고, 그래도 안 되면 닫아야 할 파일을 알린다.
export async function retry(file, action) {
    for (let left = TRIES - 1; ; left--) {
        try {
            return await action();
        } catch (err) {
            if (!isLocked(err) || !left) throw explain(file, err);
            await sleep(WAIT);
        }
    }
}

// 임시 파일에 쓴 뒤 바꿔 넣는다. 읽기부터 쓰기까지 다른 저장이 끼어들지 않도록 동기로 처리한다.
export function replaceFile(file, text) {
    const temp = `${file}.tmp`;
    try {
        writeFileSync(temp, text, 'utf-8');
        for (let left = TRIES - 1; ; left--) {
            try {
                return renameSync(temp, file);
            } catch (err) {
                if (!isLocked(err) || !left) throw err;
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, WAIT);
            }
        }
    } catch (err) {
        rmSync(temp, { force: true });
        throw explain(file, err);
    }
}

// 파일을 바꾸지 않고 쓸 수 있는지만 확인한다. 아직 없는 파일은 쓸 수 있는 것으로 본다.
export const checkWritable = (file) => retry(file, async () => {
    try {
        await (await open(file, 'r+')).close();
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
    }
});
