import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { feedSchema } from '../web/feed-schema.js';
import { diffRows, mirrorSheets, stampRows } from '../web/sheet-mirror.js';
import { oppaiSections } from '../web/feed-oppai.js';
import { readOppaiDetail, readOppaiImages } from '../web/feed-view.js';
import { ACTOR_HEADER, cellCount, IMAGE_BASE, imageRefs, PORTAL_DATE, PORTAL_VERSION, portalJsonFile, POST_HEADER, portalTables, readPortal, scoreLines, relative, savePortalJson, STAMP, STAMPED_TABS, tabStamp, WORK_HEADER } from '../web/portal-sheet.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

// 메모리 SQLite를 Turso 결과 모양으로(test/feed-view.test.js와 같음). 쓰는 문장이 오면 실패한다.
function memory() {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');`);
    for (const [sql] of feedSchema) db.exec(sql);
    const run = async (statements) => statements.map(([sql, args = []]) => {
        if (!/^\s*(SELECT|WITH)\b/i.test(sql)) throw new Error(`쓰기: ${sql}`);
        const statement = db.prepare(sql);
        return {
            cols: statement.columns().map(({ column, name }) => ({ name: name ?? column })),
            rows: statement.all(...args).map(row => Object.values(row).map(value => (value === null ? {} : { value: String(value) }))),
        };
    });
    return { db, run };
}

function sample() {
    const { db, run } = memory();
    db.exec(`INSERT INTO 사이트 (도메인, 이름) VALUES ('kone.gg', '코네');
        INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, 분류, "글 날짜", 조회, "대표 이미지", LTX) VALUES
            ('https://kone.gg/s/a/p1', 'kone.gg', '[LTX] ABC-001 신인', '1', '읽음', '🌸 AV', date('now', '+9 hours'), 100, 'feed/kone.gg/p1/1.webp', 1),
            ('https://kone.gg/s/a/p2', 'kone.gg', 'ABC-001 재업', '2', '읽음', '🌸 AV', date('now', '+9 hours', '-1 days'), NULL, '', 0),
            ('https://kone.gg/s/a/p3', 'kone.gg', '숨긴 글', '3', '숨김', '', '2026-01-01', NULL, '', 0);
        INSERT INTO 게시글_태그 VALUES ('https://kone.gg/s/a/p1', '배우', '新人', ''), ('https://kone.gg/s/a/p1', '품번', 'ABC-001', ''),
            ('https://kone.gg/s/a/p2', '배우', '新人', ''), ('https://kone.gg/s/a/p2', '품번', 'ABC-001', '');
        INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, 메모, 요약, "평가 태그") VALUES ('https://kone.gg/s/a/p1', '배우', '新人', '첫 메모', '요약', '미인, 거유');
        INSERT INTO 품번_속성 (품번, 속성) VALUES ('ABC-001', 'LTX');
        INSERT INTO 배우정보 (ja, ko, sizes, source) VALUES ('新人', '신인', 'B90(F컵)-W57-H88', '(읽기 변환)'), ('胸', '가슴배우', '', '어느 글 제목');
        INSERT INTO 작품정보 (품번, "한국어 제목", 배우, 발매일) VALUES ('ABC-001', '제목', '신인(新人)', '2026-01-01'), ('OLD-001', '옛 작품', '신인(新人)', '2020-01-01');
        INSERT INTO 작품_이미지 (품번, 종류, 순서, 경로) VALUES ('ABC-001', '표지', 0, 'feed/works/ABC-001/_cover.jpg');
        INSERT INTO 배우_이미지 (ja, 종류, "출처 주소", 순서, 경로) VALUES ('新人', '프로필', 'u', 0, 'feed/actors/新人/profile.jpg');
        INSERT INTO 가슴 (ja, "사이트 이름", 읽기, 주소, "가슴 사진", "얼굴 사진") VALUES ('胸', '胸', 'むね', 'u2', 'feed/actors/胸/breast/chest/01.jpg', 'feed/actors/胸/breast/face/01.jpg');
        INSERT INTO 가슴_이미지 (ja, 종류, 분류, 순서, "원본 주소", 품번, 경로) VALUES
            ('胸', '갤러리', 'B', 1, 'g1', 'X-1', 'feed/actors/胸/breast/gallery/X-1/1.jpg'),
            ('胸', '가슴', '', 1, 'c1', '', 'feed/actors/胸/breast/chest/01.jpg'),
            ('胸', '갤러리', 'A', 1, 'g2', 'X-2', 'feed/actors/胸/breast/gallery/X-2/1.jpg'),
            ('胸', '자주 보는 플레이', 'A', 1, 'p1', '', ''),
            ('胸', '갤러리', 'B', 2, 'g3', 'X-3', 'feed/actors/胸/breast/gallery/X-3/1.jpg'),
            ('胸', '갤러리', 'B', 3, 'g4', 'X-4', 'feed/actors/胸/breast/gallery/X-4/없음.jpg');`);
    return run;
}

