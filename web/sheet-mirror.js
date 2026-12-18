// AvDict DB(Turso)의 최신 자료를 구글 시트(.env SHEETS_URL의 Apps Script, web/sheets.gs)에 내보낸다. 뮤즈가 시트를 읽는다.
// 맥(수집용 PC)에서 6시간마다 뮤즈 시트 합치기 다음에 돈다(web/server.js). 손으로는 scripts/sheet-mirror.mjs.
// - 같은 키의 줄은 DB 값으로 고치고, DB 값이 빈 칸이면 시트 값을 둔다. 시트에만 있는 줄은 지우지 않는다(changes 모드).
//   작품 목록은 시트에 있는 줄의 빈 칸만 채운다(fillOnly).
// - 시트를 먼저 읽어 바뀐 줄만 500줄씩 보낸다. 시트에 없는 탭·열은 sheets.gs가 만든다.
// - 실행할 때마다(dry 포함) 그날 처음 읽은 시트 내용을 data/backup/sheets-YYYYMMDD/<탭>.json에 남긴다(덮지 않음).
// - 피드 탭(JAV 포털) 화면 내용은 「포털-*」 탭으로 함께 내보낸다(web/portal-sheet.js). 포털 탭 합계가 CELL_LIMIT칸을 넘으면 시트에 쓰지 않는다.
//   같은 내용을 시트보다 먼저 data/feed/_portal/portal.json에 쓴다(안드로이드 앱용, 바뀐 때만).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { parseEnv } from 'util';
import { NAME_ONLY, threadReviews } from './forum-sites.js';
import { rowIds } from './gsheet.js';
import { SOURCE_AI, SOURCE_COMMUNITY, SOURCE_RULE } from './kana-ko.js';
import { tursoRun, tursoTarget } from './turso.js';
import { CELL_LIMIT, cellCount, portalTables, readPortal, savePortalJson } from './portal-sheet.js';

export const KO_SOURCE = '한국어명 출처';
// 한국어명을 추정으로 채웠다는 표시(scripts/fill-ko-names.mjs). 마스터 source의 다른 값(쓰리사이즈 출처 등)은 옮기지 않는다.
const KO_SOURCES = [SOURCE_AI, SOURCE_RULE, SOURCE_COMMUNITY];
// 마스터 배우정보에만 있어 「배우 정보」 탭에 새로 붙인 줄의 source 값
export const MASTER_SOURCE = 'AvDict 마스터';

export const BREAST_HEADER = ['키', '배우(원문)', '배우(한국어)', KO_SOURCE, '사이트 이름', '읽기', '원문 URL', '데뷔일', '즐겨찾기',
    '크기', '크기 평점', '모양', '유륜 크기', '유륜 크기 평점', '유륜 색', '유두 크기', '유두 크기 평점', '유두 모양',
    '천연 표', '인공 표', '천연 비율', '닮은 기준', '닮은 배우', '자주 보는 플레이', '작품 수', '평가 작품 수', '평균 작품 평점',
    '최근 작품', '댓글 수', '최근 댓글', '읽은 날'];
export const REACTION_HEADER = ['키', '배우(원문)', '배우(한국어)', '출처', '글 제목', '원문 URL', '소식', '반응', '글 수', '날짜', '갱신일'];
export const NAME_HEADER = ['키', '대표(원문)', '대표(한국어)', '이름(원문)', '이름(한국어)', '구분', '상태', '순서', '근거 URL', '찾은 날',
    '활동 시작', '활동 끝', '복귀일', '활동 원문'];

const nfc = value => String(value ?? '').trim().normalize('NFC');
const BATCH = 500;
const RECENT_WORKS = 5;
const RECENT_COMMENTS = 3;

// 'B88(E컵)-W58-H83' → { b, cup, w, h }. 다른 꼴이면 null.
function parseSizes(value) {
    const m = String(value ?? '').match(/^B(\d+)(?:\(([A-Z])컵\))?-W(\d+)-H(\d+)$/);
    return m && { b: m[1], cup: m[2] || '', w: m[3], h: m[4] };
}

// 마스터 값이 지금 값과 B·W·H가 같고 컵만 더한 값인가
export function cupAdded(current, master) {
    const now = parseSizes(current);
    const more = parseSizes(master);
    return Boolean(now && more && !now.cup && more.cup && now.b === more.b && now.w === more.w && now.h === more.h);
}

