import { createServer } from 'http';
import { execFile } from 'child_process';
import { existsSync, mkdirSync, readFileSync, watchFile } from 'fs';
import { parseEnv } from 'util';
import { readFile, stat } from 'fs/promises';
import { basename, isAbsolute, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';
import { actualPath, hasImages, isGone, scanFolders, subtitleFiles } from './scan.js';
import { coverImage, saveImages } from './screenshots.js';
import { findJavdbScreenshots } from './javdb.js';
import { findGgjavImages } from './ggjav.js';
import { createSheetSync } from './gsheet.js';
import { createSubtitleStore, searchUrl } from './subtitlecat.js';
import { waitForLogin } from './login.js';
import { addHistory, movedOutside, readHistory, replacePaths, savedImages, toRows, undoableRenames } from './history.js';
import { fits, fullName, headOf, nameProblem, parsePhrases, peopleIn, skipReason, titleRoom } from './naming.js';
import { createLibrary } from './library.js';
import { freeSpace, moveInto } from './move.js';
import { movePath, rootOf, upperDrive } from './paths.js';
import { renameFolder } from './rename.js';
import { checkWritable, replaceFile } from './save.js';
import { createActresses } from './actresses.js';
import { createPeople } from './people.js';
import { askInOrder, claudeCli, groupReplies, groupRepliesWithClaude, notesWithClaude, reactionsWithClaude, summarizeNotes, summarizeReactions } from './claude.js';
import { BOARD_HEADER, WORK_HEADER, boardRows, museChanges, workRows } from './muse-sheet.js';
import { mirrorSheets } from './sheet-mirror.js';
import { geminiKey, translateWithGemini } from './gemini.js';
import { agyCli, ask as askAgy, blogSummary, koreanName, notesWithAgy, reactionsWithAgy, shortTitle, translateWithAgy } from './agy.js';
import { askCli, grokCli, grokKey, translateWithCli, translateWithGrok } from './grok.js';
import { isKorean, titleBody } from './titles.js';
import { isCensored, parseWords, toTranslate, translateInOrder } from './uncensor.js';
import { watchVersion } from './version.js';
import { updateWorks, worksIn } from './works.js';
import { createFeed } from './feed.js';
import { portalJsonFile } from './portal-sheet.js';
import { translateJkforum } from './jkforum.js';
import { playno1Digest } from './playno1.js';
import { workDigest } from './work-summary.js';
import { checkPost, ocrReader } from './post-ocr.js';
import { readCounts, readLabel } from './turso.js';
import { createBridge } from './bridge.js';
import { actressCsv, chooseFolder, otherDrives, prepareChooser, showFolder } from './platform.js';
import { WAIT_LIMIT } from '../lib/chrome.js';

const PORT = Number(process.env.PORT) || 4310;
process.env.AVDICT_PORT = PORT;   // 조회 CLI가 이 서버를 거쳐 Chrome을 쓴다.
const version = watchVersion();
const bridge = createBridge();
const CLI = fileURLToPath(new URL('../index.js', import.meta.url));
// 사용자 자료는 모두 이 폴더에 둔다. 시험할 때는 AVDICT_DATA로 다른 폴더를 쓴다.
const DATA = process.env.AVDICT_DATA || fileURLToPath(new URL('../data', import.meta.url));
mkdirSync(DATA, { recursive: true });
const HISTORY = join(DATA, 'history.csv');
const WORKS = join(DATA, 'works.csv');
const ENV_FILE = process.env.AVDICT_ENV || fileURLToPath(new URL('../.env', import.meta.url));
// 보기 전용 PC(.env의 AVDICT_ROLE=viewer, docs/windows-viewer.md): 피드는 읽기만 하고 수집·AI 정리·뮤즈 시트 합치기·저장·팔로우는 하지 않는다.
const VIEWER = (() => { try { return parseEnv(readFileSync(ENV_FILE, 'utf-8')).AVDICT_ROLE === 'viewer'; } catch { return false; } })();
// 보기 전용 PC에서 막는 주소(DB나 시트에 쓰거나 사이트를 읽는 일)
const WRITES = new Set(['/api/feed-collect', '/api/feed-notes', '/api/muse-sync', '/api/sheet-mirror', '/api/feed-name', '/api/feed-save', '/api/feed-follow', '/api/feed-stop',
    '/api/feed-post', '/api/feed-bakusai-react', '/api/feed-page', '/api/feed-work', '/api/feed-reactions', '/api/feed-sites', '/api/feed-work-summary-todo', '/api/feed-work-summary']);
const UNCENSORED = join(DATA, 'uncensored.json');
const ACTRESS_CSV = actressCsv(ENV_FILE, DATA);
const store = createPeople(DATA, { csv: ACTRESS_CSV });
// 짧은 부탁을 agy, 실패하면 Claude, 그다음 Grok CLI에 보낸다. 쓸 AI가 없으면 null.
const askAi = (request, seconds = 60) => askInOrder(request, {
    agy: agyCli() && (text => askAgy(text, agyCli(), { seconds, check: answer => answer })),
    claude: claudeCli() && (text => groupRepliesWithClaude(text, claudeCli(), { seconds })),
    grok: grokCli() && (text => askCli(text, grokCli(), answer => answer, seconds * 1000)),
});
const toKorean = async ja => await askAi(koreanName(ja)).catch(() => '') ?? '';
const actresses = createActresses(join(DATA, 'actress_names.json'), store, toKorean);
const subtitleStore = createSubtitleStore(join(DATA, 'subtitles.json'));
const library = createLibrary(join(DATA, 'library.json'), {
    getPeople: store.people, knownActress: actresses.knownActress,
    titles: () => new Map((existsSync(WORKS) ? toRows(readFileSync(WORKS, 'utf-8')) : []).map(row => [row.품번, { title: row['한국어 제목'], date: row.발매일 }])),
});
// 배우 정보는 시트와 양방향으로 맞추고 폴더를 고를 때도 따로 받으므로, 한 방향으로 보내는 시트와 나눠 둔다.
const sheets = createSheetSync(ENV_FILE, { '작업 이력': HISTORY, '작품 목록': WORKS });
const actorSheet = createSheetSync(ENV_FILE, { '배우 정보': ACTRESS_CSV }, {
    '배우 정보': {
        write(rows) {
            const header = Object.keys(rows[0] ?? {});
            store.writeSheet([header, ...rows.map(row => header.map(name => row[name]))]);
        },
    },
});
const PULL_LIMIT = 15000;   // 폴더를 고를 때 배우 정보를 기다리는 시간
const PAGE = new URL('./index.html', import.meta.url);
const IGNORE_PHRASES = new URL('./ignore_phrases.txt', import.meta.url);
const CENSORED_WORDS = new URL('./censored_words.txt', import.meta.url);
const SCRIPTS = { '/naming.js': new URL('./naming.js', import.meta.url), '/paths.js': new URL('./paths.js', import.meta.url), '/check.js': new URL('./check.js', import.meta.url), '/gather.js': new URL('./gather.js', import.meta.url), '/feed-tab.js': new URL('./feed-tab.js', import.meta.url), '/feed-home.js': new URL('./feed-home.js', import.meta.url), '/feed-ui.js': new URL('./feed-ui.js', import.meta.url), '/feed-explore.js': new URL('./feed-explore.js', import.meta.url), '/feed-ranks.js': new URL('./feed-ranks.js', import.meta.url), '/feed-sns.js': new URL('./feed-sns.js', import.meta.url), '/feed-works.js': new URL('./feed-works.js', import.meta.url), '/feed-people.js': new URL('./feed-people.js', import.meta.url), '/body-tags.js': new URL('./body-tags.js', import.meta.url), '/oppai.js': new URL('./oppai.js', import.meta.url), '/feed-oppai.js': new URL('./feed-oppai.js', import.meta.url), '/undo.js': new URL('./undo.js', import.meta.url), '/subtitles.js': new URL('./subtitles.js', import.meta.url), '/sheets.js': new URL('./sheets.js', import.meta.url), '/sheets.gs': new URL('./sheets.gs', import.meta.url) };
// javer.com 화면(web/javer/, 안드로이드 앱과 같이 씀). 여기 적은 파일만 내준다.
const JAVER = { '/javer/': ['index.html', 'text/html'], '/javer/app.js': ['app.js', 'text/javascript'], '/javer/logic.js': ['logic.js', 'text/javascript'], '/javer/style.css': ['style.css', 'text/css'] };

function run(file, args) {
    return new Promise((resolve) => {
        execFile(file, args, { timeout: WAIT_LIMIT, maxBuffer: 1024 * 1024 * 10 }, (err, stdout, stderr) => {
            resolve({ code: err ? err.code : 0, stdout, stderr });
        });
    });
}

// 저장 위치는 요청값이 아니라 마지막으로 읽은 목록에서만 고른다.
let lastScan = { id: 0, root: '', items: [] };
// '정리한 폴더 점검' 탭의 목록. 두 탭은 서로의 목록을 바꾸지 않는다.
let checkScan = { id: 0, root: '', items: [] };
let scanCount = 0;

const scan = (path) => readFolders(path, async () => {
    const { items, ...rest } = await scanFolders(path);
    const phrases = parsePhrases(await readFile(IGNORE_PHRASES, 'utf-8'));
    lastScan = { id: ++scanCount, root: rest.root, items };
    const historyNote = await syncHistory(items);
    // 같은 폴더에 마지막으로 이미지를 저장한 기록을 함께 보여준다.
    const saved = savedImages(await readHistory(HISTORY));
    return {
        ...rest,
        id: lastScan.id,
        historyNote,
        subtitleSites: subtitleStore.saved(items.map(({ code }) => code)),
        items: items.map(({ folder, code, path }) => ({
            folder, code, last: saved.get(path.normalize('NFC')), skip: skipReason(basename(folder), phrases),
        })),
    };
});

// 비교하고 표시할 폴더 이름
const nameIn = (path) => basename(path).normalize('NFC');

// 폴더명에 빠진 정보. 사이즈를 이미 아는 배우는 값도 함께 준다.
// aliases: 대표 이름으로 바꿀 다른 이름 { 일본어명: 대표 배우 }
// titles: censoredTitles()
function missingIn(code, name, sizes, aliases, titles) {
    const people = peopleIn(name);
    const old = people.filter(({ ja }) => aliases[ja]).map(({ ja }) => [ja, aliases[ja]]);
    return { censored: isCensored(name) || titles.has(code), aliases: Object.fromEntries(old), noActress: !people.length, noSizes: people.filter(p => !p.hasSizes).map(({ ja }) => ({ ja, sizes: sizes[ja] || '' })) };
}

// 가린 단어를 되살려 번역한 적이 있는 품번
const uncensored = () => (existsSync(UNCENSORED) ? JSON.parse(readFileSync(UNCENSORED, 'utf-8')) : []);

// 원제에 가린 단어가 있는데 아직 되살려 번역하지 않은 품번
async function censoredTitles() {
    const titles = new Map((await readHistory(HISTORY)).filter(row => row.제목).map(row => [row.품번, row.제목]));
    const done = uncensored();
    return new Set([...titles].filter(([code, title]) => isCensored(title) && !done.includes(code)).map(([code]) => code));
}

// 이미 정리한 폴더(배우나 한글 제목, 평가가 있는 폴더)에서 빠진 정보를 찾는다.
const check = (path) => readFolders(path, async () => {
    const { items, root, unreadable } = await scanFolders(path);
    const historyNote = await syncHistory(items);
    const phrases = parsePhrases(await readFile(IGNORE_PHRASES, 'utf-8'));
    const worked = items.filter(({ path, code }) => peopleIn(nameIn(path)).length || skipReason(nameIn(path), phrases) || headOf(nameIn(path), code) !== code);
    checkScan = { id: ++scanCount, root, items: worked };
    const sizes = actresses.knownSizes();
    const aliases = actresses.aliases();
    const titles = await censoredTitles();
    const result = [];
    for (const { folder, code, path } of worked) {
        const missing = missingIn(code, nameIn(path), sizes, aliases, titles);
        // 못 읽은 폴더에는 저장하지 않는다.
        result.push({
            folder, code, hasImages: await hasImages(path).catch(() => true), ...missing,
            known: missing.noActress ? actresses.knownActress(code, nameIn(path).trim()) : null,
        });
    }
    return { id: checkScan.id, root, historyNote, subtitleSites: subtitleStore.saved(worked.map(({ code }) => code)), items: result, others: items.length - worked.length, unreadable };
});

// 앱 밖에서 폴더명이 바뀌었으면 이력의 폴더명을 불러온 이름으로 덮어쓴다. 두 탭이 함께 쓰고, 화면에 보여줄 문구를 돌려준다.
async function syncHistory(items) {
    try {
        const found = items.map(({ code, path }) => ({ code, path: path.normalize('NFC') }));
        const moves = await movedOutside(await readHistory(HISTORY), found, isGone);
        if (!moves.length) return '';
        replacePaths(HISTORY, moves);
        const codes = [...new Set(moves.map(([, path]) => found.find(item => item.path === path).code))];
        return ` 폴더명이 바뀐 ${codes.length}개는 작업 이력도 지금 이름으로 고쳤습니다(${codes.slice(0, 5).join(', ')}${codes.length > 5 ? ' 등' : ''}).`;
    } catch (err) {
        console.error(`이력의 폴더명 수정 실패: ${err.message}`);
        return ` 작업 이력의 폴더명을 고치지 못했습니다(${err.message}).`;
    }
}

// 작업 이력의 작품을 품번별 파일(works.csv)에 채운다. 어느 탭에서 작업했든 이력, 번역, 배우 자료가 바뀌면 실행한다.
async function refreshWorks() {
    try {
        const rows = await readHistory(HISTORY);
        if (rows.length) {
            const people = store.people();
            updateWorks(WORKS, worksIn(rows, people, store.translated), people);
        }
    } catch (err) {
        console.error(`작품 목록 저장 실패: ${err.message}`);
    }
}

// 구글 시트의 배우 정보를 받는다. 제한 시간 안에 끝나지 않거나 실패하면 기다리지 않고, 화면에 보여줄 문구를 돌려준다.
// 시간이 지나도 받기는 뒤에서 계속되며, 시트를 연결하지 않았으면 바로 끝난다. 받는 중에 다시 부르면 그 받기를 함께 기다린다.
let pulling = null;
async function pullActresses(limit = PULL_LIMIT) {
    if (!actorSheet.report().ready) return '';
    pulling ??= actorSheet.sync().finally(() => { pulling = null; });
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, limit); });
    const result = await Promise.race([pulling, late]);
    clearTimeout(timer);
    const { remote } = actorSheet.report();
    if (!result) return ` ${remote}의 배우 정보를 ${limit / 1000}초 안에 받지 못해 이 PC의 배우 자료로 읽었습니다. 받기는 뒤에서 계속합니다.`;
    return result.error ? ` ${remote}의 배우 정보를 받지 못해 이 PC의 배우 자료로 읽었습니다(${result.error}).` : '';
}