function dataDir() {
    const dir = mkdtempSync(join(tmpdir(), 'portal-'));
    mkdirSync(join(dir, 'feed/kone.gg/p1'), { recursive: true });
    for (const name of ['1.webp', '2.webp']) writeFileSync(join(dir, 'feed/kone.gg/p1', name), 'xx');
    // 작품 커버는 맥에 없는 파일(포털-이미지에 넣지 않음). 가슴 갤러리의 X-4도 없음.
    for (const file of ['actors/新人/profile.jpg', 'actors/胸/breast/chest/01.jpg', 'actors/胸/breast/face/01.jpg',
        'actors/胸/breast/gallery/X-1/1.jpg', 'actors/胸/breast/gallery/X-2/1.jpg', 'actors/胸/breast/gallery/X-3/1.jpg']) {
        mkdirSync(join(dir, 'feed', file, '..'), { recursive: true });
        writeFileSync(join(dir, 'feed', file), 'x');
    }
    return dir;
}

it('상대 경로는 data/feed 기준이고 feed 밖은 빈칸', () => {
    expect(relative('feed/kone.gg/p1/1.webp')).toBe('kone.gg/p1/1.webp');
    expect(relative('https://x/1.jpg')).toBe('');
    expect(relative(undefined)).toBe('');
});

