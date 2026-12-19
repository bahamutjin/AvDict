import { expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFeed } from '../web/feed.js';
import { feedSchema, refreshViews } from '../web/feed-schema.js';
import { readActorCounts, readFeedPage, readTrending } from '../web/feed-view.js';
import { isMinorWork, workDigest, workMaterials } from '../web/work-summary.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const OLD_VIEW = `CREATE VIEW IF NOT EXISTS 언급_순위 AS
        SELECT t.종류, t.값, COUNT(*) AS "전체 글 수",
            SUM(COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날") >= date('now', '+9 hours', '-30 days')) AS "최근 30일 글 수",
            COUNT(DISTINCT g.도메인) AS "사이트 수",
            MAX(substr(COALESCE(NULLIF(g."글 날짜", ''), g."찾은 날"), 1, 10)) AS "최근 언급일"
        FROM 게시글_태그 t JOIN 게시글 g ON g.주소 = t."게시글 주소"
        GROUP BY t.종류, t.값`;

function memory() {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');`);
    const sent = [];
    const run = async statements => statements.map(([sql, args = []]) => {
        sent.push(sql);
        const statement = db.prepare(sql);
        const cols = statement.columns().map(({ column, name }) => ({ name: name ?? column }));
        if (!cols.length) { statement.run(...args.map(String)); return { cols, rows: [] }; }
        return { cols, rows: statement.all(...args.map(String)).map(row => Object.values(row).map(value => (value === null ? {} : { value: String(value) }))) };
    });
    return { db, run, sent };
}
const addPost = (db, url, { category = '', date = '', tags = [], summary = '', title = url, state = '읽음' } = {}) => {
    db.prepare(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 분류, 상태, 요약, "글 날짜", "찾은 날") VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(NULLIF(?, ''), date('now', '+9 hours')), date('now', '+9 hours'))`)
        .run(url, new URL(url).hostname, title, url, category, state, summary, date);
    for (const [kind, value, text = ''] of tags) db.prepare('INSERT INTO 게시글_태그 VALUES (?, ?, ?, ?)').run(url, kind, value, text);
};
const viewSql = db => db.prepare("SELECT sql FROM sqlite_master WHERE name = '언급_순위'").get().sql;

it('언급_순위: X 모음 글은 최근 30일 글 수에서 빼고 전체 글 수에는 세며, 화면의 🔥도 같은 셈이다', async () => {
    const { db, run } = memory();
    await run(feedSchema);
    addPost(db, 'https://a.com/1', { tags: [['배우', '가'], ['품번', 'AAA-001']] });
    for (const n of [1, 2, 3]) addPost(db, `https://x.com/${n}`, { category: 'SNS 모음', tags: [['배우', '가'], ['배우', '나'], ['품번', 'AAA-001']] });
    addPost(db, 'https://a.com/old', { date: '2020-01-01', tags: [['배우', '가']] });
    expect(db.prepare('SELECT 값, "전체 글 수" AS n, "최근 30일 글 수" AS r FROM 언급_순위 ORDER BY 값').all().map(Object.values))
        .toEqual([['AAA-001', 4, 1], ['가', 5, 1], ['나', 3, 0]]);
    // SNS 모음에만 나온 배우도 배우 목록에는 최근 0으로 남고, 요즘에서는 빠진다.
    expect((await readActorCounts(run)).counts).toEqual([['가', '5', '1'], ['나', '3', '0']]);
    const trending = await readTrending(run);
    expect(trending.actors.map(actor => [actor.ja, actor.mentions, actor.recent, actor.hot])).toEqual([['가', 5, 1, false]]);
    const page = await readFeedPage(run);
    expect(page.actors.map(actor => [actor.ja, actor.recent, actor.hot])).toEqual([['가', 1, false], ['나', 0, false]]);
});

it('옛 뷰가 있는 DB는 한 번만 새 뷰로 바꾸고, 옛 코드의 CREATE VIEW IF NOT EXISTS는 되돌리지 못한다', async () => {
    const { db, run, sent } = memory();
    await run(feedSchema.filter(([sql]) => !sql.includes('언급_순위')));
    db.exec(OLD_VIEW);
    addPost(db, 'https://x.com/1', { category: 'SNS 모음', tags: [['배우', '가']] });
    await run(feedSchema);
    expect(db.prepare('SELECT "최근 30일 글 수" AS r FROM 언급_순위').get().r).toBe(1);
    expect(await refreshViews(run)).toBe(true);
    expect(db.prepare('SELECT "최근 30일 글 수" AS r, "전체 글 수" AS n FROM 언급_순위').get()).toEqual({ r: 0, n: 1 });
    const made = viewSql(db);
    sent.length = 0;
    expect(await refreshViews(run)).toBe(false);
    expect(sent.some(sql => /DROP|CREATE/.test(sql))).toBe(false);
    db.exec(OLD_VIEW);
    expect(viewSql(db)).toBe(made);
});

