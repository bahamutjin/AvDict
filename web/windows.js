import { execFile } from 'child_process';
import { readFileSync } from 'fs';

// -EncodedCommand로 넘기면 스크립트의 한글이 깨지지 않고, 스크립트 실행을 막은 컴퓨터에서도 된다.
const SCRIPT = Buffer.from(readFileSync(new URL('./choose-folder.ps1', import.meta.url), 'utf-8').replace(/^﻿/, ''), 'utf16le').toString('base64');

let open = null;

// 폴더 선택 창을 띄운다. 취소하면 path가 null이다. 이미 떠 있으면 새로 띄우지 않고 그 결과를 함께 기다린다.
export function chooseFolder(start = '') {
    open ??= new Promise((resolve, reject) => {
        const env = { ...process.env, AVDICT_START: String(start ?? '') };
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', SCRIPT], { env, windowsHide: true }, (err, stdout) => {
            if (err) reject(new Error('폴더 선택 창을 열지 못했습니다. 경로를 직접 입력하세요.'));
            else resolve({ path: stdout || null });
        });
    }).finally(() => { open = null; });
    return open;
}