it('포털 화면 함수로 글·배우·작품·요즘·이미지 탭을 만든다(DB는 읽기만)', async () => {
    const portal = await readPortal(sample(), dataDir());
    const tables = portalTables(portal, { now: '2026-12-18 10:00' });
    const tab = name => tables.find(table => table.name === name);
    expect(tables.map(table => table.name)).toEqual(['포털-글', '포털-배우', '포털-작품', '포털-요즘', '포털-이미지', '포털-지침', '포털-설정']);
    expect(tables.every(table => table.key === '키' && table.header[0] === '키')).toBe(true);

    const posts = tab('포털-글').rows;
    expect(posts.map(row => row.키)).toEqual(['https://kone.gg/s/a/p1', 'https://kone.gg/s/a/p2']);
    expect(posts[0]).toMatchObject({ 사이트: '코네', 분류: '🌸 AV', LTX: 'O', '🔥': 'O', 조회: '100', '배우(원문)': '新人', '배우(한국어)': '신인',
        품번: 'ABC-001', 메모: '첫 메모', '평가 태그': '미인, 거유', '이미지 수': '2', '대표 이미지': 'kone.gg/p1/1.webp', 갤러리: 'kone.gg/p1/1.webp\nkone.gg/p1/2.webp' });
    expect(JSON.parse(posts[0]['정리(JSON)'])).toEqual([{ 종류: '배우', 값: '新人', 메모: '첫 메모', 요약: '요약', '평가 태그': ['미인', '거유'] }]);
    // 사진이 없는 글은 다룬 작품의 커버
    expect(posts[1]).toMatchObject({ 조회: '', '이미지 수': '', 갤러리: 'works/ABC-001/_cover.jpg' });
    expect(Object.keys(posts[0])).toEqual(POST_HEADER);

    const actors = tab('포털-배우').rows;
    expect(actors.map(row => row.키)).toEqual(['新人', '胸']);
    expect(actors[0]).toMatchObject({ '배우(한국어)': '신인', '한국어명 추정': 'O', '한국어명 출처': '(읽기 변환)', '몸매 태그': '슬렌더, 글래머',
        '전체 글 수': '2', '최근 30일 글 수': '2', '🔥': 'O', '출연작 수': '2', '출연작 품번': 'ABC-001, OLD-001', '프로필 이미지': 'actors/新人/profile.jpg' });
    // 추정 표시가 아닌 source(글 제목 등)는 옮기지 않는다. 글이 없는 가슴 배우도 뒤에 붙는다.
    expect(actors[1]).toMatchObject({ '배우(한국어)': '가슴배우', '한국어명 출처': '', '전체 글 수': '0', '가슴 사진': 'actors/胸/breast/chest/01.jpg', '가슴 사진 수': '5' });
    expect(Object.keys(actors[0])).toEqual(ACTOR_HEADER);
    // 가슴 자료가 없으면 빈칸, 특징이 하나도 없으면 종합만(항목은 모두 기본값이라 뺌)
    expect([ACTOR_HEADER.at(-1), actors[0]['가슴 평점'], actors[1]['가슴 평점']]).toEqual(['가슴 평점', '', `종합 ${portal.oppai[0].score.toFixed(1)}`]);

    const works = tab('포털-작품').rows;
    expect(works.map(row => row.키).sort()).toEqual(['ABC-001', 'OLD-001']);
    expect(works.find(row => row.키 === 'ABC-001')).toMatchObject({ '제목(한국어)': '제목', '배우(원문)': '新人', '배우(한국어)': '신인', LTX: 'O', '전체 글 수': '2', '커버 이미지': 'works/ABC-001/_cover.jpg' });
    expect(Object.keys(works[0])).toEqual(WORK_HEADER);

    expect(tab('포털-요즘').rows.map(row => [row.키, row.순위])).toEqual([['배우|新人', '1'], ['품번|ABC-001', '1']]);

    const images = tab('포털-이미지').rows;
    expect(images.map(row => [row.키, row.종류, row['대상 키'], row.순서, row['파일 크기']])).toEqual([
        ['kone.gg/p1/1.webp', '글', 'https://kone.gg/s/a/p1', '1', '2'],
        ['kone.gg/p1/2.webp', '글', 'https://kone.gg/s/a/p1', '2', '2'],
        ['actors/新人/profile.jpg', '배우', '新人', '1', '1'],
        // 가슴 화면 차례: 가슴·얼굴 사진, 가슴 사진 목록(같은 파일은 한 줄), 플레이별 갤러리(처음 나온 분류 B부터, 그 안은 저장 순서)
        ['actors/胸/breast/chest/01.jpg', '가슴', '胸', '1', '1'],
        ['actors/胸/breast/face/01.jpg', '가슴', '胸', '2', '1'],
        ['actors/胸/breast/gallery/X-1/1.jpg', '가슴', '胸', '4', '1'],
        ['actors/胸/breast/gallery/X-3/1.jpg', '가슴', '胸', '5', '1'],
        ['actors/胸/breast/gallery/X-2/1.jpg', '가슴', '胸', '7', '1'],
    ]);
    expect(tab('포털-이미지').missing).toEqual({ 작품: 1, 가슴: 1 });
    expect(cellCount(tables)).toBe(tables.reduce((sum, table) => sum + table.rows.length * table.header.length, 0));
});

it('같은 이미지는 처음 나온 대상 한 줄만', () => {
    const refs = imageRefs({
        posts: [{ url: 'p', image: 'feed/a/1.jpg', images: [] }],
        works: [{ code: 'C', cover: 'feed/a/1.jpg', shots: ['feed/w/2.jpg'] }],
        actors: [], oppai: [],
    });
    expect(refs).toEqual([{ path: 'a/1.jpg', kind: '글', target: 'p', order: 1 }, { path: 'w/2.jpg', kind: '작품', target: 'C', order: 2 }]);
});

it('포털-설정: 이미지 기준 경로는 값을 보내지 않아 사용자가 넣은 값을 지키고, 지침은 키별로 갱신', () => {
    const portal = { posts: [], postActors: new Map(), postWorks: new Map(), actors: [], works: [], trending: { actors: [], works: [] }, oppai: [], fileSizes: new Map() };
    const tables = portalTables(portal, { now: '2026-12-18 10:00' });
    const settings = tables.at(-1);
    expect(settings).toMatchObject({ name: '포털-설정', stamp: STAMP });
    const sheet = [['키', '값', '설명'], [IMAGE_BASE, '/storage/emulated/0/Sync/feed', '옛 설명']];
    const { changes } = diffRows(settings, sheet);
    const base = changes.find(change => change.id.startsWith(IMAGE_BASE));
    expect(base.values).not.toHaveProperty('값');
    expect(base.values.설명).not.toBe('옛 설명');

    const guide = tables.find(table => table.name === '포털-지침');
    const first = guide.rows[0];
    const same = [guide.header, ...guide.rows.map(row => guide.header.map(title => row[title]))];
    expect(diffRows(guide, same).changes).toEqual([]);
    same[1][3] = '옛 내용';
    expect(diffRows(guide, same).changes.map(change => change.id)).toEqual([`${first.키}\u00010`]);
});

