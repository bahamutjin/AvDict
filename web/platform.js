// Windows와 macOS에서 다르게 동작하는 부분. process.platform으로 고른다.
// 폴더 선택 창, 탐색기(Finder)로 폴더 열기, 브라우저 열기, 배우 CSV 위치, 다른 드라이브 목록.
import { execFile, spawn } from 'child_process';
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

// 명령을 실행하고 표준 출력을 돌려준다. 실패해도 멈추지 않고 ''를 준다(끌 것이 없거나 이미 꺼진 경우).
const quiet = (file, args) => new Promise(resolve => execFile(file, args, { windowsHide: true }, (err, out) => resolve(err ? '' : String(out))));

// 맥: 그 tty를 쓰는 Terminal 창을 닫는다.
const CLOSE_TERMINAL = [
    'on run argv',
    'tell application "Terminal"',
    // 닫으면 번호가 당겨지므로 뒤에서부터 본다. 탭이 없는 창(설정 창 등)은 오류가 나므로 건너뛴다.
    'repeat with i from (count windows) to 1 by -1',
    'try',
    // 서버가 끝난 창은 tty 끝에 탭이 붙어 나오기도 한다(Terminal 안에서 tab은 탭 객체이므로 글자 코드로 쓴다).
    'set t to tty of selected tab of window i',
    'if t is (item 1 of argv) or t is ((item 1 of argv) & (character id 9)) then close window i',
    'end try',
    'end repeat',
    'end tell',
    'end run',
];

// ps 출력에서 사용자가 쓰는 Chrome 본체의 PID를 고른다. 화면 시험이 띄운 Chrome(--headless, --user-data-dir)과 Helper는 뺀다.
const userChrome = processes => processes.split('\n')
    .filter(line => !/ --(headless|user-data-dir)\b/.test(line))
    .map(line => line.match(/^\s*(\d+) +\/\S*\/Google Chrome\.app\/Contents\/MacOS\/Google Chrome(?: |$)/)?.[1]).find(Boolean);

// 맥: Chrome에 이미 열린 같은 화면의 탭을 새로고침하고 앞으로 가져온다. 새로고침했으면 found를 출력한다.
// 주소 뒤에 #나 ?가 붙은 탭도 같은 화면으로 보고, /javer처럼 다른 화면은 건드리지 않는다.
// 이름으로 부르면 시험용 headless Chrome에 붙기도 하므로, PID로 부를 수 있는 JXA(osascript -l JavaScript)로 쓴다.
const RELOAD_TAB = `function run([pid, url]) {
    const chrome = Application(Number(pid));
    let found = null;
    for (const w of chrome.windows()) {
        try {
            const id = w.id();
            const active = w.activeTabIndex();
            w.tabs.url().forEach((address, i) => {
                if (address !== url && !address.startsWith(url + '#') && !address.startsWith(url + '?')) return;
                // 처음 찾은 탭을 쓰되, 그 창에서 보고 있는 탭이 있으면 그것을 먼저 쓴다.
                if (!found || (!found.active && i + 1 === active)) found = { id, tab: i + 1, active: i + 1 === active };
            });
        } catch (err) {}
    }
    if (!found) return '';
    const win = chrome.windows.byId(found.id);
    win.tabs[found.tab - 1].reload();
    // 새로고침한 뒤에는 앞으로 가져오지 못해도 새 탭을 또 열지 않게 오류를 넘긴다.
    try {
        win.activeTabIndex = found.tab;
        win.minimized = false;
        win.index = 1;
        chrome.activate();
    } catch (err) {}
    return 'found';
}`;

