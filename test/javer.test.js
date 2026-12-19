// AvDict 페이지의 /javer(web/server.js). 실제 서버를 지어낸 자료가 든 임시 폴더로 켠다.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { request } from 'http';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { feedUrl } from '../web/javer/logic.js';

const PORT = 4900 + Math.floor(Math.random() * 90);
const dir = mkdtempSync(join(tmpdir(), 'avdict-javer-'));
const file = (path, body) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
};
let server;

// fetch는 Host를 바꾸거나 ../를 그대로 보낼 수 없어 http로 보낸다.
const ask = (path, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: PORT, path, method, headers: { host: `localhost:${PORT}`, ...headers } }, (res) => {
        const parts = [];
        res.on('data', part => parts.push(part)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject).end();
});

beforeAll(async () => {
    file('.env', '');
    file('data/secret.txt', '비밀');
    server = spawn(process.execPath, [fileURLToPath(new URL('../web/server.js', import.meta.url))], {
        env: { ...process.env, PORT: String(PORT), AVDICT_DATA: join(dir, 'data'), AVDICT_ENV: join(dir, '.env'), AVDICT_ACTRESS_CSV: '' },
        stdio: ['ignore', 'pipe', 'ignore'],
    });
    await new Promise((resolve, reject) => {
        server.stdout.on('data', (text) => { if (String(text).includes('AvDict 페이지')) resolve(); });
        server.on('exit', code => reject(new Error(`서버가 꺼졌습니다(${code})`)));
    });
});
afterAll(() => {
    server?.kill();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

it('화면 파일을 준다', async () => {
    expect((await ask('/javer')).headers.location).toBe('/javer/');
    for (const [path, name, type] of [['/javer/', 'index.html', 'text/html'], ['/javer/app.js', 'app.js', 'text/javascript'], ['/javer/logic.js', 'logic.js', 'text/javascript'], ['/javer/style.css', 'style.css', 'text/css']]) {
        const { status, headers, body } = await ask(path);
        expect([status, headers['content-type']]).toEqual([200, `${type}; charset=utf-8`]);
        expect(body.equals(readFileSync(new URL(`../web/javer/${name}`, import.meta.url)))).toBe(true);
    }
});

it('portal.json은 없으면 404, 있으면 그대로, 바뀌지 않았으면 304', async () => {
    expect((await ask('/javer/portal.json')).status).toBe(404);
    file('data/feed/_portal/portal.json', '{"format":1,"글":"花"}');
    const first = await ask('/javer/portal.json');
    expect([first.status, first.body.toString()]).toEqual([200, '{"format":1,"글":"花"}']);
    const again = { headers: { 'if-none-match': first.headers.etag } };
    expect((await ask('/javer/portal.json', again)).status).toBe(304);
    file('data/feed/_portal/portal.json', '{"format":1,"글":"바뀜"}');
    expect((await ask('/javer/portal.json', again)).status).toBe(200);
});

it('이름에 %·한글·일본어가 든 사진과 움짤을 주고, 없는 사진은 404', async () => {
    for (const [path, type] of [['x.test/%EC%95%84-1/1.jpg', 'image/jpeg'], ['x.test/아오이 花#/2.webp', 'image/webp'], ['x.test/a/3.jpeg', 'image/jpeg'], ['x.test/%ED%9B%84/1.mp4', 'video/mp4']]) {
        file(`data/feed/${path}`, path);
        const { status, headers, body } = await ask(feedUrl(path));
        expect([status, headers['content-type'], body.toString()]).toEqual([200, type, path]);
    }
    expect((await ask(feedUrl('x.test/none.jpg'))).status).toBe(404);
    expect(existsSync(join(dir, 'data/feed/x.test/none.jpg'))).toBe(false);
});

it('다른 Host, 폴더 벗어나기, GET이 아닌 요청은 거절한다', async () => {
    for (const path of ['/javer/', '/javer/portal.json', '/feed/x.test/a/3.jpeg?saved']) expect((await ask(path, { headers: { host: 'evil.test' } })).status).toBe(403);
    for (const path of ['/javer/../server.js', '/javer/%2e%2e/server.js', '/javer/..%2fserver.js', '/javer/toString', '/feed/../secret.txt?saved', '/feed/%2e%2e/secret.txt?saved', '/feed/..%2fsecret.txt?saved']) expect((await ask(path)).status).toBe(404);
    for (const path of ['/javer', '/javer/', '/javer/portal.json']) expect((await ask(path, { method: 'POST', headers: { 'content-type': 'application/json' } })).status).toBe(404);
});