it('가슴 사진: 전체를 한 번에 읽은 것과 상세 화면이 같고, 화면 묶음은 가슴·플레이·분류별 갤러리', async () => {
    const run = sample();
    const all = await readOppaiImages(run);
    const { images } = await readOppaiDetail(run, { ja: '胸' });
    expect(all.get('胸')).toEqual(images);
    expect(images.map(image => image.url)).toEqual(['g1', 'c1', 'g2', 'p1', 'g3', 'g4']);
    const shown = oppaiSections(images, [{ name: 'A', works: 3 }]);
    expect(shown.chest.map(image => image.url)).toEqual(['c1']);
    expect(shown.plays.map(p => [p.name, p.images.map(image => image.url)])).toEqual([['A', ['p1']]]);
    expect(shown.gallery.map(g => [g.group, g.images.map(image => image.url)])).toEqual([['B', ['g1', 'g3', 'g4']], ['A', ['g2']]]);
});

it('포털-설정 탭별 바뀐 시각: 그 탭에 보낸 줄이 있을 때만 고치고, 시트에 없으면 지금 시각으로 채운다', () => {
    const portal = { posts: [], postActors: new Map(), postWorks: new Map(), actors: [], works: [], trending: { actors: [], works: [] }, oppai: [], fileSizes: new Map() };
    const settings = portalTables(portal, { now: '2026-12-18 10:00' }).at(-1);
    expect(STAMPED_TABS).toEqual(['포털-글', '포털-배우', '포털-작품', '포털-요즘', '포털-이미지']);
    for (const name of STAMPED_TABS) expect(settings.rows.find(row => row.키 === tabStamp(name))?.값).toBe('2026-12-18 10:00');
    const keys = table => table.map(row => row.키).filter(key => key === STAMP || key.endsWith(' 바뀐 시각'));

    // 첫 내보내기: 시트에 시각 줄이 없으면 바뀐 탭이 없어도 모두 보낸다.
    expect(keys(stampRows(settings, new Map(STAMPED_TABS.map(name => [name, 0])), [['키', '값', '설명']]))).toEqual([STAMP, ...STAMPED_TABS.map(tabStamp)]);

    // 시트에 있으면 보낸 줄이 있는 탭의 시각과 내보낸 시각만 남는다.
    const sheet = [['키', '값', '설명'], ...[STAMP, ...STAMPED_TABS.map(tabStamp)].map(key => [key, '2026-12-17 09:00', ''])];
    const changed = new Map([['포털-글', 3], ['포털-배우', 0], ['포털-작품', 0], ['포털-요즘', 0], ['포털-이미지', 0], ['포털-지침', 0]]);
    expect(keys(stampRows(settings, changed, sheet))).toEqual([STAMP, tabStamp('포털-글')]);
    expect(diffRows({ ...settings, rows: stampRows(settings, changed, sheet) }, sheet).changes.map(change => change.id.split('\u0001')[0]))
        .toEqual(expect.arrayContaining([STAMP, tabStamp('포털-글')]));
    // 아무 탭도 안 바뀌면 시각 줄은 하나도 보내지 않는다(다른 설정 줄은 그대로 비교).
    const none = stampRows(settings, new Map([...changed].map(([name]) => [name, 0])), sheet);
    expect(keys(none)).toEqual([]);
    expect(none.some(row => row.키 === IMAGE_BASE)).toBe(true);
    // 지침만 바뀌면 내보낸 시각만 고친다.
    expect(keys(stampRows(settings, new Map([...changed].map(([name]) => [name, name === '포털-지침' ? 1 : 0])), sheet))).toEqual([STAMP]);
});