// 쓰는 함수를 넘겨 시험할 수 있게 한다. platform은 process.platform 값('win32', 'darwin').
export function createPlatform({ platform = process.platform, run = spawn, exists = existsSync, env = process.env,
    list = readdirSync, real = realpathSync, output = quiet, self = { pid: process.pid, ppid: process.ppid },
    pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
    const mac = platform === 'darwin';

    // port에서 듣고 있는 서버를 끄고, 그 서버를 띄운 창(맥 Terminal, 윈도우 명령 창)도 닫는다. 이 프로그램이 뜬 창은 닫지 않는다.
    // AvDict인지는 부르는 쪽(web/start.js)이 확인한다. 끈 프로세스 수를 돌려준다.
    async function stopServer(port) {
        if (mac) {
            const pids = (await output('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'])).split(/\s+/).filter(Boolean);
            const own = (await output('ps', ['-o', 'tty=', '-p', String(self.pid)])).trim();
            for (const pid of pids) {
                const tty = (await output('ps', ['-o', 'tty=', '-p', pid])).trim();
                await output('kill', [pid]);
                if (!/^ttys\d+$/.test(tty) || tty === own) continue;
                // 같은 창에 Claude(텔레그램 연동 등)나 tmux가 있으면 서버만 끄고 창은 건드리지 않는다.
                if (/claude|telegram|tmux/i.test(await output('ps', ['-o', 'command=', '-t', tty]))) continue;
                // 서버가 꺼지면 start-web.command가 키 입력을 기다리므로 그 창의 셸까지 끝낸 뒤 창을 닫는다.
                // (맥 pkill -t는 이름 없이 쓰면 아무것도 잡지 않는다. root인 login은 끌 수 없지만 셸이 끝나면 함께 끝난다.)
                const left = (await output('ps', ['-o', 'pid=', '-t', tty])).split(/\s+/).filter(Boolean);
                if (left.length) await output('kill', ['-9', ...left]);
                // 프로세스가 남은 채 창을 닫으면 Terminal이 종료할지 묻는다. 모두 끝날 때까지(최대 3초) 기다린다.
                for (let i = 0; i < 30 && (await output('ps', ['-o', 'pid=', '-t', tty])).trim(); i++) await pause(100);
                await output('osascript', [...CLOSE_TERMINAL.flatMap(line => ['-e', line]), `/dev/${tty}`]);
            }
            return pids.length;
        }
        const pids = new Set((await output('netstat', ['-ano', '-p', 'tcp'])).split(/\r?\n/)
            .map(line => line.trim().split(/\s+/))
            .filter(([, local, , state]) => state === 'LISTENING' && local?.endsWith(`:${port}`))
            .map(cols => cols[4]));
        for (const pid of pids) {
            // 부모가 start-web.cmd의 명령 창(cmd.exe)이면 창째 끈다(/T: 자식인 node도 함께).
            const [parent, name] = (await output('powershell.exe', ['-NoProfile', '-Command',
                `$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}'; $q = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"; "$($p.ParentProcessId) $($q.Name)"`])).trim().split(' ');
            const target = name?.toLowerCase() === 'cmd.exe' && Number(parent) !== self.ppid ? parent : pid;
            await output('taskkill', ['/PID', String(target), '/T', '/F']);
        }
        return pids.size;
    }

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

    // 맥: 이미 열린 탭을 새로고침했으면 true. Chrome이 꺼져 있거나 못 찾았거나 실패하면(자동화 권한 거절 포함) false.
    async function reloadTab(url) {
        try {
            const pid = userChrome(await output('ps', ['-xwwo', 'pid=,command=']));
            return Boolean(pid) && (await output('osascript', ['-l', 'JavaScript', '-e', RELOAD_TAB, pid, url])).trim() === 'found';
        } catch { return false; }
    }

    // 사이트 조회에 Chrome이 필요하므로 기본 브라우저가 아닌 Chrome으로 연다. 없을 때만 기본 브라우저를 쓴다.
    // 맥은 이미 열린 탭이 있으면 새로고침만 하고, 없으면 새 탭을 연다.
    function openPage(url, onFail = () => {}) {
        if (mac) {
            reloadTab(url).then((reloaded) => {
                if (reloaded) return;
                const child = run('open', ['-a', 'Google Chrome', url], { stdio: 'ignore' });
                child.on('error', onFail);
                child.on('exit', (code) => {
                    if (!code) return;
                    const other = run('open', [url], { stdio: 'ignore' });
                    other.on('error', onFail);
                    other.on('exit', (again) => { if (again) onFail(); });
                });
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
        stopServer,
        actressCsv,
        otherDrives,
    };
}

export const { prepareChooser, chooseFolder, showFolder, openPage, stopServer, actressCsv, otherDrives } = createPlatform();