// 폴더를 읽는다. 세 탭(조회, 정리한 폴더 점검, 배우별 모아보기)이 함께 쓰며, 읽기 전에 구글 시트의 배우 정보를 받는다.
// 돌려주는 값에 sheetNote(받지 못했을 때 화면에 보여줄 문구)를 붙인다.
async function readFolders(path, read) {
    if (!path || !isAbsolute(path)) throw new Error('폴더의 전체 경로를 입력하세요.');
    const sheetNote = await pullActresses();
    try {
        return { ...await read(), sheetNote };
    } catch (err) {
        const reasons = {
            ENOENT: '폴더를 찾을 수 없습니다.',
            ENOTDIR: '폴더가 아닙니다.',
            EACCES: '폴더를 읽을 권한이 없습니다.',
            EPERM: '폴더를 읽을 권한이 없습니다.',
        };
        throw new Error(reasons[err.code] || err.message);
    }
}

// 품번이 같은 폴더를 두 탭의 목록에서 모두 확인하고, 자막 파일이 없는 폴더가 있을 때만 사이트에서 찾는다.
// again: 저장된 사이트 검색 결과를 쓰지 않는다.
async function subtitles({ scanId, index, again }) {
    const { code } = itemOf(scanId, index);
    const found = new Map();
    for (const { path } of itemsOf(code)) {
        found.set(path, await subtitleFiles(path).then(files => ({ files }), err => ({ error: err.code || err.message })));
    }
    let site = subtitleStore.saved([code])[code] || { url: searchUrl(code) };
    if ([...found.values()].some(({ files }) => !files?.length)) {
        try {
            site = await subtitleStore.find(code, again);
        } catch (err) {
            site = { url: searchUrl(code), error: err.message };
        }
    }
    // folders: { 목록 번호: { files } 또는 { error } }
    const [work, check] = [lastScan, checkScan].map(({ id, items }) => ({
        id, folders: Object.fromEntries(items.flatMap((item, i) => (item.code === code ? [[i, found.get(item.path)]] : []))),
    }));
    return { site, work, check };
}

