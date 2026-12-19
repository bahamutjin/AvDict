import { expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { feedSchema } from '../web/feed-schema.js';
import { postFolder, postImages, readActor, readActorPage, readCollection, readConflicts, readFacets, readFeed, readFeedPage, readOppaiDetail, readOppaiList, readPostDetail, readRanks, readSearch, readSns, readTrending, readWorkDetail, readWorkList, workRating } from '../web/feed-view.js';
import { rankPage } from '../web/feed-ranks.js';
import { expiryOf, seenLabel, PANES, routeFromHash, routeHash } from '../web/feed-tab.js';
import { scoreLines } from '../web/portal-sheet.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

// 메모리 SQLite를 Turso 결과 모양({ rows: [[{ value }]] })으로 돌려준다.
function memory() {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');`);
    for (const [sql] of feedSchema) db.exec(sql);
    const run = async (statements) => statements.map(([sql, args = []]) => {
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
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜") VALUES ('p1', 'a.kr', '글', '글', '읽음', '2026-12-01');
        INSERT INTO 게시글_태그 VALUES ('p1', '배우', '新人', ''), ('p1', '배우', '復帰', ''), ('p1', '배우', '現役', ''), ('p1', '품번', 'ABC-001', ''), ('p1', '품번', 'ABC-002', '');
        INSERT INTO 배우정보 (ja, ko, main, 생년월일) VALUES ('新人', '신인', '', '1998-02-17'), ('旧名', '', '新人', ''), ('復帰', '', '', '1990-01-01');
        INSERT INTO 배우정보_프로필 (ja, 생년월일, "출처 주소") VALUES ('新人', '1998-02-18', 'u-birth'), ('復帰', '1990-01', 'u-x');
        INSERT INTO 배우_글정보 VALUES
            ('新人', 'u-old', '2010', '2011', '', '2010 – 2011', '2026-01-01'),
            ('旧名', 'u-open', '2013', '', '', '2013 –', '2026-12-01'),
            ('旧名', 'u-new', '2013', '2022', '', '2013 – 2022', '2026-12-01'),
            ('復帰', 'u-back', '2015', '2020', '2026-02-03', '', '2026-12-01');
        INSERT INTO 작품정보 (품번, 발매일) VALUES ('ABC-001', '2026-01-01'), ('ABC-002', '');
        INSERT INTO 작품_글정보 (품번, "출처 주소", 출시일, 제작사, "찾은 날") VALUES
            ('ABC-001', 'w1', '2026-01-02', 'S1', '2026-12-01'), ('ABC-001', 'w2', '2026-01-01', 'S1', '2026-12-02'),
            ('ABC-001', 'w3', '', 'エスワン', '2026-12-03'), ('ABC-002', 'w1', '2026-03-04T00:00', '', '2026-12-01');`);
    return run;
}

it('배우의 활동 기간: 대표 이름으로 묶어 가장 최근 줄, 복귀일이 끝보다 뒤면 활동 중', async () => {
    const { actors } = await readFeed(sample());
    const of = ja => actors.find(actor => actor.ja === ja).active;
    expect(of('新人')).toEqual({ from: '2013', to: '2022', back: '', text: '2013 – 2022', url: 'u-new', retired: true });
    expect(of('復帰')).toMatchObject({ back: '2026-02-03', retired: false });
    expect(of('現役')).toBeNull();
});

it('작품의 제작사는 중복 없이, 빈 발매일은 글의 출시일로 채운다', async () => {
    const { works } = await readFeed(sample());
    const of = code => works.find(work => work.code === code);
    expect(of('ABC-001')).toMatchObject({ makers: ['エスワン', 'S1'], date: '2026-01-01' });
    expect(of('ABC-002')).toMatchObject({ makers: [], date: '2026-03-04' });
});

it('마스터와 글의 생년월일·발매일이 다르면 보여 준다', async () => {
    expect(await readConflicts(sample())).toEqual({
        births: [{ ja: '新人', ko: '신인', master: '1998-02-17', post: '1998-02-18', url: 'u-birth' }],
        dates: [{ code: 'ABC-001', saved: '2026-01-01', post: '2026-01-02', url: 'w1' }],
    });
});

it('보여 주는 글에만 정리·확인 횟수·만료일을 붙이고, 배우 정리는 대표 이름으로', async () => {
    const run = sample();
    await run([[`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, 만료일) VALUES ('p2', 'kone.gg', '숨긴 글', '숨긴 글', '숨김', '2026-12-20')`],
        [`UPDATE 게시글 SET 만료일 = '2026-12-19' WHERE 주소 = 'p1'`],
        [`INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, 메모, 요약, "평가 태그") VALUES
            ('p1', '배우', '旧名', '한 줄 메모', '긴 요약', '청순, 슬렌더 ,,몸매'), ('p1', '품번', 'ABC-001', '', '', '명작'),
            ('p2', '배우', '新人', '숨긴 글 메모', '', '')`],
        [`INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, 쓰리사이즈) VALUES ('p1', '배우', '復帰', 'B80')`],
        [`INSERT INTO 게시글_확인 VALUES ('p1', '2026-12-01 10:00', '2026-12-17 09:30', 3), ('p2', '2026-12-01 10:00', '2026-12-02 10:00', 5)`]]);
    const { posts } = await readFeed(run);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
        expires: '2026-12-19',
        seen: { count: 3, last: '2026-12-17 09:30' },
        digests: [
            { kind: '배우', value: '新人', memo: '한 줄 메모', summary: '긴 요약', marks: ['청순', '슬렌더', '몸매'] },
            { kind: '품번', value: 'ABC-001', memo: '', summary: '', marks: ['명작'] },
        ],
    });
});

it('정리·확인 기록이 없는 글은 빈 값', async () => {
    const { posts } = await readFeed(sample());
    expect(posts[0]).toMatchObject({ expires: '', seen: null, digests: [] });
});

it('정리와 확인 횟수는 표 전체가 아니라 주소 키로 찾는다', () => {
    const { db } = memory();
    const plan = (sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all('[]').map(row => row.detail).join(' / ');
    expect(plan(`SELECT 메모 FROM 게시글_정리 WHERE "게시글 주소" IN (SELECT value FROM json_each(?))`)).toMatch(/게시글_정리 USING (COVERING )?INDEX/);
    expect(plan(`SELECT "확인 횟수" FROM 게시글_확인 WHERE 주소 IN (SELECT value FROM json_each(?))`)).toMatch(/게시글_확인 USING (COVERING )?INDEX/);
});

it('확인 횟수는 2회부터, 만료일은 지남·3일 안을 구분한다', () => {
    expect(seenLabel(null)).toBe('');
    expect(seenLabel({ count: 1, last: '2026-12-17 09:30' })).toBe('');
    expect(seenLabel({ count: 3, last: '2026-12-17 09:30' })).toBe('확인 3회 · 최근 12-17 09:30');
    expect(expiryOf('', '2026-12-17')).toBeNull();
    expect(expiryOf('2026-12-16', '2026-12-17')).toEqual({ label: '만료됨', state: 'past' });
    expect(expiryOf('2026-12-17', '2026-12-17')).toEqual({ label: '12-17 만료', state: 'soon' });
    expect(expiryOf('2026-12-20', '2026-12-17')).toEqual({ label: '12-20 만료', state: 'soon' });
    expect(expiryOf('2026-12-21', '2026-12-17')).toEqual({ label: '12-21 만료', state: '' });
});

it('묶음 읽기: 전체 읽기와 같은 가공, 커서로 다음 묶음, 저장·팔로우·거르기', async () => {
    const run = sample();
    await run([[`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜") VALUES ('p2', 'b.jp', '둘', '둘', '읽음', '2026-12-02'), ('p3', 'b.jp', '셋', '셋', '새 글', '2026-12-03')`],
        [`INSERT INTO 게시글_태그 VALUES ('p2', '배우', '旧名', '')`], [`INSERT INTO 저장한_글 VALUES ('p1', '2026-12-17')`], [`INSERT INTO 팔로우 VALUES ('배우', '新人', '')`]]);
    const full = await readFeed(run);
    const first = await readFeedPage(run, { limit: 1 });
    expect(first.posts.map(post => post.url)).toEqual(['p2']);
    expect(first.next).toBe('2026-12-02\np2');
    expect(first.actors.map(actor => actor.ja)).toEqual(['新人']);   // 旧名은 대표 이름으로
    expect(first.actors[0].followed).toBe(true);
    const second = await readFeedPage(run, { limit: 1, before: first.next });
    expect(second.posts.map(post => post.url)).toEqual(['p1']);
    expect(second.next).toBe(null);
    expect(second.posts[0].saved).toBe(true);
    const actor = name => (list => list.find(item => item.ja === name))(second.actors);
    expect(actor('新人').active).toEqual(full.actors.find(item => item.ja === '新人').active);
    expect(actor('新人').mentions).toBe(2);   // 전체 글 기준(이 묶음이 아니라)
    expect((await readFeedPage(run, { filter: { saved: true } })).posts.map(post => post.url)).toEqual(['p1']);
    expect((await readFeedPage(run, { filter: { actor: '新人' } })).posts.map(post => post.url)).toEqual(['p2', 'p1']);
    expect((await readFeedPage(run, { filter: { code: 'ABC-002' } })).posts.map(post => post.url)).toEqual(['p1']);
    expect((await readFeedPage(run, { filter: { followed: true } })).posts.map(post => post.url)).toEqual(['p2', 'p1']);
    expect((await readFeedPage(run, { filter: { site: 'none' } }))).toEqual({ posts: [], actors: [], works: [], next: null });
});