it('포털-지침: 캐시 규칙은 「캐시|…」 키로 넣어 사용자가 넣은 「화면|…」 줄과 겹치지 않는다', () => {
    const portal = { posts: [], postActors: new Map(), postWorks: new Map(), actors: [], works: [], trending: { actors: [], works: [] }, oppai: [], fileSizes: new Map() };
    const guide = portalTables(portal, { now: '2026-12-18 10:00' }).find(table => table.name === '포털-지침');
    const cache = guide.rows.filter(row => row.키.startsWith('캐시|'));
    expect(cache.map(row => row.항목)).toEqual(['탭별 바뀐 시각', '보관', '열 때', '다시 그리기']);
    expect(cache.find(row => row.항목 === '보관').내용).toContain('시트에 쓰지 않습니다');
    expect(guide.rows.some(row => row.키.startsWith('화면|'))).toBe(false);
    // 시트에만 있는 사용자 줄은 보내지 않는다(지우지 않음).
    const sheet = [guide.header, ...guide.rows.map(row => guide.header.map(title => row[title])), ['화면|라이트 모드(v1.1)', '화면', '라이트 모드(v1.1)', '사용자 내용', '']];
    const result = diffRows(guide, sheet);
    expect(result.changes).toEqual([]);
    expect(result.sheetOnly).toBe(1);
});