// 조회는 동기 방식(curl)이라 서버가 멈추지 않도록 CLI를 별도 프로세스로 실행한다.
async function lookup(code, source = 'auto', again = false) {
    if (!/^((\d{3})?[A-Z]{2,}-\d{2,}|FC2-PPV-\d{5,})$/.test(code || '')) throw new Error('품번 형식이 아닙니다.');
    const result = await run(process.execPath, [CLI, code, '--json', '--lang', 'kr', '--source', source, ...(again ? ['--refresh'] : [])]);
    if (result.code === 0) return { status: 'found', data: JSON.parse(result.stdout) };

    const message = result.stderr.split('\n').map(line => line.trim())
        .filter(line => line && !line.startsWith('- ')).join(' ');
    return { status: result.code === 1 ? 'not_found' : 'error', message };
}

// 이력을 쓰지 못해도 작업 결과는 그대로 돌려준다.
async function record(entries) {
    try {
        await addHistory(HISTORY, entries);
    } catch (err) {
        console.error(`이력 저장 실패: ${err.message}`);
    }
}

const describe = (item, data) => ({
    폴더: item.path.normalize('NFC'), 품번: item.code, 제목: data?.title,
    배우: data && actresses.castOf(item.code, data).map(({ ja, ko }) => (ko ? `${ko}(${ja})` : ja)).join(', '), 발매일: data?.releaseDate, 출처: data?.source,
});

async function lookupAndRecord({ code, again }) {
    const result = await lookup(code, 'auto', again);
    const status = { found: '완료', not_found: '번호 없음', error: '조회 실패' }[result.status];
    await record(itemsOf(code).map(item =>
        ({ ...describe(item, result.data), 작업: '조회', 결과: status, 메모: result.message })));
    return withCast(code, result);
}

const withCast = (code, result) => (result.data
    ? { ...result, ...titleOf(result.data), cast: actresses.castOf(code, result.data), needsName: actresses.needsSearch(code, result.data) }
    : result);

function titleOf(data) {
    const body = titleBody(data);
    const titleKo = isKorean(body) ? body : store.translated(body) || '';
    return { titleKo, needsTitle: Boolean(body && !titleKo && canTranslate()) };
}

// 번역할 수 있는 프로그램이나 API 키가 있는지
const canTranslate = () => Boolean(agyCli() || geminiKey(ENV_FILE) || grokCli() || grokKey(ENV_FILE));

