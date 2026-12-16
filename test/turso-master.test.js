import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, test } from 'vitest';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const sql = readFileSync(new URL('../scripts/turso-master.sql', import.meta.url), 'utf8');
let db;
const rows = query => db.prepare(query).all();
const history = name => rows(`SELECT 열, "이전 값", "새 값" FROM "${name}_변경이력" ORDER BY id`).map(Object.values);

beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec(`
        CREATE TABLE "배우 정보" (_r INTEGER PRIMARY KEY, ja TEXT, ko TEXT, sizes TEXT,
            used TEXT, source TEXT, original TEXT, updated TEXT, main TEXT, 생년월일 TEXT);
        CREATE TABLE "작품 목록" (_r INTEGER PRIMARY KEY, 품번 TEXT, "한국어 제목" TEXT,
            "일본어 제목" TEXT, 배우 TEXT, 발매일 TEXT, 쓰리사이즈 TEXT);
        INSERT INTO "배우 정보" (_r, ja, ko, sizes, used) VALUES
            (1, 'a', '가', '1', 'false'), (2, 'a', '가', '2', 'true'),
            (3, 'b', NULL, '3', NULL), (4, 'b', '나', '4', 'false');
        INSERT INTO "작품 목록" (품번, 배우) VALUES ('A', '가'), ('A', '나');
    `);
    db.exec(sql);
});
afterEach(() => db.close());

test('처음에는 대표 줄과 마지막 작품만 넣고 이력은 비운다', () => {
    expect(rows('SELECT ja, ko, sizes FROM 배우정보 ORDER BY ja')).toEqual([
        { ja: 'a', ko: '가', sizes: '2' }, { ja: 'b', ko: '', sizes: '3' },
    ]);
    expect(rows('SELECT 배우 FROM 작품정보')).toEqual([{ 배우: '나' }]);
    expect(history('배우정보')).toEqual([]);
    expect(history('작품정보')).toEqual([]);
});

test('빈 칸 채우기와 출처 수정은 기록하지 않는다', () => {
    db.exec(`UPDATE "배우 정보" SET used='true', ko='나', source='자료' WHERE _r=3`);
    expect(rows("SELECT ko, source FROM 배우정보 WHERE ja='b'")).toEqual([{ ko: '나', source: '자료' }]);
    expect(history('배우정보')).toEqual([]);
});

test('이름과 사이즈를 각각 기록하고 빈 값과 NULL은 무시한다', () => {
    db.exec(`UPDATE "배우 정보" SET ko='다', sizes='5' WHERE _r=2;
        UPDATE "배우 정보" SET ko='', sizes=NULL WHERE _r=2;`);
    expect(rows("SELECT ko, sizes FROM 배우정보 WHERE ja='a'")).toEqual([{ ko: '다', sizes: '5' }]);
    expect(history('배우정보')).toEqual([['ko', '가', '다'], ['sizes', '2', '5']]);
    expect(rows("SELECT abs(unixepoch(일시) - unixepoch('now', '+9 hours')) AS 차이 FROM 배우정보_변경이력")[0].차이)
        .toBeLessThanOrEqual(2);
});

test.each([
    ['해제 후 선택', false, '5'],
    ['선택 후 해제', true, '5'],
    ['해제 후 선택', false, ''],
    ['선택 후 해제', true, ''],
])('%s (치수 변경 순서 %s, 새 치수 %s)', (_, setFirst, sizes) => {
    db.prepare(`INSERT INTO "배우 정보" (_r, ja, ko, sizes) VALUES (5, 'a', '다', ?)`).run(sizes);
    const clear = `UPDATE "배우 정보" SET used='false' WHERE _r=2`;
    const select = `UPDATE "배우 정보" SET used='true' WHERE _r=5`;
    db.exec('BEGIN');
    db.exec(setFirst ? select : clear);
    expect(rows("SELECT ko, sizes FROM 배우정보 WHERE ja='a'")).toEqual([{ ko: '가', sizes: '2' }]);
    db.exec(setFirst ? clear : select);
    db.exec('COMMIT');
    expect(rows("SELECT ko, sizes FROM 배우정보 WHERE ja='a'")).toEqual([{ ko: '다', sizes: sizes || '2' }]);
    const expected = [['ko', '가', '다']];
    if (sizes) expected.push(['sizes', '2', '5']);
    expect(history('배우정보')).toEqual(expected);
});

