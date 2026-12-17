import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { feedSchema } from '../web/feed-schema.js';
import { readConflicts, readFeed } from '../web/feed-view.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

// 메모리 SQLite를 Turso 결과 모양({ rows: [[{ value }]] })으로 돌려준다.
function memory() {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');`);
    for (const [sql] of feedSchema) db.exec(sql);
    const run = async (statements) => statements.map(([sql]) => ({
        rows: db.prepare(sql).all().map(row => Object.values(row).map(value => (value === null ? {} : { value: String(value) }))),
    }));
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