it('코네 요청 글은 같은 품번의 다른 글이 있으면 홈에서 빼고, 품번으로 거르면 보여 준다', async () => {
    const { db, run } = memory();
    const post = (url, title, date, domain = 'kone.gg') => `('${url}', '${domain}', '${title}', '${title.toLowerCase()}', '읽음', '${date}')`;
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜") VALUES
        ${post('https://kone.gg/k1', 'LTX MEYD-607 [4.27GB]', '2026-12-01')}, ${post('https://kone.gg/k2', '[복구 요청] LTX MEYD-607', '2026-12-02')},
        ${post('https://kone.gg/k3', '[복구] LTX MEYD-607 [4.27GB]', '2026-12-03')}, ${post('https://kone.gg/k4', '(요청) SSNI-324 LTX 요청드립니다', '2026-12-04')},
        ${post('b1', '요청 받은 SSNI-111 소개', '2026-12-05', 'blog.jp')};
        INSERT INTO 게시글_태그 VALUES ('https://kone.gg/k1', '품번', 'MEYD-607', ''), ('https://kone.gg/k2', '품번', 'MEYD-607', ''), ('https://kone.gg/k3', '품번', 'MEYD-607', ''),
            ('https://kone.gg/k4', '품번', 'SSNI-324', ''), ('b1', '품번', 'SSNI-111', '');`);
    const urls = async filter => (await readFeedPage(run, { filter })).posts.map(item => item.url);
    // k4는 같은 품번의 다른 글이 없어 남긴다. 다른 사이트 글은 제목에 '요청'이 있어도 빼지 않는다.
    expect(await urls({})).toEqual(['b1', 'https://kone.gg/k4', 'https://kone.gg/k3', 'https://kone.gg/k1']);
    expect(await urls({ code: 'MEYD-607' })).toEqual(['https://kone.gg/k3', 'https://kone.gg/k2', 'https://kone.gg/k1']);
    const page = await readFeedPage(run, {});
    expect(page.works.find(work => work.code === 'MEYD-607').mentions).toBe(3);   // 숨긴 요청 글도 센다
    expect(page.posts.find(item => item.url === 'https://kone.gg/k4').request).toBe(true);
    expect(page.posts.find(item => item.url === 'https://kone.gg/k1').request).toBe(false);
});

it('검색·글 상세·배우 목록·배우 프로필', async () => {
    const run = sample();
    await run([[`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜") VALUES ('p2', 'b.jp', 'ABC-001 후기', 'x', '읽음', '2026-12-02')`],
        [`INSERT INTO 게시글_태그 VALUES ('p2', '품번', 'ABC-001', ''), ('p2', '배우', '旧名', '')`],
        [`INSERT INTO 작품_이미지 (품번, 종류, 경로, 순서) VALUES ('ABC-001', '표지', 'feed/works/ABC-001/_cover.jpg', 0)`]].map(([sql]) => [sql]));
    const found = await readSearch(run, { q: '신인' });
    expect(found.actors.map(actor => actor.ja)).toEqual(['新人']);
    expect((await readSearch(run, { q: 'abc-001' })).works.map(work => work.code)).toEqual(['ABC-001']);
    expect((await readSearch(run, { q: '후기' })).posts.map(post => post.url)).toEqual(['p2']);
    expect(await readSearch(run, { q: ' ' })).toEqual({ actors: [], works: [], posts: [] });

    const detail = await readPostDetail(run, { url: 'p1' });
    expect(detail.post.url).toBe('p1');
    expect(detail.related.map(post => post.url)).toEqual(['p2']);
    expect(detail.works.map(work => work.code).sort()).toEqual(['ABC-001', 'ABC-002']);
    await expect(readPostDetail(run, { url: 'none' })).rejects.toThrow('글을 찾지 못했습니다');

    const page = await readActorPage(run, [['新人', 2, 0], ['復帰', 1, 0], ['現役', 1, 0]], { limit: 2 });
    expect(page.actors.map(actor => actor.ja)).toEqual(['新人', '復帰']);
    expect(page.next).toBe(2);
    await run([["INSERT INTO 팔로우 VALUES ('배우', '復帰', '')"]]);
    expect((await readActorPage(run, [['新人', 2, 0], ['復帰', 1, 0]], { sort: 'followed' })).actors.map(actor => [actor.ja, actor.followed])).toEqual([['復帰', true]]);

    const profile = await readActor(run, { ja: '新人' });
    expect(profile.actor.ja).toBe('新人');
    expect(profile.posts.map(post => post.url)).toEqual(['p2', 'p1']);
    await expect(readActor(run, { ja: '없음' })).rejects.toThrow('배우를 찾지 못했습니다');
});