// Gemini AI Pro(agy) → Gemini API → Grok 순서로 번역한다. 번역한 곳의 이름을 돌려준다.
// 사이트가 ●로 가린 단어는 원래 단어로 바꿔 보내며, 이때는 거절이 적은 Grok에 먼저 부탁한다.
// 모두 거절하거나 가린 글자를 남기면 그 번역을 쓰거나 가린 제목 그대로 다시 부탁한다.
async function translateAndSave(title) {
    const restored = toTranslate(title, parseWords(await readFile(CENSORED_WORDS, 'utf-8')));
    const agy = agyCli();
    const grok = grokCli();
    const key = grokKey(ENV_FILE);
    const gemini = geminiKey(ENV_FILE);
    const ways = [
        agy && ['Gemini AI Pro', (text) => translateWithAgy(text, agy)],
        gemini && ['Gemini API', (text) => translateWithGemini(text, gemini)],
        // 로그인한 Grok CLI, 없으면 xAI API 키를 쓴다.
        (grok || key) && ['Grok', (text) => (grok ? translateWithCli(text, grok) : translateWithGrok(text, key))],
    ].filter(Boolean);
    if (!ways.length) throw new Error('번역할 프로그램이 없습니다. agy나 Grok에 로그인하거나 .env에 GEMINI_API_KEY를 넣으세요.');
    const censored = restored !== title;
    if (censored) ways.sort(([a], [b]) => (b === 'Grok') - (a === 'Grok'));
    const { name, ko } = await translateInOrder(ways, censored ? [restored, title] : [title], (text) => !censored || !isCensored(text));
    store.saveTranslation(title, ko);
    return name;
}

// again: 저장된 번역이 있어도 다시 번역한다. 실패하면 저장된 번역을 유지한다.
async function translateTitle({ code, again }) {
    const result = await lookup(code);   // 이미 조회한 품번은 캐시에서 읽는다.
    if (result.status !== 'found') throw new Error('먼저 품번을 조회하세요.');
    const body = titleBody(result.data);
    const wasCensored = isCensored(body);
    const translator = body && !isKorean(body) && (again || titleOf(result.data).needsTitle) ? await translateAndSave(body) : '저장된 번역';
    const done = uncensored();
    const { titleKo } = titleOf(result.data);
    if (wasCensored && translator !== '저장된 번역' && !isCensored(titleKo) && !done.includes(code)) replaceFile(UNCENSORED, JSON.stringify([...done, code], null, 2));
    return { ...titleOf(result.data), translator, stillCensored: isCensored(titleKo) };
}

// 폴더명에 넣기에 긴 번역 제목을 줄인다.
async function shortenTitle({ code, folder = '' }) {
    const { data } = await lookup(code);   // 이미 조회한 품번은 캐시에서 읽는다.
    const titleKo = data && titleOf(data).titleKo;
    if (!titleKo) throw new Error('먼저 제목을 번역하세요.');
    const titleShort = await askAi(shortTitle(titleKo, titleRoom(headOf(folder, code), actresses.castOf(code, data)[0])));
    if (!titleShort) throw new Error('제목을 줄이려면 agy, Claude, Grok CLI 중 하나가 필요합니다.');
    return { titleShort };
}

