// 공개 사이트 글의 원문 HTML을 PC에 보관한다. 파서를 고친 뒤 사이트에 다시 접속하지 않고 다시 뽑는 데 쓴다.
// 파일: <dir>/<호스트>/<sha1(origin+pathname) 앞 16자>.html.gz. 쿼리·해시는 키에서 뺀다.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

// 코네 글에는 파일 공유 링크·비밀번호가 있어 원문을 남기지 않는다.
const skip = host => host === 'kone.gg' || host.endsWith('.kone.gg');

export function createRawStore(dir) {
    const pathOf = url => {
        const { host, hostname, origin, pathname } = new URL(url);
        if (skip(hostname)) return null;
        return join(dir, host.replace(/:/g, '_'), `${createHash('sha1').update(origin + pathname).digest('hex').slice(0, 16)}.html.gz`);
    };
    return {
        async save(url, html) {
            const file = pathOf(url);
            if (!file) return;
            await mkdir(join(file, '..'), { recursive: true });
            const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
            await writeFile(temp, gzipSync(html));
            await rename(temp, file);
        },
        async read(url) {
            const file = pathOf(url);
            if (!file) return null;
            try {
                return gunzipSync(await readFile(file)).toString('utf8');
            } catch (error) {
                if (error.code === 'ENOENT') return null;
                throw error;
            }
        },
        async has(url) {
            return (await this.read(url)) !== null;
        },
    };
}