// 「배우 정보」: Turso 「배우 정보」 표 줄에 마스터 배우정보의 더 새 값을 얹는다.
// ko·sizes·생년월일이 비었으면 마스터 값, sizes는 마스터가 컵만 더한 값이면 마스터 값.
// 한국어명이 추정(마스터 source가 KO_SOURCES)이고 마스터와 같으면 「한국어명 출처」에 적는다.
// 「배우 정보」 표에 없는 마스터 배우는 뒤에 새 줄로 붙인다(source는 MASTER_SOURCE, updated·original·main은 빈칸).
export function actorInfoRows({ header, rows }, master) {
    const byJa = new Map(master.map(row => [nfc(row.ja), row]));
    const out = rows.map(row => {
        const m = byJa.get(nfc(row.ja));
        if (!m) return row;
        const next = { ...row };
        if (!next.ko && m.ko) next.ko = m.ko;
        if ((!next.sizes && m.sizes) || cupAdded(next.sizes, m.sizes)) next.sizes = m.sizes;
        if (header.includes('생년월일') && !next.생년월일 && m.생년월일) next.생년월일 = m.생년월일;
        if (KO_SOURCES.includes(m.source) && next.ko && next.ko === m.ko) next[KO_SOURCE] = m.source;
        return next;
    });
    // 마스터에만 있는 배우는 새 줄로 붙인다(사용자 결정 2026-12-18). ko·sizes·생년월일이 모두 빈 배우는 넣지 않는다.
    const known = new Set(rows.map(row => nfc(row.ja)));
    for (const m of master) {
        const ja = nfc(m.ja);
        if (!ja || known.has(ja) || (!m.ko && !m.sizes && !m.생년월일)) continue;
        known.add(ja);
        const row = { ja, ko: m.ko || '', sizes: m.sizes || '', used: 'true', source: MASTER_SOURCE };
        if (header.includes('생년월일')) row.생년월일 = m.생년월일 || '';
        if (KO_SOURCES.includes(m.source) && m.ko) row[KO_SOURCE] = m.source;
        out.push(row);
    }
    return { header: header.includes(KO_SOURCE) ? header : [...header, KO_SOURCE], rows: out };
}

const koOf = master => {
    const byJa = new Map(master.map(row => [nfc(row.ja), row.ko || '']));
    return ja => byJa.get(nfc(ja)) || '';
};
const koSourceOf = master => {
    const byJa = new Map(master.filter(row => row.ko && KO_SOURCES.includes(row.source)).map(row => [nfc(row.ja), row.source]));
    return ja => byJa.get(nfc(ja)) || '';
};
const groupBy = (rows, key) => {
    const map = new Map();
    for (const row of rows) map.set(nfc(row[key]), [...(map.get(nfc(row[key])) ?? []), row]);
    return map;
};

// 「뮤즈-가슴」: 가슴 표 배우 한 줄. 플레이·작품·댓글은 요약 열로, 사진·코드 열은 넣지 않는다.
export function breastRows({ breasts, plays, comments, works }, master) {
    const ko = koOf(master);
    const koSource = koSourceOf(master);
    const playsOf = groupBy(plays, 'ja');
    const commentsOf = groupBy(comments, 'ja');
    const worksOf = groupBy(works, 'ja');
    return breasts.map(row => {
        const ja = nfc(row.ja);
        const myPlays = [...(playsOf.get(ja) ?? [])].sort((a, b) => Number(b['작품 수']) - Number(a['작품 수']));
        const myWorks = [...(worksOf.get(ja) ?? [])].sort((a, b) => String(b.발매일).localeCompare(String(a.발매일)));
        const rated = myWorks.filter(work => work.평점 !== '');
        const myComments = [...(commentsOf.get(ja) ?? [])].sort((a, b) => Number(b.번호) - Number(a.번호));
        return {
            키: ja, '배우(원문)': ja, '배우(한국어)': ko(ja), [KO_SOURCE]: koSource(ja),
            '사이트 이름': row['사이트 이름'], 읽기: row.읽기, '원문 URL': row.주소, 데뷔일: row.데뷔일, 즐겨찾기: row.즐겨찾기,
            크기: row.크기, '크기 평점': row['크기 평점'], 모양: row.모양,
            '유륜 크기': row['유륜 크기'], '유륜 크기 평점': row['유륜 크기 평점'], '유륜 색': row['유륜 색'],
            '유두 크기': row['유두 크기'], '유두 크기 평점': row['유두 크기 평점'], '유두 모양': row['유두 모양'],
            '천연 표': row['천연 표'], '인공 표': row['인공 표'], '천연 비율': row['천연 비율'],
            '닮은 기준': row['닮은 기준'], '닮은 배우': row['닮은 배우'],
            '자주 보는 플레이': myPlays.map(play => `${play.플레이}(${play['작품 수']})`).join(', '),
            '작품 수': myWorks.length ? String(myWorks.length) : '',
            '평가 작품 수': rated.length ? String(rated.length) : '',
            '평균 작품 평점': rated.length ? (rated.reduce((sum, work) => sum + Number(work.평점), 0) / rated.length).toFixed(1) : '',
            '최근 작품': myWorks.slice(0, RECENT_WORKS).map(work => (work.발매일 ? `${work.품번}(${work.발매일})` : work.품번)).join(', '),
            '댓글 수': myComments.length ? String(myComments.length) : '',
            '최근 댓글': myComments.slice(0, RECENT_COMMENTS).map(c => `${c.날짜 ? `${c.날짜} ` : ''}${String(c.내용).replace(/\s+/g, ' ').trim().slice(0, 200)}`).join('\n'),
            '읽은 날': row['읽은 날'],
        };
    });
}

