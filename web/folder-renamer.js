import * as cheerio from 'cheerio';
import { execFile } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { parseCsv } from './history.js';
import { extractCode } from './scan.js';

const ADD_SCRIPT = fileURLToPath(new URL('./add_actress.py', import.meta.url));
const TITLE_SCRIPT = fileURLToPath(new URL('./translate_title.py', import.meta.url));
const SIZE_SCRIPT = fileURLToPath(new URL('./actress_size.py', import.meta.url));

// 사람 확인 화면이나 빈 탭에는 없는 요소
const PAGE_READY = 'li a[href], article a[href], main a[href]';

// 검색 결과에서 배우명이 들어간 같은 사이트의 첫 링크
function firstResult(html, pageUrl, ja) {
    const $ = cheerio.load(html);
    for (const el of $('a[href]').get()) {
        if (!$(el).text().includes(ja) || !URL.canParse($(el).attr('href'), pageUrl)) continue;
        const url = new URL($(el).attr('href'), pageUrl);
        const listing = /[?&]s=|\/(category|tag|page|author|search)\//.test(url.href);
        if (url.origin === new URL(pageUrl).origin && !url.hash && !listing) return url.href;
    }
    return null;
}

// folder-renamer의 배우 자료. 폴더가 없으면 빈 자료로 동작한다.
export function createFolderRenamer(dir) {
    const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf-8') : '');

    // { 일본어명: { ko, sizes } }. 사이즈가 확정된 배우는 JSON에, 이름만 아는 배우는 CSV에만 있다.
    function people() {
        const result = {};
        for (const [ja, { ko, sizes }] of Object.entries(JSON.parse(read('actresses.json') || '{}'))) result[ja] = { ko, sizes };
        const [header = [], ...rows] = parseCsv(read('actress_sizes.csv'));
        const [ja, ko, sizes] = ['ja', 'ko', 'sizes'].map(name => header.indexOf(name));
        for (const row of rows) {
            if (!result[row[ja]] || (!result[row[ja]].sizes && row[sizes])) result[row[ja]] = { ko: row[ko], sizes: row[sizes] };
        }
        return result;
    }

    // { 품번: [일본어명] }. 배우를 등록할 때 쓴 폴더명이 CSV의 source와 original에 남아 있다.
    function codes() {
        const result = {};
        const [header = [], ...rows] = parseCsv(read('actress_sizes.csv'));
        const [ja, ...sources] = ['ja', 'source', 'original'].map(name => header.indexOf(name));
        for (const row of rows) {
            for (const code of new Set(sources.map(i => extractCode(row[i] || '')))) {
                if (code) (result[code] ??= []).push(row[ja]);
            }
        }
        return result;
    }

    // 사이트별 조회 기록에서 값을 찾은 것만: [{ site, sizes }]
    const sizeResults = () => {
        const lookups = JSON.parse(read('size_lookups.json') || '{}');
        return (ja) => Object.entries(lookups[ja]?.sites || {}).filter(([, sizes]) => sizes).map(([site, sizes]) => ({ site, sizes }));
    };

    // 없는 배우만 추가한다. 이미 있는 배우의 정보는 바꾸지 않는다.
    async function add(ja, ko) {
        if (!existsSync(join(dir, 'common.py')) || ja in people()) return;
        try {
            await promisify(execFile)('python3', [ADD_SCRIPT, dir, ja, ko], { timeout: 15000 });
        } catch (err) {
            throw new Error(`folder-renamer에 ${ko}(${ja}) 추가 실패: ${(err.stderr || err.message).trim().split('\n').pop()}`);
        }
    }

    const python = join(dir, 'venv/bin/python');
    const canFindSizes = existsSync(python);

    async function runPython(label, args, input) {
        const child = promisify(execFile)(python, ['-B', ...args], { cwd: dir, timeout: 120000, maxBuffer: 1024 * 1024 });
        child.child.stdin.on('error', () => {});   // 먼저 종료되면 아래에서 원인을 알린다.
        child.child.stdin.end(JSON.stringify(input));
        try {
            return JSON.parse((await child).stdout.trim().split('\n').pop());
        } catch (err) {
            throw new Error(`${label} 실패: ${(err.stderr || err.message).trim().split('\n').pop()}`);
        }
    }

    const runSize = (command, input) => runPython('쓰리사이즈 조회', [SIZE_SCRIPT, dir, command], input);

    // 저장된 번역. 없으면 undefined
    const translated = (title) => JSON.parse(read('translation_cache.json') || '{}')[title];
    // ko를 주면 저장만 하고, 없으면 Gemini로 번역해 저장한다.
    const translate = (title, ko) => runPython('제목 번역', [TITLE_SCRIPT, dir], { title, ko });

    // 사이트를 모두 읽어 기록하고, 등록한다. { differs: 사이트마다 값이 다른지, failed: 읽지 못한 사이트 }
    async function findSizes(ja, ko, fetchPage) {
        const pages = [];
        for (const { name, url, follow } of await runSize('sites', { ja })) {
            try {
                let html = await fetchPage(url, PAGE_READY);
                const next = follow && firstResult(html, url, ja);
                if (next) html = await fetchPage(next, PAGE_READY);
                pages.push({ name, html: follow && !next ? '' : html });
            } catch (err) {
                console.error(`${name}: ${err.message}`);
            }
        }
        return runSize('save', { ja, ko, pages });
    }

    const chooseSize = (ja, ko, site) => runSize('choose', { ja, ko, site });

    return { people, codes, add, translated, translate, canTranslate: canFindSizes, canFindSizes, sizeResults, findSizes, chooseSize };
}
