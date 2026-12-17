import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { createRawStore } from '../web/feed-raw.js';

let dir;
afterEach(() => rm(dir, { recursive: true, force: true }));

it('원문을 gzip으로 저장하고, 쿼리·해시가 달라도 같은 글로 읽는다', async () => {
    dir = await mkdtemp(join(tmpdir(), 'feed-raw-'));
    const store = createRawStore(dir);
    expect(await store.read('https://example.com/post/1')).toBeNull();
    expect(await store.has('https://example.com/post/1')).toBe(false);
    await store.save('https://example.com/post/1?page=2#top', '<p>한글</p>');
    expect(await store.read('https://example.com/post/1')).toBe('<p>한글</p>');
    expect(await store.has('https://example.com/post/1#x')).toBe(true);
    expect(await store.read('https://example.com/post/1/')).toBeNull();   // 끝 '/'는 다른 주소
    expect(await readdir(join(dir, 'example.com'))).toEqual([expect.stringMatching(/^[0-9a-f]{16}\.html\.gz$/)]);
});

it('코네 글은 남기지 않는다', async () => {
    dir = await mkdtemp(join(tmpdir(), 'feed-raw-'));
    const store = createRawStore(dir);
    await store.save('https://kone.gg/s/pornvideo/abc', '<p>비밀번호</p>');
    expect(await store.read('https://kone.gg/s/pornvideo/abc')).toBeNull();
    expect(await readdir(dir)).toEqual([]);
});