// 미리보기에서 확인한 이름으로 실제 폴더명을 바꾼다.
// keep: 이미 정리한 이름에 빠진 정보만 넣을 때
async function renameItem({ scanId, index, name, keep = false }) {
    const item = itemOf(scanId, index);
    const problem = nameProblem(item.code, name, keep);
    if (problem) throw new Error(problem);
    const { data } = await lookup(item.code);   // 이미 조회한 품번은 캐시에서 읽는다.
    if (!data && !keep) throw new Error('먼저 품번을 조회하세요.');

    // 전체 이름이 길어서 줄였으면 전체 내용을 폴더 안에 남긴다.
    const old = nameIn(item.path);
    const titleKo = data ? titleOf(data).titleKo : '';
    const full = keep ? old : fullName(headOf(old, item.code), titleKo, actresses.castOf(item.code, data)[0]);
    const isCut = keep ? !name.startsWith(old.split(/\s*#/)[0].replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim()) : !fits(full);
    const backup = isCut && {
        file: `${item.code}_title.txt`,
        text: `전체 폴더명: ${full}\n번역 제목: ${titleKo}\n원제: ${data?.title || ''}\n이전 폴더명: ${old}\n\n`,
    };
    await moveFolder(item.path, name, '폴더명 변경', path => describe({ ...item, path }, data), backup);
    const { root, items } = scanId === lastScan.id ? lastScan : checkScan;
    return { root, folders: items.map(i => i.folder), missing: missingIn(item.code, name, actresses.knownSizes(), actresses.aliases(), await censoredTitles()) };
}

// 폴더 이름을 바꾸고 두 탭의 목록과 이력에 반영한다. describeAt(경로)는 이력에 남길 작품 정보를 준다.
async function moveFolder(before, name, work, describeAt, backup) {
    await checkWritable(HISTORY);   // 이력을 남기지 못하면 되돌릴 수 없으므로 바꾸지 않는다.
    let after;
    try {
        after = await renameFolder(before, name, backup);
    } catch (err) {
        await record([{ ...describeAt(before), 작업: work, 결과: '실패', 메모: err.message }]);
        throw err;
    }
    followPath(before, after);
    await record([{ ...describeAt(after), 작업: work, 결과: '완료', 메모: `이전 경로: ${before.normalize('NFC')}` }]);
}

// 이름이 바뀌거나 옮긴 폴더와 그 하위 폴더의 경로를 모든 탭의 목록에 맞춘다.
function followPath(before, after) {
    for (const scan of [lastScan, checkScan]) {
        scan.root = movePath(scan.root, before, after);
        for (const i of scan.items) {
            i.path = movePath(i.path, before, after);
            i.folder = (relative(scan.root, i.path) || basename(i.path)).normalize('NFC');
        }
    }
    library.follow(before, after);
}

// 시스템 드라이브를 뺀 모든 드라이브

// '배우별 모아보기' 탭. drives: 모든 드라이브를 읽는다, paths: 이 위치를 읽는다, remove: 목록에서 뺀다. 없으면 저장한 목록을 준다.
async function showLibrary({ drives, paths = drives ? otherDrives() : [], remove }) {
    if (remove) library.remove(remove);
    const { sheetNote = '' } = paths.length ? await readFolders(paths.every(isAbsolute) && paths[0], () => library.read(paths)) : {};
    return { ...(await library.list()), sheetNote };
}

// 폴더를 배우 폴더(to)로 옮긴다. 옮길 폴더는 마지막으로 보낸 목록에서만 고른다.
async function gatherItem({ id, index, to }) {
    const item = library.itemOf(id, index);
    if (typeof to !== 'string' || !isAbsolute(to)) throw new Error('모을 폴더의 전체 경로가 필요합니다.');
    await checkWritable(HISTORY);   // 이력을 남기지 못하면 어디서 옮겼는지 알 수 없으므로 옮기지 않는다.
    const before = item.path;
    const entry = { 품번: item.code, 작업: '폴더 이동' };
    onProgress(0, 0);
    try {
        // 이력과 화면의 경로는 NFC이므로 실제 이름이 NFD인 폴더를 찾는다.
        const { path, left } = await moveInto(before, await actualPath(resolve(to)) || upperDrive(resolve(to)), onProgress);
        followPath(before, path);
        await record([{ ...entry, 폴더: path.normalize('NFC'), 결과: '완료', 메모: [`이전 경로: ${before.normalize('NFC')}`, left].filter(Boolean).join('\n') }]);
        return { path: path.normalize('NFC'), left };
    } catch (err) {
        await record([{ ...entry, 폴더: before.normalize('NFC'), 결과: '실패', 메모: err.message }]);
        throw err;
    }
}

// 탐색기로 폴더를 연다. 이름에 쉼표가 있어도 되도록 따옴표로 감싼다(폴더명에는 따옴표를 쓸 수 없다).
async function openFolder({ id, index }) {
    const path = await actualPath(library.itemOf(id, index).path);
    if (!path) throw new Error('폴더를 찾을 수 없습니다. 다시 읽어 주세요.');
    showFolder(path);
    return {};
}

// 이력에서 되돌릴 수 있는 이름 변경을 찾는다. 지금 그 경로에 없는 폴더는 개수만 센다.
async function listRenames() {
    const renames = undoableRenames(await readHistory(HISTORY));
    const exists = await Promise.all(renames.map(({ path }) => actualPath(path).then(Boolean, () => false)));
    return {
        renames: renames.filter((_, i) => exists[i]).map(({ id, row, path, name }) => ({ id, time: row.일시, code: row.품번, path, name })),
        missing: exists.filter(found => !found).length,
    };
}

// 경로는 받지 않고 이력에 남은 변경만 되돌린다. 두 탭의 목록을 고칠 정보를 돌려준다.
async function undoRename({ id, name }) {
    const item = undoableRenames(await readHistory(HISTORY)).find(i => i.id === id && i.name === name);
    if (!item) throw new Error('되돌릴 수 있는 변경이 아닙니다. 목록을 다시 여세요.');
    const { 품번, 제목, 배우, 발매일, 출처 } = item.row;
    const path = await actualPath(item.path);
    if (!path) throw new Error('폴더를 찾을 수 없습니다. 목록을 다시 여세요.');
    await moveFolder(path, name, '폴더명 되돌리기', path => ({ 폴더: path.normalize('NFC'), 품번, 제목, 배우, 발매일, 출처 }));
    const sizes = actresses.knownSizes();
    const aliases = actresses.aliases();
    const titles = await censoredTitles();
    const [work, check] = [lastScan, checkScan].map(scan => ({ id: scan.id, root: scan.root, folders: scan.items.map(i => i.folder) }));
    return { work, check: { ...check, missing: checkScan.items.map(i => missingIn(i.code, nameIn(i.path), sizes, aliases, titles)) } };
}

async function findActresses({ code, again }) {
    const result = await lookup(code);   // 이미 조회한 품번은 캐시에서 읽는다.
    if (result.status !== 'found') throw new Error('먼저 품번을 조회하세요.');
    await actresses.find(code, result.data, lookup, again);
    const updated = withCast(code, result);
    await record(itemsOf(code).map(item =>
        ({ ...describe(item, result.data), 작업: '배우명 찾기', 결과: updated.needsName ? '일부 또는 전부 못 찾음' : '완료',
            메모: updated.cast.some(actress => actress.guessed) && '한국어명은 AI가 발음으로 적음' })));
    return updated;
}

async function findOnWiki(code) {
    const result = await lookup(code);   // 이미 조회한 품번은 캐시에서 읽는다.
    if (result.status !== 'found') throw new Error('먼저 품번을 조회하세요.');
    const onWiki = await actresses.findOnWiki(code, result.data);
    const updated = withCast(code, result);
    await record(itemsOf(code).map(item => ({
        ...describe(item, result.data), 작업: '배우명 찾기 (av-wiki)',
        결과: !onWiki ? 'av-wiki에 없음' : updated.needsName ? '한국어명 못 찾음' : '완료',
    })));
    return { cast: updated.cast, needsName: updated.needsName, onWiki };
}

async function findSizes(ja) {
    const { differs, failed } = await actresses.findSizes(ja, fetchPage);
    return { ...actresses.sizeOf(ja), differs, failed };
}

async function linkNames(ja, main) {
    if (typeof ja !== 'string' || !ja.trim() || typeof main !== 'string') throw new Error('일본어 배우명이 필요합니다.');
    return { person: await actresses.link(ja.trim(), main.trim()), people: actresses.list() };
}

async function chooseSize({ ja, site }) {
    await actresses.chooseSize(ja, site);
    return actresses.sizeOf(ja);
}

// 평소 쓰는 Chrome의 확장 프로그램으로 페이지를 읽는다.
const fetchPage = (url, readySelector) => bridge.read(url, readySelector);
// 코네 글 사진의 글자를 읽어 작품 정보 빈 칸을 채운다(맥에서 수집할 때만, web/post-ocr.js).
const readImage = VIEWER ? null : ocrReader(fileURLToPath(new URL('..', import.meta.url)));
// 블로그 글 요약은 agy, 실패하면 Claude, 그다음 Grok CLI에 맡긴다. 모두 없으면 요약 없이 저장한다.
const feed = createFeed({
    envFile: ENV_FILE, fetchPage, dataDir: DATA, describeWork, viewer: VIEWER,
    checkImage: readImage ? args => checkPost({ ...args, read: readImage, dataDir: DATA }) : undefined,
    summarize: async text => await askAi(blogSummary(text), 180) ?? '',
    // 바쿠사이 스레드 반응 묶기: agy, 실패하면 Claude, 그다음 Grok CLI. 레스가 많아 길게 기다린다. 묶음은 web/bakusai.js가 검증한다.
    groupReplies: prompt => groupReplies(prompt, {
        agy: agyCli() && (text => askAgy(text, agyCli(), { seconds: 300, check: answer => answer })),
        claude: claudeCli() && (text => groupRepliesWithClaude(text, claudeCli())),
        grok: grokCli() && (text => askCli(text, grokCli(), answer => answer, 300000)),
    }),
    // JKF 본문 번역: agy, 실패하면 Claude, 그다음 Grok CLI. 로그인한 기본 계정을 쓴다(env를 그대로 넘김).
    translatePost: post => translateJkforum(post, [
        agyCli() && (text => askAgy(text, agyCli(), { seconds: 180, check: answer => answer })),
        claudeCli() && (text => groupRepliesWithClaude(text, claudeCli(), { seconds: 300, env: process.env })),
        grokCli() && (text => askCli(text, grokCli(), answer => answer, 300000)),
    ]),
    // PLAYNO1 글의 판정과 요약: agy, 실패하면 Claude, 그다음 Grok CLI
    digestPost: post => askAi(playno1Digest(post), 180),
    // 작품의 소개·반응 요약(scripts/work-summaries.mjs): agy, 실패하면 Claude, 그다음 Grok CLI
    digestWork: item => askAi(workDigest(item), 180),
    // 배우 정보에서 묶은 뒤 Turso와 맞춰야 피드에도 보인다.
    async linkNames(names) {
        for (const { ja, main, ko } of names) {
            if (!store.people()[main]) store.add(main, ko || await toKorean(main), !ko);
            await actresses.link(ja, main, ko);
        }
        if (actorSheet.report().ready) await actorSheet.sync(true);
    },
    react: (actor, posts) => summarizeReactions(actor, posts, {
        agy: agyCli() && ((...args) => reactionsWithAgy(...args, agyCli())),
        claude: claudeCli() && ((...args) => reactionsWithClaude(...args, claudeCli())),
    }),
    // 글 × 배우·품번 정리: Gemini AI Pro(agy), 사용량이 부족하거나 실패하면 Claude
    notes: post => summarizeNotes(post, {
        agy: agyCli() && (async item => ({ ...await notesWithAgy(item, agyCli()), by: 'agy' })),
        claude: claudeCli() && (async item => ({ ...await notesWithClaude(item, claudeCli()), by: 'claude' })),
    }),
});

// 피드 정리를 「뮤즈-게시판」「뮤즈-작품」에 합친다(뮤즈-지침). 없는 키는 새 줄, 있는 줄은 빈 칸만 채우고
// 수집 횟수는 더 클 때, 최종 수집일은 더 늦을 때만 고친다(museChanges). 시트에만 있는 줄은 그대로 둔다.
// dry: 시트를 바꾸지 않고 새 줄·바뀔 줄 수만 센다.
async function syncMuse({ dry = true } = {}) {
    const board = await readSheet('뮤즈-게시판');
    await feed.saveSiteKinds(board);
    const rows = await feed.museRows();
    const result = {};
    for (const [name, header, made, current] of [['뮤즈-게시판', BOARD_HEADER, boardRows(rows), board],
        ['뮤즈-작품', WORK_HEADER, workRows(rows), await readSheet('뮤즈-작품')]]) {
        const { changes: changed, added, updated, same } = museChanges(name, header, made, current);
        result[name] = { rows: made.length, added, updated, same };
        if (dry) continue;
        const target = parseEnv(readFileSync(ENV_FILE, 'utf-8')).SHEETS_URL;
        for (let i = 0; i < changed.length; i += 500) {
            const response = await fetch(target, { method: 'POST', body: JSON.stringify({ name, header, key: '키', changes: changed.slice(i, i + 500) }), signal: AbortSignal.timeout(300000) });
            const reply = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }));
            if (!reply.ok) throw new Error(`${name} 쓰기 실패(${i}줄째): ${reply.error}`);
        }
    }
    return result;
}

