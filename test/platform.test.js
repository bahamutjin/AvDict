import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createPlatform } from '../web/platform.js';

// spawn 대신 쓴다. 부른 인자를 calls에 남기고, 각 프로세스는 finish(code, stdout, stderr)로 끝낸다.
function fakeRun(exitCodes = []) {
    const calls = [];
    const run = (file, args, options) => {
        const child = new EventEmitter();
        child.stdout = new PassThrough();
        child.stderr = new PassThrough();
        child.killed = false;
        child.kill = () => { child.killed = true; child.emit('close', null); };
        child.unref = () => {};
        child.finish = (code, out = '', err = '') => {
            child.stdout.end(out);
            child.stderr.end(err);
            setImmediate(() => child.emit('close', code));
        };
        calls.push({ file, args, options, child });
        const code = exitCodes[calls.length - 1];
        if (code !== undefined) setImmediate(() => child.emit('exit', code));
        return child;
    };
    return { run, calls };
}

describe('맥', () => {
    it('osascript로 폴더 선택 창을 띄우고, 처음 폴더는 인자로 넘기며 끝의 /를 뗀다', async () => {
        const { run, calls } = fakeRun();
        const { chooseFolder, prepareChooser } = createPlatform({ platform: 'darwin', run });
        prepareChooser();
        expect(calls).toEqual([]);
        const chosen = chooseFolder('/Volumes/NAS/"영상"');
        expect(calls[0].file).toBe('osascript');
        const { args } = calls[0];
        expect(args.filter((_, i) => i % 2 === 0 && i < args.length - 1).every(flag => flag === '-e')).toBe(true);
        expect(args.at(-1)).toBe('/Volumes/NAS/"영상"');
        expect(args.join('\n')).toContain('choose folder with prompt');
        calls[0].child.finish(0, '/Volumes/NAS/영상/A/\n');
        expect(await chosen).toEqual({ path: '/Volumes/NAS/영상/A' });
    });

    it('처음 폴더가 없으면 인자를 넘기지 않는다', async () => {
        const { run, calls } = fakeRun();
        const chosen = createPlatform({ platform: 'darwin', run }).chooseFolder('');
        expect(calls[0].args.at(-1)).toBe('end run');
        calls[0].child.finish(0, '/\n');
        expect(await chosen).toEqual({ path: '/' });
    });

    it('취소하면 path가 null이고, 다른 실패는 오류로 알린다', async () => {
        const { run, calls } = fakeRun();
        const platform = createPlatform({ platform: 'darwin', run });
        const cancelled = platform.chooseFolder('/a');
        calls[0].child.finish(1, '', 'execution error: User canceled. (-128)');
        expect(await cancelled).toEqual({ path: null });
        const failed = platform.chooseFolder('/a');
        calls[1].child.finish(1, '', 'execution error: Not authorized. (-1743)');
        await expect(failed).rejects.toThrow('폴더 선택 창을 열지 못했습니다');
    });

    it('다시 부르거나 signal이 중단되면 떠 있던 창을 닫는다', async () => {
        const { run, calls } = fakeRun();
        const platform = createPlatform({ platform: 'darwin', run });
        const first = platform.chooseFolder('/a');
        const aborted = new AbortController();
        const second = platform.chooseFolder('/b', aborted.signal);
        expect(await first).toEqual({ path: null });
        aborted.abort();
        expect(await second).toEqual({ path: null });
        expect(calls.map(call => call.child.killed)).toEqual([true, true]);
    });

    it('Chrome으로 페이지를 열고, Chrome이 없으면 기본 브라우저로 연다', async () => {
        const { run, calls } = fakeRun([1, 0]);
        const failed = [];
        createPlatform({ platform: 'darwin', run }).openPage('http://localhost:4310/', () => failed.push(true));
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(calls.map(({ file, args }) => [file, args])).toEqual([
            ['open', ['-a', 'Google Chrome', 'http://localhost:4310/']],
            ['open', ['http://localhost:4310/']],
        ]);
        expect(failed).toEqual([]);
    });

    it('시동 디스크를 뺀 /Volumes 아래 볼륨을 다른 드라이브로 준다', () => {
        const list = () => ['Macintosh HD', 'NAS', '.timemachine', '영상'];
        const real = (path) => (path === '/Volumes/Macintosh HD/' ? '/' : path);
        expect(createPlatform({ platform: 'darwin', list, real }).otherDrives()).toEqual(['/Volumes/NAS/', '/Volumes/영상/']);
        expect(createPlatform({ platform: 'darwin', list: () => { throw new Error('없음'); } }).otherDrives()).toEqual([]);
    });

    it('Finder로 폴더를 연다', () => {
        const { run, calls } = fakeRun();
        createPlatform({ platform: 'darwin', run }).showFolder('/Volumes/NAS/A, B');
        expect([calls[0].file, calls[0].args]).toEqual(['open', ['/Volumes/NAS/A, B']]);
    });
});

describe('윈도우', () => {
    it('Chrome이 있으면 Chrome으로, 없으면 explorer로 페이지를 연다', () => {
        const { run, calls } = fakeRun();
        const env = { ProgramFiles: 'C:\\PF', LOCALAPPDATA: 'C:\\L' };
        const chrome = join('C:\\L', 'Google', 'Chrome', 'Application', 'chrome.exe');
        createPlatform({ platform: 'win32', run, env, exists: file => file === chrome }).openPage('http://localhost:4310/');
        createPlatform({ platform: 'win32', run, env, exists: () => false }).openPage('http://localhost:4310/');
        expect(calls.map(({ file, args }) => [file, args])).toEqual([
            [chrome, ['http://localhost:4310/']],
            ['explorer.exe', ['http://localhost:4310/']],
        ]);
    });

    it('탐색기로 폴더를 열 때 쉼표가 있어도 되도록 따옴표로 감싼다', () => {
        const { run, calls } = fakeRun();
        createPlatform({ platform: 'win32', run }).showFolder('G:\\A, B');
        expect([calls[0].file, calls[0].args, calls[0].options.windowsVerbatimArguments]).toEqual(['explorer.exe', ['"G:\\A, B"'], true]);
    });
});

describe('배우 CSV 위치', () => {
    it('환경 변수, .env의 ACTRESS_CSV, data 폴더 순으로 고른다', () => {
        const dir = mkdtempSync(join(tmpdir(), 'avdict-platform-'));
        try {
            const envFile = join(dir, '.env');
            const data = join(dir, 'data');
            expect(createPlatform({ env: {} }).actressCsv(envFile, data)).toBe(join(data, 'actress_sizes.csv'));
            writeFileSync(envFile, 'ACTRESS_CSV=/Users/me/folder-renamer/actress_sizes.csv\n');
            expect(createPlatform({ env: {} }).actressCsv(envFile, data)).toBe('/Users/me/folder-renamer/actress_sizes.csv');
            expect(createPlatform({ env: { AVDICT_ACTRESS_CSV: '/x.csv' } }).actressCsv(envFile, data)).toBe('/x.csv');
        } finally {
            rmSync(dir, { recursive: true });
        }
    });
});
