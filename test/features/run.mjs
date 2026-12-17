// docs/feature-spec.md의 번호대로 실제 화면을 눌러 시험한다.
import { execFileSync, spawn } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { get } from 'http';
import { networkInterfaces, tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { chrome, sleep } from './chrome.mjs';
import { dialogs } from './dialog.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const MAC = process.platform === 'darwin';
// 더블클릭 실행 파일(start-web.cmd, 맥은 start-web.command)을 그대로 실행한다
const START = MAC ? ['bash', ['start-web.command']] : ['cmd.exe', ['/d', '/c', '.\\start-web.cmd']];
const OFFLINE = process.argv.includes('--offline');
const PORT = process.env.PORT || 4310;
const ONLY = process.argv.find(arg => arg.startsWith('--only='))?.slice(7) || '';   // 예: --only=1. 또는 --only=9.8
const PAGE = `http://localhost:${PORT}/`;

if (await fetch(PAGE).then(() => true, () => false)) {
    console.error(`${PORT}번 포트를 쓰는 중입니다. AvDict를 끄고 다시 실행하세요.`);
    process.exit(1);
}

const TEMP = mkdtempSync(join(tmpdir(), 'avdict-features-'));
const DATA = join(TEMP, 'data');
const env = { ...process.env, AVDICT_DATA: DATA, AVDICT_ENV: join(TEMP, '.env'), AVDICT_NO_BROWSER: '1' };

const results = [];
function check(ok, text) { if (!ok) throw new Error(text); }
const same = (a, b, text = '') => check(JSON.stringify(a) === JSON.stringify(b), `${text} 기대 ${JSON.stringify(b)}, 실제 ${JSON.stringify(a)}`);
async function test(id, name, work) {
    if (!id.startsWith(ONLY)) return;
    const start = Date.now();
    let error = '', note = '';
    try { note = await work() ?? ''; } catch (err) { error = err.message; }
    results.push({ id, error });
    console.log(`${error ? '실패' : '통과'}  ${id.padEnd(5)}${name} (${((Date.now() - start) / 1000).toFixed(1)}초)${error || note ? `\n        ${error || note}` : ''}`);
}
// 폴더 선택 창을 찾는 시험(dialog.mjs)은 윈도우에서만 한다
async function windowsOnly(id, name, work) {
    if (!id.startsWith(ONLY)) return;
    if (dialog) return test(id, name, work);
    results.push({ id, skipped: true });
    console.log(`생략  ${id.padEnd(5)}${name} (윈도우에서만)`);
}
async function site(id, name, work) {
    if (!id.startsWith(ONLY)) return;
    if (!OFFLINE) return test(id, name, work);
    results.push({ id, skipped: true });
    console.log(`생략  ${id.padEnd(5)}${name}`);
}

// ---- 시험용 자료와 폴더 ----
const PEOPLE = '﻿ja,ko,sizes,used,source,original,updated,main\r\n新川空,아라카와 소라,B87(F컵)-W57-H86,,,,,\r\n葵つかさ,아오이 츠카사,B88(E컵)-W58-H86,,,,,\r\nAIKA,아이카,B79(G컵)-W52-H78,,,,,\r\n';
const make = (...path) => { mkdirSync(join(TEMP, ...path), { recursive: true }); return join(TEMP, ...path); };
make('data');
writeFileSync(join(DATA, 'actress_sizes.csv'), PEOPLE);
const NEW = make('새 폴더 🎬');
writeFileSync(join(make('새 폴더 🎬', 'START-389'), 'video.mp4'), '내용');
writeFileSync(join(make('새 폴더 🎬', '안쪽', 'ssis001 1080p'), 'sub.srt'), '1');
make('새 폴더 🎬', 'ZZZZ-9999');
make('새 폴더 🎬', 'FC2-PPV-1234567 한글 제목');
make('새 폴더 🎬', '.숨김', 'ABP-123');
const CHECK = make('정리한 폴더');
const UNFILLED = 'START-389 여행 이야기 아라카와 소라#新川空';
const FILLED = `${UNFILLED}(B87(F컵)-W57-H86)`;
make('정리한 폴더', UNFILLED);
make('정리한 폴더', 'SSIS-002 [삭제] 지난 이야기 아오이 츠카사#葵つかさ');
writeFileSync(join(make('정리한 폴더', 'SSIS-003 완성된 이야기 아오이 츠카사#葵つかさ(B88(E컵)-W58-H86)'), 'a.jpg'), '1');
make('정리한 폴더', 'SSIS-004');

// ---- 서버 ----
const ADDED = join(REPO, 'web', 'feature-test-temp.js');   // 코드가 바뀐 상황을 만드는 임시 파일
let server;
async function up() {
    let log = '';
    server = spawn(...START, { cwd: REPO, env, windowsHide: true });
    for (const stream of [server.stdout, server.stderr]) stream.setEncoding('utf8').on('data', (text) => { log += text; });
    for (let i = 0; i < 80 && !log.includes('이 창을 닫으면'); i++) await sleep(250);
    check(log.includes('이 창을 닫으면'), `켜지지 않음: ${log}`);
    return log;
}
// 선택 창이 스스로 닫히는지 보려고 하위 프로세스는 남기고 서버만 끈다.
const down = () => MAC
    ? execFileSync('bash', ['-c', `lsof -ti tcp:${PORT} -sTCP:LISTEN | xargs kill -9 2>/dev/null; exit 0`])
    : execFileSync('powershell', ['-NoProfile', '-Command',
        `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; exit 0`]);

// ---- 화면 조작 ----
const c = await chrome(9339);
const dialog = await dialogs();
const message = () => c.js(`document.getElementById('message').textContent`);
const says = (part, ms) => c.until(`document.getElementById('message').textContent.includes(${JSON.stringify(part)})`, ms);
const setPath = (path) => c.js(`document.getElementById('path').value=${JSON.stringify(path)}`);
const read = async (path, part = '찾았습니다') => { await c.js(`document.getElementById('message').textContent=''`); await setPath(path); await c.click('#scan'); await says(part, 20000); };
async function opens() {
    const start = Date.now();
    while (Date.now() - start < 10000) {
        if (await dialog.count()) return (Date.now() - start) / 1000;
        await sleep(50);
    }
    throw new Error('선택 창이 뜨지 않음');
}
// 다음 선택 창이 준비될 시간을 준 뒤 누른다.
const choose = async () => { await sleep(3000); await c.click('#choose'); return opens(); };
// 작업이 이어질 수 있으므로 잠깐 뒤에도 멈춰 있어야 끝난 것으로 본다.
async function finish() {
    do {
        await sleep(700);
        await c.until(`!document.getElementById('scan').disabled`, 1800000);
        await sleep(700);
    } while (await c.js(`document.getElementById('scan').disabled`));
}
const rows = () => c.js(`[...document.querySelectorAll('#rows tr')].map(r=>[...r.cells].map(x=>x.innerText.trim()))`);
const row = async (code) => (await rows()).find(r => r[3].startsWith(code));
const pick = (...codes) => c.js(`document.querySelectorAll('#rows tr').forEach(r=>{const b=r.cells[0].firstChild;if(b.checked!==${JSON.stringify(codes)}.some(x=>r.cells[3].innerText.startsWith(x)))b.click()})`);
const api = (name, body = {}) => c.js(`fetch('/api/${name}',{method:'POST',headers:{'Content-Type':'application/json'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.json())`);

try {
    if (ONLY && !ONLY.startsWith('1.')) {
        await up();
        await c.go(PAGE);
    }

    // ---- 1. 실행 ----
    await test('1.1', '실행하면 서버와 화면이 열린다', async () => {
        await up();
        await c.go(PAGE);
        await c.until(`document.title.includes('·')`).catch(() => {});   // 제목은 /api/role 응답 뒤에 역할이 붙는다
        same(await c.js('document.title'), 'AvDict 폴더 조회 · 수집용');
    });
    await test('1.2', '이미 켜져 있으면 그 서버를 끄고 새로 켠다', async () => {
        const old = server;
        const before = await c.js(`fetch('/api/version').then(r=>r.text())`).catch(() => '');
        const log = await up();
        check(log.includes('끄고 새로 켭니다'), log);
        old.kill();   // 서버가 꺼진 뒤 키 입력을 기다리는 이전 시작 스크립트
        await c.go(PAGE);
        await c.until(`document.title.includes('·')`).catch(() => {});   // 제목은 /api/role 응답 뒤에 역할이 붙는다
        same(await c.js('document.title'), 'AvDict 폴더 조회 · 수집용', `새 서버 응답 없음(이전: ${before.slice(0, 80)})`);
    });
    await test('1.3', '꺼지면 한국어로 알리고, 다시 켜면 이어서 쓴다', async () => {
        down();
        await sleep(800);
        await c.click('#choose');
        await says('AvDict가 꺼져 있습니다');
        await up();
        await read(NEW);
    });

    const notice = async () => {
        await sleep(3200);
        await c.js(`window.dispatchEvent(new Event('focus'))`);
        await sleep(500);
        return c.js(`document.getElementById('notice').hidden ? '' : document.getElementById('notice').innerText`);
    };
    await test('1.4', '옛 버전이 켜져 있으면 알린다', async () => {
        await c.go(PAGE);
        same(await notice(), '', '바뀌기 전');
        writeFileSync(ADDED, '');
        const text = await notice();
        check(text.includes('옛 버전이 켜져 있습니다') && !text.includes('새로고침'), text);
        await read(NEW);
    });
    await test('1.5', '화면이 옛것이면 새로고침하게 한다', async () => {
        down();
        await up();
        const text = await notice();
        check(text.includes('이 화면은 옛 버전입니다'), text);
        await c.click('#reload');
        await sleep(1000);
        same(await notice(), '', '새로고침 뒤');
        rmSync(ADDED);
        down();
        await up();
        await c.go(PAGE);
        await read(NEW);
    });

    // ---- 2. 폴더 선택 ----
    await windowsOnly('2.1', '선택 창이 3초 안에 맨 위에 뜬다', async () => {
        await setPath(NEW);
        const time = await choose();
        check(time < 3, `${time}초`);
        check(await dialog.top(), '맨 위가 아님');
        return `${time.toFixed(1)}초`;
    });
    await windowsOnly('2.2', '고른 폴더를 바로 읽는다', async () => {
        await sleep(800);
        await dialog.ok();
        await says('찾았습니다');
        same(await c.js(`document.getElementById('path').value`), NEW);
    });
    await windowsOnly('2.3', '취소하면 목록을 그대로 둔다', async () => {
        const before = (await rows()).length;
        await choose();
        await sleep(800);
        await dialog.cancel();
        await says('취소');
        same((await rows()).length, before, '줄 수');
    });
    await windowsOnly('2.4', '다시 눌러도 창은 하나다', async () => {
        await choose();
        await choose();
        await sleep(2000);
        same(await dialog.count(), 1, '창 수');
    });
    await windowsOnly('2.5', '창이 떠 있을 때 경로를 입력해 읽는다', async () => {
        await read(join(NEW, '안쪽'));
        await sleep(500);
        same(await dialog.count(), 0, '창 수');
        same((await rows()).length, 1, '줄 수');
    });
    await windowsOnly('2.6', '새로고침하거나 끄면 창도 닫힌다', async () => {
        await choose();
        await c.go(PAGE);
        await sleep(700);
        same(await dialog.count(), 0, '새로고침 뒤 창 수');
        await choose();
        down();
        await sleep(1500);
        same(await dialog.count(), 0, '끈 뒤 창 수');
        await up();
        await c.go(PAGE);
    });

    // ---- 3. 품번 읽기 ----
    await test('3.1', '하위 폴더까지 품번을 찾는다', async () => {
        await read(NEW);
        same((await rows()).map(r => r[3]).sort(), ['FC2-PPV-1234567', 'SSIS-001', 'START-389', 'ZZZZ-9999']);
    });
    await test('3.2', '제외한 폴더를 따로 보여준다', async () => {
        same(await c.js(`[...document.querySelectorAll('#skipped li')].map(x=>x.textContent)`), ['안쪽']);
    });
    await test('3.3', '품번 폴더 하나만 골라도 된다', async () => {
        await read(join(NEW, 'START-389'));
        same((await rows()).map(r => r[3]), ['START-389']);
    });
    await test('3.4', '따옴표로 감싼 경로를 읽는다', async () => {
        await read(`"${NEW}"`);
        same((await rows()).length, 4, '줄 수');
    });
    await test('3.5', '잘못된 경로는 이유를 알린다', async () => {
        await read('', '전체 경로를 입력하세요');
        await read(join(TEMP, '없음'), '폴더를 찾을 수 없습니다');
        await read(join(NEW, 'START-389', 'video.mp4'), '폴더가 아닙니다');
    });

    await test('8.1', '폴더의 자막 파일을 센다', async () => {
        await read(NEW);
        await pick('SSIS-001');
        await c.click('#subtitles');
        await finish();
        check((await row('SSIS-001'))[3].includes('폴더에 자막 1개'), (await row('SSIS-001'))[3]);
        check(!existsSync(join(DATA, 'subtitles.json')), '사이트를 검색함');
    });

    // ---- 4. 조회 ----
    await read(NEW);
    if (!OFFLINE) await sleep(35000);   // 확장 프로그램은 30초마다 서버를 찾는다.
    let guide = '';
    await site('4.1', '제목, 배우, 발매일, 커버를 채운다', async () => {
        await pick('START-389');
        await c.click('#start');
        await sleep(200);
        guide = await message();
        await finish();
        const r = await row('START-389');
        same(r[4], '완료', `${r[5]} / ${await message()}`);
        check(r[5] && r[6] && /\d{4}-\d{2}-\d{2}/.test(r[7]), JSON.stringify(r));
        await c.js(`document.querySelector('#rows img')?.scrollIntoView()`);
        await c.until(`[...document.querySelectorAll('#rows img')].some(i=>i.naturalWidth>0)`);
        return `출처 ${r[8]}, 발매일 ${r[7]}`;
    });
    await site('4.7', '사람 확인을 안내한다', () => check(guide.includes('사람 확인이 뜨면 눌러'), guide));
    await site('4.5', '선택한 항목만 조회한다', async () => {
        same([(await row('SSIS-001'))[4], (await row('ZZZZ'))[4]], ['대기', '대기']);
    });
    await site('4.3', '제목을 한국어로 번역한다', async () => {
        const [title] = (await row('START-389'))[5].split('\n');
        check(/[가-힣]/.test(title), `${title} / ${await message()}`);
        return title;
    });
    await site('4.4', '배우와 쓰리사이즈를 채운다', async () => {
        const cast = (await row('START-389'))[6].replace(/\s+/g, ' ');
        check(/[가-힣]/.test(cast) && /\d{2}\S*-W?\d{2}/.test(cast), `${cast} / ${await message()}`);
        return cast;
    });
    await site('4.6', '중지하면 지금 품번까지만 처리한다', async () => {
        await read(NEW);
        await pick('SSIS-001', 'START-389', 'ZZZZ-9999');
        await c.click('#start');
        await sleep(200);
        await c.click('#stop');
        await finish();
        check((await message()).includes('중지했습니다'), await message());
        const waiting = (await rows()).filter(r => r[4] === '대기').length;
        same(waiting, 3, '대기로 남은 수');
    });

    // ---- 5. 폴더명 변경 ----
    const field = `document.querySelector('#preview tbody textarea')`;
    const type = (text) => c.js(`(()=>{const f=${field};f.value=${JSON.stringify(text)};f.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    const choice = () => c.js(`(()=>{const b=document.querySelector('#preview tbody input');return {off:b.disabled,note:b.closest('tr').cells[4].innerText}})()`);
    const RENAMED = 'START-389 시험 제목 아라카와 소라#新川空';
    await site('5.1', '새 이름을 미리 보여준다', async () => {
        await read(NEW);
        await pick('START-389');
        await c.click('#start');
        await finish();
        await c.click('#previewNames');
        await finish();
        const name = await c.js(`${field}.value`);
        check(/^START-389 .*[가-힣].* [가-힣 ]+#\S+\(.*\d{2}\S*-W?\d{2}.*\)$/.test(name), name);
        check(existsSync(join(NEW, 'START-389')), '폴더가 바뀜');
        return name;
    });
    await site('5.2', '쓸 수 없는 이름은 선택할 수 없다', async () => {
        await type('START-389 제목?');
        let state = await choice();
        check(state.off && state.note.includes('쓸 수 없는 문자'), JSON.stringify(state));
        await type('다른 제목');
        state = await choice();
        check(state.off && state.note.includes('시작해야'), JSON.stringify(state));
    });
    await site('5.6', '폴더 이름을 255자까지 쓴다', async () => {
        await type('START-389 '.padEnd(255, '가'));
        let state = await choice();
        check(!state.off, JSON.stringify(state));
        check(state.note.includes('경로가 길어'), `5.7 안내 없음: ${state.note}`);
        await type('START-389 '.padEnd(256, '가'));
        state = await choice();
        check(state.off && state.note.includes('255자'), JSON.stringify(state));
    });
    await site('5.4', '같은 이름이 있으면 바꾸지 않는다', async () => {
        make('새 폴더 🎬', 'START-389 겹치는 이름');
        await type('START-389 겹치는 이름');
        await c.click('#rename');
        await finish();
        check((await message()).includes('같은 이름의 폴더가 이미 있습니다'), await message());
        check(existsSync(join(NEW, 'START-389', 'video.mp4')), '원래 폴더가 없음');
        rmSync(join(NEW, 'START-389 겹치는 이름'), { recursive: true });
    });
    await site('5.3', '보이는 이름으로 바꾸고 파일은 그대로 둔다', async () => {
        await type(RENAMED);
        await c.click('#rename');
        await finish();
        same(readdirSync(join(NEW, RENAMED)), ['video.mp4']);
        check(!existsSync(join(NEW, 'START-389')), '이전 이름이 남음');
        check((await row('START-389'))[2].startsWith(RENAMED), '목록이 그대로임');
    });
    await site('5.8', '이름을 바꿔도 내 평가를 남긴다', async () => {
        // 한글 제목이 있는 폴더는 줄 끝의 다시 조회로, 평가만 있는 폴더는 전체 조회처럼 선택 없이 새 이름이 나와야 한다.
        make('평가', 'START-389 AAAA(메모B) 옛 제목');
        make('평가', 'START-389 AAAAAA');
        await read(join(TEMP, '평가'));
        await c.js(`[...document.querySelectorAll('#rows tr')].find(r=>r.innerText.includes('옛 제목')).cells[9].querySelector('button').click()`);
        await finish();
        await c.click('#previewNames');
        await finish();
        const names = await c.js(`[...document.querySelectorAll('#preview tbody textarea')].map(t=>t.value)`);
        const name = names.find(n => n.includes('메모B')) || names.join(' / ');
        check(names.length === 2 && names.some(n => /^START-389 AAAAAA .*[가-힣].*#\S+/.test(n)), names.join(' / '));
        check(/^START-389 AAAA\(메모B\) .*[가-힣].*#\S+/.test(name) && !name.includes('옛 제목'), name);
        check(!(await choice()).note.includes('사라질'), '평가가 사라진다는 안내가 남음');
        await c.js(`(()=>{document.querySelectorAll('#preview tbody input').forEach(b=>{if(!b.checked)b.click()})})()`);
        await c.click('#rename');
        await finish();
        for (const n of names) check(existsSync(join(TEMP, '평가', n)), await message());
        return names.join('\n        ');
    });
    await test('5.5', '한글 제목이 있는 폴더는 뺀다', async () => {
        const { items } = await api('scan', { path: NEW });
        same(items.find(i => i.code.startsWith('FC2')).skip, '한글 제목 있음');
    });

    await site('8.2', '사이트에서 자막을 찾는다', async () => {
        await read(NEW);
        await pick('START-389');
        await c.click('#subtitles');
        await finish();
        const text = (await row('START-389'))[3].replace(/\s+/g, ' ');
        check(/사이트에 자막 (\d+개|없음)/.test(text), text);
        return text;
    });

    // ---- 9. 점검 ----
    const checks = () => c.js(`[...document.querySelectorAll('#checkRows tr')].filter(r=>!r.hidden).map(r=>[r.cells[1].firstChild.textContent.trim(),r.cells[2].innerText.trim()])`);
    const filter = (value) => c.js(`(()=>{const s=document.getElementById('checkFilter');s.value='${value}';s.onchange()})()`);
    await test('9.1', '빠진 정보를 찾는다', async () => {
        await c.click('#tabCheck');
        await read(CHECK, '정리한 폴더 3개');
        check((await message()).includes('아직 정리하지 않은 폴더 1개'), await message());
        await finish();
        same(await checks(), [[UNFILLED, '쓰리사이즈, 사진']]);
    });
    await test('9.2', '[삭제] 폴더와 보기 조건', async () => {
        await c.click('#checkNoDeleted');
        same((await checks()).length, 2, '[삭제] 포함');
        await c.click('#checkNoDeleted');
        await filter('actress');
        same(await checks(), [], '배우명 없음');
        await filter('all');
    });
    await test('9.3', '저장된 쓰리사이즈를 채운다', async () => {
        await c.click('#checkFind');
        await finish();
        same(await c.js(`document.querySelector('#checkRows tr:not([hidden]) textarea').value`), FILLED);
    });
    await test('9.4', '확인한 이름으로 바꾼다', async () => {
        await c.click('#checkRename');
        await finish();
        check(existsSync(join(CHECK, FILLED)), await message());
        same((await checks())[0], [FILLED, '사진']);
    });

    await test('9.5', '정보가 다 있는 폴더도 보여준다', async () => {
        await filter('every');
        check((await checks()).some(([folder]) => folder.startsWith('SSIS-003')), JSON.stringify(await checks()));
        same(await c.js(`document.getElementById('checkAgain').disabled`), true, '선택 전 다시 조회 잠김');
    });
    const DONE = '[삭제] START-389 AAA 직접 적은 제목 아라카와 소라#新川空(B80(A컵)-W50-H80)';
    const proposal = () => c.js(`(()=>{const r=[...document.querySelectorAll('#checkRows tr')].find(r=>r.innerText.includes('직접 적은'));return {name:r.querySelector('textarea').value,note:r.cells[4].innerText,path:r.cells[1].innerText}})()`);
    const again = async () => {
        await c.click('#checkAgain');
        await finish();
        return proposal();
    };
    await site('9.6', '이미 작업한 폴더를 다시 조회한다', async () => {
        make('다시 조회', DONE);
        await read(join(TEMP, '다시 조회'), '정리한 폴더 1개');
        await finish();
        await c.js(`document.getElementById('checkNoDeleted').checked && document.getElementById('checkNoDeleted').click()`);
        await filter('every');
        await c.js(`document.querySelector('#checkRows input').click()`);
        const { name, note } = await again();
        same(name, DONE.replace('B80(A컵)-W50-H80', 'B87(F컵)-W57-H86'), note);
        check(note.includes('다시 조회함'), note);
        return note;
    });
    await site('9.7', '제목도 새로 번역한다', async () => {
        await c.click('#checkTitle');
        const { name, note } = await again();
        check(/^\[삭제\] START-389 AAA .*[가-힣].* 아라카와 소라#新川空\(B87\(F컵\)-W57-H86\)$/.test(name) && !name.includes('직접 적은'), `${name} / ${note}`);
        check(existsSync(join(TEMP, '다시 조회', DONE)), '확인 전에 폴더가 바뀜');
        await c.click('#checkRename');
        await finish();
        check(existsSync(join(TEMP, '다시 조회', name)), await message());
        return name;
    });
    const MASKED = 'SORA-632 AAA 더블 갸루 강● 약물 아이카#AIKA(B79(G컵)-W52-H78)';
    make('검열', MASKED);
    make('검열', 'START-389 여행 이야기 아라카와 소라#新川空(B87(F컵)-W57-H86)');
    make('검열', 'SSIS-002 소녀 ●생 이야기 아오이 츠카사#葵つかさ(B88(E컵)-W58-H86)');
    await c.click('#tabCheck');
    await read(join(TEMP, '검열'), '검열된 제목 1');
    await finish();
    await filter('censored');
    await test('9.8', '검열된 제목을 따로 모아 보여준다', async () => {
        same(await checks(), [[MASKED, '검열된 제목, 사진']]);
        same(await c.js(`document.getElementById('checkCensored').textContent`), '검열된 제목 다시 번역 (1)');
    });
    await site('9.9', '검열된 제목을 다시 번역한다', async () => {
        await c.click('#checkCensored');
        await finish();
        const [name, note] = await c.js(`(()=>{const r=document.querySelector('#checkRows tr:not([hidden])');return [r.querySelector('textarea').value,r.cells[4].innerText]})()`);
        check(/^SORA-632 AAA .*[가-힣].* 아이카#AIKA\(B79\(G컵\)-W52-H78\)$/.test(name) && !/[●○＊*]/.test(name), `${name} / ${note} / ${await message()}`);
        check(existsSync(join(TEMP, '검열', MASKED)), '확인 전에 폴더가 바뀜');
        await c.click('#checkRename');
        await finish();
        check(existsSync(join(TEMP, '검열', name)), await message());
        await read(join(TEMP, '검열'), '검열된 제목 0');
        return name;
    });
    await read(CHECK, '');
    await finish();
    await filter('all');

    // ---- 6. 되돌리기와 이력 ----
    await test('6.1', '이전 이름으로 되돌린다', async () => {
        await c.click('#openUndo');
        await c.until(`document.querySelectorAll('#undoList li').length>0`);
        await c.js(`[...document.querySelectorAll('#undoList li')].find(l=>l.innerText.includes('여행 이야기')).querySelector('input').click()`);
        await c.click('#undoRun');
        await finish();
        check(existsSync(join(CHECK, UNFILLED)), await message());
        check((await checks()).some(([folder]) => folder === UNFILLED), '목록이 그대로임');
    });
    await test('6.2', '작업 이력을 남긴다', async () => {
        const text = readFileSync(join(DATA, 'history.csv'), 'utf8');
        check(text.startsWith('﻿'), '엑셀용 표시(BOM) 없음');
        for (const work of ['폴더명 변경', '폴더명 되돌리기', ...(OFFLINE ? [] : ['조회'])]) check(text.includes(`,${work},`), `${work} 없음`);
        await c.until(`document.querySelectorAll('#history tbody tr').length>0`);
    });
    await test('6.3', '작품 목록을 만든다', async () => {
        const file = join(DATA, 'works.csv');
        for (let i = 0; i < 24 && !existsSync(file); i++) await sleep(500);
        check(readFileSync(file, 'utf8').includes('START-389'), 'START-389 없음');
    });

    // ---- 10. 같은 배우 ----
    async function link(main, name) {
        await c.js(`document.getElementById('aliasMain').value=${JSON.stringify(main)};document.getElementById('aliasName').value=${JSON.stringify(name)}`);
        await c.click('#aliasForm button');
        await sleep(700);
        return c.js(`document.getElementById('aliasMessage').textContent`);
    }
    const mainOf = async (ja) => (await api('people')).find(p => p.ja === ja)?.main;
    await test('10.1', '다른 이름을 묶는다', async () => {
        await c.click('#openAlias');
        await sleep(700);
        const text = await link('아라카와 소라', '別名テスト');
        check(text.includes('묶었습니다'), text);
        same(await mainOf('別名テスト'), '新川空');
    });
    await test('10.2', '묶은 이름을 푼다', async () => {
        await c.js(`[...document.querySelectorAll('#aliasList button')].find(b=>b.textContent==='풀기').click()`);
        await sleep(700);
        check(!await mainOf('別名テスト'), '아직 묶여 있음');
    });
    await test('10.3', '등록되지 않은 한국어 이름은 거부한다', async () => {
        const text = await link('아라카와 소라', '없는 배우');
        check(text.includes('등록되지 않은 이름'), text);
        await c.click('#closeAlias');
    });
    await test('10.4', '고치기 전 배우 자료를 남긴다', () => {
        const files = readdirSync(join(DATA, 'backup'));
        same(files.length, 1, '백업 수');
        same(readFileSync(join(DATA, 'backup', files[0]), 'utf8'), PEOPLE);
    });

    // ---- 11. 구글 시트 ----
    await test('11.1', '연결하지 않았으면 방법을 보여준다', async () => {
        await c.click('#openSheets');
        await c.until(`document.getElementById('sheetsMessage').textContent.includes('아직 연결하지')`);
        same(await c.js(`[document.getElementById('sheetsSetup').open,document.getElementById('sheetsRun').disabled]`), [true, true]);
        await c.click('#closeSheets');
    });

    // ---- 13. 배우별 모아보기 ----
    const SCATTER = make('흩어진 폴더');
    const HOME = make('흩어진 폴더', '배우별', '아오이 츠카사#葵つかさ (얼굴9 몸매8)');
    const NAMES = ['IPX-101 [삭제] 지울 이야기 아오이 츠카사#葵つかさ', 'IPX-102 AAA 모을 이야기 아오이 츠카사#葵つかさ', 'IPX-103 함께 나온 이야기 아오이 츠카사#葵つかさ 아이카#AIKA', 'IPX-104 겹친 이야기 아오이 츠카사#葵つかさ'];
    const actors = () => c.js(`[...document.querySelectorAll('#gatherRows > tr:not(.detail)')].map(r=>[...r.cells].map(x=>x.innerText.trim()))`);
    const works = () => c.js(`[...document.querySelectorAll('#gatherRows .detail tbody tr')].map(r=>[r.cells[0].firstChild?.checked??null,...[...r.cells].slice(1).map(x=>x.innerText.trim())])`);
    const openActor = async (name) => {
        await c.js(`[...document.querySelectorAll('#gatherRows .actor')].find(b=>b.textContent.startsWith('▸ ${name}'))?.click()`);
        await c.until(`document.querySelector('#gatherRows .detail')`);
        await sleep(500);
    };
    const set = (id, value, event) => c.js(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('${event}'))})()`);
    if ('13'.startsWith(ONLY.split('.')[0])) {
        for (const name of NAMES) writeFileSync(join(make('흩어진 폴더', '새로 받음', name), 'a.mp4'), '영상');
        writeFileSync(join(make('흩어진 폴더', '배우별', '아오이 츠카사#葵つかさ (얼굴9 몸매8)', NAMES[3]), 'a.mp4'), '영상');
        utimesSync(join(HOME, NAMES[3]), 1e9, 1e9);
        await c.click('#tabGather');
        await c.js(`document.getElementById('gatherNoDeleted').checked || document.getElementById('gatherNoDeleted').click()`);
    }
    await test('13.1', '폴더 이름에서 배우를 읽어 배우별로 보여준다', async () => {
        await read(SCATTER, '명을 찾았습니다');
        const list = await actors();
        same(list.map(r => [r[0].split('\n')[0], r[1]]), [['▸ 아오이 츠카사', '3개'], ['▸ 아이카', '1개']]);
        check(list[0][2] === `${MAC ? '/' : TEMP.slice(0, 2)} 3개` && list[0][4].startsWith('AAA') && list[0][4].includes('얼굴9 몸매8') && list[0][5] === '중복 품번 1개', list[0].join(' | '));
    });
    await test('13.2', '배우를 누르면 작품마다 있는 위치를 보여준다', async () => {
        await openActor('아오이');
        const list = await works();
        same(list.map(r => [r[0], r[1]]).sort((a, b) => a[1].localeCompare(b[1]) || String(a[0]).localeCompare(String(b[0]))), [[true, 'IPX-102'], [false, 'IPX-103'], [true, 'IPX-104']], '같은 품번은 한 줄');
        check(list.find(r => r[1] === 'IPX-104')[4].includes(`다른 폴더: ${join(HOME, NAMES[3])}`), JSON.stringify(list));
        check(list.find(r => r[1] === 'IPX-102')[4].endsWith('새로 받음'), JSON.stringify(list));
        check(list.find(r => r[1] === 'IPX-103')[6].includes('함께 나온 배우: 아이카'), JSON.stringify(list));
        same(await c.js(`document.getElementById('gatherTarget').value`), HOME);
    });
    await test('13.3', '선택한 작품을 배우 폴더로 옮기고, 같은 이름이 있으면 그대로 둔다', async () => {
        await c.click('#gatherRun');
        await says('작품 2개 중 1개를');
        check((await message()).includes('같은 이름의 폴더가 이미 있습니다'), await message());
        await finish();
        check(existsSync(join(HOME, NAMES[1], 'a.mp4')) && !existsSync(join(SCATTER, '새로 받음', NAMES[1])), '옮기지 않음');
        for (const i of [0, 2, 3]) check(existsSync(join(SCATTER, '새로 받음', NAMES[i], 'a.mp4')), `${NAMES[i]}이 사라짐`);
        check((await works()).find(r => r[1] === 'IPX-102')[6].includes('모을 폴더에 있음'), '목록이 바뀌지 않음');
        check(readFileSync(join(DATA, 'history.csv'), 'utf8').includes(`이전 경로: ${join(SCATTER, '새로 받음', NAMES[1])}`), '이력 없음');
    });
    await test('13.4', '보기와 검색으로 골라 본다', async () => {
        await set('gatherSearch', 'aika', 'input');
        same((await actors()).map(r => r[0].split('\n')[0].slice(2)).includes('아이카'), true);
        await set('gatherSearch', '없는 배우', 'input');
        same((await actors()).length, 0);
        await set('gatherSearch', '', 'input');
        await set('gatherView', 'copies', 'change');
        same((await actors()).length, 1);
        await set('gatherView', 'scattered', 'change');
        same((await actors()).length, 0);
        await set('gatherView', 'all', 'change');
        await c.click('#gatherNoDeleted');
        same((await actors())[0][1], '4개');
    });
    await test('13.5', '읽은 목록은 새로고침해도 남고, 목록에서 빼도 폴더는 그대로다', async () => {
        await c.go(PAGE);
        await c.click('#tabGather');
        await c.until(`document.querySelectorAll('#gatherRows tr').length === 2`);
        await c.js(`document.querySelector('#gatherPlaces button').click()`);
        await says('목록에서 뺐습니다');
        same((await actors()).length, 0);
        check(existsSync(join(HOME, NAMES[1], 'a.mp4')), '폴더가 사라짐');
    });

    // ---- 12. 안전 ----
    const status = (options) => new Promise((resolve) => {
        const req = get({ port: PORT, timeout: 3000, ...options }, (res) => { res.resume(); resolve(res.statusCode); });
        req.on('error', err => resolve(err.code)).on('timeout', () => req.destroy());
    });
    const post = (path, headers) => fetch(PAGE + path, { method: 'POST', headers, body: '{}' }).then(res => res.status);
    await test('12.1', '이 컴퓨터에서만 접속된다', async () => {
        const address = Object.values(networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal)?.address;
        check(address, '확인할 네트워크 주소가 없음');
        const result = await status({ host: address });
        check(typeof result === 'string', `외부 주소에서 응답함: ${result}`);
    });
    await test('12.2', '다른 웹사이트의 요청을 거부한다', async () => {
        same(await status({ host: '127.0.0.1', headers: { host: 'evil.example' } }), 403);
        same(await post('api/people', { 'Content-Type': 'text/plain' }), 415);
        same(await post('ext/read', { 'Content-Type': 'application/json', Origin: 'https://evil.example' }), 404);
    });
    // ---- 사람 확인이 뜰 수 있는 항목 ----
    await c.click('#tabWork');
    await read(NEW);
    if (!OFFLINE) console.log('        평소 쓰는 Chrome에 사람 확인이 뜨면 눌러 주세요. 누를 때까지 기다립니다.');
    await site('4.2', '없는 품번은 번호 없음으로 표시한다', async () => {
        await pick('ZZZZ-9999');
        await c.click('#start');
        await finish();
        same((await row('ZZZZ'))[4], '번호 없음', `${(await row('ZZZZ'))[5]} / ${await message()}`);
    });
    // ---- 7. 이미지 저장 ----
    const images = () => readdirSync(join(NEW, RENAMED)).filter(name => /\.(jpe?g|png|webp)$/i.test(name));
    await site('7.1', '커버와 스크린샷을 저장한다', async () => {
        await read(NEW);
        await pick('START-389');
        await c.click('#start');
        await finish();
        await c.click('#shots');
        await finish();
        check(images().some(name => name.includes('_cover')) && images().length > 1, `${images().length}장 / ${await message()} / ${(await row('START-389'))[9]}`);
        check(readFileSync(join(DATA, 'history.csv'), 'utf8').includes(',이미지 저장,'), '이력 없음');
        return `${images().length}장`;
    });
    await site('7.2', '이미 있는 파일은 덮어쓰지 않는다', async () => {
        const file = join(NEW, RENAMED, images()[0]);
        writeFileSync(file, '그대로');
        await c.click('#shots');
        await finish();
        same(readFileSync(file, 'utf8'), '그대로');
        check((await message()).includes('이미지 0장 저장'), await message());
    });
    await test('12.3', '처리하지 못한 화면 오류가 없다', () => same(c.logs, []));
} finally {
    rmSync(ADDED, { force: true });
    down();
    dialog?.close();
    await c.close();
    await sleep(500);
    rmSync(TEMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

const failed = results.filter(r => r.error);
const skipped = results.filter(r => r.skipped);
console.log(`\n${results.length}개 중 통과 ${results.length - failed.length - skipped.length}, 실패 ${failed.length}, 생략 ${skipped.length}${failed.length ? ` (실패: ${failed.map(r => r.id).join(', ')})` : ''}`);
process.exit(failed.length ? 1 : 0);
