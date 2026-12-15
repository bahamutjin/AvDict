// 폴더를 고를 때 구글 시트의 배우 정보를 먼저 받는지, 시트가 응답하지 않거나 실패해도 폴더 목록이 열리는지.
// 실제 서버(web/server.js)를 임시 폴더로 켜고, 시트 주소는 test/sheets-pull-fetch.mjs가 가로챈다.
import { describe, it, expect, afterEach } from 'vitest';
import { spawn } from 'child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const SERVER = fileURLToPath(new URL('../web/server.js', import.meta.url));
const FAKE = pathToFileURL(fileURLToPath(new URL('./sheets-pull-fetch.mjs', import.meta.url))).href;
const CSV = 'ja,ko,sizes,used,source,original,updated,main\r\nA,에이,B80-W55-H80,true,x,x,,\r\n';
let server;
let dir;

// 임시 자료 폴더와 .env로 서버를 켠다. sheet: 가짜 시트의 동작(없으면 SHEETS_URL을 넣지 않음)
async function start(sheet) {
    dir = mkdtempSync(join(tmpdir(), 'avdict-pull-'));
    const data = join(dir, 'data');
    mkdirSync(join(dir, 'works', 'SSIS-001'), { recursive: true });
    mkdirSync(data);
    writeFileSync(join(data, 'actress_sizes.csv'), CSV);
    writeFileSync(join(dir, '.env'), sheet ? 'SHEETS_URL=https://script.google.com/macros/s/test/exec\n' : '');
    const port = 4400 + Math.floor(Math.random() * 500);
    server = spawn(process.execPath, ['--import', FAKE, SERVER], {
        env: { ...process.env, PORT: String(port), AVDICT_DATA: data, AVDICT_ENV: join(dir, '.env'), AVDICT_TEST_SHEET: sheet ?? '', AVDICT_ACTRESS_CSV: '' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
        server.stdout.on('data', (text) => { if (String(text).includes('AvDict 페이지')) resolve(); });
        server.on('exit', (code) => reject(new Error(`서버가 꺼졌습니다(${code})`)));
    });
    return async (name, body) => {
        const res = await fetch(`http://localhost:${port}/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        return res.json();
    };
}

afterEach(() => {
    server?.kill();
    server = null;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

describe('폴더를 고를 때 배우 정보 받기', () => {
    it('시트를 연결하지 않았으면 기다리지 않고 바로 읽는다', async () => {
        const api = await start();
        const begin = Date.now();
        const result = await api('scan', { path: join(dir, 'works') });
        expect(Date.now() - begin).toBeLessThan(5000);
        expect(result.items.map(item => item.code)).toEqual(['SSIS-001']);
        expect(result.sheetNote).toBe('');
        expect((await api('sheets', {})).ready).toBe(false);
        // 모아보기 탭은 읽은 뒤와 처음 열 때 모두 목록(items)을 받아야 한다.
        for (const body of [{ paths: [join(dir, 'works')] }, {}]) expect((await api('library', body)).items).toBeInstanceOf(Array);
    });

    it('시트가 응답하지 않으면 15초 뒤 이 PC의 자료로 세 탭의 폴더를 읽고 알린다', async () => {
        const api = await start('hang');
        const begin = Date.now();
        const path = join(dir, 'works');
        const results = await Promise.all([api('scan', { path }), api('check', { path }), api('library', { paths: [path] })]);
        const took = Date.now() - begin;
        expect(took).toBeGreaterThanOrEqual(14000);
        expect(took).toBeLessThan(25000);
        expect(results[0].items.map(item => item.code)).toEqual(['SSIS-001']);
        for (const result of results) expect(result.sheetNote).toContain('15초 안에 받지 못해');
        expect(readFileSync(join(dir, 'data', 'actress_sizes.csv'), 'utf-8')).toBe(CSV);
    }, 40000);

    it('시트가 로그인 페이지를 주면 바로 이 PC의 자료로 읽고 이유를 알린다', async () => {
        const api = await start('html');
        const begin = Date.now();
        const result = await api('scan', { path: join(dir, 'works') });
        expect(Date.now() - begin).toBeLessThan(5000);
        expect(result.items).toHaveLength(1);
        expect(result.sheetNote).toContain('HTTP 200');
        expect(readFileSync(join(dir, 'data', 'actress_sizes.csv'), 'utf-8')).toBe(CSV);
    }, 20000);

    it('받은 배우와 열을 CSV에 쓰고 폴더를 읽는다', async () => {
        const api = await start('sheet');
        const result = await api('check', { path: join(dir, 'works') });
        expect(result.sheetNote).toBe('');
        const [header, ...lines] = readFileSync(join(dir, 'data', 'actress_sizes.csv'), 'utf-8').replace(/^﻿/, '').trim().split('\r\n');
        expect(header).toBe('ja,ko,sizes,used,source,original,updated,main,생년월일');
        expect(lines).toEqual(['A,에이,B80-W55-H80,true,x,x,,,', '新人,신인,,,,,,,2000-01-01']);
        const report = await api('sheets', {});
        expect(report).toMatchObject({ ready: true, error: '', conflicts: { '배우 정보': [] } });
        expect(report.rows['배우 정보']).toBe(2);
    }, 20000);
});