// 구글 시트 한 장을 읽기만 한다(SHEETS_URL의 Apps Script doGet).
async function readSheet(name) {
    const target = parseEnv(readFileSync(ENV_FILE, 'utf-8')).SHEETS_URL;
    if (!target?.startsWith('https://script.google.com/')) throw new Error('.env에 SHEETS_URL이 없습니다.');
    const response = await fetch(`${target}?name=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(90000) });
    const result = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }));
    if (!result.ok) throw new Error(`구글 시트 읽기 실패: ${result.error}`);
    return result.rows;
}

// 피드 글의 품번을 조회 탭과 같은 순서로 채운다: 조회 → 배우명 찾기 → 제목 번역(저장된 번역이 없을 때).
async function describeWork(code) {
    const result = await lookup(code);
    if (result.status !== 'found') return null;
    // 배우를 몰라도 다른 사이트에서 찾지 않는다. 글을 수백 개씩 읽는 수집이라 조회가 너무 많아진다.
    if (titleOf(result.data).needsTitle) await translateAndSave(titleBody(result.data)).catch(() => {});
    const body = titleBody(result.data);
    return {
        titleJa: isKorean(body) ? '' : body, titleKo: titleOf(result.data).titleKo, date: result.data.releaseDate || '',
        cast: actresses.castOf(code, result.data).map(({ ja, ko, sizes }) => ({ ja, ko, sizes })),
    };
}

// 저장 중인 품번의 스크린샷 진행 상황. 페이지를 찾는 동안은 total이 0이다.
let progress = { done: 0, total: 0 };
const onProgress = (done, total) => { progress = { done, total }; };

async function saveCover({ code, path }, coverUrl) {
    const cover = coverImage(code, coverUrl);
    return saveImages(path, cover ? [cover] : []);
}

async function saveScreenshots({ code, path }) {
    const result = await lookup(code, 'javlibrary');
    if (result.status === 'error') throw new Error(result.message);
    if (result.data?.screenshots.length) {
        const images = result.data.screenshots.map(url => ({ url, name: basename(url) }));
        return { source: 'JavLibrary', ...await saveImages(path, images, onProgress) };
    }

    // JavLibrary에 품번이나 스크린샷이 없으면 JAVDB에서 찾는다.
    const images = await findJavdbScreenshots(code, url => fetchPage(url, 'nav.navbar'));
    if (!images) throw new Error('JavLibrary와 JAVDB에 스크린샷이 없습니다.');
    return { source: 'JAVDB', ...await saveImages(path, images, onProgress) };
}

const hasSaved = (result) => Boolean(result && result.saved + result.existing);

// 한 장도 저장하지 못한 커버나 스크린샷을 GGJAV에서 받아 result에 채운다.
async function fillFromGgjav({ code, path }, result) {
    const noShots = !hasSaved(result.screenshots);
    if (hasSaved(result.cover) && !noShots) return;
    try {
        const found = await findGgjavImages(code);
        if (!found) throw new Error('같은 품번이 없습니다.');
        if (!hasSaved(result.cover) && found.cover.length) {
            const cover = await saveImages(path, found.cover);
            if (hasSaved(cover)) result.cover = { source: 'GGJAV', ...cover };
        }
        if (!noShots) return;
        const screenshots = await saveImages(path, found.screenshots, onProgress);
        if (!hasSaved(screenshots)) throw new Error(screenshots.failed[0] || '스크린샷이 없습니다.');
        result.screenshots = { source: 'GGJAV', ...screenshots };
        delete result.error;
    } catch (err) {
        if (noShots) result.error = [result.error, `GGJAV: ${err.message}`].filter(Boolean).join(' / ');
    }
}

// 두 탭의 목록에서 이 품번인 폴더. 같은 폴더는 한 번만 센다.
const itemsOf = (code) => [...new Map([...lastScan.items, ...checkScan.items].filter(item => item.code === code).map(item => [item.path, item])).values()];

function itemOf(scanId, index) {
    const scan = [lastScan, checkScan].find(({ id }) => id && id === scanId);
    const item = scan && Number.isInteger(index) ? scan.items[index] : null;
    if (!item) throw new Error('폴더 목록이 바뀌었습니다. 품번을 다시 읽어 주세요.');
    return item;
}

async function images({ scanId, index }) {
    const item = itemOf(scanId, index);

    onProgress(0, 0);
    const { data } = await lookup(item.code);   // 이미 조회한 품번은 캐시에서 읽는다.
    const result = { cover: await saveCover(item, data?.coverUrl) };
    try {
        result.screenshots = await saveScreenshots(item);
    } catch (err) {
        if (err.site) throw err;   // 로그인 후 다시 시도한다.
        result.error = err.message;
    }
    await fillFromGgjav(item, result);

    const { cover, screenshots, error } = result;
    const failed = [...cover.failed, ...(screenshots?.failed || [])];
    await record([{
        ...describe(item, data),
        작업: '이미지 저장',
        결과: error ? '스크린샷 없음 또는 실패' : failed.length ? '일부 실패' : '완료',
        저장: cover.saved + (screenshots?.saved || 0),
        '이미 있음': cover.existing + (screenshots?.existing || 0),
        실패: failed.length,
        메모: [cover.source && `커버 출처 ${cover.source}`, screenshots && `스크린샷 출처 ${screenshots.source}`, error, ...failed].filter(Boolean).join(' / '),
    }]);
    return result;
}

// JAVBUS 커버는 Referer가 없으면 403이라 서버가 대신 받아 전달한다.
async function fetchJavbusCover(path) {
    const res = await fetch(`https://www.javbus.com${path}`, {
        headers: { Referer: 'https://www.javbus.com/', 'User-Agent': 'Mozilla/5.0' },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
    });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) throw new Error(`HTTP ${res.status} ${type}`);
    return { type, body: Buffer.from(await res.arrayBuffer()) };
}