// 「뮤즈-배우반응」: ええぬき X 요약(배우_반응, 키 '배우|X')과 바쿠사이 스레드의 배우별 평가(글 × 태그된 배우, 키 '배우|바쿠사이|스레드 주소')
// 자기 평가가 없는 배우의 줄은 반응이 '(이름만 나옴)', 글 수가 0이다(시트는 줄을 지우지 않으므로 전에 나간 값을 이렇게 바꾼다).
export function reactionRows({ reactions, bakusai, names = [] }, master) {
    const ko = koOf(master);
    const mains = new Map(master.filter(row => row.main).map(row => [nfc(row.ja), nfc(row.main)]));
    for (const row of names) if (row.상태 === '확인' && row.구분 !== '현재' && !mains.has(nfc(row.이름))) mains.set(nfc(row.이름), nfc(row.대표));
    const mainOf = ja => mains.get(nfc(ja)) ?? nfc(ja);
    const namesOf = main => [...mains].filter(([, to]) => to === main).map(([ja]) => ja);
    const reviews = new Map([...groupBy(bakusai, '주소')].map(([url, rows]) => [url,
        new Map(threadReviews({ title: rows[0].제목, summary: rows[0].요약 }, rows.map(row => [row.ja, row.내용]), mainOf, namesOf))]));
    const reviewOf = row => reviews.get(nfc(row.주소)).get(mainOf(row.ja));
    return [
        ...reactions.map(row => ({
            키: `${nfc(row.ja)}|X`, '배우(원문)': nfc(row.ja), '배우(한국어)': ko(row.ja), 출처: 'X(ええぬき)',
            소식: row.소식, 반응: row.반응, '글 수': row['글 수'], 날짜: row.날짜, 갱신일: row.갱신일,
        })),
        ...bakusai.map(row => ({
            키: `${nfc(row.ja)}|바쿠사이|${row.주소}`, '배우(원문)': nfc(row.ja), '배우(한국어)': ko(row.ja), 출처: '바쿠사이',
            '글 제목': row.제목, '원문 URL': row.주소, 반응: reviewOf(row),
            '글 수': reviewOf(row) === NAME_ONLY ? '0' : reviewOf(row).match(/ 중 (\d+)개/)?.[1] ?? '', 날짜: row['글 날짜'], 갱신일: row['읽은 날'],
        })),
    ];
}