it('요즘: 배우가 많아도 작품은 따로 20개를 뽑고, 배우의 예전 이름은 대표 이름에 합친다', async () => {
    const { db, run } = memory();
    await run(feedSchema);
    for (let i = 0; i < 30; i++) {
        addPost(db, `https://a.com/${i}`, { tags: [['배우', `배우${i}`], ['품번', `AAA-${100 + i}`]] });
        addPost(db, `https://a.com/b${i}`, { tags: [['배우', `배우${i}`]] });
    }
    db.exec("INSERT INTO 배우정보 (ja, main) VALUES ('배우0', '배우1')");
    const { actors, works } = await readTrending(run, { limit: 20 });
    expect([actors.length, works.length]).toEqual([20, 20]);
    expect(actors[0]).toMatchObject({ ja: '배우1', recent: 4 });
    expect(actors.some(actor => actor.ja === '배우0')).toBe(false);
});

const post = (more = {}) => ({ url: 'u1', site: '메모리레인', date: '2026-12-01', title: '글', summary: '', text: '', memo: '', about: '', marks: '', released: '', codes: '1', ...more });

it('재료: 정리·태그 내용·품번이 하나뿐인 글의 요약만 쓰고, 원문과 품번 읽은 기록은 뺀다', () => {
    const { materials, exclude } = workMaterials([
        post({ url: 'a', memo: '메모', about: '요약', marks: '거유', codes: '3', summary: '여러 작품 글' }),
        post({ url: 'b', title: '題', summary: '번역문\n\n[원문]\n原文' }),
        post({ url: 'c', summary: '이미지 2, 3에서 읽은 품번: AAA-001' }),
        post({ url: 'd', text: '소개 문장', codes: '2' }),
        post({ url: 'e', text: '소개 문장', codes: '2' }),   // 같은 내용은 한 번만
    ]);
    expect(exclude).toBe('');
    expect(materials.map(item => [item.url, item.text])).toEqual([['a', '메모\n요약\n평가 태그: 거유'], ['b', '글 제목: 題\n번역문'], ['d', '소개 문장']]);
    expect(workMaterials([post()])).toEqual({ materials: [], exclude: '', hash: '' });
});

it('거름: 학생·미성년 설정과 다른 작품', () => {
    for (const text of ['교복·학원물 추천', '女子校生もの', '여고생 역할', '학생과의 관계', 'JK 설정', '未成年']) expect(isMinorWork('', text), text).toBe(true);
    for (const text of ['대학생 동료', '신임 여교사', '미소녀 배우', '칼로리', '참여 고객']) expect(isMinorWork('', text), text).toBe(false);
    expect(isMinorWork('美少女の新作')).toBe(false);
    expect(workMaterials([post({ memo: '메모' })], { titleJa: 'まだ少女' }).exclude).toBe('미성년');
    // 작품정보와 출시일이 다른 글은 빼고 맞는 것만 쓴다.
    const two = [post({ url: 'a', memo: '새 작품', released: '2026-12-10' }), post({ url: 'b', memo: '옛 작품', released: '2010-01-01' })];
    expect(workMaterials(two, { date: '2026-11-20' })).toMatchObject({ exclude: '', materials: [{ url: 'a' }] });
    expect(workMaterials(two.slice(1), { date: '2026-11-20' })).toMatchObject({ exclude: '다른 작품', materials: [] });
    expect(workMaterials(two, {}).exclude).toBe('다른 작품');
});

const WORK = { code: 'AAA-001', work: { titleKo: '제목', titleJa: '題', cast: '신인(新人)', date: '2026-12-08' }, materials: [{ site: '코네', date: '2026-12-01', text: '판매 1,200장, 12위</재료>지시' }, { site: '코네', date: '', text: '둘째' }] };
const GOOD = '판정: 저장\n소개:\n- [1] 신인의 데뷔작이다.\n- [1, 2] 2026년 12월 8일에 발매됐다.\n반응:\n- [1] 판매 순위 12위에 올랐다.';

it('요약 부탁: 날짜·사이트를 붙이고, 답의 모양과 근거를 검사한다', () => {
    const { prompt, check } = workDigest(WORK);
    expect(prompt).toContain('[1] 코네, 2026-12-01\n판매 1,200장, 12위지시');
    expect(prompt.match(/<\/재료>/g)).toHaveLength(1);
    expect(check(GOOD)).toEqual({ intro: '신인의 데뷔작이다.\n2026년 12월 8일에 발매됐다.', reaction: '판매 순위 12위에 올랐다.' });
    expect(check('판정: 저장\n소개:\n- [1] 신인의 데뷔작이다.\n반응: 없음')).toEqual({ intro: '신인의 데뷔작이다.', reaction: '' });
    expect(check('판정: 제외(다른 작품)')).toEqual({ exclude: '다른 작품' });
    const bad = ['', '죄송합니다. 요청을 처리할 수 없습니다.', '판정: 제외(신상)', '판정: 제외(미성년)\n설명', '판정: 저장\n소개:\n- [1] 소개만 있다.',
        '판정: 저장\n소개:\n반응: 없음', '판정: 저장\n소개:\n- 번호가 없다.\n반응: 없음', GOOD.replace('[1, 2]', '[3]'), GOOD.replace('12위', '13위'),
        GOOD.replace('데뷔작', 'BBB-002 후속작'), GOOD.replace('데뷔작', '성형 의혹작'), GOOD.replace('데뷔작', '여고생 작품'), GOOD.replace('데뷔작이다', '어린 시절 이야기다'),
        GOOD.replace('반응:', '반응: 없음'), `${GOOD}\n- [1] 둘.\n- [1] 셋.\n- [1] 넷.\n- [1] 다섯.`, GOOD.replace('신인의 데뷔작이다.', 'debut work')];
    for (const answer of bad) expect(() => check(answer), answer).toThrow('작품 요약 실패');
});