it('작품 구분: 포털-글은 맨 뒤 열, 포털-작품은 요약 열 앞이고, 머리글에 없던 시트에는 값이 있는 줄만 보내며 있던 열은 그대로 둔다', async () => {
    const { db, run } = memory();
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜") VALUES
            ('https://kone.gg/1', 'kone.gg', '하나', '1', '읽음', '2026-12-03'), ('https://kone.gg/2', 'kone.gg', '둘', '2', '읽음', '2026-12-02');
        INSERT INTO 게시글_태그 VALUES ('https://kone.gg/1', '배우', '가', ''), ('https://kone.gg/1', '배우', '나', ''), ('https://kone.gg/1', '품번', 'ABC-001', ''), ('https://kone.gg/2', '배우', '가', '');
        INSERT INTO 작품정보 (품번, 배우) VALUES ('ABC-001', '가나(가), 나나(나)'), ('ABC-002', '가나(가)');`);
    const tables = portalTables(await readPortal(run, dataDir()), { now: '2026-12-19 10:00' });
    for (const [name, header] of [['포털-글', POST_HEADER], ['포털-작품', WORK_HEADER]]) {
        const table = tables.find(item => item.name === name);
        expect(header.slice(header.indexOf('작품 구분') + 1)).toEqual(name === '포털-글' ? [] : ['소개 요약', '반응 요약', '요약 날짜']);
        expect(table.rows.map(row => row['작품 구분'])).toEqual(['단체작', '']);
        const old = header.slice(0, header.indexOf('작품 구분'));
        const { changes, added, same } = diffRows(table, [old, ...table.rows.map(row => old.map(title => row[title]))]);
        expect([added, same, changes.length]).toEqual([0, 1, 1]);
        expect(changes[0].values['작품 구분']).toBe('단체작');
    }
});

it('포털-작품 요약: 있던 열 차례는 그대로 두고 맨 뒤 세 열에 넣으며, 요약이 없거나 거른 작품은 빈칸', async () => {
    const { db, run } = memory();
    db.exec(`INSERT INTO 작품정보 (품번, 배우) VALUES ('ABC-001', ''), ('ABC-002', ''), ('ABC-003', '');
        INSERT INTO 작품_요약 (품번, 소개, 반응, 제외, 갱신일) VALUES ('ABC-001', '소개 1\n소개 2', '', '', '2026-12-19'), ('ABC-002', '', '', '미성년', '2026-12-19');`);
    const { header, rows } = portalTables(await readPortal(run, dataDir()), { now: '2026-12-19 10:00' }).find(table => table.name === '포털-작품');
    expect(header).toEqual(['키', '품번', '제목(한국어)', '제목(일본어)', '배우(원문)', '배우(한국어)', '발매일', '제작사', 'LTX', '전체 글 수', '최근 30일 글 수', '🔥', '순위',
        '커버 이미지', '스크린샷 수', '작품 구분', '소개 요약', '반응 요약', '요약 날짜']);
    expect(rows.map(row => [row.키, row['소개 요약'], row['반응 요약'], row['요약 날짜']]).sort())
        .toEqual([['ABC-001', '소개 1\n소개 2', '', '2026-12-19'], ['ABC-002', '', '', ''], ['ABC-003', '', '', '']]);
});

const quiet = () => {};
const readJson = dir => JSON.parse(readFileSync(portalJsonFile(dir), 'utf-8'));

it('portal.json: 첫 쓰기는 시트와 같은 머리글·문자열 값이고 시각은 모두 지금', async () => {
    const dir = dataDir();
    const tables = portalTables(await readPortal(sample(), dir), { now: '2026-12-19 10:00' });
    expect(savePortalJson(tables, { dataDir: dir, now: '2026-12-19 10:00', dry: false, log: quiet })).toMatchObject({ written: true, changed: STAMPED_TABS });
    const json = readJson(dir);
    expect(Object.keys(json)).toEqual(['format', 'guideVersion', 'exportedAt', 'changedAt', 'tabs']);
    expect(json).toMatchObject({ format: 1, guideVersion: `${PORTAL_VERSION} / ${PORTAL_DATE}`, exportedAt: '2026-12-19 10:00' });
    expect(json.changedAt).toEqual(Object.fromEntries(STAMPED_TABS.map(name => [name, '2026-12-19 10:00'])));
    expect(Object.keys(json.tabs)).toEqual([...STAMPED_TABS, '포털-설정', '포털-지침']);
    expect(json.tabs['포털-글'].header).toEqual(POST_HEADER);
    for (const table of tables) {
        const { header, rows } = json.tabs[table.name];
        expect(rows).toEqual(table.rows.map(row => header.map(title => String(row[title] ?? ''))));
    }
    // 임시 파일은 남지 않는다.
    expect(readdirSync(join(dir, 'feed/_portal'))).toEqual(['portal.json']);
});

it('portal.json: 안 바뀌면 다시 쓰지 않고, 한 탭만 바뀌면 그 탭 시각만 바뀐다', async () => {
    const dir = dataDir();
    const portal = await readPortal(sample(), dir);
    const save = (now, data = portal) => savePortalJson(portalTables(data, { now }), { dataDir: dir, now, dry: false, log: quiet });
    save('2026-12-19 10:00');
    const before = readFileSync(portalJsonFile(dir), 'utf-8');
    expect(save('2026-12-19 16:00')).toMatchObject({ written: false, changed: [] });
    expect(readFileSync(portalJsonFile(dir), 'utf-8')).toBe(before);

    const [first, ...rest] = portal.posts;
    expect(save('2026-12-19 22:00', { ...portal, posts: [{ ...first, views: 101 }, ...rest] })).toMatchObject({ written: true, changed: ['포털-글'] });
    const json = readJson(dir);
    expect(json.exportedAt).toBe('2026-12-19 22:00');
    expect(json.changedAt).toEqual({ ...Object.fromEntries(STAMPED_TABS.map(name => [name, '2026-12-19 10:00'])), '포털-글': '2026-12-19 22:00' });
    // 포털-설정의 시각 줄도 같은 값
    const setting = key => json.tabs['포털-설정'].rows.find(row => row[0] === key)[1];
    expect([STAMP, tabStamp('포털-글'), tabStamp('포털-배우')].map(setting)).toEqual(['2026-12-19 22:00', '2026-12-19 22:00', '2026-12-19 10:00']);
});

it('portal.json: 지침 버전만 다르면 다시 쓰되 탭 시각은 그대로, 깨진 파일은 모두 새로 쓴다', async () => {
    const dir = dataDir();
    const portal = await readPortal(sample(), dir);
    const save = now => savePortalJson(portalTables(portal, { now }), { dataDir: dir, now, dry: false, log: quiet });
    save('2026-12-19 10:00');
    const file = portalJsonFile(dir);
    writeFileSync(file, JSON.stringify({ ...readJson(dir), guideVersion: 'v0' }));
    expect(save('2026-12-19 16:00')).toMatchObject({ written: true, changed: [] });
    expect(new Set(Object.values(readJson(dir).changedAt))).toEqual(new Set(['2026-12-19 10:00']));
    for (const broken of ['{"format":1,"tabs"', 'null', '{}', '']) {
        writeFileSync(file, broken);
        expect(save('2026-12-19 22:00')).toMatchObject({ written: true, changed: STAMPED_TABS });
        expect(new Set(Object.values(readJson(dir).changedAt))).toEqual(new Set(['2026-12-19 22:00']));
    }
});

it('portal.json: dry와 보기 전용 PC는 쓰지 않고, 시트로 보내지 못해도 파일은 남는다', async () => {
    const dir = dataDir();
    const run = sample();
    // Turso 파이프라인 응답 흉내(BEGIN·COMMIT·ROLLBACK은 빈 결과)
    const fetch = async (url, { body }) => {
        const { steps } = JSON.parse(body).requests[0].batch;
        const results = [];
        for (const { stmt } of steps) {
            results.push(/^(BEGIN|COMMIT|ROLLBACK)/.test(stmt.sql) ? { cols: [], rows: [] } : (await run([[stmt.sql, stmt.args.map(arg => arg.value)]]))[0]);
        }
        return new Response(JSON.stringify({ results: [{ type: 'ok', response: { type: 'batch', result: { step_results: results, step_errors: [] } } }, { type: 'ok', response: { type: 'close' } }] }));
    };
    const envFile = join(dir, 'test.env');
    const mirror = (dry, extra = '') => {
        writeFileSync(envFile, `TURSO_URL=http://127.0.0.1:1\nTURSO_TOKEN=test\n${extra}`);
        return mirrorSheets({ envFile, dataDir: dir, dry, log: quiet, tursoOptions: { fetch }, fetch: async () => { throw new Error('시트 연결 실패'); } });
    };
    await expect(mirror(true)).rejects.toThrow('SHEETS_URL');
    await expect(mirror(false, 'AVDICT_ROLE=viewer')).rejects.toThrow('보기 전용');
    expect(existsSync(join(dir, 'feed/_portal'))).toBe(false);
    await expect(mirror(false)).rejects.toThrow('SHEETS_URL');
    expect(readJson(dir).tabs['포털-글'].rows).toHaveLength(2);
});