it('배우 목록을 몸매 태그로 거른다', async () => {
    const { run } = memory();
    const counts = [['가', 3, 3], ['나', 2, 2], ['다', 1, 1]];
    const sizes = new Map([['가', 'B83(A컵)-W50-H83'], ['나', 'B101(J컵)-W58-H89'], ['다', 'B87-W60-H88']]);
    const page = await readActorPage(run, counts, { body: '폭유' }, sizes);
    expect(page.next).toBe(null);
    const all = await readActorPage(run, counts, {}, sizes);
    expect(all.next).toBe(null);
    // 글이 없는 배우는 actors에 나오지 않으므로 거른 목록의 길이를 next로 본다.
    expect((await readActorPage(run, counts, { body: '폭유', limit: 1 }, sizes)).next).toBe(null);
    expect((await readActorPage(run, counts, { limit: 1 }, sizes)).next).toBe(1);
    expect((await readActorPage(run, counts, { body: '빈유', limit: 1 }, sizes)).next).toBe(null);
    expect((await readActorPage(run, counts, { body: '슬렌더', limit: 1 }, sizes)).next).toBe(1);   // 가, 나
    expect((await readActorPage(run, counts, { body: ['슬렌더', '폭유'], limit: 1 }, sizes)).next).toBe(null);   // 나만
    expect((await readActorPage(run, counts, { body: [], limit: 1 }, sizes)).next).toBe(1);
});