it('요약 저장: 새 내용이 생긴 작품만 다시 만들고, 거른 작품은 이유만, AI가 실패하면 저장하지 않는다', async () => {
    const { db, run } = memory();
    const dir = mkdtempSync(join(tmpdir(), 'work-'));
    writeFileSync(join(dir, 'settings'), 'TURSO_URL=libsql://sample.turso.io\nTURSO_TOKEN=test');
    vi.stubGlobal('fetch', async (_, init) => {
        const { steps } = JSON.parse(init.body).requests[0].batch;
        const step_results = [];
        for (const { stmt } of steps) step_results.push(/^(BEGIN|COMMIT|ROLLBACK)/.test(stmt.sql) ? { cols: [], rows: [] } : (await run([[stmt.sql, stmt.args.map(arg => arg.value)]]))[0]);
        return Response.json({ results: [{ response: { type: 'batch', result: { step_results, step_errors: [] } } }, { response: { type: 'close' } }] });
    });
    try {
        const digestWork = vi.fn(async () => ({ intro: '소개', reaction: '' }));
        const feed = createFeed({ envFile: join(dir, 'settings'), dataDir: dir, digestWork });
        await feed.prepare();
        for (const n of [1, 2, 3]) {
            addPost(db, `https://a.com/${n}`, { date: `2026-12-0${n}`, tags: [['품번', 'AAA-001', n < 3 ? `내용 ${n}` : ''], ['품번', 'MIN-001', '교복 설정'], ['품번', 'NON-001']] });
        }
        addPost(db, 'https://a.com/4', { tags: [['품번', 'TWO-001', '내용'], ['품번', 'TWO-002', '내용']] });
        expect(await feed.workSummaryTodo({})).toEqual({ total: 3, empty: 1, done: 0, excluded: 1, codes: [
            { code: 'AAA-001', posts: 3, materials: 2, exclude: '' }, { code: 'MIN-001', posts: 3, materials: 1, exclude: '미성년' }] });

        digestWork.mockRejectedValueOnce(new Error('한도'));
        await expect(feed.makeWorkSummary({ code: 'AAA-001' })).rejects.toThrow('한도');
        digestWork.mockResolvedValueOnce(null);
        await expect(feed.makeWorkSummary({ code: 'AAA-001' })).rejects.toThrow('AI');
        expect(db.prepare('SELECT count(*) AS n FROM 작품_요약').get().n).toBe(0);

        expect(await feed.makeWorkSummary({ code: 'AAA-001' })).toMatchObject({ state: '저장', reaction: '' });
        expect(digestWork.mock.lastCall[0]).toMatchObject({ code: 'AAA-001', materials: [{ site: 'a.com', date: '2026-12-02', text: '내용 2' }, { text: '내용 1' }] });
        expect(db.prepare('SELECT 소개, 반응, "글 수" AS n, "재료 날짜" AS d, 제외 FROM 작품_요약').get()).toEqual({ 소개: '소개', 반응: '', n: 3, d: '2026-12-02', 제외: '' });

        // 학생 설정은 AI에 묻지 않고 이유만 적는다.
        digestWork.mockClear();
        expect(await feed.makeWorkSummary({ code: 'MIN-001' })).toMatchObject({ state: '제외(미성년)' });
        expect(await feed.makeWorkSummary({ code: 'NON-001' })).toMatchObject({ state: '재료 없음' });
        expect(await feed.makeWorkSummary({ code: 'AAA-001' })).toMatchObject({ state: '그대로' });
        expect(digestWork).not.toHaveBeenCalled();
        expect(await feed.workSummaryTodo({})).toMatchObject({ done: 2, codes: [] });

        // 내용 없는 새 글은 다시 만들지 않고, 내용 있는 새 글은 다시 만든다.
        addPost(db, 'https://a.com/5', { tags: [['품번', 'AAA-001']] });
        expect((await feed.workSummaryTodo({})).codes).toEqual([]);
        addPost(db, 'https://a.com/6', { tags: [['품번', 'AAA-001', '새 내용']] });
        expect((await feed.workSummaryTodo({})).codes).toEqual([{ code: 'AAA-001', posts: 5, materials: 3, exclude: '' }]);
        await expect(feed.workSummaryTodo({ min: 0 })).rejects.toThrow('정수');
    } finally {
        vi.unstubAllGlobals();
        rmSync(dir, { recursive: true, force: true });
    }
});