test('사용 줄이 없는 새 키는 처음에만 첫 줄로 채운다', () => {
    db.exec(`INSERT INTO "배우 정보" (ja, ko) VALUES ('c', '다');
        UPDATE "배우 정보" SET ko='라' WHERE ja='c';`);
    expect(rows("SELECT ko FROM 배우정보 WHERE ja='c'")).toEqual([{ ko: '다' }]);
    expect(history('배우정보')).toEqual([]);
});

test('키를 바꾸면 이전 키와 새 키의 대표를 다시 고른다', () => {
    db.exec(`INSERT INTO "배우 정보" (ja, ko, sizes, used) VALUES ('a', '다', '5', 'true');
        UPDATE "배우 정보" SET ja='b' WHERE _r=2;`);
    expect(rows('SELECT ja, ko, sizes FROM 배우정보 ORDER BY ja')).toEqual([
        { ja: 'a', ko: '다', sizes: '5' }, { ja: 'b', ko: '가', sizes: '2' },
    ]);
});

test('빈 키와 NULL 키는 건너뛴다', () => {
    db.exec(`INSERT INTO "배우 정보" (ja) VALUES (' '), (''), (NULL);
        INSERT INTO "작품 목록" (품번) VALUES (' '), (NULL);`);
    expect(rows('SELECT * FROM 배우정보')).toHaveLength(2);
    expect(rows('SELECT * FROM 작품정보')).toHaveLength(1);
});

test('작품은 마지막으로 쓴 줄을 반영하고 제목과 배우만 기록한다', () => {
    db.exec(`INSERT INTO "작품 목록" (품번, "한국어 제목", "일본어 제목") VALUES ('A','가','나');
        UPDATE "작품 목록" SET "한국어 제목"='다', "일본어 제목"='라', 배우='마', 발매일='오늘' WHERE _r=1;
        UPDATE "작품 목록" SET 배우='', "한국어 제목"=NULL WHERE _r=1;`);
    expect(history('작품정보')).toEqual([['한국어 제목', '가', '다'], ['일본어 제목', '나', '라'], ['배우', '나', '마']]);
    expect(rows('SELECT * FROM 작품정보')[0]).toMatchObject({
        '한국어 제목': '다', '일본어 제목': '라', 배우: '마', 발매일: '오늘',
    });
});

test('열 추가와 재설치 뒤에도 이력이 중복되지 않는다', () => {
    db.exec(`ALTER TABLE "배우 정보" ADD COLUMN 추가 TEXT;
        ALTER TABLE "작품 목록" ADD COLUMN 추가 TEXT;
        INSERT INTO "배우 정보" (ja, ko, used) VALUES ('b','나','true');
        UPDATE "작품 목록" SET 배우='다' WHERE _r=1;`);
    db.exec(sql);
    db.exec(`UPDATE "배우 정보" SET ko='라' WHERE used='true' AND ja='b'`);
    expect(history('배우정보')).toEqual([['ko', '나', '라']]);
    expect(history('작품정보')).toEqual([['배우', '나', '다']]);
    expect(rows('SELECT 배우 FROM 작품정보')[0].배우).toBe('다');
});

test('대표를 서로 바꾸거나 묶음을 풀면 대표 이름도 비운다', () => {
    const mains = () => Object.fromEntries(rows('SELECT ja, main FROM 배우정보').map(({ ja, main }) => [ja, main]));
    db.exec(`UPDATE "배우 정보" SET main='a' WHERE ja='b'`);
    db.exec(`UPDATE "배우 정보" SET main='b', used='true' WHERE _r=2; UPDATE "배우 정보" SET main='b' WHERE _r=1;
        UPDATE "배우 정보" SET main='' WHERE ja='b'`);
    expect(mains()).toEqual({ a: 'b', b: '' });
    // 같은 이름의 줄 하나만 비었으면 아직 묶인 것으로 본다.
    db.exec(`UPDATE "배우 정보" SET main=NULL WHERE _r=1`);
    expect(mains().a).toBe('b');
    db.exec(`UPDATE "배우 정보" SET main='' WHERE _r=2`);
    expect(mains()).toEqual({ a: '', b: '' });
    // 다른 칸을 고칠 때는 비어 있는 대표로 마스터를 지우지 않는다.
    db.exec(`UPDATE 배우정보 SET main='c' WHERE ja='a'; UPDATE "배우 정보" SET ko='라' WHERE _r=2`);
    expect(mains().a).toBe('c');
});
