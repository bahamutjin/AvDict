import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { feedSchema } from '../web/feed-schema.js';
import { diffRows } from '../web/sheet-mirror.js';
import { oppaiSections } from '../web/feed-oppai.js';
import { readOppaiDetail, readOppaiImages } from '../web/feed-view.js';
import { ACTOR_HEADER, cellCount, IMAGE_BASE, imageRefs, POST_HEADER, portalTables, readPortal, relative, STAMP, WORK_HEADER } from '../web/portal-sheet.js';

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