// 「뮤즈-활동명」: 확인한 활동명(배우_활동명), 아직 확인하지 않은 예명 후보(배우_예명후보, 같은 이름이 활동명에 있으면 뺌),
// 글에 적힌 활동 기간(배우_글정보, 출처마다 한 줄). 키는 '대표|이름', 활동 기간은 '배우|활동 기간|출처 주소'.
export function nameRows({ names, candidates, periods }, master) {
    const ko = koOf(master);
    const rows = names.map(row => ({
        키: `${nfc(row.대표)}|${nfc(row.이름)}`, '대표(원문)': nfc(row.대표), '대표(한국어)': ko(row.대표),
        '이름(원문)': nfc(row.이름), '이름(한국어)': row.한국어명, 구분: row.구분, 상태: row.상태, 순서: row.순서,
        '근거 URL': row['근거 주소'], '찾은 날': row['찾은 날'],
    }));
    const known = new Set(rows.map(row => row.키));
    for (const row of candidates) {
        const key = `${nfc(row.ja)}|${nfc(row.이름)}`;
        if (known.has(key)) continue;
        known.add(key);
        rows.push({
            키: key, '대표(원문)': nfc(row.ja), '대표(한국어)': ko(row.ja), '이름(원문)': nfc(row.이름), '이름(한국어)': row.한국어명,
            구분: '예명 후보', 상태: '확인 전', '근거 URL': row['출처 주소'], '찾은 날': row['찾은 날'],
        });
    }
    for (const row of periods) {
        rows.push({
            키: `${nfc(row.ja)}|활동 기간|${row['출처 주소']}`, '대표(원문)': nfc(row.ja), '대표(한국어)': ko(row.ja),
            구분: '활동 기간', '근거 URL': row['출처 주소'], '찾은 날': row['찾은 날'],
            '활동 시작': row['활동 시작'], '활동 끝': row['활동 끝'], 복귀일: row.복귀일, '활동 원문': row['활동 원문'],
        });
    }
    return rows;
}

// DB 자료(readDb 결과)로 내보낼 탭 목록을 만든다: [{ name, header, key, rows }]
export function mirrorTables(db) {
    const actors = actorInfoRows(db['배우 정보'], db.master);
    return [
        { name: '작업 이력', key: '일시', ...db['작업 이력'] },
        { name: '작품 목록', key: '품번', fillOnly: true, ...db['작품 목록'] },
        { name: '배우 정보', key: 'ja', ...actors },
        { name: '뮤즈-가슴', key: '키', header: BREAST_HEADER, rows: breastRows(db, db.master) },
        { name: '뮤즈-배우반응', key: '키', header: REACTION_HEADER, rows: reactionRows(db, db.master) },
        { name: '뮤즈-활동명', key: '키', header: NAME_HEADER, rows: nameRows(db, db.master) },
    ];
}

const SIZE_COLUMNS = new Set(['sizes', '쓰리사이즈']);

// 시트(머리글이 첫 줄인 2차원 배열)와 비교해 sheets.gs changes로 보낼 바뀐 줄만 고른다.
// 줄 ID는 sheets.gs와 같다(키 + 같은 키 안에서 몇 번째). 빈 값은 보내지 않아 시트 값을 지우지 않는다. 키가 빈 줄은 보내지 않는다.
// 쓰리사이즈는 시트 값이 DB 값에 컵만 더한 값이면 시트 값을 둔다(컵을 잃지 않게).
// fillOnly 표(작품 목록)는 시트에 있는 줄의 빈 칸만 채우고 시트 값은 고치지 않는다(새 줄은 그대로 보냄).
export function diffRows({ header, key, rows, fillOnly = false }, sheet) {
    const [top = [], ...data] = sheet;
    const k = top.indexOf(key);
    const existing = new Map(k < 0 ? [] : rowIds(data.map(row => row[k])).map((id, i) => [id, data[i]]).filter(([id]) => id));
    const ids = rowIds(rows.map(row => row[key]));
    const changes = [];
    let added = 0;
    let matched = 0;
    rows.forEach((row, i) => {
        if (!ids[i]) return;
        const now = existing.get(ids[i]);
        const cell = title => String(now?.[top.indexOf(title)] ?? '');
        const values = Object.fromEntries(header.filter(title => row[title] !== '' && row[title] != null)
            .filter(title => !(now && SIZE_COLUMNS.has(title) && cupAdded(row[title], cell(title))))
            .filter(title => !(now && fillOnly && cell(title) !== '')).map(title => [title, String(row[title])]));
        if (now) matched++;
        if (!now) added++;
        else if (!Object.entries(values).some(([title, value]) => cell(title) !== value)) return;
        changes.push({ id: ids[i], values });
    });
    return { changes, rows: rows.length, added, updated: changes.length - added, same: matched - (changes.length - added), sheetOnly: existing.size - matched };
}

