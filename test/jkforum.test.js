import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createFeed } from '../web/feed.js';
import { collectorOf } from '../web/feed-sites.js';
import { FORUMS, jkforumScreen } from '../web/forum-sites.js';
import { jkforumActors, jkforumCodes, jkforumDate, jkforumPageUrl, jkforumPostUrl, parseJkforumList, parseJkforumPost, translateJkforum } from '../web/jkforum.js';

const LIST = 'https://jkforum.net/p/type-535-640.html?orderby=dateline&page=1';
const POST = 'https://jkforum.net/p/thread-111-1-1.html';
const NOW = new Date('2026-12-19T01:00:00Z');   // 한국 시각 10:00

// 실제 글의 구조만 남긴 본문
const page = (body, { title = '「山田花子」新作介紹', time = '前天21:55' } = {}) => `<main>
    <h1><a href="/p/type-535-640.html"><span>[最新作品]</span></a><span>${title}</span></h1>
    <div><span>${time}</span><span>編輯於 2026-12-18 16:42</span><div>1,326人已讀 </div></div>
    <div class="thread-content"><div class="jkf-editor-viewer content-dom">${body}</div></div>
    <div id="comment-1"><img src="/avatar/9"><p>댓글 ZZZ-999<img src="/sticker/1" sticker="true"></p></div>
    <button id="business_card_1_author_card_1"><img src="/avatar/1"></button><button id="business_card_1_author_card_2">글쓴이</button></main>`;
const BODY = `<p><img src="/attachment/1" loading="lazy"></p><p>今天介紹「山田花子」，F罩杯，3P場面。</p>
    <p><img data-src="/attachment/2" src="data:image/gif;base64,AA"></p><p><img src="/attachment/1"></p>
    <p><a href="https://ad.example.com/"><img src="/attachment/9"></a><img src="/sticker/5" sticker="true"></p>
    <iframe src="https://av.example.com/embed/1"></iframe>
    <p>【作品資訊】</p><p>女優：&nbsp;山田花子</p><p>作品名稱：🔗&nbsp;<a href="https://av.example.com/watch/1">テスト作品</a></p>
    <p>發行日期：2026/12/8</p><p>番號：ABCD-123</p>
    <p>下載：https://files.example.com/a.zip</p><p>解壓密碼：secret</p>
    <p>立即登入 <a href="https://av.example.com/">▶▶▶ JKF AV+</a></p><p>文/글쓴이</p><p>山田花子：AV+作品集</p><p>山田花子：<a href="https://x.com/a">X</a></p><p>山田花子：instagram</p>
    <p>據說曾經是童星演員，</p><p>胸部便不斷發育，</p>
    <blockquote><p>推薦文章</p><p>▶ <a href="thread-222-1-1.html">다른 글 XYZ-456</a></p></blockquote>`;

it('목록: 글 주소·제목과 마지막 쪽, 수집 대상 주소', () => {
    const html = `<a href="/p/thread-111-1-1.html"><h2><span>첫 글</span></h2></a><a href="/p/thread-111-2-1.html"><h2>첫 글</h2></a>
        <a href="/p/thread-222-1-1.html"><h2>둘째 글</h2></a><a href="/p/thread-333-1-1.html">제목 없는 링크</a>
        <a href="/p/type-535-640.html?orderby=dateline&amp;page=13">13</a><a href="/p/type-535-638.html?orderby=dateline&amp;page=90">다른 분류</a>`;
    expect(parseJkforumList(html, LIST)).toEqual({
        urls: [POST, 'https://jkforum.net/p/thread-222-1-1.html'], titles: [[POST, '첫 글'], ['https://jkforum.net/p/thread-222-1-1.html', '둘째 글']], lastPage: 13,
    });
    expect(jkforumPageUrl(LIST, 3)).toBe(LIST.replace('page=1', 'page=3'));
    expect(jkforumPostUrl('https://example.com/p/thread-1-1-1.html')).toBe('');
    expect([LIST, POST, 'https://www.jkforum.net/p/type-535-640.html'].map(collectorOf)).toEqual(['blog', 'blog', 'blog']);
    expect(['https://jkforum.net/p/type-535-638.html', 'https://jkforum.net/api/x'].map(collectorOf)).toEqual(['', '']);
});

it('글: 제목·작성일·작성자·품번·배우·출시일과 본문 사진을 읽고, 광고·다운로드·비밀번호·다른 글 추천은 버린다', () => {
    const post = parseJkforumPost(page(BODY), new Set(), NOW);
    expect(post).toMatchObject({
        title: '「山田花子」新作介紹', date: '2026-12-17 21:55', author: '글쓴이', category: '最新作品', views: 1326, codes: ['ABCD-123'],
        actors: [{ ja: '山田花子', ko: '' }], works: [{ code: 'ABCD-123', actors: [], date: '2026-12-08', maker: '' }],
        images: ['https://jkforum.net/attachment/1', 'https://jkforum.net/attachment/2'], videos: [],
    });
    expect(post.text).toBe('今天介紹「山田花子」，F罩杯，3P場面。\n【作品資訊】\n女優： 山田花子\n作品名稱： テスト作品\n發行日期：2026/12/8\n番號：ABCD-123');
    expect(() => parseJkforumPost('<h1>登入</h1>')).toThrow('본문을 찾지 못했습니다');
});

