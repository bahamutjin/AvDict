import { createHash } from 'crypto';
import { existsSync, readFileSync, watchFile } from 'fs';
import { parseEnv } from 'util';
import { parseCsv } from './history.js';

const DELAY = 60 * 1000;         // 바뀐 뒤 보내기까지. 작업 중에 줄마다 보내지 않게 모은다.
const RETRY = 5 * 60 * 1000;

// CSV 파일을 구글 시트에 그대로 옮긴다(CSV → 시트 한 방향). 시트에는 web/sheets.gs가 붙어 있어야 한다.
// files: { 시트 이름: CSV 경로 }. 주소는 envFile의 SHEETS_URL이며, 없으면 아무것도 보내지 않는다.
export function createSheetSync(envFile, files) {
    const sent = {};   // { 시트 이름: 마지막으로 보낸 내용의 해시 }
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

    async function send(target, name, rows) {
        const res = await fetch(target, { method: 'POST', body: JSON.stringify({ name, rows }), signal: AbortSignal.timeout(90000) });
        const result = await res.json().catch(() => {
            throw new Error(`구글 시트가 응답하지 않습니다(HTTP ${res.status}). 웹 앱 배포의 액세스 권한이 '모든 사용자'인지 확인하세요.`);
        });
        if (!result.ok) throw new Error(`구글 시트 저장 실패: ${result.error}`);
        status.sheet = result.url;
    }

    async function push(again) {
        const target = url();
        if (!target) throw new Error('.env에 SHEETS_URL이 없습니다.');
        for (const [name, file] of Object.entries(files)) {
            if (!existsSync(file)) continue;
            const text = readFileSync(file, 'utf-8').replace(/^﻿/, '');
            const hash = createHash('sha256').update(target + text).digest('hex');
            if (!again && sent[name] === hash) continue;
            const rows = parseCsv(text);
            if (!rows.length) continue;   // 빈 파일로 시트를 지우지 않는다.
            await send(target, name, rows.map(row => rows[0].map((_, i) => row[i] ?? '')));
            sent[name] = hash;
            status.rows[name] = rows.length - 1;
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