const API = {
    '/api/choose': (body, signal) => chooseFolder(body.path, signal),
    '/api/scan': (body) => scan(body.path),
    '/api/check': (body) => check(body.path),
    '/api/library': (body) => showLibrary(body),
    '/api/gather': (body) => gatherItem(body),
    '/api/open': (body) => openFolder(body),
    '/api/space': async ({ path }) => ({ free: await freeSpace(rootOf(path) || path) }),
    '/api/lookup': (body) => lookupAndRecord(body),
    '/api/images': (body) => images(body),
    '/api/progress': () => progress,
    '/api/version': () => ({}),   // 버전은 모든 응답의 머리글에 있다.
    '/api/actresses': (body) => findActresses(body),
    '/api/translate': (body) => translateTitle(body),
    '/api/shorten': (body) => shortenTitle(body),
    '/api/rename': (body) => renameItem(body),
    '/api/renames': () => listRenames(),
    '/api/undo': (body) => undoRename(body),
    '/api/subtitles': (body) => subtitles(body),
    '/api/wiki': (body) => findOnWiki(body.code),
    '/api/sizes': (body) => findSizes(body.ja),
    '/api/size': (body) => chooseSize(body),
    '/api/people': () => actresses.list(),
    '/api/link': ({ ja, main }) => linkNames(ja, main),
    '/api/sheets': () => sheetsReport(sheets.report(), actorSheet.report()),
    '/api/sheets-sync': async () => sheetsReport(...await Promise.all([sheets.sync(true), actorSheet.sync(true)])),
    '/api/history': async () => ({ file: HISTORY, rows: await readHistory(HISTORY) }),
    '/api/feed': () => feed.show(),
    '/api/feed-posts': body => feed.posts(body),
    '/api/feed-facets': () => feed.facets(),
    '/api/feed-trending': body => feed.trending(body),
    '/api/feed-status': body => feed.status(body),
    '/api/feed-admin': () => feed.admin(),
    '/api/role': () => ({ viewer: VIEWER }),
    '/api/feed-save': body => feed.savePost(body),
    '/api/feed-follow': body => feed.follow(body),
    '/api/feed-ranks': body => feed.ranks(body),
    '/api/feed-sns': body => feed.sns(body),
    '/api/feed-search': body => feed.search(body),
    '/api/feed-post-detail': body => feed.postDetail(body),
    '/api/feed-actors': body => feed.actorList(body),
    '/api/feed-actor': body => feed.actor(body),
    '/api/feed-works': () => feed.workList(),
    '/api/feed-work-detail': body => feed.workDetail(body),
    '/api/feed-oppai': () => feed.oppaiList(),
    '/api/feed-oppai-detail': body => feed.oppaiDetail(body),
    '/api/feed-oppai-progress': () => feed.oppaiProgress(),
    '/api/feed-notes': ({ limit }) => feed.fillNotes({ limit }),
    '/api/muse-sync': ({ dry }) => syncMuse({ dry: dry !== false }),
    // DB 최신 자료를 구글 시트(작업 이력·작품 목록·배우 정보·뮤즈-가슴·뮤즈-배우반응·뮤즈-활동명)에 내보낸다. 기본은 dry(수만 셈).
    '/api/sheet-mirror': ({ dry }) => mirrorSheets({ envFile: ENV_FILE, dataDir: DATA, dry: dry !== false }),
    // 서버를 켠 뒤 곳별로 Turso에서 읽은 행 수(많은 순)
    '/api/db-reads': () => Object.fromEntries([...readCounts].sort((a, b) => b[1] - a[1])),
    '/api/feed-post': ({ url, again }) => feed.collectPost({ url, again }),
    '/api/feed-page': ({ url, page }) => feed.collectPage({ url, page }),
    '/api/feed-bakusai-react': ({ url, dry, fresh }) => feed.bakusaiReact({ url, dry: dry === true, fresh: fresh === true }),
    '/api/feed-collect': ({ url, pages, again, offline, since }) => feed.collect({ url, pages, again, offline, since }),
    '/api/feed-work-todo': ({ limit }) => feed.workTodo({ limit }),
    '/api/feed-work': ({ code }) => feed.fillWork({ code }),
    '/api/feed-reactions': ({ limit }) => feed.updateReactions({ limit }),
    '/api/feed-work-summary-todo': ({ min }) => feed.workSummaryTodo({ min }),
    '/api/feed-work-summary': ({ code }) => feed.makeWorkSummary({ code }),
    '/api/feed-name': (body) => feed.decideName(body),
    '/api/feed-sites': async () => feed.saveSites(await readSheet('뮤즈-사이트')),
    '/api/login': (body) => waitForLogin(body.site, bridge.login),
};