it('품번: 番號 줄을 먼저 쓰고, 치수·罩杯는 품번으로 보지 않는다', () => {
    expect(jkforumCodes('', '番號：SNOS-00299')).toEqual(['SNOS-299']);
    expect(jkforumCodes('', '番　號：SNOS-472\nB75-W52-H88 ABC-001')).toEqual(['SNOS-472']);
    expect(jkforumCodes('', '(番號：CAWB-093)')).toEqual(['CAWB-093']);
    expect(jkforumCodes('', '番號：T28-650、300MIUM-161')).toEqual(['T28-650', '300MIUM-161']);
    expect(jkforumCodes('173cm G奶 23歲', '三圍：B75(C罩杯) / W52 / H88 cm\n出道 2024-10 月')).toEqual([]);
    expect(jkforumCodes('IPX-811 介紹', '')).toEqual(['IPX-811']);
});

it('배우: 이름 줄만 믿고, 번체 표기는 DB 이름이나 괄호의 일본어 표기로 맞춘다', () => {
    const ja = (text, known = [], title = '') => jkforumActors(title, text, new Set(known)).map(actor => actor.ja);
    expect(ja('女優名：兒玉七海', ['児玉七海'])).toEqual(['児玉七海']);
    expect(ja('「兒玉七海（児玉七海）」\n女優名：兒玉七海')).toEqual(['児玉七海']);
    expect(ja('女優：山田花子、三咲まゆ')).toEqual(['山田花子', '三咲まゆ']);
    expect(ja('女優：多位女優')).toEqual([]);
    // 이름 줄이 없으면 「」 안에서 아는 이름만 찾는다.
    expect(ja('介紹「山田花子」與「超誘惑美人」', ['山田花子'])).toEqual(['山田花子']);
    expect(ja('介紹「山田花子」')).toEqual([]);
});

it('작성일: 정확한 시각, 어제·그제, N일 전', () => {
    const date = text => jkforumDate(text, NOW);
    expect(['2026-12-05 10:00', '前天21:55', '昨天9:05', '3小時前', '12小時前', '5天前', '剛剛', '編輯於 2026-12-07 16:42'].map(date))
        .toEqual(['2026-12-05 10:00', '2026-12-17 21:55', '2026-12-18 09:05', '2026-12-19', '2026-12-18', '2026-12-14', '2026-12-19', '']);
});

it('미성년자 관련 글은 제목이나 본문으로 거른다', () => {
    for (const title of ['女高中生', '國中生', '修學旅行', '現役JK', '女子校生', '未成年', '社團學妹', '部活後的更衣室', '夏季集訓', '球隊經理', '球隊女經理']) expect([title, jkforumScreen(POST, title)]).toEqual([title, '미성년자 관련 글']);
    expect(jkforumScreen(POST, '新作介紹', null, '作品名稱：女子高生')).toBe('미성년자 관련 글');
    for (const title of ['20歲現役女大生', 'JKF AV+ 介紹', '美少女出道', '女經理與部下出差', '業務部經理', '經紀公司經理人']) expect([title, jkforumScreen(POST, title)]).toEqual([title, '']);
});

it('본문 번역: 거절하거나 품번이 빠진 답이면 다음 AI로 넘어간다', async () => {
    const post = { title: '新作介紹', text: '番號：ABCD-123', codes: ['ABCD-123'] };
    const good = '신작 소개\n품번: ABCD-123';
    const calls = [];
    const run = answer => async (prompt) => { calls.push(prompt); if (answer instanceof Error) throw answer; return answer; };
    expect(await translateJkforum(post, ['', run(new Error('한도')), run('죄송합니다.'), run('신작 소개 글의 품번 없는 번역'), run(good), run('부르지 않음')])).toBe(good);
    expect(calls).toHaveLength(4);
    expect(calls[0]).toContain('新作介紹\n番號：ABCD-123');
    await expect(translateJkforum(post, [run(new Error('한도'))])).rejects.toThrow('JKF 본문 번역 실패: 한도');
    await expect(translateJkforum(post, [])).rejects.toThrow('AI CLI가 없습니다');
});

// 아래는 web/feed.js collectBlog로 저장까지(메모리 DB, 네트워크 없음)
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
let dir, db;
afterEach(() => {
    vi.unstubAllGlobals();
    db?.close();
    db = null;
    if (dir) rmSync(dir, { recursive: true, force: true });
});