it('배우·가슴 화면에 마스터 한국어명의 출처(koSource)를 준다', async () => {
    const { db, run } = memory();
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜") VALUES ('p1', 'a.kr', '글', '글', '읽음', '2026-12-01');
        INSERT INTO 게시글_태그 VALUES ('p1', '배우', '三木夏海', ''), ('p1', '배우', '新人', '');
        INSERT INTO 배우정보 (ja, ko, source) VALUES ('三木夏海', '미키 나츠미', '(AI 발음)'), ('新人', '신인', ''), ('旧名', '', '(AI 발음)');
        UPDATE 배우정보 SET main = '三木夏海' WHERE ja = '旧名';
        INSERT INTO 가슴 (ja, 주소) VALUES ('三木夏海', 'u1'), ('旧名', 'u2');`);
    const page = await readActorPage(run, [['三木夏海', 1, 1], ['新人', 1, 1]]);
    expect(page.actors.map(actor => [actor.ja, actor.koSource])).toEqual([['三木夏海', '(AI 발음)'], ['新人', '']]);
    const oppai = await readOppaiList(run);
    // 한국어명이 빈 줄의 출처는 주지 않는다.
    expect(oppai.actors.map(actor => [actor.ja, actor.ko, actor.koSource]).sort()).toEqual([['三木夏海', '미키 나츠미', '(AI 발음)'], ['旧名', '', '']]);
    expect((await readOppaiDetail(run, { ja: '三木夏海' })).actor.koSource).toBe('(AI 발음)');
});

it('글이 없는 배우·품번도 마스터·가슴으로 찾고, 글 있는 쪽이 앞', async () => {
    const run = sample();
    await run([
        ["INSERT INTO 배우정보 (ja, ko, sizes) VALUES ('無投稿', '무투고', 'B90(G컵)-W58-H88'), ('新人二', '신인이', '')"],
        [`INSERT INTO 가슴 (ja, "사이트 이름", 읽기, 주소) VALUES ('無投稿', '無投稿', 'むとうこう', 'u1'), ('旧名', '旧名', 'きゅうめい', 'u2')`],
        ["INSERT INTO 가슴_작품 (ja, 품번, 제목) VALUES ('無投稿', 'SNOS-408', '가슴 작품 제목'), ('無投稿', 'ABC-001', '')"],
        ["INSERT INTO 작품정보 (품번, \"일본어 제목\", 배우) VALUES ('XYZ-010', '作品', '무투고(無投稿)')"],
    ]);
    // 한국어명·일본어명·읽기로 찾는다. 예전 이름(旧名)은 대표 이름(新人)으로 나온다.
    expect((await readSearch(run, { q: '무투' })).actors.map(actor => [actor.ja, actor.mentions])).toEqual([['無投稿', 0]]);
    expect((await readSearch(run, { q: 'むとう' })).actors.map(actor => actor.ja)).toEqual(['無投稿']);
    expect((await readSearch(run, { q: 'きゅうめい' })).actors.map(actor => actor.ja)).toEqual(['新人']);
    // 글 있는 배우(新人)가 글 없는 배우(新人二)보다 앞
    expect((await readSearch(run, { q: '신인' })).actors.map(actor => actor.ja)).toEqual(['新人', '新人二']);
    // 가슴 출연작에만 있는 품번은 그 제목을 표시용으로 쓴다.
    const works = (await readSearch(run, { q: 'snos-408' })).works;
    expect(works.map(work => [work.code, work.ja, work.mentions])).toEqual([['SNOS-408', '가슴 작품 제목', 0]]);
    expect((await readSearch(run, { q: 'XYZ' })).works.map(work => [work.code, work.ja])).toEqual([['XYZ-010', '作品']]);
    expect((await readSearch(run, { q: 'ABC-00' })).works.map(work => work.code)).toEqual(['ABC-001', 'ABC-002']);
});

it('글이 없는 배우의 프로필과 가슴 요약', async () => {
    const run = sample();
    await run([
        ["INSERT INTO 배우정보 (ja, ko, sizes) VALUES ('無投稿', '무투고', 'B90(G컵)-W58-H88')"],
        ["INSERT INTO 작품정보 (품번, \"일본어 제목\", 배우, 발매일) VALUES ('XYZ-010', '作品', '무투고(無投稿)', '2026-05-01')"],
        [`INSERT INTO 가슴 (ja, 주소, 즐겨찾기, 크기, "크기 평점", 모양, "모양 코드", "천연 표", "인공 표", "천연 비율", "가슴 사진")
            VALUES ('無投稿', 'u1', 10, '거유', 4, '둥근', 'round', 8, 2, 0.8, 'feed/actors/無投稿/breast/1.jpg'), ('他', 'u2', 100, '', NULL, '', '', 0, 0, NULL, '')`],
        ["INSERT INTO 가슴_작품 (ja, 품번, 평점, \"평가 수\") VALUES ('無投稿', 'XYZ-010', 4.5, 2)"],
    ]);
    const profile = await readActor(run, { ja: '無投稿' });
    expect(profile.actor).toMatchObject({ ja: '無投稿', ko: '무투고', sizes: 'B90(G컵)-W58-H88', mentions: 0 });
    expect(profile.posts).toEqual([]);
    expect(profile.works.map(work => work.code)).toEqual(['XYZ-010']);
    const { actors } = await readOppaiList(run);
    const listed = actors.find(actor => actor.ja === '無投稿');
    expect(profile.actor.oppai).toEqual({ ja: '無投稿', score: listed.score, size: '거유', shape: '둥근', naturalRatio: 0.8, natural: 8, fake: 2, chest: 'feed/actors/無投稿/breast/1.jpg' });
    // 가슴 표에 없는 배우는 요약이 없다. 가슴 표에만 있는 배우도 열린다.
    expect((await readActor(run, { ja: '新人' })).actor.oppai).toBeNull();
    expect((await readActor(run, { ja: '他' })).actor.oppai.ja).toBe('他');
    // 예전 이름으로 저장된 가슴 줄은 대표 이름의 프로필에 붙는다.
    await run([["INSERT INTO 가슴 (ja, 주소, 크기) VALUES ('旧名', 'u3', '미유')"]]);
    expect((await readActor(run, { ja: '新人' })).actor.oppai).toMatchObject({ ja: '旧名', size: '미유' });
    await expect(readActor(run, { ja: '없음' })).rejects.toThrow('배우를 찾지 못했습니다');
});

it('가슴의 숫자 칸에 숫자가 아닌 글자가 있으면 없는 값으로 본다(NaN을 만들지 않는다)', async () => {
    const { db, run } = memory();
    db.exec(`INSERT INTO 가슴 (ja, 주소, 즐겨찾기, 크기, "크기 평점", "천연 표", "인공 표", "천연 비율") VALUES
        ('글자', 'u1', 10, '거유', '없음', 3, 1, '모름'), ('숫자', 'u2', 10, '거유', '4', 3, 1, '0.75')`);
    const { actors } = await readOppaiList(run);
    const [broken, fine] = ['글자', '숫자'].map(ja => actors.find(actor => actor.ja === ja));
    expect(broken).toMatchObject({ sizeRating: null, naturalRatio: null });
    expect(broken.parts.size).toBe(3);   // 크기 평점이 없으면 기본값 3
    expect(Number.isFinite(broken.score)).toBe(true);
    expect(Object.values(broken.parts).every(Number.isFinite)).toBe(true);
    expect(fine).toMatchObject({ sizeRating: 4, naturalRatio: 0.75 });
    // 포털-배우 「가슴 평점」: 크기 줄은 빠지고 NaN이 없다.
    const lines = scoreLines(broken);
    expect(lines.join('\n')).not.toContain('NaN');
    expect(lines.some(line => line.startsWith('크기'))).toBe(false);
    expect(scoreLines(fine).some(line => line.startsWith('크기'))).toBe(true);
    expect((await readOppaiDetail(run, { ja: '글자' })).actor.sizeRating).toBeNull();
});

it('글 거르기: 분류·LTX·기간으로 거르고, 사이트·분류별 글 수를 센다. 글에는 배우·품번 소개 문장이 붙는다', async () => {
    const { db, run } = memory();
    db.exec(`INSERT INTO 사이트 (도메인, 이름) VALUES ('a.kr', '가 사이트');
        INSERT INTO 게시글 (주소, 도메인, 분류, 제목, "정규화 제목", 상태, "글 날짜", LTX) VALUES
            ('p1', 'a.kr', '후기', '글1', '글1', '읽음', date('now', '+9 hours', '-1 days'), ''),
            ('p2', 'a.kr', '소식', '글2', '글2', '읽음', date('now', '+9 hours', '-3 days'), 'LTX'),
            ('p3', 'b.kr', '후기', '글3', '글3', '읽음', date('now', '+9 hours', '-20 days'), ''),
            ('p4', 'b.kr', '', '글4', '글4', '읽음', '2020-01-01', ''),
            ('p5', 'b.kr', '후기', '글5', '글5', '새 글', '2020-01-01', '');
        INSERT INTO 게시글_태그 VALUES ('p1', '배우', '旧名', '예전 이름 소개'), ('p1', '품번', 'ABC-001', '작품 소개'), ('p3', '품번', 'ABC-002', '');
        INSERT INTO 배우정보 (ja, main) VALUES ('旧名', '新人');
        INSERT INTO 품번_속성 (품번, 속성) VALUES ('ABC-002', 'LTX');`);
    const urls = async (filter) => (await readFeedPage(run, { filter })).posts.map(post => post.url);
    expect(await urls({})).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(await urls({ category: '후기' })).toEqual(['p1', 'p3']);
    expect(await urls({ site: 'b.kr', category: '후기' })).toEqual(['p3']);
    expect(await urls({ ltx: true })).toEqual(['p2', 'p3']);   // 글이 LTX이거나 품번이 LTX
    expect(await urls({ days: '7' })).toEqual(['p1', 'p2']);
    expect(await urls({ days: 30, ltx: true, site: 'a.kr' })).toEqual(['p2']);
    expect(await urls({ days: 'x' })).toEqual(['p1', 'p2', 'p3', 'p4']);
    // 읽은 글만 사이트·분류별로 센다.
    expect((await readFacets(run)).facets).toEqual([
        { domain: 'a.kr', site: '가 사이트', category: '소식', count: 1 }, { domain: 'a.kr', site: '가 사이트', category: '후기', count: 1 },
        { domain: 'b.kr', site: 'b.kr', category: '', count: 1 }, { domain: 'b.kr', site: 'b.kr', category: '후기', count: 1 },
    ]);
    // 소개 문장의 배우는 대표 이름
    const [post] = (await readFeedPage(run, { filter: { site: 'a.kr', category: '후기' } })).posts;
    expect(post.notes).toEqual([{ kind: '배우', value: '新人', text: '예전 이름 소개' }, { kind: '품번', value: 'ABC-001', text: '작품 소개' }]);
});

it('바쿠사이 글은 배우마다 자기 평가를 주고, 출연작에는 출연 배우를 준다', async () => {
    const { db, run } = memory();
    const url = 'https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=1/';
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜", 요약) VALUES ('${url}', 'bakusai.com', '旧名②', '1', '읽음', '2026-12-01', '전체');
        INSERT INTO 게시글_태그 VALUES ('${url}', '배우', '新人', ''), ('${url}', '배우', '他人', '');
        INSERT INTO 배우정보 (ja, main) VALUES ('新人', ''), ('旧名', '新人'), ('他人', '');
        INSERT INTO 작품정보 (품번, 배우) VALUES ('ABC-001', '가(旧名), 나(他人)');`);
    const { posts, works } = await readActor(run, { ja: '新人' });
    expect(posts[0].reviews).toEqual({ 新人: '전체', 他人: '(이름만 나옴)' });
    expect(works[0].actors.sort()).toEqual(['他人', '新人'].sort());
    db.exec("UPDATE 게시글_태그 SET 내용 = '남의 평가' WHERE 값 = '他人'");
    expect((await readFeedPage(run)).posts[0].reviews).toEqual({ 新人: '(이름만 나옴)', 他人: '남의 평가' });
});