it('가슴 평점: 종합과 자료가 있는 항목만, 출연작 평가가 있어야 작품을 넣는다', async () => {
    const actor = { score: 4.2, parts: { size: 5, natural: 2.5, shape: 4, popular: 3.1, works: 3.5 }, sizeRating: 5, natural: 0, fake: 0, shapeCode: '', favorites: 9, reviewed: false };
    expect(scoreLines(actor)).toEqual(['종합 4.2', '크기 5.0', '인기 3.1']);
    expect(scoreLines({ ...actor, sizeRating: null, fake: 3, shapeCode: 'relaxed', favorites: 0, reviewed: true })).toEqual(['종합 4.2', '천연 2.5', '모양 4.0', '작품 3.5']);
    const { db, run } = memory();
    db.exec(`INSERT INTO 가슴 (ja, "사이트 이름", 주소, "크기 평점", "모양 코드", "천연 표", "인공 표", 즐겨찾기) VALUES ('胸', '胸', 'u', 5, 'normal-type', 30, 0, 10), ('胸二', '胸二', 'u2', 3, '', 0, 0, 0);
        INSERT INTO 가슴_작품 (ja, 품번, 평점, "평가 수") VALUES ('胸', 'X-1', 4, 7), ('胸二', 'X-2', NULL, 0);`);
    const portal = await readPortal(run, dataDir());
    const rows = portalTables(portal, { now: '2026-12-19 10:00' }).find(table => table.name === '포털-배우').rows;
    expect(Object.fromEntries(rows.map(row => [row.키, row['가슴 평점'].replace(/^종합 [\d.]+/, '종합')]))).toEqual({ 胸: '종합\n크기 5.0\n천연 4.4\n모양 4.0\n인기 5.0\n작품 3.9', 胸二: '종합\n크기 3.0' });
    expect(rows[0].가슴).toContain(`종합 평점 ${portal.oppai[0].score.toFixed(1)} / 5`);
});

it('포털-지침: portal.json 안내가 있고 버전은 v1.5', async () => {
    const tables = portalTables(await readPortal(sample(), dataDir()), { now: '2026-12-19 10:00' });
    const guide = tables.find(table => table.name === '포털-지침').rows;
    expect(guide.find(row => row.키 === '개요|portal.json').내용).toContain('data/feed/_portal/portal.json');
    expect(guide.find(row => row.키 === '개요|버전').내용).toMatch(/^v1\.5 /);
});