function tursoBatch({ steps }) {
    const value = v => (v === null ? { type: 'null' } : { type: typeof v === 'number' ? 'integer' : 'text', value: String(v) });
    const step_results = Array(steps.length).fill(null), step_errors = Array(steps.length).fill(null);
    const matches = cond => ({
        ok: () => !!step_results[cond.step], error: () => !!step_errors[cond.step], not: () => !matches(cond.cond),
        and: () => cond.conds.every(matches), or: () => cond.conds.some(matches), is_autocommit: () => !db.isTransaction,
    })[cond.type]();
    steps.forEach(({ condition, stmt }, i) => {
        if (condition && !matches(condition)) return;
        try {
            const query = db.prepare(stmt.sql), args = stmt.args.map(arg => arg.value), cols = query.columns().map(col => ({ name: col.name }));
            step_results[i] = { cols, rows: cols.length ? query.all(...args).map(row => Object.values(row).map(value)) : (query.run(...args), []), affected_row_count: 0 };
        } catch (err) {
            step_errors[i] = { message: err.message };
        }
    });
    return { step_results, step_errors };
}

it('수집: 목록에서 거른 글은 열지 않고, 번역과 원문을 함께 저장하고, 사진은 이미지 서버로 한 번 넘긴 것만 받는다', async () => {
    dir = mkdtempSync(join(tmpdir(), 'jkf-'));
    writeFileSync(join(dir, 'settings'), 'TURSO_URL=libsql://sample.turso.io\nTURSO_TOKEN=test');
    db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT, main TEXT); CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, 배우 TEXT, 발매일 TEXT)');
    vi.stubGlobal('fetch', vi.fn(async (address, init) => {
        if (address === 'https://sample.turso.io/v3/pipeline') {
            const [request, close] = JSON.parse(init.body).requests;
            return Response.json({ results: [{ response: { type: request.type, result: tursoBatch(request.batch) } }, { response: close }] });
        }
        const n = address.match(/^https:\/\/jkforum\.net\/attachment\/(\d+)$/)?.[1];
        if (n === '3') return new Response(null, { status: 302, headers: { location: 'https://evil.example.com/3.jpg' } });
        if (n) return new Response(null, { status: 302, headers: { location: `https://cdn1.mymyatt.net/${n}.jpg` } });
        if (address.startsWith('https://cdn1.mymyatt.net/')) return new Response(`사진 ${address}`.padEnd(40), { headers: { 'content-type': 'image/jpeg' } });
        throw new Error(`예상하지 못한 주소 ${address}`);
    }));
    const opened = [];
    const list = `<a href="/p/thread-111-1-1.html"><h2>「山田花子」新作介紹</h2></a><a href="/p/thread-222-1-1.html"><h2>女高中生</h2></a>`;
    const fetchPage = async (url, ready) => { opened.push([url, ready]); return url === LIST ? list : page(`${BODY}<p><img src="/attachment/3"></p>`); };
    const translatePost = vi.fn(async () => '신작 소개\n번역한 본문 ABCD-123');
    const site = FORUMS['jkforum.net'], wait = site.wait;
    expect(wait).toBeGreaterThanOrEqual(12000);
    site.wait = 0;
    try {
        const feed = createFeed({ envFile: join(dir, 'settings'), fetchPage, dataDir: dir, translatePost });
        const result = await feed.collect({ url: LIST });
        expect(result).toMatchObject({ read: 1, failed: [], filtered: [{ title: '女高中生', reason: '미성년자 관련 글' }], media: [{ saved: 2, failed: 1, clips: 0 }] });
    } finally {
        site.wait = wait;
    }
    expect(opened).toEqual([[LIST, site.ready.list], [POST, site.ready.post]]);
    const row = db.prepare('SELECT * FROM 게시글').get();
    expect(row).toMatchObject({ 주소: POST, 작성자: '글쓴이', 상태: '읽음', '이미지 수': 2, '대표 이미지': 'feed/jkforum.net/thread-111-1-1.html/1.jpg' });
    expect(row.요약).toMatch(/^신작 소개\n번역한 본문 ABCD-123\n\n\[원문\]\n「山田花子」新作介紹\n今天介紹/);
    expect(row.요약).not.toMatch(/secret|https?:|JKF AV/);
    expect(db.prepare('SELECT 종류, 값 FROM 게시글_태그 ORDER BY 종류').all().map(tag => ({ ...tag }))).toEqual([{ 종류: '배우', 값: '山田花子' }, { 종류: '품번', 값: 'ABCD-123' }]);
    expect(readdirSync(join(dir, 'feed/jkforum.net/thread-111-1-1.html')).sort()).toEqual(['1.jpg', '2.jpg']);
});
