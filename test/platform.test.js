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
        // output을 넘기지 않으면 실제 Chrome을 조작한다. ''는 Chrome이 꺼져 있는 경우다.
        createPlatform({ platform: 'darwin', run, output: async () => '' }).openPage('http://localhost:4310/', () => failed.push(true));
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(calls.map(({ file, args }) => [file, args])).toEqual([
            ['open', ['-a', 'Google Chrome', 'http://localhost:4310/']],
            ['open', ['http://localhost:4310/']],
        ]);
        expect(failed).toEqual([]);
    });

    const APP = '/Applications/Google Chrome.app/Contents';
    const HEADLESS = `  300 ${APP}/MacOS/Google Chrome --headless=new --remote-debugging-port=0 --user-data-dir=/tmp/x\n`;
    const HELPER = `  301 ${APP}/Frameworks/Google Chrome Framework.framework/Versions/1/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper --type=gpu-process\n`;
    const PROCESSES = `${HEADLESS}${HELPER}  302 /bin/zsh -c ${APP}/MacOS/Google Chrome\n  812 ${APP}/MacOS/Google Chrome\n`;
    const PAGE = 'http://localhost:4310/';

    // ps에는 processes를, osascript에는 answer()의 값을 돌려주고 페이지를 연다.
    async function openWith(processes, answer) {
        const { run, calls } = fakeRun([0]);
        const asked = [];
        const output = async (file, args) => {
            asked.push([file, args]);
            return file === 'ps' ? processes : answer();
        };
        createPlatform({ platform: 'darwin', run, output }).openPage(PAGE);
        await new Promise(resolve => setTimeout(resolve, 10));
        return { opened: calls.map(({ file, args }) => [file, args]), asked };
    }
    const NEW_TAB = [['open', ['-a', 'Google Chrome', PAGE]]];

    it('사용자의 Chrome에 이미 열린 탭이 있으면 새로고침만 하고 새 탭을 열지 않는다', async () => {
        const { opened, asked } = await openWith(PROCESSES, () => 'found\n');
        expect(opened).toEqual([]);
        expect(asked.map(([file]) => file)).toEqual(['ps', 'osascript']);
        expect(asked[1][1].slice(0, 3)).toEqual(['-l', 'JavaScript', '-e']);
        expect(asked[1][1].slice(-2)).toEqual(['812', PAGE]);
    });

    it('시험용 headless Chrome만 있으면 osascript를 부르지 않고 새 탭을 연다', async () => {
        const { opened, asked } = await openWith(HEADLESS + HELPER, () => 'found\n');
        expect(opened).toEqual(NEW_TAB);
        expect(asked.map(([file]) => file)).toEqual(['ps']);
    });

    it('열린 탭을 못 찾거나 osascript가 실패하면 새 탭을 한 번만 연다', async () => {
        for (const answer of [() => '\n', () => '', () => { throw new Error('실패'); }]) {
            expect((await openWith(PROCESSES, answer)).opened).toEqual(NEW_TAB);
        }
    });

    it('탭을 고르는 스크립트: 활성 탭을 먼저 고르고, 다른 화면은 빼고, 하나만 새로고침한다', async () => {
        const script = (await openWith(PROCESSES, () => '')).asked[1][1][3];
        // 창마다 [활성 탭 번호, 주소들]. 새로고침한 탭을 '창:탭'으로 준다.
        const pick = (windows, broken = false) => {
            const reloaded = [];
            const list = windows.map(([active, urls], id) => ({
                id: () => id,
                activeTabIndex: () => active,
                tabs: Object.assign(urls.map((_, i) => ({ reload: () => reloaded.push(`${id}:${i + 1}`) })), { url: () => urls }),
            }));
            const chrome = { windows: Object.assign(() => list, { byId: id => list[id] }), activate: () => { if (broken) throw new Error('실패'); } };
            const result = new Function('Application', `${script}; return run;`)(pid => (pid === 812 ? chrome : null))(['812', PAGE]);
            return [result, reloaded];
        };
        expect(pick([[1, ['https://a.com/', `${PAGE}#feed`]], [2, [PAGE, `${PAGE}?a=1`]], [1, [PAGE]]])).toEqual(['found', ['1:2']]);
        expect(pick([[1, ['https://a.com/', `${PAGE}#feed`, PAGE]]])).toEqual(['found', ['0:2']]);
        expect(pick([[1, [`${PAGE}javer`, 'http://localhost:43100/']]])).toEqual(['', []]);
        expect(pick([[1, [PAGE]]], true)).toEqual(['found', ['0:1']]);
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
        const output = async () => { throw new Error('윈도우에서는 osascript를 부르지 않는다'); };
        createPlatform({ platform: 'win32', run, env, output, exists: file => file === chrome }).openPage('http://localhost:4310/');
        createPlatform({ platform: 'win32', run, env, output, exists: () => false }).openPage('http://localhost:4310/');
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

describe('이미 켜진 서버 끄기', () => {
    // 명령마다 정한 출력을 돌려주고 부른 명령을 남긴다.
    function fakeOutput(answers) {
        const calls = [];
        const output = async (file, args) => {
            calls.push([file, ...args].join(' '));
            return answers.find(([pattern]) => pattern.test([file, ...args].join(' ')))?.[1] ?? '';
        };
        return { output, calls };
    }

    it('맥: 서버를 끄고, 그 서버를 띄운 Terminal 창의 셸을 끝낸 뒤 창을 닫는다', async () => {
        const { output, calls } = fakeOutput([[/^lsof/, '501\n'], [/^ps .* 77$/, 'ttys009\n'], [/^ps .* 501$/, 'ttys003\n'], [/^ps -o pid= -t/, ' 15002\n 15015\n']]);
        const { stopServer } = createPlatform({ platform: 'darwin', output, self: { pid: 77, ppid: 70 } });
        expect(await stopServer(4310)).toBe(1);
        expect(calls.slice(0, 7)).toEqual(['lsof -ti tcp:4310 -sTCP:LISTEN', 'ps -o tty= -p 77', 'ps -o tty= -p 501', 'kill 501', 'ps -o command= -t ttys003', 'ps -o pid= -t ttys003', 'kill -9 15002 15015']);
        expect(calls.at(-1)).toMatch(/^osascript .*\/dev\/ttys003$/);
    });

    it('맥: 창의 프로세스가 모두 끝난 뒤에 창을 닫는다(종료 확인 창이 뜨지 않게)', async () => {
        let left = 2;
        const calls = [];
        const output = async (file, args) => {
            const call = [file, ...args].join(' ');
            calls.push(call);
            if (/^lsof/.test(call)) return '501';
            if (/^ps -o tty= -p 501$/.test(call)) return 'ttys003';
            if (/^ps -o pid= -t/.test(call)) return left-- > 0 ? '15001\n' : '';
            return '';
        };
        await createPlatform({ platform: 'darwin', output, self: { pid: 77, ppid: 70 }, pause: async () => {} }).stopServer(4310);
        expect(calls.filter(call => call.startsWith('ps -o pid=')).length).toBe(3);   // 끌 목록 1번 + 남은 동안 기다림 2번
        expect(calls.at(-1)).toMatch(/^osascript/);
    });

    it('맥: 창 없이 띄운 서버나 이 프로그램과 같은 창이면 서버만 끈다', async () => {
        for (const tty of ['??', 'ttys009']) {
            const { output, calls } = fakeOutput([[/^lsof/, '501'], [/^ps .* 77$/, 'ttys009'], [/^ps .* 501$/, tty]]);
            await createPlatform({ platform: 'darwin', output, self: { pid: 77, ppid: 70 } }).stopServer(4310);
            expect(calls.at(-1)).toBe('kill 501');
        }
    });

    it('맥: 같은 창에 Claude(텔레그램 연동)나 tmux가 있으면 창은 두고 서버만 끈다', async () => {
        for (const command of ['claude --channels plugin:telegram', 'tmux attach -t claude']) {
            const { output, calls } = fakeOutput([[/^lsof/, '501'], [/^ps .* 77$/, 'ttys009'], [/^ps .* 501$/, 'ttys006'], [/^ps -o command=/, `-zsh\n${command}\n`]]);
            await createPlatform({ platform: 'darwin', output, self: { pid: 77, ppid: 70 } }).stopServer(4310);
            expect(calls.at(-1)).toBe('ps -o command= -t ttys006');
            expect(calls.some(call => /^(kill -9|osascript)/.test(call))).toBe(false);
        }
    });

    it('맥: 켜진 서버가 없으면 아무것도 끄지 않는다', async () => {
        const { output, calls } = fakeOutput([]);
        expect(await createPlatform({ platform: 'darwin', output }).stopServer(4310)).toBe(0);
        expect(calls.some(call => /^(kill|pkill|osascript)/.test(call))).toBe(false);
    });

    it('윈도우: 서버의 부모가 명령 창이면 창째, 아니면 서버만 끈다', async () => {
        const netstat = `
  TCP    0.0.0.0:4310           0.0.0.0:0              LISTENING       1200
  TCP    127.0.0.1:43100        0.0.0.0:0              LISTENING       1300
  TCP    127.0.0.1:52000        127.0.0.1:4310         ESTABLISHED     1400`;
        const cases = [['900 cmd.exe', '900'], ['900 explorer.exe', '1200'], ['70 cmd.exe', '1200']];
        for (const [parent, target] of cases) {
            const { output, calls } = fakeOutput([[/^netstat/, netstat], [/^powershell/, parent]]);
            expect(await createPlatform({ platform: 'win32', output, self: { pid: 77, ppid: 70 } }).stopServer(4310)).toBe(1);
            expect(calls.at(-1)).toBe(`taskkill /PID ${target} /T /F`);
        }
    });
});
