import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { clipArgs, FFMPEG, imageSize, isSmall, makeClip, probeClip, splitImages } from '../web/media.js';

const dir = mkdtempSync(join(tmpdir(), 'avdict-media-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const hasFfmpeg = (() => { try { execFileSync(FFMPEG, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

// ffmpeg로 크기를 아는 그림을 만든다.
const picture = (name, size) => {
    const file = join(dir, name);
    execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=red:s=${size}`, '-frames:v', '1', file]);
    return readFileSync(file);
};

it('꾸밈 이미지(아이콘·배너·등급·이모티콘·svg) 주소를 뺀다', () => {
    const cdn = 'https://btcdn.etoland.co.kr/static/media';
    const { kept, dropped } = splitImages([`${cdn}/r_board/2026/1217/a.jpg`, `${cdn}/images/icon/new.svg`, `${cdn}/banner/top.jpg`,
        `${cdn}/rank/rank_00.gif`, 'https://x.example/emoticon/smile.gif', `${cdn}/r_board/2026/1217/b.webp`]);
    expect(kept).toEqual([`${cdn}/r_board/2026/1217/a.jpg`, `${cdn}/r_board/2026/1217/b.webp`]);
    expect(dropped).toHaveLength(4);
});

it.runIf(hasFfmpeg)('jpg·png·gif·webp의 가로·세로를 읽고 한 변이 150px 미만이면 작은 사진으로 본다', () => {
    expect(imageSize(picture('a.jpg', '320x200'))).toEqual({ width: 320, height: 200 });
    expect(imageSize(picture('a.png', '120x400'))).toEqual({ width: 120, height: 400 });
    expect(imageSize(picture('a.gif', '88x31'))).toEqual({ width: 88, height: 31 });
    expect(isSmall(picture('b.png', '120x400'))).toBe(true);
    expect(isSmall(picture('b.jpg', '640x480'))).toBe(false);
    expect(isSmall(Buffer.from('not an image at all, just some text bytes'))).toBe(false);
});

it('webp(VP8X) 머리의 크기를 읽는다', () => {
    const head = Buffer.alloc(30);
    head.write('RIFF', 0); head.write('WEBP', 8); head.write('VP8X', 12);
    head.writeUIntLE(799, 24, 3); head.writeUIntLE(599, 27, 3);
    expect(imageSize(head)).toEqual({ width: 800, height: 600 });
});

it('움짤 인자: 앞 6초, 소리 없음, 폭 제한, 원격이면 Referer', () => {
    const args = clipArgs('https://cdn.example/v.mp4', '/tmp/o.mp4', { referer: 'https://etoland.co.kr/' });
    expect(args).toEqual(expect.arrayContaining(['-an', '-movflags', '+faststart', '-t', '6']));
    expect(args.join(' ')).toContain("scale='min(560,iw)':-2");
    expect(args[args.indexOf('-headers') + 1]).toMatch(/^Referer: https:\/\/etoland\.co\.kr\//);
    expect(clipArgs('/tmp/in.mp4', '/tmp/o.mp4')).not.toContain('-headers');
});

it.runIf(hasFfmpeg)('동영상에서 앞 6초·소리 없는·폭 560px 이하 mp4를 만든다', async () => {
    const source = join(dir, 'source.mp4');
    execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=1280x720:d=12', '-f', 'lavfi', '-i', 'sine=d=12',
        '-c:v', 'libx264', '-c:a', 'aac', '-shortest', source]);
    const out = join(dir, 'feed', '3.mp4');
    const clip = await makeClip(source, out);
    expect(clip.path).toBe(out);
    const info = await probeClip(out);
    expect(info.width).toBe(560);
    expect(info.duration).toBeGreaterThan(5.5);
    expect(info.duration).toBeLessThan(6.5);
    const streams = execFileSync(FFMPEG.replace(/ffmpeg$/, 'ffprobe'), ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out]).toString().trim();
    expect(streams).toBe('video');
}, 60000);

it.runIf(hasFfmpeg)('동영상이 아니면 실패하고 임시 파일을 남기지 않는다', async () => {
    const bad = join(dir, 'bad.mp4');
    execFileSync('sh', ['-c', `printf 'nope' > '${bad}'`]);
    await expect(makeClip(bad, join(dir, 'out', '9.mp4'))).rejects.toThrow('ffmpeg 실패');
    expect(execFileSync('ls', [join(dir, 'out')]).toString().trim()).toBe('');
});

it('글 사진은 작은 것을 빼고 1, 2…로, 움짤은 그 뒤 번호의 mp4로 저장한다', async () => {
    const { savePostMedia } = await import('../web/media.js');
    const big = Buffer.alloc(30); big.write('RIFF', 0); big.write('WEBP', 8); big.write('VP8X', 12); big.writeUIntLE(799, 24, 3); big.writeUIntLE(599, 27, 3);
    const tiny = Buffer.from(big); tiny.writeUIntLE(87, 24, 3); tiny.writeUIntLE(30, 27, 3);
    const bytes = { 'https://c/a.webp': big, 'https://c/icon.webp': tiny, 'https://c/b.webp': big };
    const store = async (src, base, accept) => {
        if (!bytes[src]) return null;
        return accept(bytes[src]) ? { path: `${base}.webp` } : null;
    };
    const made = [];
    const result = await savePostMedia({
        images: ['https://c/a.webp', 'https://c/icon.webp', 'https://c/gone.webp', 'https://c/b.webp'],
        videos: ['https://c/v.mp4', 'https://c/bad.mp4'], folder: 'feed/etoland.co.kr/x-1', dataDir: dir, store, referer: 'https://etoland.co.kr/',
        make: async (src, file, options) => { if (/bad/.test(src)) throw new Error('ffmpeg 실패(1)'); made.push([src, file, options.referer]); },
    });
    expect(result.paths).toEqual(['feed/etoland.co.kr/x-1/1.webp', 'feed/etoland.co.kr/x-1/2.webp', 'feed/etoland.co.kr/x-1/3.mp4']);
    expect(result).toMatchObject({ small: 1, failed: 1, clips: 1, clipErrors: ['ffmpeg 실패(1)'] });
    expect(made).toEqual([['https://c/v.mp4', `${dir}/feed/etoland.co.kr/x-1/3.mp4`, 'https://etoland.co.kr/']]);
    // 보기 전용 PC는 움짤을 만들지 않는다.
    expect((await savePostMedia({ images: [], videos: ['https://c/v.mp4'], folder: 'f', dataDir: dir, store, clips: false })).paths).toEqual([]);
});