// 두 동기화(한 방향 시트, 배우 정보)의 상태를 하나로 합친다. 시각은 둘 다 끝났을 때 이른 쪽을 쓴다.
function sheetsReport(oneWay, actors) {
    return {
        ready: oneWay.ready && actors.ready,
        rows: { ...oneWay.rows, ...actors.rows },
        time: oneWay.time && actors.time ? [oneWay.time, actors.time].sort()[0] : '',
        error: [...new Set([oneWay.error, actors.error].filter(Boolean))].join(' '),
        sheet: oneWay.sheet || actors.sheet,
        remote: actors.remote,
        conflicts: actors.conflicts,
    };
}

// Chrome 확장 프로그램이 부르는 주소. 페이지 HTML을 받으므로 크기 제한이 다르다.
const FROM_EXTENSION = {
    '/ext/next': (body, signal) => bridge.next(body, signal),
    '/ext/result': (body) => bridge.finish(body),
};

// 조회 CLI가 부르는 주소
const FROM_CLI = {
    '/ext/read': ({ url, selector }) => bridge.read(url, selector).then(html => ({ html })),
};

// 웹사이트와 다른 쪽이 부르지 못하게 Origin으로 구분한다. 웹페이지는 Origin을 바꿀 수 없고, CLI는 보내지 않는다.
function handlerOf({ method, url, headers }) {
    if (method !== 'POST') return null;
    const routes = url.startsWith('/ext/') ? (headers.origin?.startsWith('chrome-extension://') ? FROM_EXTENSION : headers.origin ? {} : FROM_CLI) : API;
    if (VIEWER && routes === API && WRITES.has(url)) return () => { throw new Error('보기 전용 PC라서 할 수 없습니다(.env AVDICT_ROLE=viewer).'); };
    return Object.hasOwn(routes, url) ? routes[url] : null;
}

async function readJson(req, limit) {
    let text = '';
    req.setEncoding('utf8');   // 조각 경계에서 한글이 깨지지 않게
    for await (const chunk of req) {
        text += chunk;
        if (text.length > limit) throw new Error('요청이 너무 큽니다.');
    }
    return JSON.parse(text || '{}');
}

const server = createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
        res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-AvDict-Version': version.running, 'X-AvDict-Old': version.isOld() ? '1' : '' });
        res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };

    // 다른 웹사이트가 이 서버를 호출하지 못하게 Host와 Content-Type을 확인한다.
    if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) {
        return send(403, { error: '허용되지 않은 주소입니다.' });
    }
    if (req.method === 'GET' && req.url === '/') return send(200, await readFile(PAGE), 'text/html');
    if (req.method === 'GET' && Object.hasOwn(SCRIPTS, req.url)) return send(200, await readFile(SCRIPTS[req.url]), 'text/javascript');

    if (req.method === 'GET' && req.url === '/javer') {
        res.writeHead(302, { Location: '/javer/' });   // 끝에 /가 있어야 app.js·style.css를 /javer/에서 찾는다.
        return res.end();
    }
    if (req.method === 'GET' && Object.hasOwn(JAVER, req.url)) {
        const [file, type] = JAVER[req.url];
        return send(200, await readFile(new URL(`./javer/${file}`, import.meta.url)), type);
    }
    if (req.method === 'GET' && req.url === '/javer/portal.json') {
        const file = portalJsonFile(DATA);
        const info = await stat(file).catch(() => null);
        const bytes = info && await readFile(file).catch(() => null);
        if (!bytes) return send(404, { error: 'portal.json이 없습니다.' });
        // 8MB가 넘으므로 그대로면 다시 보내지 않는다.
        const etag = `"${info.mtimeMs}-${info.size}"`;
        const same = req.headers['if-none-match'] === etag;
        res.writeHead(same ? 304 : 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag });
        return res.end(same ? undefined : bytes);
    }

    const cover = req.method === 'GET' && req.url.match(/^\/javbus(\/pics\/[\w/-]+\.\w+)$/);
    if (cover) {
        try {
            const { type, body } = await fetchJavbusCover(cover[1]);
            res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' });
            return res.end(body);
        } catch (err) {
            return send(502, { error: `커버를 받지 못했습니다. ${err.message}` });
        }
    }

    if (req.method === 'GET' && req.url.startsWith('/feed/')) {
        const saved = req.url.endsWith('?saved');   // /javer: 파일이 없어도 원본에서 받아 저장하지 않는다.
        const image = await (async () => feed.image(decodeURIComponent(req.url.slice(1, saved ? -'?saved'.length : undefined)), { savedOnly: saved }))().catch(() => null);
        if (!image) return send(404, { error: '이미지가 없습니다.' });
        res.writeHead(200, { 'Content-Type': image.type, 'Cache-Control': 'private, max-age=86400' });
        return res.end(image.bytes);
    }

    const handler = handlerOf(req);
    if (!handler) return send(404, { error: '없는 주소입니다.' });
    if (req.headers['content-type'] !== 'application/json') return send(415, { error: 'JSON 요청만 받습니다.' });

    try {
        const body = await readJson(req, req.url === '/ext/result' ? 30_000_000 : 10_000);
        const aborted = new AbortController();
        res.on('close', () => aborted.abort());
        send(200, await readLabel.run(req.url, () => handler(body, aborted.signal)));
    } catch (err) {
        send(400, { error: err.message, login: err.site });
    }
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`AvDict 페이지: http://localhost:${PORT}`);
    prepareChooser();
    refreshWorks();
    for (const file of [HISTORY, join(DATA, 'translation_cache.json'), ACTRESS_CSV]) watchFile(file, { interval: 5000 }, refreshWorks);
    sheets.start();
    actorSheet.start();
    // 뮤즈 시트 합치기: 켜고 10분 뒤, 그 뒤 6시간마다(정리가 채워지는 대로 시트에 반영). SHEETS_URL이 없으면 건너뛴다.
    // 합친 다음 DB 최신 자료를 시트에 내보낸다(web/sheet-mirror.js).
    const museSync = () => syncMuse({ dry: false }).then(r => console.log('뮤즈 시트 합침', JSON.stringify(r))).catch(err => console.log('뮤즈 시트 합치기 실패:', err.message))
        .then(() => mirrorSheets({ envFile: ENV_FILE, dataDir: DATA, dry: false, log: () => {} }))
        .then(r => console.log('시트 내보냄', JSON.stringify(r))).catch(err => console.log('시트 내보내기 실패:', err.message));
    if (VIEWER) console.log('보기 전용 PC: 수집·AI 정리·뮤즈 시트 합치기를 하지 않습니다.');
    // 새 표와 바뀐 뷰를 먼저 맞춘다(시트 내보내기는 DB를 읽기만 함).
    else feed.prepare().catch(err => console.log('피드 표 준비 실패:', err.message));
    if (!VIEWER) setTimeout(() => { museSync(); setInterval(museSync, 6 * 3600000); }, 600000);
});