// 포털-설정의 시각 줄을 고를지 정한다(안 바뀌면 다시 돌려도 바뀔 줄 0).
// 내보낸 시각(stamp)은 포털 탭 어디든 보낸 줄이 있을 때, 탭별 바뀐 시각(stamps: 키 → 탭)은 그 탭에 보낸 줄이 있을 때만 남긴다.
// 시트에 아직 없는 시각 줄은 그대로 보낸다(첫 내보내기 때 지금 시각으로 채움). changedBy: 앞서 비교한 포털 탭 → 보낼 줄 수
export function stampRows({ rows, key, stamp, stamps = {} }, changedBy, sheet) {
    const [top = [], ...data] = sheet;
    const k = top.indexOf(key);
    const has = new Set(k < 0 ? [] : data.map(row => String(row[k] ?? '')));
    const any = [...changedBy.values()].some(total => total > 0);
    return rows.filter((row) => {
        const name = row[key];
        if (name !== stamp && !Object.hasOwn(stamps, name)) return true;
        if (!has.has(name)) return true;
        return name === stamp ? any : (changedBy.get(stamps[name]) ?? 0) > 0;
    });
}

// Turso 결과 → { header, rows(객체) }. SQL NULL은 ''.
function toTable({ cols, rows }) {
    const header = cols.map(col => col.name).filter(name => name !== '_r');
    const at = header.map(name => cols.findIndex(col => col.name === name));
    return {
        header,
        rows: rows.map(row => Object.fromEntries(header.map((name, i) => [name, row[at[i]]?.type === 'null' ? '' : String(row[at[i]]?.value ?? '')]))),
    };
}

const QUERIES = {
    '작업 이력': 'SELECT * FROM "작업 이력" ORDER BY _r',
    '작품 목록': 'SELECT * FROM "작품 목록" ORDER BY _r',
    '배우 정보': 'SELECT * FROM "배우 정보" ORDER BY _r',
    master: 'SELECT ja, ko, sizes, source, 생년월일, main FROM 배우정보',
    breasts: 'SELECT * FROM 가슴 ORDER BY ja',
    plays: 'SELECT ja, 플레이, "작품 수" FROM 가슴_플레이',
    comments: 'SELECT ja, 번호, 날짜, 내용 FROM 가슴_댓글',
    works: 'SELECT ja, 품번, 발매일, 평점 FROM 가슴_작품',
    reactions: 'SELECT * FROM 배우_반응 ORDER BY ja',
    bakusai: `SELECT g.주소, g.제목, g.요약, g."글 날짜", g."읽은 날", t.값 AS ja, t.내용 FROM 게시글 g
        JOIN 게시글_태그 t ON t."게시글 주소" = g.주소 AND t.종류 = '배우'
        WHERE g.도메인 = 'bakusai.com' AND g.요약 <> '' ORDER BY g.주소, t.값`,
    names: 'SELECT * FROM 배우_활동명 ORDER BY 대표, 순서, 이름',
    candidates: 'SELECT * FROM 배우_예명후보 ORDER BY ja, 이름',
    periods: 'SELECT * FROM 배우_글정보 ORDER BY ja, "출처 주소"',
};

// Turso에 SELECT만 보내는 run(statements => 결과). SELECT·WITH가 아닌 문장은 보내지 않는다.
export function readOnlyRun(env, options) {
    const target = tursoTarget(env.TURSO_URL);
    if (!target || !env.TURSO_TOKEN) throw new Error('.env에 TURSO_URL과 TURSO_TOKEN이 없습니다.');
    return statements => {
        const bad = statements.find(([sql]) => !/^\s*(SELECT|WITH)\b/i.test(sql));
        if (bad) return Promise.reject(new Error(`시트 내보내기는 DB를 읽기만 합니다: ${bad[0].slice(0, 40)}`));
        return tursoRun(target, env.TURSO_TOKEN, statements, options).catch(err => {
            throw new Error(err.message.replaceAll(env.TURSO_TOKEN, '[숨김]'));
        });
    };
}

// Turso에서 읽기만 한다(SELECT만 보냄).
export async function readDb(env, options) {
    const names = Object.keys(QUERIES);
    const results = await readOnlyRun(env, options)(names.map(name => [QUERIES[name]]));
    const db = {};
    names.forEach((name, i) => {
        const table = toTable(results[i]);
        db[name] = ['작업 이력', '작품 목록', '배우 정보'].includes(name) ? table : table.rows;
    });
    return db;
}

