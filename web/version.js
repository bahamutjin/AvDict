import { createHash } from 'crypto';
import { readFileSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { join } from 'path';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

// 지금 디스크에 있는 프로그램 코드를 나타내는 값. 코드가 바뀌면 달라진다.
// 시각이 아닌 내용으로 비교하므로, git이 파일을 다시 써도 내용이 같으면 그대로다.
export function codeVersion(root = ROOT) {
    const hash = createHash('sha256');
    for (const dir of ['', 'lib', 'web']) {
        for (const name of readdirSync(join(root, dir)).sort()) {
            if (/\.(js|html|ps1)$/.test(name)) hash.update(`${dir}/${name}\n`).update(readFileSync(join(root, dir, name)));
        }
    }
    return hash.digest('hex').slice(0, 12);
}

// 이 프로그램을 켰을 때의 값(running)과, 그 뒤에 코드가 바뀌었는지(isOld)
export function watchVersion(root = ROOT) {
    const running = codeVersion(root);
    let checked = Date.now();
    let old = false;
    function isOld() {
        if (Date.now() - checked < 3000) return old;
        checked = Date.now();
        try {
            old = codeVersion(root) !== running;
        } catch { /* 파일을 바꾸는 중이면 다음에 다시 확인한다. */ }
        return old;
    }
    return { running, isOld };
}
