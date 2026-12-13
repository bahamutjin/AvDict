import { spawn } from 'child_process';
import { readFileSync } from 'fs';

// -EncodedCommand로 넘기면 스크립트의 한글이 깨지지 않고, 스크립트 실행을 막은 컴퓨터에서도 된다.
const SCRIPT = Buffer.from(readFileSync(new URL('./choose-folder.ps1', import.meta.url), 'utf-8').replace(/^\uFEFF/, ''), 'utf16le').toString('base64');

let waiting = null;   // 미리 준비해 둔 선택 창
let opened = null;    // 화면에 떠 있는 선택 창

// 선택 창은 준비에 몇 초가 걸리므로 서버를 켤 때와 창을 띄울 때 다음 창을 준비해 둔다.
export function prepareChooser() {
    if (waiting) return;
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', SCRIPT],
        { env: { ...process.env, AVDICT_PID: String(process.pid) }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const forget = () => { if (waiting === child) waiting = null; };
    child.on('error', forget);
    child.on('exit', forget);
    child.stdin.on('error', () => {});
    waiting = child;
}

// 폴더 선택 창을 띄운다. 취소하면 path가 null이다. 다시 부르거나 signal이 중단되면 떠 있던 창을 닫는다.
export function chooseFolder(start = '', signal) {
    opened?.kill();
    prepareChooser();
    const child = opened = waiting;
    waiting = null;
    return new Promise((resolve, reject) => {
        const close = () => child.kill();
        const fail = () => reject(new Error('폴더 선택 창을 열지 못했습니다. 경로를 직접 입력하세요.'));
        let path = '';
        child.stdout.setEncoding('utf8').on('data', (text) => { path += text; });
        child.on('error', fail);
        child.on('close', (code) => {
            signal?.removeEventListener('abort', close);
            if (opened === child) opened = null;
            if (child.killed) resolve({ path: null });
            else if (code) fail();
            else resolve({ path: path || null });
        });
        signal?.addEventListener('abort', close);
        child.stdin.end(`${Buffer.from(String(start ?? '')).toString('base64')}\n`);
        prepareChooser();   // 떠 있는 동안 다시 눌러도 바로 뜨게 한다.
    });
}
