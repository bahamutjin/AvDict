// Windows와 macOS에서 다르게 동작하는 부분. process.platform으로 고른다.
// 폴더 선택 창, 탐색기(Finder)로 폴더 열기, 브라우저 열기, 배우 CSV 위치, 다른 드라이브 목록.
import { spawn } from 'child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'fs';
import { join } from 'path';
import { parseEnv } from 'util';
import { rootOf } from './paths.js';
import * as windows from './windows.js';

const PROMPT = '품번 폴더가 들어 있는 상위 폴더를 선택하세요';

// 맥 폴더 선택 창. 처음에 보여줄 폴더는 인자로 넘겨 따옴표가 있어도 스크립트가 깨지지 않게 한다.
const MAC_CHOOSER = [
    'on run argv',
    'activate',
    'try',
    'set startAt to (POSIX file (item 1 of argv)) as alias',
    `return POSIX path of (choose folder with prompt "${PROMPT}" default location startAt)`,
    'on error number errorNumber',
    'if errorNumber is -128 then error number -128',
    'end try',
    `return POSIX path of (choose folder with prompt "${PROMPT}")`,
    'end run',
];

// 쓰는 함수를 넘겨 시험할 수 있게 한다. platform은 process.platform 값('win32', 'darwin').
export function createPlatform({ platform = process.platform, run = spawn, exists = existsSync, env = process.env,
    list = readdirSync, real = realpathSync } = {}) {
    const mac = platform === 'darwin';

    // 맥은 osascript가 바로 뜨므로 미리 준비하지 않는다. 다시 부르거나 signal이 중단되면 떠 있던 창을 닫는다.
    let opened = null;
    function chooseOnMac(start = '', signal) {
        opened?.kill();
        const args = MAC_CHOOSER.flatMap(line => ['-e', line]);
        if (start) args.push(String(start));
        const child = opened = run('osascript', args, { stdio: ['ignore', 'pipe', 'pipe'] });
        return new Promise((resolve, reject) => {
            const close = () => child.kill();
            const fail = () => reject(new Error('폴더 선택 창을 열지 못했습니다. 경로를 직접 입력하세요.'));
            let path = '';
            let error = '';
            child.stdout.setEncoding('utf8').on('data', (text) => { path += text; });
            child.stderr.setEncoding('utf8').on('data', (text) => { error += text; });
            child.on('error', fail);
            child.on('close', (code) => {
                signal?.removeEventListener('abort', close);
                if (opened === child) opened = null;
                if (child.killed || (code && error.includes('-128'))) resolve({ path: null });   // 닫았거나 취소함
                else if (code) fail();
                else resolve({ path: path.replace(/\n$/, '').replace(/(.)\/$/, '$1') || null });
            });
            signal?.addEventListener('abort', close);
        });
    }

    // 폴더를 탐색기나 Finder로 연다. 윈도우는 이름에 쉼표가 있어도 되도록 따옴표로 감싼다(폴더명에는 따옴표를 쓸 수 없다).
    function showFolder(path) {
        const child = mac ? run('open', [path], { detached: true, stdio: 'ignore' })
            : run('explorer.exe', [`"${path}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
    }

    // 사이트 조회에 Chrome이 필요하므로 기본 브라우저가 아닌 Chrome으로 연다. 없을 때만 기본 브라우저를 쓴다.
    function openPage(url, onFail = () => {}) {
        if (mac) {
            const child = run('open', ['-a', 'Google Chrome', url], { stdio: 'ignore' });
            child.on('error', onFail);
            child.on('exit', (code) => {
                if (!code) return;
                const other = run('open', [url], { stdio: 'ignore' });
                other.on('error', onFail);
                other.on('exit', (again) => { if (again) onFail(); });
            });
            return;
        }
        const chrome = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
            .filter(Boolean).map(dir => join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe')).find(file => exists(file));
        const child = chrome ? run(chrome, [url], { detached: true, stdio: 'ignore' }) : run('explorer.exe', [url], { detached: true, stdio: 'ignore' });
        child.on('error', onFail);
        child.unref();
    }

    // 배우 CSV 위치. 맥은 folder-renamer와 같은 파일을 쓰도록 ACTRESS_CSV(환경 변수 AVDICT_ACTRESS_CSV 또는 .env)로 정한다.
    // 정하지 않으면 data 폴더의 actress_sizes.csv.
    function actressCsv(envFile, data) {
        if (env.AVDICT_ACTRESS_CSV) return env.AVDICT_ACTRESS_CSV;
        try {
            const value = parseEnv(readFileSync(envFile, 'utf-8')).ACTRESS_CSV;
            if (value) return value;
        } catch (err) {
            if (err.code !== 'ENOENT') throw err;
        }
        return join(data, 'actress_sizes.csv');
    }

    // 시동 디스크를 뺀 드라이브. 윈도우는 A:\~Z:\, 맥은 /Volumes 아래 볼륨(시동 디스크는 /를 가리키는 링크).
    function otherDrives() {
        if (!mac) {
            return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter => `${letter}:\\`)
                .filter(drive => drive !== rootOf(env.SystemRoot || 'C:\\Windows') && exists(drive));
        }
        let names = [];
        try { names = list('/Volumes'); } catch { return []; }
        return names.filter(name => !name.startsWith('.')).map(name => `/Volumes/${name}/`).filter((volume) => {
            try { return real(volume) !== '/'; } catch { return false; }
        });
    }

    return {
        mac,
        prepareChooser: mac ? () => {} : windows.prepareChooser,
        chooseFolder: mac ? chooseOnMac : windows.chooseFolder,
        showFolder,
        openPage,
        actressCsv,
        otherDrives,
    };
}

export const { prepareChooser, chooseFolder, showFolder, openPage, actressCsv, otherDrives } = createPlatform();