function sheetsUrl(env) {
    const value = env.SHEETS_URL?.trim();
    // 자료가 다른 곳으로 나가지 않게 Apps Script 주소만 받는다(web/gsheet.js와 같은 규칙).
    if (!value || !/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(value)) {
        throw new Error('.env에 SHEETS_URL(Apps Script 웹 앱 주소)이 없습니다.');
    }
    return value;
}

async function readSheet(target, name, send) {
    const response = await send(`${target}?name=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(90000) });
    const result = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }));
    if (!result.ok) throw new Error(`구글 시트 ${name} 읽기 실패: ${result.error}`);
    return result.rows;
}

const koreaNow = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);

let running = false;

// dry: 시트와 portal.json을 바꾸지 않고 탭별 새 줄·바뀔 줄·같은 줄 수만 센다. 결과: { dry, time(마지막 내보낸 시각, 한국 시각), tabs: { 탭: 수 }, portalJson: { written, changed, bytes } }
export async function mirrorSheets({ envFile, dataDir, dry = true, log = console.log, fetch: send = fetch, tursoOptions } = {}) {
    if (running) throw new Error('시트 내보내기가 이미 진행 중입니다.');
    running = true;
    try {
        const env = parseEnv(readFileSync(envFile, 'utf-8'));
        if (!dry && env.AVDICT_ROLE === 'viewer') throw new Error('보기 전용 PC라서 시트에 내보내지 않습니다(.env AVDICT_ROLE=viewer).');
        const now = koreaNow();
        const portal = portalTables(await readPortal(readOnlyRun(env, tursoOptions), dataDir), { now });
        // 시트 주소가 없거나 시트로 보내다 실패해도 남도록 먼저 쓴다.
        const portalFile = savePortalJson(portal, { dataDir, now, dry, log });
        const target = sheetsUrl(env);
        const cells = cellCount(portal);
        log(`포털 탭 ${portal.map(table => `${table.name} ${table.rows.length}줄×${table.header.length}열`).join(', ')}, 합계 ${cells}칸`);
        const missing = Object.entries(portal.find(table => table.missing)?.missing ?? {});
        if (missing.length) log(`포털-이미지: 맥에 파일이 없어 뺀 사진 ${missing.map(([kind, total]) => `${kind} ${total}`).join(', ')}`);
        if (cells > CELL_LIMIT) throw new Error(`포털 탭이 ${cells}칸이라 내보내지 않습니다(한도 ${CELL_LIMIT}칸).`);
        const tables = [...mirrorTables(await readDb(env, tursoOptions)), ...portal];
        const backup = join(dataDir, 'backup', `sheets-${koreaNow().slice(0, 10).replaceAll('-', '')}`);
        mkdirSync(backup, { recursive: true });
        const tabs = {};
        const changedBy = new Map();   // 포털 탭 → 보낼 줄 수
        for (const found of tables) {
            const sheet = await readSheet(target, found.name, send);
            const file = join(backup, `${found.name}.json`);
            if (!existsSync(file)) writeFileSync(file, JSON.stringify(sheet), { flag: 'wx' });
            const table = found.stamp ? { ...found, rows: stampRows(found, changedBy, sheet) } : found;
            const { changes, ...counts } = diffRows(table, sheet);
            if (table.portal) changedBy.set(table.name, changes.length);
            tabs[table.name] = counts;
            log(`${table.name}: DB ${counts.rows}줄, 새 줄 ${counts.added}, 바뀔 줄 ${counts.updated}, 같음 ${counts.same}, 시트에만 ${counts.sheetOnly}`);
            if (dry) continue;
            for (let i = 0; i < changes.length; i += BATCH) {
                const body = { name: table.name, header: table.header, key: table.key, changes: changes.slice(i, i + BATCH) };
                const response = await send(target, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(300000) });
                const reply = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }));
                if (!reply.ok) throw new Error(`${table.name} 쓰기 실패(${i}줄째): ${reply.error}`);
                log(`${table.name}: ${Math.min(i + BATCH, changes.length)}/${changes.length}줄 보냄`);
            }
        }
        return { dry, time: koreaNow(), tabs, portalJson: portalFile };
    } finally {
        running = false;
    }
}