it('글 사진: 첫 사진이 다른 폴더의 파일과 같아도 글 폴더의 사진을 모두 순서대로, 다른 글의 사진은 섞지 않는다', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'post-images-'));
    const put = (folder, names) => names.map(name => `${folder}/${name}`).forEach((path) => {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), '');
    });
    const images = (id, image, shots) => postImages(dir, { url: `https://kone.gg/s/pornvideo/${id}`, image, shots });
    try {
        put('feed/works/CAWB-093', ['_cover.jpg', '1.jpg']);
        put('feed/kone.gg/dup', ['10.jpg', '2.jpg', '3.mp4']);
        put('feed/kone.gg/full', ['1.webp', '2.webp', '3.webp']);
        put('feed/kone.gg/old', ['1.webp', '2.webp']);
        put('feed/kone.gg/mixed', ['1.webp', '1_0123abcd.webp', '2.webp']);
        const full = ['1.webp', '2.webp', '3.webp'].map(name => `feed/kone.gg/full/${name}`);
        const cover = 'feed/works/CAWB-093/_cover.jpg';
        // 대표가 작품 표지나 다른 글의 사진
        expect(await images('dup', cover, 4)).toEqual([cover, 'feed/kone.gg/dup/2.jpg', 'feed/kone.gg/dup/3.mp4', 'feed/kone.gg/dup/10.jpg']);
        expect(await images('old', full[0], 2)).toEqual([full[0], 'feed/kone.gg/old/2.webp']);
        // 대표가 자기 폴더
        expect(await images('full', full[0], 3)).toEqual(full);
        expect(await images('mixed', 'feed/kone.gg/mixed/1.webp', 2)).toEqual(['feed/kone.gg/mixed/1.webp']);
        // 글 폴더가 없음: 1번부터 장수까지 같은 글만 그 글의 사진을 쓴다
        expect(await images('copy', full[0], 3)).toEqual(full);
        expect(await images('copy', full[0], 1)).toEqual([full[0]]);
        expect(await images('copy', full[1], 3)).toEqual([full[1]]);
        expect(await images('copy', cover, 2)).toEqual([cover]);
        expect(await images('none', '', 0)).toEqual([]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

it('글 사진 폴더: 80자를 넘는 주소만 해시를 붙여 겹치지 않고, 예전 이름의 폴더에 있는 글도 그대로 보인다', async () => {
    const site = 'https://etoland.co.kr/b/r_board/view/';
    expect(postFolder(site + 'a'.repeat(80))).toEqual({ folder: `feed/etoland.co.kr/${'a'.repeat(80)}`, old: `feed/etoland.co.kr/${'a'.repeat(80)}` });
    const [one, two] = [1, 2].map(n => `${site}${'a'.repeat(80)}-${n}`);
    const { folder, old } = postFolder(one);
    expect(folder).toMatch(/^feed\/etoland\.co\.kr\/a{71}_[0-9a-f]{8}$/);
    expect(postFolder(two)).toEqual({ folder: expect.not.stringContaining(folder), old });

    const dir = mkdtempSync(join(tmpdir(), 'post-folder-'));
    const put = path => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), ''); };
    const images = (url, image) => postImages(dir, { url, image, shots: 2 });
    try {
        [`${old}/1.jpg`, `${old}/2.jpg`].forEach(put);
        expect(await images(one, `${old}/1.jpg`)).toEqual([`${old}/1.jpg`, `${old}/2.jpg`]);
        // 새 글의 대표가 작품 표지면 예전 폴더(다른 글)의 사진을 섞지 않는다
        expect(await images(two, 'feed/works/A-1/_cover.jpg')).toEqual(['feed/works/A-1/_cover.jpg']);
        const fresh = postFolder(two).folder;
        [`${fresh}/1.jpg`, `${fresh}/2.mp4`].forEach(put);
        expect(await images(two, `${fresh}/1.jpg`)).toEqual([`${fresh}/1.jpg`, `${fresh}/2.mp4`]);
        expect(await images(one, `${old}/1.jpg`)).toHaveLength(2);
        // 예전 폴더를 둘이 나눠 쓰면(번호가 겹치거나 _해시) 대표 이미지만
        put(`${old}/1.png`);
        expect(await images(one, `${old}/1.jpg`)).toEqual([`${old}/1.jpg`]);
        rmSync(join(dir, old, '1.png'));
        put(`${old}/1_0123abcd.jpg`);
        expect(await images(one, `${old}/1.jpg`)).toEqual([`${old}/1.jpg`]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

it('작품 평점은 발매일이나 제목이 다르면 빼고, 대조한 줄을 우선하며 평가 수를 합산하지 않는다', () => {
    const work = { ja: '作品Ａ', date: '2026-01-02' };
    const rated = { title: '作品 A', date: '2026-01-02', rating: 4.5, reviews: 12 };
    const unknown = { title: '', date: '', rating: 4, reviews: 90 };
    expect(workRating(work, [{ ...rated, title: '作品B' }, { ...rated, date: '2025-01-02' }])).toBeNull();
    expect(workRating(work, [{ ...rated, reviews: 0 }, { ...rated, rating: NaN }])).toBeNull();
    expect(workRating({ ko: '다른 제목' }, [{ ...rated, title: '제목' }])).toBeNull();
    expect(workRating({ ko: '번역 제목' }, [rated]).codeOnly).toBe(true);
    expect(workRating(work, [unknown])).toEqual({ rating: 4, reviews: 90, codeOnly: true });
    expect(workRating(work, [unknown, rated, { ...rated, reviews: 8 }])).toEqual({ rating: 4.5, reviews: 12, codeOnly: false });
    expect(workRating(work, [{ ...rated, date: '' }]).codeOnly).toBe(false);
    expect(workRating(work, [{ ...rated, title: '' }]).codeOnly).toBe(false);
});

it('작품 목록과 상세는 글과 마스터를 함께 보고 제외된 요약과 다른 작품의 평점을 숨긴다', async () => {
    const run = sample();
    await run([
        [`UPDATE 작품정보 SET "일본어 제목" = '作品', "한국어 제목" = '작품', 배우 = '옛이름(旧名), 新人, 復帰' WHERE 품번 = 'ABC-001'`],
        [`UPDATE 게시글_태그 SET 내용 = '소개 문장' WHERE 값 = 'ABC-001'`],
        [`INSERT INTO 게시글_태그 VALUES ('p1', '품번', 'TAG-003', '')`],
        [`INSERT INTO 작품정보 (품번) VALUES ('EMPTY-004')`],
        [`INSERT INTO 품번_속성 (품번, 속성) VALUES ('ABC-001', 'LTX')`],
        [`INSERT INTO 작품_이미지 (품번, 종류, 순서, 경로) VALUES ('ABC-001','표지',0,'cover'), ('ABC-001','스크린샷',2,'b'), ('ABC-001','스크린샷',1,'a')`],
        [`INSERT INTO 작품_요약 (품번, 소개, 반응, 제외) VALUES ('ABC-001','소개','반응',''), ('ABC-002','남은 소개','남은 반응','다른 작품')`],
        [`INSERT INTO 순위_기록 VALUES ('https://example.com', '월간', '2026-01', '품번', 'ABC-001', 2, '평가')`],
        [`INSERT INTO 작품_글정보 (품번, "출처 주소", 제작사) VALUES ('ABC-001', 'w4', 'S1 / 레이블')`],
        [`INSERT INTO 가슴_작품 (ja, 품번, 제목, 발매일, 평점, "평가 수") VALUES
            ('다른 배우','ABC-001','作品','2026-01-01',4.7,10), ('新人','ABC-002','','2026-03-05',4,9), ('新人','EXT-005','外部','',3,2)`],
    ]);
    const read = statements => {
        for (const [sql] of statements) expect(sql.trim()).toMatch(/^SELECT /);
        return run(statements);
    };
    const { works } = await readWorkList(read);
    expect(works.map(w => w.code)).toEqual(['ABC-001', 'ABC-002', 'TAG-003', 'EMPTY-004']);
    expect(works[0]).toMatchObject({ ko: '작품', ja: '作品', cover: 'cover', ltx: true, mentions: 1, hasSummary: true,
        score: { rating: 4.7, reviews: 10, codeOnly: false } });
    expect(works[0].cast).toEqual(expect.arrayContaining([{ ja: '新人', ko: '신인' }, { ja: '復帰', ko: '' }]));
    expect(works[0].cast).toHaveLength(2);
    expect(works[1]).toMatchObject({ hasSummary: false, score: null });
    const { work, posts } = await readWorkDetail(read, { code: 'ABC-001' });
    expect(work).toMatchObject({ score: works[0].score, cast: works[0].cast, summary: { intro: '소개', reaction: '반응' },
        makers: ['S1 NO.1 STYLE'], labels: ['레이블'], shots: ['a', 'b'], ranks: [{ rank: 2, comment: '평가' }] });
    expect(posts[0].notes).toContainEqual({ kind: '품번', value: 'ABC-001', text: '소개 문장' });
    expect((await readWorkDetail(read, { code: 'ABC-002' })).work.summary).toBeUndefined();
    expect((await readWorkDetail(read, { code: 'EMPTY-004' })).posts).toEqual([]);
    expect((await readWorkDetail(read, { code: 'EXT-005' })).work).toMatchObject({ ja: '外部', score: { codeOnly: true } });
    await expect(readWorkDetail(read, { code: '없는 품번' })).rejects.toThrow('작품을 찾지 못했습니다');
});

it('작품 상세의 첫 글 묶음 뒤로는 같은 품번으로 거른 다음 묶음이 이어진다', async () => {
    const { db, run } = memory();
    for (let i = 1; i <= 21; i++) {
        db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜")
            VALUES ('p${i}', 'test', '글${i}', '글${i}', '읽음', date('now', '+9 hours', '-${i} days'));
            INSERT INTO 게시글_태그 VALUES ('p${i}', '품번', 'TAG-001', '소개${i}')`);
    }
    const filter = { code: 'TAG-001' };
    const page = await readWorkDetail(run, filter);
    expect(page.posts).toHaveLength(20);
    expect(page.work).toMatchObject({ mentions: 21, recent: 21 });
    const rest = await readFeedPage(run, { filter, before: page.next });
    expect(rest.posts.map(p => p.url)).toEqual(['p21']);
    expect(rest.next).toBeNull();
});

it('전체 검색은 사진 없는 글과 하이픈 없는 품번, 예전 이름을 찾고 종류별로 20개씩 넘긴다', async () => {
    const { db, run } = memory();
    for (let i = 0; i < 21; i++) {
        const code = 'TEST-' + (100 + i);
        db.prepare('INSERT INTO 작품정보 (품번) VALUES (?)').run(code);
        db.prepare('INSERT INTO 배우정보 (ja) VALUES (?)').run('TEST' + i);
        db.prepare(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태) VALUES (?, 't', ?, '', '읽음')`).run(code, code);
    }
    db.exec(`INSERT INTO 배우_활동명 (대표, 이름, 한국어명, 구분, 상태) VALUES ('TEST0', '旧名', '예전 이름', '예전 활동명', '확인');
        INSERT INTO 게시글_태그 VALUES ('TEST-101', '품번', 'TEST-100', '');
        INSERT INTO 가슴_작품 (ja, 품번) VALUES ('A', 'TEST-100'), ('B', 'TEST-100')`);
    for (const q of ['旧名', '예전 이름']) expect((await readSearch(run, { q })).actors[0].ja).toBe('TEST0');
    const exact = await readSearch(run, { q: 'test100' });
    expect(exact.posts.map(p => p.url)).toEqual(['TEST-101', 'TEST-100']);
    expect(exact.works.map(w => w.code)).toEqual(['TEST-100']);
    const first = await readSearch(run, { q: 'test' });
    for (const kind of ['actors', 'works', 'posts']) {
        expect(first[kind]).toHaveLength(20);
        const last = await readSearch(run, { q: 'test', kind, offset: first.next[kind] });
        expect(last[kind]).toHaveLength(1);
        expect(last.next[kind]).toBeNull();
        const key = item => item.url || item.code || item.ja;
        expect(new Set([...first[kind], ...last[kind]].map(key)).size).toBe(21);
    }
});

it('수집 현황은 읽음, 처음 확인한 시각, 건너뜀, 정리 실패와 태그 없는 전체 글 수를 구분한다', async () => {
    const { db, run } = memory();
    db.exec(`INSERT INTO 사이트 (도메인, 이름) VALUES ('none', '빈 사이트');
        INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "찾은 날", "읽은 날", "글 날짜", "대표 이미지", 분류) VALUES
        ('1','t','하나','','읽음',date('now','+8 hours'),'2026-01-03',date('now','+9 hours'),'a.png','소식'),
        ('2','t','둘','','읽음',date('now','+9 hours','-6 days'),'2026-01-02','2000-01-01','','소식'),
        ('3','t','셋','','새 글',date('now','+9 hours'),NULL,'','',''),
        ('4','t','','','건너뜀','','2026-01-04','','','');
        INSERT INTO 게시글_확인 VALUES ('1',datetime('now','+8 hours'),datetime('now','+9 hours'),1),
            ('2',datetime('now','+8 hours'),datetime('now','+9 hours'),1);
        INSERT INTO 게시글_정리 ("게시글 주소", 종류, 값, "정리한 곳") VALUES ('1','배우','A','실패'), ('1','배우','B','실패');
        INSERT INTO 게시글_태그 VALUES ('1','품번','ABC-001',''), ('1','품번','FC2-002','');
        INSERT INTO 품번_속성 (품번, 속성) VALUES ('ABC-001','LTX');
        INSERT INTO 배우_SNS글 (ja, 계정, 원문, 번역) VALUES ('A','a','글1','번역'),('A','a','글2','');
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<101)
            INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태) SELECT 'p'||i, 'b', '글', '', '읽음' FROM n;
        PRAGMA query_only=ON;`);
    let calls = 0;
    const { status, empty } = await readCollection(batch => { calls++; return run(batch); });
    expect(calls).toBe(1);
    expect(status).toMatchObject({ totals: { posts: 105, tweets: 2, translated: 1 }, waiting: { works: 1, untagged: 102 }, read: 103, fresh: 1, attention: 104 });
    expect(empty).toHaveLength(100);
    expect(status.sites.find(s => s.domain === 't')).toMatchObject({ week: 2, read: 2, lastRead: '2026-01-04', unread: 1, skipped: 1, failed: 2 });
    expect(status.sites.find(s => s.domain === 'none').total).toBe(0);
    for (const filter of [{ fresh: true }, { site: 't', category: '소식', grid: true, days: 7, ltx: true }]) {
        expect((await readFeedPage(run, { filter })).posts.map(p => p.url)).toEqual(['1']);
    }
});

it('포털 메뉴와 순위·SNS 거르기가 주소로 왕복한다', () => {
    expect(PANES.map(([, name]) => name)).toEqual(['홈', '글', '배우', '작품', '순위', 'SNS', '가슴', '보관', '수집 현황']);
    for (const route of [{ pane: 'ranks' }, { pane: 'sns' },
        { pane: 'ranks', filter: { kind: '품번', source: 'AV연구회 주간', period: '2026-10-02' } },
        { pane: 'sns', filter: { actor: '新人' } }, { pane: 'sns', filter: { view: 'summary' } },
        { pane: 'sns', filter: { name: '옛 이름', text: '가 & 나', author: 'fan', translated: '1' } }]) {
        expect(routeFromHash(routeHash(route))).toEqual(route);
    }
});

it('같은 출처·대상·기간 종류 안에서만 직전 기록을 찾는다', () => {
    const rows = ['2026-10', '2026-3분기', '2026-상반기', '2025-하반기', '2025-연간', '2024-연간',
        '2026-2분기', '2026-08', '2026-09-03', '2026-09-02'].map((period, i) =>
        ({ kind: '배우', source: '가', period, value: '이름', rank: i + 1 }));
    rows.push({ ...rows[0], rank: 2, value: '다른 이름' }, { ...rows[0], source: '나', period: '2026-09' },
        { ...rows[0], kind: '품번', period: '2026-09' });
    expect(rankPage(rows)).toMatchObject({ period: '2026-10', previous: '2026-08', rows: [{ change: '▲ 7' }, { change: '새로 들어옴' }] });
    for (const [i, j] of [[1, 6], [2, 3], [4, 5], [8, 9]]) expect(rankPage(rows, { period: rows[i].period }).previous).toBe(rows[j].period);
    expect(rankPage(rows, { period: '2026-08' }).rows[0].change).toBe('');
    expect(rankPage(rows, { source: '나' }).rows[0].change).toBe('');
});

it('순위는 배우·품번의 이름과 사진, 출처를 주고 언급 순위에서는 SNS 모음을 뺀다', async () => {
    const run = sample();
    await run([[`INSERT INTO 순위_기록 VALUES ('주소', '가', '2026-01', '배우', '旧名', 3, '코멘트'),
        ('주소2', '나', '2026-01', '품번', 'ABC-001', 1, '')`],
        ["INSERT INTO 배우_이미지 (ja, 종류, 경로) VALUES ('新人','순위','사진')"],
        ["INSERT INTO 작품_이미지 (품번, 종류, 경로) VALUES ('ABC-001','표지','표지')"],
        ["UPDATE 작품정보 SET \"한국어 제목\" = '제목'"],
        [`UPDATE 게시글 SET "글 날짜" = date('now', '+9 hours')`],
        [`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 분류, "글 날짜") VALUES ('p2','t','','','SNS 모음',date('now'))`],
        ["INSERT INTO 게시글_태그 VALUES ('p2','배우','新人',''), ('p2','품번','ABC-001','')"]]);
    const rows = await readRanks(run);
    expect(rankPage(rows).rows[0]).toMatchObject({ title: '신인', image: '사진', rank: 3, comment: '코멘트', url: '주소' });
    expect(rankPage(rows, { kind: '품번' }).rows[0]).toMatchObject({ title: '제목', image: '표지', value: 'ABC-001' });
    for (const kind of ['배우', '품번']) expect(rankPage(rows, { kind, source: '언급 순위' }).rows[0].comment).toBe('최근 30일 글 1개');
});

it('활동명·대표 이름으로 찾은 글은 제목과 여러 태그가 겹쳐도 한 번씩 날짜순으로 이어진다', async () => {
    const run = sample();
    await run([["INSERT INTO 배우_활동명 (대표, 이름, 한국어명, 구분, 상태) VALUES ('新人','別名','별명','예전 활동명','확인')"],
        [`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, "글 날짜") VALUES
            ('p2','t','별명','','읽음','2026-12-02'), ('p3','t','글','','읽음','2026-12-02'), ('p4','t','글','','새 글','2026-12-03')`],
        ["INSERT INTO 게시글_태그 VALUES ('p2','배우','旧名',''), ('p2','배우','新人',''), ('p3','배우','別名',''), ('p4','배우','新人','')"]]);
    for (const q of ['별명', '신인', '旧名']) {
        const first = await readSearch(run, { q, limit: 2 });
        const last = await readSearch(run, { q, kind: 'posts', offset: first.next.posts, limit: 2 });
        expect([...first.posts, ...last.posts].map(row => row.url)).toEqual(['p3', 'p2', 'p1']);
        expect(last.next.posts).toBeNull();
    }
});

it('X 글은 날짜가 같거나 비어도 이어 읽고, 번역·글자·작성 계정·배우로 거른다', async () => {
    const run = sample();
    await run([["INSERT INTO 배우정보_SNS (ja, 종류, 계정, 주소) VALUES ('新人','X','AbC','주소')"],
        [`INSERT INTO 배우_SNS글 (ja, 계정, 원문, 번역, 날짜) VALUES
        ('新人','abc','하나','번역','2026-01-01'), ('旧名','xyz','둘%','','2026-01-01'), ('復帰','xyz','셋','','')`],
        [`INSERT INTO 배우_반응 (ja, 소식, 갱신일, 날짜) VALUES ('新人','소식','2026-12','2026-09'), ('復帰','','2026-11','2026-10')`]]);
    const first = await readSns(run, { limit: 1 });
    expect(first.items).toMatchObject([{ original: '둘%', ja: '新人', author: 'fan' }]);
    const second = await readSns(run, { before: first.next });
    expect(second.items.map(row => row.original)).toEqual(['하나', '셋']);
    expect(second.next).toBeNull();
    expect((await readSns(run, { author: 'fan', text: '%' })).items).toEqual(first.items);
    expect((await readSns(run, { author: 'own', text: '번', translated: true })).items).toEqual([second.items[0]]);
    for (const filter of [{ actor: '新人' }, { name: '신인' }, { name: '旧名' }]) expect((await readSns(run, filter)).items).toHaveLength(2);
    expect((await readSns(run, { view: 'summary' })).items.map(row => row.ja)).toEqual(['新人', '復帰']);
    expect((await readActor(run, { ja: '新人' })).actor.tweets).toEqual({ total: 2, translated: 1 });
});

it('마스터에 없는 X 글은 이름으로 찾고 확인된 활동명은 대표 프로필로 보낸다', async () => {
    const run = sample();
    await run([["INSERT INTO 배우_활동명 (대표, 이름, 구분, 상태) VALUES ('新人','別名','예전 활동명','확인')"],
        ["INSERT INTO 배우_SNS글 (ja, 계정, 원문) VALUES ('別名','abc','별명 글'), ('無名','xyz','미등록 글')"]]);
    expect((await readSns(run, { name: '無名' })).items).toMatchObject([{ ja: '無名', author: '' }]);
    expect((await readSns(run, { actor: '新人' })).items).toMatchObject([{ ja: '新人', original: '별명 글' }]);
    expect((await readActor(run, { ja: '無名' })).actor.tweets).toEqual({ total: 1, translated: 0 });
});

it('SNS 첫 쪽과 다음 쪽은 날짜 색인을 쓰고 전체 정렬하지 않는다', async () => {
    const { db, run } = memory();
    db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 27800)
        INSERT INTO 배우_SNS글 (ja, 계정, 원문, 날짜) SELECT '가','계정',i,date('now','-' || (i % 60) || ' days') FROM n`);
    const explain = statements => {
        const [[sql, args]] = statements;
        const plan = db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map(row => row.detail).join('\n');
        expect(plan).toMatch(/USING INDEX 배우_(SNS글_날짜|반응_갱신일)/);
        expect(plan).not.toMatch(/TEMP B-TREE FOR .*ORDER BY/);
        expect(args.at(-1)).toBe(31);
        return run(statements);
    };
    const page = await readSns(explain);
    expect(page.items).toHaveLength(30);
    await readSns(explain, { before: page.next });
    await readSns(explain, { actor: '가', translated: true, author: 'fan', text: '글' });
    await readSns(explain, { name: '가', before: page.next });
    await readSns(explain, { view: 'summary' });
});
