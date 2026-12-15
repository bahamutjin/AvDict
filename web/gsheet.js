import { createHash } from 'crypto';
import { existsSync, readFileSync, watchFile, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { parseEnv } from 'util';
import { parseCsv } from './history.js';

const DELAY = 60 * 1000;         // 바뀐 뒤 보내기까지. 작업 중에 줄마다 보내지 않게 모은다.
const RETRY = 5 * 60 * 1000;
const SCRIPT_VERSION = 3;        // web/sheets.gs의 VERSION과 같아야 한다.

// CSV에서 바뀐 줄만 구글 시트에 옮긴다(CSV → 시트 한 방향). 시트에는 web/sheets.gs가 붙어 있어야 한다.
// 첫 열 값이 같은 줄을 한 묶음으로 보고, 지난번에 보낸 뒤 바뀐 묶음만 보낸다. 시트는 그 묶음의 줄만
// 고치거나 추가하며, CSV에 없는 줄과 열(다른 곳에서 시트에 넣은 것)은 그대로 둔다.
// files: { 시트 이름: CSV 경로 }. 주소는 envFile의 SHEETS_URL이며, 없으면 아무것도 보내지 않는다.
// pull: { 시트 이름: async (시트의 줄) => {} }. 보내기 전에 시트 내용을 받아 CSV에 합칠 시트만 준다.
export function createSheetSync(envFile, files, pull = {}) {
    // 마지막으로 보낸 묶음의 해시. 서버를 다시 켜도 바뀐 것만 보내도록 파일에 남긴다.
    const stateFile = join(dirname(envFile), '.sheets-sent.json');
    let state = { target: '', sheets: {} };
    try {
        state = JSON.parse(readFileSync(stateFile, 'utf-8'));
    } catch { /* 처음이면 모두 보낸다 */ }
    const status = { rows: {}, time: '', error: '', sheet: '' };
    let timer;
    let running = Promise.resolve();   // 한 번에 하나씩 보낸다.

    function url() {
        const value = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf-8')).SHEETS_URL?.trim() : '';
        // 자료가 다른 곳으로 나가지 않게 Apps Script 주소만 받는다.
        if (value && !/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(value)) {
            throw new Error('.env의 SHEETS_URL이 Apps Script 웹 앱 주소(https://script.google.com/macros/s/…/exec)가 아닙니다.');
        }
        return value;
    }

    async function request(target, body) {
        const res = await fetch(target, body ? { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(90000) }
            : { signal: AbortSignal.timeout(90000) });
        const result = await res.json().catch(() => {
            throw new Error(`구글 시트가 응답하지 않습니다(HTTP ${res.status}). 웹 앱 배포의 액세스 권한이 '모든 사용자'인지 확인하세요.`);
        });
        if (result.version !== SCRIPT_VERSION) {
            throw new Error('구글 시트의 Apps Script가 예전 버전입니다. 동기화 창에서 스크립트를 다시 복사해 붙여넣고, 배포 관리에서 새 버전으로 배포하세요.');
        }
        if (!result.ok) throw new Error(`구글 시트 ${body ? '저장' : '읽기'} 실패: ${result.error}`);
        status.sheet = result.url;
        return result;
    }

    // again: 바뀌지 않은 묶음도 모두 보낸다.
    async function push(again) {
        const target = url();
        if (!target) throw new Error('.env에 SHEETS_URL이 없습니다.');
        if (state.target !== target) state = { target, sheets: {} };
        for (const [name, file] of Object.entries(files)) {
            if (!existsSync(file)) continue;
            if (pull[name]) {
                const { rows } = await request(`${target}?name=${encodeURIComponent(name)}`);
                if (rows.length > 1) await pull[name](rows);
            }
            const rows = parseCsv(readFileSync(file, 'utf-8').replace(/^﻿/, ''));
            if (!rows.length) continue;   // 빈 파일로 시트를 지우지 않는다.
            const [header, ...body] = rows.map(row => rows[0].map((_, i) => row[i] ?? ''));
            const groups = {};
            for (const row of body) (groups[row[0]] ??= []).push(row);
            const hashes = Object.fromEntries(Object.entries(groups).map(([key, group]) =>
                [key, createHash('sha256').update(JSON.stringify([header, group])).digest('hex')]));
            const old = state.sheets[name] ?? {};
            const changed = Object.keys(groups).filter(key => again || old[key] !== hashes[key]);
            if (changed.length) await request(target, { name, header, groups: Object.fromEntries(changed.map(key => [key, groups[key]])) });
            // CSV에서 사라진 묶음은 시트에서 지우지 않으므로 기억에서도 뺀다.
            state.sheets[name] = hashes;
            writeFileSync(stateFile, JSON.stringify(state));
            status.rows[name] = body.length;
        }
    }

    // again: 바뀌지 않은 파일도 다시 보낸다. 실패하면 나중에 다시 시도한다.
    async function sync(again = false) {
        clearTimeout(timer);
        timer = null;
        running = running.then(() => push(again)).then(() => {
            Object.assign(status, { time: new Date().toLocaleString('sv-SE'), error: '' });
        }, (err) => {
            status.error = err.message;
            console.error(err.message);
            schedule(RETRY);
        });
        await running;
        return report();
    }

    function schedule(delay = DELAY) {
        timer ??= setTimeout(() => { if (report().ready) sync(); else timer = null; }, delay);
    }

    function report() {
        try {
            return { ...status, ready: Boolean(url()) };
        } catch (err) {
            return { ...status, ready: false, error: err.message };
        }
    }

    // folder-renamer가 고친 것도 알 수 있게 파일을 지켜본다. 서버가 꺼져 있던 동안의 변경은 켤 때 보낸다.
    function start() {
        for (const file of [envFile, ...Object.values(files)]) watchFile(file, { interval: 5000 }, () => schedule());
        schedule(5000);
    }

    return { start, sync, report };
}
