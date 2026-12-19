import { afterEach, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { createRequire } from 'node:module';
import { createFeed } from '../web/feed.js';
import { feedSchema } from '../web/feed-schema.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const url = 'https://kone.gg/s/pornvideo?q=title%3Altx';

function fakeTurso(db) {
    const value = (v) => (v === null ? { type: 'null' } : typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) });
    function execute(statement) {
        const stmt = db.prepare(statement.sql);
        const args = statement.args.map(arg => arg.value);
        const cols = stmt.columns().map(col => ({ name: col.name, decltype: col.type }));
        const rows = cols.length ? stmt.all(...args).map(row => Object.values(row).map(value)) : (stmt.run(...args), []);
        return { cols, rows, affected_row_count: 0 };
    }
    function batch({ steps }) {
        const step_results = Array(steps.length).fill(null);
        const step_errors = Array(steps.length).fill(null);
        function matches(cond) {
            switch (cond.type) {
                case 'ok': return !!step_results[cond.step];
                case 'error': return !!step_errors[cond.step];
                case 'not': return !matches(cond.cond);
                case 'and': return cond.conds.every(matches);
                case 'or': return cond.conds.some(matches);
                case 'is_autocommit': return !db.isTransaction;
                default: throw new Error('알 수 없는 조건');
            }
        }
        steps.forEach(({ condition, stmt }, i) => {
            if (condition && !matches(condition)) return;
            try {
                step_results[i] = execute(stmt);
            } catch (err) {
                step_errors[i] = { message: err.message };
            }
        });
        return { step_results, step_errors };
    }
    return vi.fn(async (target, init) => {
        if (target !== 'https://sample.turso.io/v3/pipeline' || init.headers.Authorization !== 'Bearer test') {
            return new Response('', { status: 401 });
        }
        const [request, close] = JSON.parse(init.body).requests;
        const result = batch(request.batch);
        return Response.json({ results: [
            { response: { type: request.type, result } }, { response: close },
        ] });
    });
}

const row = (id, title, category = 'AV') => `<a href="/s/pornvideo/${id.repeat(22)}?q=x">
    <div class="hidden md:block"><div title="${title}" class="md:grid">
        <div>${category}</div><div>${title}</div><div>작성자</div><div>12:30</div><div>5</div><div>2</div>
    </div></div></a>`;

let dir, db;
afterEach(() => {
    vi.unstubAllGlobals();
    db?.close();
    db = null;
    if (dir) rmSync(dir, { recursive: true, force: true });
});

function setup(fetchPage, settings = 'TURSO_URL=libsql://sample.turso.io\nTURSO_TOKEN=test', describeWork, summarize, react, names = {}) {
    dir = mkdtempSync(join(tmpdir(), 'feed-'));
    const envFile = join(dir, 'settings');
    writeFileSync(envFile, settings);
    db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT, main TEXT)');
    vi.stubGlobal('fetch', fakeTurso(db));
    return createFeed({ envFile, fetchPage, dataDir: dir, backupDir: join(dir, 'backup'), describeWork, summarize, react, ...names });
}

it('공지와 중복을 빼고 새 글에만 태그를 붙인다', async () => {
    const html = row('a', '공지', '🔔공지') + row('b', 'LTX MIDE 594 + STARS-147') + row('c', '기타');
    const fetchPage = vi.fn().mockResolvedValue(html);
    const { collectPage } = setup(fetchPage);
    expect(await collectPage({ url })).toMatchObject({
        page: 1, lastPage: 1, found: 2, added: 2, skipped: 0, newOnPage: [{ category: 'AV' }, { title: '기타' }],
    });
    expect(fetchPage).toHaveBeenCalledWith(url + '&p=1', 'a[href="/saved"], a[href*="/account/signin"]');
    expect(await collectPage({ url })).toMatchObject({ added: 0, skipped: 2, newOnPage: [] });
    fetchPage.mockResolvedValue(row('d', 'ltx   mide 594 + stars-147') + row('c', 'LTX KTB-104'));
    expect(await collectPage({ url, page: 2 })).toMatchObject({ added: 0, skipped: 2 });
    expect(db.prepare('SELECT 종류, 값 FROM 게시글_태그 ORDER BY 값').all()).toEqual([
        { 종류: '품번', 값: 'MIDE-594' }, { 종류: '품번', 값: 'STARS-147' },
    ]);
    expect(db.prepare('SELECT 제목, 상태 FROM 게시글 ORDER BY 주소').all()).toEqual([
        { 제목: 'LTX MIDE 594 + STARS-147', 상태: '새 글' }, { 제목: '기타', 상태: '새 글' },
    ]);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(db.prepare('SELECT 품번, 속성 FROM 품번_속성 ORDER BY 품번').all()).toEqual([
        { 품번: 'MIDE-594', 속성: 'LTX' }, { 품번: 'STARS-147', 속성: 'LTX' },
    ]);
});

it('태그 저장 실패 시 페이지 전체를 되돌린다', async () => {
    const { collectPage } = setup(async () => row('a', '글') + row('b', 'LTX ABC-123'));
    db.exec('CREATE TABLE 게시글_태그 ("게시글 주소" TEXT, 종류 TEXT, 값 TEXT CHECK (0))');
    await expect(collectPage({ url })).rejects.toThrow(/CHECK/);
    expect(db.isTransaction).toBe(false);
    expect(db.prepare('SELECT count(*) AS n FROM 게시글').get()).toEqual({ n: 0 });
});

it('로그인 요청을 전달한다', async () => {
    const { collectPage } = setup(async () => '');
    await expect(collectPage({ url })).rejects.toMatchObject({ site: 'kone' });
});

it('주소와 설정을 먼저 검사한다', async () => {
    const fetchPage = vi.fn();
    const { collectPage } = setup(fetchPage, '');
    await expect(collectPage({ url })).rejects.toThrow(/TURSO_URL/);
    await expect(collectPage({ url: 'https://kone.gg.example/' })).rejects.toThrow(/주소/);
    await expect(collectPage({ url, page: 0 })).rejects.toThrow(/페이지/);
    expect(fetchPage).not.toHaveBeenCalled();
});

it('한글 띄어쓰기와 일본어 별명을 대표 이름으로 합친다', async () => {
    const { collectPage } = setup(async () => row('a', '야마기시아야카 山岸逢花') +
        row('b', '야마 기시 아야카'.normalize('NFD')) + row('c', '別名') + row('d', '가나'));
    db.exec(`INSERT INTO 배우정보 VALUES ('山岸逢花','야마기시 아야카',NULL), ('別名','','山岸逢花'), ('短','가나','')`);
    await collectPage({ url });
    expect(db.prepare("SELECT 값 FROM 게시글_태그 WHERE 종류='배우'").all()).toEqual(Array(3).fill({ 값: '山岸逢花' }));
});

it('본문 이미지를 모두 시도하고 각 품번에 백업한 뒤 읽은 글은 건너뛴다', async () => {
    const id = 'a'.repeat(22);
    const address = 'https://kone.gg/s/pornvideo/' + id;
    const imgs = Array.from({ length: 21 }, (_, i) => `<img src="https://gimel.mittere.io/${i}?v=x">`).join('');
    const fetchPage = vi.fn().mockResolvedValue(`<article><header><h1>ltx ABC-123 DEF-456</h1></header>${imgs}</article>`);
    const { collectPost } = setup(fetchPage);
    const turso = fetch;
    const image = vi.fn(async src => {
        const n = Number(new URL(src).pathname.slice(1));
        const type = ['image/webp', 'text/html', 'image/jpeg'][n];
        return new Response(new Uint8Array([1, n]), { headers: { 'Content-Type': type || 'text/plain' } });
    });
    vi.stubGlobal('fetch', (src, init) => src.startsWith('https://gimel.') ? image(src, init) : turso(src, init));
    await expect(collectPost({ url: 'https://example.org/s/pornvideo/' + id })).rejects.toThrow(/주소/);
    expect(await collectPost({ url: address + '?q=x' })).toEqual({
        url: address, images: 21, saved: 2, failed: 19, codes: ['ABC-123', 'DEF-456'], actors: [],
    });
    for (const [name, n] of [['1.webp', 0], ['3.jpg', 2]]) {
        expect(readFileSync(join(dir, 'feed', 'kone.gg', id, name))).toEqual(Buffer.from([1, n]));
        for (const code of ['ABC-123', 'DEF-456']) {
            expect(readFileSync(join(dir, 'backup', code, `kone_${id}_${name}`))).toEqual(Buffer.from([1, n]));
        }
    }
    expect(db.prepare('SELECT * FROM 게시글').get()).toMatchObject({
        '대표 이미지': `feed/kone.gg/${id}/1.webp`, '이미지 수': 2, '읽은 날': expect.stringMatching(/^20/), 상태: '읽음',
    });
    expect(await collectPost({ url: address })).toMatchObject({ saved: 0, images: 2 });
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(image).toHaveBeenCalledTimes(21);
    // 다시 읽어도 이미 받은 원본(2개)은 받지 않는다.
    await collectPost({ url: address, again: true });
    expect(image).toHaveBeenCalledTimes(40);
    expect(db.prepare('SELECT "원본 주소", "원본 파일명", 크기, 형식, 경로 FROM 이미지 ORDER BY 경로').all()).toEqual([
        { '원본 주소': 'https://gimel.mittere.io/0', '원본 파일명': '0', 크기: 2, 형식: 'webp', 경로: posix.join('feed', 'kone.gg', id, '1.webp') },
        { '원본 주소': 'https://gimel.mittere.io/2', '원본 파일명': '2', 크기: 2, 형식: 'jpg', 경로: posix.join('feed', 'kone.gg', id, '3.jpg') },
    ]);
});

it('이미지를 받다 끊기면 다시 받고, 공유 기간으로 계산한 만료일을 저장한다', async () => {
    const id = 'e'.repeat(22);
    const fetchPage = vi.fn().mockResolvedValue(`<main><header><h1>ABC-123</h1><time>12. 16. 20:09</time></header>
        <div class="article-prose"><img src="https://gimel.mittere.io/a"><p>${'A'.repeat(68)}</p><p>14일</p></div></main>`);
    const { collectPost } = setup(fetchPage);
    const turso = fetch;
    const image = vi.fn()
        .mockRejectedValueOnce(new Error('끊김'))
        .mockResolvedValueOnce(new Response('', { status: 503 }))
        .mockResolvedValue(new Response('png', { headers: { 'Content-Type': 'image/png' } }));
    vi.stubGlobal('fetch', (src, init) => (src.startsWith('https://gimel.') ? image(src, init) : turso(src, init)));
    expect(await collectPost({ url: 'https://kone.gg/s/pornvideo/' + id })).toMatchObject({ saved: 1, failed: 0 });
    expect(image).toHaveBeenCalledTimes(3);
    expect(db.prepare('SELECT 만료일 FROM 게시글').get().만료일).toMatch(/^20\d\d-12-30$/);
});

it('원본 주소가 달라도 내용이 같은 이미지는 한 번만 저장한다', async () => {
    const id = 'c'.repeat(22);
    const fetchPage = vi.fn().mockResolvedValue(`<article><header><h1>ABC-123</h1></header>
        <img src="https://gimel.mittere.io/a?v=1"><img src="https://gimel.mittere.io/b?v=1"></article>`);
    const { collectPost } = setup(fetchPage);
    const turso = fetch;
    vi.stubGlobal('fetch', (src, init) => (src.startsWith('https://gimel.')
        ? new Response(new Uint8Array([9, 9]), { headers: { 'Content-Type': 'image/png' } }) : turso(src, init)));
    expect(await collectPost({ url: 'https://kone.gg/s/pornvideo/' + id })).toMatchObject({ saved: 2 });
    expect(readdirSync(join(dir, 'feed', 'kone.gg', id))).toEqual(['1.png']);
    expect(readdirSync(join(dir, 'backup', 'ABC-123'))).toEqual([`kone_${id}_1.png`]);
    expect(db.prepare('SELECT count(DISTINCT 해시) AS n, count(*) AS rows FROM 이미지').get()).toEqual({ n: 1, rows: 2 });
});

it('목록에서 찾은 품번 없는 글도 읽고 크기 제한을 넘긴 이미지는 제외한다', async () => {
    const id = 'b'.repeat(22);
    const fetchPage = vi.fn().mockResolvedValueOnce(row('b', '기타')).mockResolvedValue(`
        <main><header><h1>기타</h1></header><article>
        <img src="https://gimel.mittere.io/big"><img src="https://gimel.mittere.io/small"></article></main>`);
    const { collectPage, collectPost } = setup(fetchPage);
    await collectPage({ url });
    const turso = fetch;
    vi.stubGlobal('fetch', (src, init) => {
        if (!src.startsWith('https://gimel.')) return turso(src, init);
        return new Response('png', { headers: {
            'Content-Type': 'image/png', 'Content-Length': src.endsWith('big') ? '16000000' : '3',
        } });
    });
    expect(await collectPost({ url: 'https://kone.gg/s/pornvideo/' + id })).toMatchObject({ saved: 1, failed: 1 });
    expect(readFileSync(join(dir, 'backup', '_품번없음', `kone_${id}_2.png`), 'utf8')).toBe('png');
    expect(db.prepare('SELECT 상태 FROM 게시글').all()).toEqual([{ 상태: '읽음' }]);
});

it('품번 조회 결과로 작품정보와 배우정보의 빈 칸만 채우고 없는 배우를 더한다', async () => {
    const id = 'b'.repeat(22);
    const fetchPage = vi.fn().mockResolvedValue('<article><header><h1>[LTX] ABC-123 DEF-456 NOP-789</h1></header><img src="https://gimel.mittere.io/x?v=1"></article>');
    const describeWork = vi.fn(async code => ({
        'ABC-123': { titleJa: '新しい題', titleKo: '새 제목', date: '2025-01-02', cast: [{ ja: '新人', ko: '신인', sizes: 'B80(C컵)-W58-H84' }, { ja: '既存', ko: '', sizes: '' }] },
        'DEF-456': { titleJa: '題', titleKo: '', date: '', cast: [] },
    })[code] ?? (code === 'NOP-789' ? Promise.reject(new Error('조회 실패')) : null));
    const { collectPost } = setup(fetchPage, undefined, describeWork);
    db.exec(`DROP TABLE 배우정보;
        CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '',
            배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '', 쓰리사이즈 TEXT NOT NULL DEFAULT '');
        INSERT INTO 배우정보 (ja, ko) VALUES ('既存', '기존');
        INSERT INTO 작품정보 (품번, "한국어 제목") VALUES ('ABC-123', '직접 고친 제목');`);
    const turso = fetch;
    vi.stubGlobal('fetch', (src, init) => (src.startsWith('https://gimel.')
        ? new Response(new Uint8Array([3]), { headers: { 'Content-Type': 'image/webp' } }) : turso(src, init)));
    const result = await collectPost({ url: 'https://kone.gg/s/pornvideo/' + id });
    expect(result.works.map(work => work.code)).toEqual(['ABC-123', 'DEF-456']);
    // 글에 나온 배우마다 글의 첫 이미지를 대표 이미지로 둔다.
    // 같은 파일을 다시 저장하지 않고 글의 이미지를 가리킨다.
    const first = posix.join('feed', 'kone.gg', id, '1.webp');
    expect(db.prepare('SELECT ja, 종류, 경로 FROM 배우_이미지 ORDER BY ja').all()).toEqual([
        { ja: '新人', 종류: '글', 경로: first }, { ja: '既存', 종류: '글', 경로: first },
    ]);
    expect(readFileSync(join(dir, first))).toEqual(Buffer.from([3]));
    expect(db.prepare('SELECT * FROM 작품정보 ORDER BY 품번').all()).toEqual([
        { 품번: 'ABC-123', '한국어 제목': '직접 고친 제목', '일본어 제목': '新しい題', 배우: '신인(新人), 既存', 발매일: '2025-01-02', 쓰리사이즈: 'B80(C컵)-W58-H84' },
        { 품번: 'DEF-456', '한국어 제목': '', '일본어 제목': '題', 배우: '', 발매일: '', 쓰리사이즈: '' },
    ]);
    expect(db.prepare('SELECT ja, ko, sizes FROM 배우정보 ORDER BY ja').all()).toEqual([
        { ja: '新人', ko: '신인', sizes: 'B80(C컵)-W58-H84' }, { ja: '既存', ko: '기존', sizes: '' },
    ]);
    expect(db.prepare("SELECT 값 FROM 게시글_태그 WHERE 종류 = '배우' ORDER BY 값").all().map(row => row.값)).toEqual(['新人', '既存']);
});

it('kskjapan 분류의 모든 페이지 글에서 배우 프로필·SNS를 저장하고 언급 수를 센다', async () => {
    const ksk = 'https://blog.kskjapan-store.com';
    const post = (title, body) => `<html><head><meta property="article:published_time" content="2026-12-01T10:00:00+09:00">
        <meta property="article:section" content="랭킹"><meta property="og:image" content="${ksk}/wp-content/a.png"></head>
        <body><article><h1>${title}</h1><div class="entry-content">${body}</div></article></body></html>`;
    const pages = {
        [`${ksk}/ko/category/rankings-ko/`]: `<a href="${ksk}/ko/rankings-ko/a-ko/">a</a><a href="${ksk}/ko/category/rankings-ko/page/2/">2</a>`,
        [`${ksk}/ko/category/rankings-ko/page/2/`]: `<a href="${ksk}/ko/rankings-ko/b-ko/">b</a>`,
        [`${ksk}/ko/rankings-ko/a-ko/`]: post('11월 랭킹', `<h2>1위: 신인(新人/Shin Jin) (LINX 소속)</h2>
            <p>데뷔: 2026년 10월 1일 생년월일: 2004년 1월 2일 프로필: 160cm / B88(F)-W58-H86</p>
            <p>SNS: X @shin(https://x.com/shin) / Instagram @shin.ig(https://www.instagram.com/shin.ig/)</p>
            <blockquote class="twitter-tweet">https://twitter.com/shin/status/123456</blockquote>
            <h2>2위: 기존(既存/Ki Son)</h2><p>SSIS-001 출연. 신장 158cm, B80(C)-W55-H80.</p>`),
        [`${ksk}/ko/rankings-ko/b-ko/`]: post('기존(既存/Ki Son): 인터뷰', '<p>SSIS-001 이야기. 소속사는 ACT.</p>'),
    };
    const summarize = vi.fn(async text => `- 요약 ${text.length}`);
    const { collect } = setup(vi.fn(), undefined, undefined, summarize);
    db.exec(`DROP TABLE 배우정보;
        CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '',
            main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        INSERT INTO 배우정보 (ja, ko, sizes) VALUES ('既存', '기존 이름', 'B81(D컵)-W55-H80');`);
    const turso = fetch;
    vi.stubGlobal('fetch', async (src, init) => {
        if (src.startsWith(ksk + '/wp-content/')) return new Response(new Uint8Array([7]), { headers: { 'Content-Type': 'image/png' } });
        if (src.startsWith('https://cdn.syndication.twimg.com/tweet-result?id=123456')) return Response.json({
            mediaDetails: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p.jpg' }],
            user: { profile_image_url_https: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' },
        });
        if (src.startsWith('https://pbs.twimg.com/')) return new Response(new Uint8Array([src.includes('profile') ? 8 : 6]), { headers: { 'Content-Type': 'image/jpeg' } });
        if (src.startsWith(ksk)) return pages[src] ? new Response(pages[src]) : new Response('', { status: 404 });
        return turso(src, init);
    });
    await expect(collect({ url: 'https://example.org/ko/category/x/' })).rejects.toThrow(/목록 주소/);
    expect(await collect({ url: `${ksk}/ko/category/rankings-ko` })).toEqual({ found: 2, read: 2, skipped: 0, failed: [], empty: [], actors: 3, sns: 2 });
    expect(db.prepare('SELECT ja, ko, 데뷔일, 소속사, 생년월일, 키, 쓰리사이즈 FROM 배우정보_프로필 ORDER BY ja').all()).toEqual([
        { ja: '新人', ko: '신인', 데뷔일: '2026-10-01', 소속사: 'LINX', 생년월일: '2004-01-02', 키: '160cm', 쓰리사이즈: 'B88(F컵)-W58-H86' },
        { ja: '既存', ko: '기존', 데뷔일: '', 소속사: 'ACT', 생년월일: '', 키: '158cm', 쓰리사이즈: 'B80(C컵)-W55-H80' },
    ]);
    expect(db.prepare('SELECT ja, ko, sizes, 생년월일 FROM 배우정보 ORDER BY ja').all()).toEqual([
        { ja: '新人', ko: '신인', sizes: 'B88(F컵)-W58-H86', 생년월일: '2004-01-02' },
        { ja: '既存', ko: '기존 이름', sizes: 'B81(D컵)-W55-H80', 생년월일: '' },
    ]);
    expect(db.prepare('SELECT ja, 종류, 계정 FROM 배우정보_SNS ORDER BY 종류').all()).toEqual([
        { ja: '新人', 종류: 'Instagram', 계정: 'shin.ig' }, { ja: '新人', 종류: 'X', 계정: 'shin' },
    ]);
    expect(db.prepare('SELECT 요약, "대표 이미지" FROM 게시글 WHERE "글 ID" = ?').get('a-ko')).toEqual({
        // 두 글의 대표 이미지가 같은 파일이라 먼저 받은 글의 경로를 함께 쓴다.
        요약: expect.stringMatching(/^- 요약/), '대표 이미지': expect.stringMatching(/^feed\/blog\.kskjapan-store\.com\/[ab]-ko\/1\.png$/),
    });
    expect(db.prepare('SELECT 종류, 값, "전체 글 수", "사이트 수" FROM 언급_순위 ORDER BY 종류, 값').all()).toEqual([
        { 종류: '배우', 값: '新人', '전체 글 수': 1, '사이트 수': 1 }, { 종류: '배우', 값: '既存', '전체 글 수': 2, '사이트 수': 1 },
        { 종류: '품번', 값: 'SSIS-001', '전체 글 수': 2, '사이트 수': 1 },
    ]);
    expect(db.prepare('SELECT ja, 종류, 경로, "출처 주소" AS 출처 FROM 배우_이미지 ORDER BY ja, 종류').all()).toEqual([
        { ja: '新人', 종류: 'SNS', 경로: posix.join('feed', 'actors', '新人', 'blog.kskjapan-store.com_ko_rankings-ko_a-ko_.jpg'), 출처: `${ksk}/ko/rankings-ko/a-ko/` },
        { ja: '新人', 종류: '프로필', 경로: posix.join('feed', 'actors', '新人', 'profile.jpg'), 출처: '' },
        // 두 글의 대표 이미지가 같은 주소라 먼저 받은 파일을 쓴다.
        { ja: '既存', 종류: '글', 경로: expect.stringMatching(/^feed\/blog\.kskjapan-store\.com\/[ab]-ko\/1\.png$/), 출처: expect.stringContaining('/b-ko/') },
    ]);
    expect(readFileSync(join(dir, 'feed', 'actors', '新人', 'profile.jpg'))).toEqual(Buffer.from([8]));
    // 1쪽 글을 모두 읽었으므로 2쪽은 읽지 않는다. again이면 끝까지 읽는다.
    const asked = [];
    const before = fetch;
    vi.stubGlobal('fetch', (src, init) => { asked.push(src); return before(src, init); });
    expect(await collect({ url: `${ksk}/ko/category/rankings-ko/` })).toMatchObject({ found: 1, read: 0, skipped: 1 });
    expect(asked).not.toContain(`${ksk}/ko/category/rankings-ko/page/2/`);
    expect(await collect({ url: `${ksk}/ko/category/rankings-ko/`, again: true })).toMatchObject({ found: 2, read: 2 });
    expect(asked).toContain(`${ksk}/ko/category/rankings-ko/page/2/`);
    expect(summarize).toHaveBeenCalledTimes(4);
});

it('메모리레인 순위: 한국어명만 있는 배우는 아는 이름일 때만, 품번 순위는 품번으로 저장한다', async () => {
    const site = 'https://memory-lane.co.kr';
    const card = slug => `<article class="ml-archive-card"><h2 class="ml-archive-post-title"><a href="${site}/${slug}/">${slug}</a></h2></article>`;
    const post = (title, body) => `<meta property="article:published_time" content="2026-04-14T10:00:00+09:00"><h1>${title}</h1><div class="entry-content">${body}</div>`;
    const pages = {
        [`${site}/category/rank/`]: `<header class="ml-archive-header"><h1>AV 판매 순위</h1></header>` + card('quarter') + card('works'),
        [`${site}/quarter/`]: post('2026년 1분기 AV 시장 총결산', `<table><tr><td>100위</td><td>기존 배우</td><td>99위</td><td>모름</td></tr></table>
            <h4>1위 신인(Shin, 新人)</h4><ul><li>2025년 12월 데뷔</li></ul><p>평가</p>`),
        [`${site}/works/`]: post('2025년 AV 시장 총결산! 인기 품번', `<h5>2위 신인(Shin, 新人)</h5><ul><li>품번 : SNOS-008</li></ul><p>평</p><h5>1위 MIDA-039(가, 나)</h5><p>공동</p>`),
    };
    const { collect } = setup(vi.fn());
    db.exec(`DROP TABLE 배우정보;
        CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '',
            main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        INSERT INTO 배우정보 (ja, ko) VALUES ('既存', '기존 배우');`);
    const turso = fetch;
    vi.stubGlobal('fetch', async (src, init) => (src.startsWith(site) ? new Response(pages[src] ?? '', { status: pages[src] ? 200 : 404 }) : turso(src, init)));
    expect(await collect({ url: `${site}/category/rank/` })).toMatchObject({ found: 2, read: 2, failed: [], ranks: 4 });
    expect(db.prepare('SELECT 종류, 값, 순위, 출처, 기간 FROM 순위_기록 ORDER BY 종류, 순위').all()).toEqual([
        { 종류: '배우', 값: '新人', 순위: 1, 출처: '종합', 기간: '2026-1분기' }, { 종류: '배우', 값: '既存', 순위: 100, 출처: '종합', 기간: '2026-1분기' },
        { 종류: '품번', 값: 'MIDA-039', 순위: 1, 출처: '종합', 기간: '2025-연간' }, { 종류: '품번', 값: 'SNOS-008', 순위: 2, 출처: '종합', 기간: '2025-연간' },
    ]);
    expect(db.prepare('SELECT ja, 데뷔일 FROM 배우정보_프로필').all()).toEqual([{ ja: '新人', 데뷔일: '2025-12' }]);
});

it('메모리레인 일반 글: 품번·배우 태그와 프로필 빈 칸, 머리말을 저장한다', async () => {
    const site = 'https://memory-lane.co.kr';
    const pages = {
        [`${site}/category/new/`]: `<header class="ml-archive-header"><h1>신인소개</h1></header>
            <article class="ml-archive-card"><h2 class="ml-archive-post-title"><a href="${site}/rookie/">1월 신인</a></h2></article>`,
        [`${site}/rookie/`]: `<meta property="article:published_time" content="2026-12-07T10:00:00+09:00"><meta property="article:section" content="신인소개"><h1>1월 신인</h1><div class="entry-content"><p>머리말</p>
            <h2>히이라기 리츠(Ritsu Hiiragi, 柊りつ)</h2><table><tr><td>품번</td><td>MIDA-886</td></tr><tr><td>출시일</td><td>2027.01.05</td></tr><tr><td>소개</td><td>소개 글</td></tr></table></div>`,
    };
    const { collect } = setup(vi.fn());
    db.exec(`DROP TABLE 배우정보;
        CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '',
            main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');
        INSERT INTO 배우정보 (ja, ko, main) VALUES ('柊りつ', '직접 고친 이름', '대표');`);
    const turso = fetch;
    vi.stubGlobal('fetch', async (src, init) => (src.startsWith(site) ? new Response(pages[src] ?? '', { status: pages[src] ? 200 : 404 }) : turso(src, init)));
    expect(await collect({ url: `${site}/category/new/` })).toEqual({ found: 1, read: 1, skipped: 0, failed: [], empty: [], ranks: 0, gallery: 0, actors: 1 });
    expect(db.prepare('SELECT 종류, 값 FROM 게시글_태그 ORDER BY 종류').all()).toEqual([{ 종류: '배우', 값: '대표' }, { 종류: '품번', 값: 'MIDA-886' }]);
    expect(db.prepare('SELECT 분류, 요약, 상태, "글 날짜" FROM 게시글').all()).toEqual([{ 분류: '신인소개', 요약: '머리말', 상태: '읽음', '글 날짜': '2026-12-07' }]);
    expect(db.prepare('SELECT ja, ko, 데뷔일 FROM 배우정보_프로필').all()).toEqual([{ ja: '대표', ko: '히이라기 리츠', 데뷔일: '2027-01-05' }]);
    expect(db.prepare('SELECT ko FROM 배우정보').all()).toEqual([{ ko: '직접 고친 이름' }]);
    expect(db.prepare('SELECT 배우, 발매일 FROM 작품정보').all()).toEqual([{ 배우: '히이라기 리츠(柊りつ)', 발매일: '2027-01-05' }]);
    expect(db.prepare('SELECT 품번, ja FROM 작품_배우').all()).toEqual([{ 품번: 'MIDA-886', ja: '대표' }]);
});

it('메모리레인 글의 출시일·제작사·활동 기간·이전 예명을 남기고, 보관한 원문으로 다시 읽는다', async () => {
    const site = 'https://memory-lane.co.kr';
    const list = `${site}/category/new/`;
    const card = (path, title) => `<article class="ml-archive-card"><h2 class="ml-archive-post-title"><a href="${site}/${path}/">${title}</a></h2></article>`;
    const post = body => `<meta property="article:published_time" content="2026-12-07T10:00:00+09:00"><meta property="article:section" content="신인소개"><h1>글</h1><div class="entry-content"><p>머리말</p>${body}</div>`;
    const pages = {
        [list]: `<header class="ml-archive-header"><h1>신인소개</h1></header>${card('rookie', '1월 신인')}${card('talk', '잡담')}`,
        [`${site}/rookie/`]: post(`<h2>가나(Gana, 仮名)</h2><table><tr><td>품번</td><td>MIDA-886</td></tr><tr><td>출시일</td><td>2027.01.05</td></tr>
            <tr><td>제작</td><td>무디즈</td></tr></table>
            <h4>다라(Dara, 多良)</h4><ul><li>생년월일 : 1990-01-01</li><li>활동시기 : 2013 – 2022</li><li>이전 예명 : 마바(Maba, 馬場)</li></ul>`),
        [`${site}/talk/`]: post('<p>배우 이야기가 없는 글</p>'),
    };
    const { collect } = setup(vi.fn());
    db.exec(`CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');
        DROP TABLE 배우정보; CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');`);
    const turso = fetch;
    const seen = [];
    vi.stubGlobal('fetch', async (src, init) => {
        if (!src.startsWith(site)) return turso(src, init);
        seen.push(src);
        return new Response(pages[src] ?? '', { status: pages[src] ? 200 : 404 });
    });
    expect(await collect({ url: list })).toMatchObject({ read: 2, failed: [], empty: [`${site}/talk/`] });
    expect(db.prepare('SELECT 품번, 출시일, 제작사 FROM 작품_글정보').all()).toEqual([{ 품번: 'MIDA-886', 출시일: '2027-01-05', 제작사: '무디즈' }]);
    expect(db.prepare('SELECT 발매일 FROM 작품정보').all()).toEqual([{ 발매일: '2027-01-05' }]);
    expect(db.prepare('SELECT ja, "활동 시작" AS a, "활동 끝" AS b, "활동 원문" AS t FROM 배우_글정보').all()).toEqual([{ ja: '多良', a: '2013', b: '2022', t: '2013 – 2022' }]);
    expect(db.prepare('SELECT ja, 이름, 한국어명 FROM 배우_예명후보').all()).toEqual([{ ja: '多良', 이름: '馬場', 한국어명: '마바' }]);

    // 원문을 보관해 두었으므로 사이트에 다시 접속하지 않는다.
    seen.length = 0;
    db.exec('DELETE FROM 작품_글정보');
    expect(await collect({ url: list, offline: true })).toMatchObject({ found: 2, read: 2, skipped: 0 });
    expect(seen).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM 작품_글정보').get().n).toBe(1);
    expect(db.prepare('SELECT "이미지 수" AS n FROM 게시글 WHERE 주소 = ?').get(`${site}/rookie/`).n).toBe(0);
});

it('글에 나온 품번 중 일본어 제목이 없는 것을 언급 순으로 주고, 하나씩 채운다', async () => {
    const describeWork = vi.fn(async code => (code === 'AAA-001' ? { titleJa: '題', titleKo: '제목', date: '2026-01-02', cast: [{ ja: '仮名', ko: '가나', sizes: '' }] } : null));
    const { workTodo, fillWork } = setup(vi.fn(), undefined, describeWork);
    db.exec(`CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '',
            배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '', 쓰리사이즈 TEXT NOT NULL DEFAULT '');
        DROP TABLE 배우정보; CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '');
        INSERT INTO 작품정보 (품번, "일본어 제목") VALUES ('CCC-003', '있음');`);
    await workTodo({});
    db.exec(`INSERT INTO 게시글_태그 ("게시글 주소", 종류, 값) VALUES ('a', '품번', 'BBB-002'), ('a', '품번', 'AAA-001'), ('b', '품번', 'AAA-001'),
        ('a', '품번', 'CCC-003'), ('a', '품번', 'FC2-PPV-1234567'), ('a', '배우', 'X')`);
    expect(await workTodo({ limit: 5 })).toEqual({ codes: [{ code: 'AAA-001', mentions: 2 }, { code: 'BBB-002', mentions: 1 }] });
    expect(await fillWork({ code: 'AAA-001' })).toEqual({ code: 'AAA-001', found: true, title: '제목' });
    expect(await fillWork({ code: 'BBB-002' })).toEqual({ code: 'BBB-002', found: false, title: '' });
    await expect(fillWork({ code: 'x' })).rejects.toThrow('품번');
    describeWork.mockRejectedValueOnce(new Error('사람 확인이 필요합니다.'));
    await expect(fillWork({ code: 'DDD-004' })).rejects.toThrow('사람 확인');
    expect(db.prepare('SELECT 품번, "일본어 제목" AS t, 배우 FROM 작품정보 ORDER BY 품번').all()).toEqual([
        { 품번: 'AAA-001', t: '題', 배우: '가나(仮名)' }, { 품번: 'CCC-003', t: '있음', 배우: '' }]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM 게시글_태그 WHERE 종류 = ? AND 값 = ?').get('배우', '仮名').n).toBe(0);
    expect(await workTodo({})).toEqual({ codes: [{ code: 'BBB-002', mentions: 1 }] });
});

it('AV연구회: 구간마다 순위를 저장하고, 작품_배우 뷰는 배우 문자열을 대표 이름으로 나눈다', async () => {
    const page = 'https://av-kenkyukai.com/av-kenkyukai/popular-av-work/';
    const card = (id, title) => `<div class="popular-titles-parts pw-card"><a href="/av-kenkyukai/work/av-work-${id}/"><img src="https://pics.dmm.co.jp/${id}.jpg">
        <div class="popular-titles-parts-text"><p>${title}</p></div></a></div>`;
    const { collect } = setup(vi.fn());
    db.exec(`CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '',
            배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '', 쓰리사이즈 TEXT NOT NULL DEFAULT '');
        INSERT INTO 작품정보 (품번, 배우) VALUES ('ABC-001', '가나(別名), 新人'), ('ABC-002', '');
        INSERT INTO 배우정보 VALUES ('別名', '가나', '代表');`);
    const turso = fetch;
    vi.stubGlobal('fetch', async (src, init) => {
        if (src === page) return new Response(`<h2>直近24時間のホット</h2>${card('aaa00001', '題')}${card('bbb00002', '長い...')}<h2>今月のホット</h2>${card('bbb00002', '長い...')}`);
        if (src.startsWith('https://pics.dmm.co.jp/')) return new Response(new Uint8Array([src.length, src.includes('aaa') ? 1 : 2]), { headers: { 'Content-Type': 'image/jpeg' } });
        return turso(src, init);
    });
    expect(await collect({ url: page })).toEqual({ found: 3, ranks: 3, covers: 2, failed: [] });
    expect(db.prepare('SELECT 출처, 값, 순위 FROM 순위_기록 ORDER BY 출처, 순위').all()).toEqual([
        { 출처: 'AV연구회 24시간', 값: 'AAA-001', 순위: 1 }, { 출처: 'AV연구회 24시간', 값: 'BBB-002', 순위: 2 }, { 출처: 'AV연구회 월간', 값: 'BBB-002', 순위: 1 },
    ]);
    expect(db.prepare('SELECT 품번, "일본어 제목" AS t FROM 작품정보 WHERE 배우 = \'\' ORDER BY 품번').all()).toEqual([{ 품번: 'AAA-001', t: '題' }, { 품번: 'ABC-002', t: '' }, { 품번: 'BBB-002', t: '' }]);
    expect(db.prepare('SELECT 품번, 경로 FROM 작품_이미지 ORDER BY 품번').all()).toEqual([
        { 품번: 'AAA-001', 경로: 'feed/works/AAA-001/_cover.jpg' }, { 품번: 'BBB-002', 경로: 'feed/works/BBB-002/_cover.jpg' }]);
    expect(db.prepare('SELECT 품번, ja FROM 작품_배우 ORDER BY ja').all()).toEqual([{ 품번: 'ABC-001', ja: '代表' }, { 품번: 'ABC-001', ja: '新人' }]);
});

it('eenuki: 최근 쪽만 읽고, 배우 정보에 있는 이름의 X 게시물만 요약한다', async () => {
    const site = 'https://eenuki.ldblog.jp';
    const react = vi.fn(async () => ({ news: ['새 작품'], mood: ['기대'], works: [{ at: 0, text: '작품 번역' }], quotes: [{ at: 0, text: '번역' }, { at: 9, text: '없는 번호' }] }));
    const { collect, updateReactions } = setup(vi.fn(), undefined, undefined, undefined, react);
    const turso = fetch;
    const seen = [];
    // 블로그는 같은 제목의 다른 글이 있다.
    const post = `<div id="main"><article><h1 class="article-title"><a href="#">つばさ舞 | エロ画像まとめ</a></h1>
        <div class="article-body"><div class="article-body-inner"><div><h3>#つばさ舞のツイート</h3><blockquote><p>つばさ舞のSSIS-826を見た、最高</p>— える (@eru_1) December 16, 2026</blockquote></div></div></div></article></div>`;
    const list = id => `<div id="main"><article class="article"><h1 class="article-title"><a href="${site}/archives/${id}.html">글</a></h1></article></div>`;
    vi.stubGlobal('fetch', async (src, init) => {
        if (!src.startsWith(site)) return turso(src, init);
        seen.push(src.slice(site.length));
        return new Response(src.includes('/archives/') ? post : list(src.includes('p=2') ? 2 : 1));
    });
    const result = await collect({ url: `${site}/`, pages: 2 });
    expect(seen.slice(0, 2)).toEqual(['/', '/?p=2']);
    expect(result).toEqual({ found: 2, read: 2, skipped: 0, failed: [], reactions: { done: 0, failed: [], left: 0 } });
    expect(db.prepare('SELECT count(*) AS n FROM 게시글').get()).toEqual({ n: 2 });
    expect(react).not.toHaveBeenCalled();
    db.exec("INSERT INTO 배우정보 (ja, ko, main) VALUES ('つばさ舞', '츠바사 마이', ''); INSERT INTO 배우정보_SNS (ja, 종류, 계정, 주소) VALUES ('つばさ舞', 'X', 'Eru_1', 'x')");
    expect(await updateReactions({})).toEqual({ done: 1, failed: [], left: 0 });
    expect(react).toHaveBeenCalledWith('つばさ舞', [{ account: 'eru_1', text: 'つばさ舞のSSIS-826を見た、最高', own: true }]);
    expect(db.prepare('SELECT 소식, 반응, "글 수" AS n, 날짜 FROM 배우_반응').all()).toEqual([{ 소식: '새 작품\n작품 소개: 작품 번역', 반응: '기대', n: 1, 날짜: '2026-12-16' }]);
    expect(db.prepare('SELECT 번역 FROM 배우_SNS글').all()).toEqual([{ 번역: '번역' }]);
    expect(await updateReactions({})).toEqual({ done: 0, failed: [], left: 0 });
    db.exec("INSERT INTO 배우정보 (ja, ko, main) VALUES ('新名子', '', ''); UPDATE 배우정보 SET main = '新名子' WHERE ja = 'つばさ舞'");
    expect(await updateReactions({})).toEqual({ done: 1, failed: [], left: 0 });
    expect(db.prepare('SELECT r.ja, s.ja AS 글 FROM 배우_반응 r, 배우_SNS글 s').all()).toEqual([{ ja: '新名子', 글: '新名子' }]);
    expect(db.prepare('SELECT DISTINCT 종류, 값 FROM 게시글_태그 ORDER BY 종류').all()).toEqual([{ 종류: '배우', 값: 'つばさ舞' }, { 종류: '품번', 값: 'SSIS-826' }]);
    await expect(collect({ url: `${site}/`, pages: 0 })).rejects.toThrow(/쪽수/);
});

it('피드 탭 자료를 배우·품번·글로 묶고, 없는 이미지 파일은 원본에서 다시 받는다', async () => {
    const { show, image } = setup(vi.fn());
    db.exec(`DROP TABLE 배우정보;
        CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');
        INSERT INTO 배우정보 (ja, ko, sizes) VALUES ('新人', '신인', 'B88');
        INSERT INTO 작품정보 (품번, "한국어 제목", 배우) VALUES ('ABC-001', '제목', '신인(新人)');`);
    expect(await show()).toEqual({ posts: [], actors: [], works: [], sources: [], pending: [], conflicts: { births: [], dates: [] } });
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", "글 날짜", 조회, 상태) VALUES ('p1', 'a.kr', '글', '글', '2026-01-01', 3778, '읽음'), ('p2', 'a.kr', '안 읽은 글', '안', '', NULL, '새 글');
        INSERT INTO 게시글_태그 VALUES ('p1', '배우', '新人', '소개'), ('p1', '품번', 'ABC-001', ''), ('p2', '배우', '無視', '');
        INSERT INTO 순위_기록 VALUES ('r', 'FANZA DVD', '2026-10', '배우', '新人', 5, ''), ('r', 'FANZA DVD', '2026-11', '배우', '新人', 3, '평가');
        INSERT INTO 배우정보_프로필 (ja, ko, 쓰리사이즈, 키) VALUES ('新人', '글의 이름', 'B90', '160cm');
        INSERT INTO 품번_속성 VALUES ('ABC-001', 'LTX', '', '');
        INSERT INTO 이미지 ("원본 주소", 해시, 경로) VALUES ('https://img.example/a.jpg', 'h', 'feed/x/a%20b.jpg');`);
    const { posts, actors, works } = await show();
    expect(posts).toMatchObject([{ url: 'p1', views: 3778, likes: null, codes: ['ABC-001'], actors: ['新人'] }]);
    expect(actors).toHaveLength(1);
    expect(actors[0]).toMatchObject({
        ja: '新人', ko: '신인', sizes: 'B88', height: '160cm', codes: ['ABC-001'], notes: [{ text: '소개', url: 'p1' }],
        ranks: [{ period: '2026-11', rank: 3, comment: '평가' }, { period: '2026-10', rank: 5 }],
    });
    expect(works).toMatchObject([{ code: 'ABC-001', ko: '제목', ltx: true, actors: ['新人'], mentions: 1 }]);

    // 저장한 뒤에 같은 배우로 묶으면 한 명으로 합친다. 한 글에 두 이름이 있어도 한 번만 센다.
    db.exec("INSERT INTO 게시글_태그 VALUES ('p1', '배우', '旧名', '옛 이름 소개'); INSERT INTO 배우정보 (ja, main) VALUES ('旧名', '新人')");
    const merged = await show();
    expect(merged.actors).toMatchObject([{ ja: '新人', mentions: 1, notes: [{ text: '소개' }, { text: '옛 이름 소개' }] }]);
    expect(merged.posts[0].actors).toEqual(['新人']);

    const turso = fetch;
    const original = vi.fn(async () => new Response(new Uint8Array([5]), { headers: { 'Content-Type': 'image/jpeg' } }));
    vi.stubGlobal('fetch', (src, init) => (src.startsWith('https://img.example/') ? original() : turso(src, init)));
    for (const path of ['feed/../settings.jpg', 'feed/x/../../a.jpg', 'settings', 'feed/x/none.jpg']) expect(await image(path)).toBeNull();
    for (let i = 0; i < 2; i++) expect(await image('feed/x/a%20b.jpg')).toEqual({ type: 'image/jpeg', bytes: Buffer.from([5]) });
    expect(original).toHaveBeenCalledTimes(1);
});

it('확인할 배우를 사용자가 정한 대로 묶거나 남기고, 다시 묻지 않는다', async () => {
    const linkNames = vi.fn(async names => { for (const { ja, main } of names) db.prepare('UPDATE 배우정보 SET main = ? WHERE ja = ?').run(main, ja); });
    const { show, decideName } = setup(vi.fn(), undefined, undefined, undefined, undefined, { linkNames });
    db.exec(`DROP TABLE 배우정보;
        CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');
        INSERT INTO 배우정보 (ja, ko, 생년월일) VALUES ('凪ひかる', '나기 히카루', '1998-02-17'), ('同名子', '도메이코', '1980-01-01');`);
    expect((await show()).pending).toEqual([]);
    db.exec(`INSERT INTO 배우정보 (ja, ko) VALUES ('にあ', '니아'), ('Nia', '니아');
        INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", "글 날짜", 상태) VALUES ('p1', 'a.kr', '아스카 아카(나기 히카루) 작품', 'a', '2026-01-01', '읽음');
        INSERT INTO 게시글_태그 VALUES ('p1', '배우', '凪ひかる', '')`);
    expect((await show()).pending).toMatchObject([{ ja: 'にあ', other: 'Nia' }, { ja: '凪ひかる', other: '' }]);

    await expect(decideName({ ja: '凪ひかる', main: '凪ひかる' })).rejects.toThrow('두 개');
    await decideName({ ja: 'にあ', other: 'Nia', main: '' });
    expect(linkNames).not.toHaveBeenCalled();
    await decideName({ ja: '凪ひかる', other: ' 有栖花あか ', main: '凪ひかる' });
    expect(linkNames).toHaveBeenLastCalledWith([{ ja: '有栖花あか', main: '凪ひかる', ko: '나기 히카루' }]);
    const { actors, pending } = await show();
    expect(pending).toEqual([]);
    expect(actors).toMatchObject([{ ja: '凪ひかる', names: [{ ja: '有栖花あか', kind: '예전 활동명' }] }]);

    // 대표를 새 이름으로 바꾸면 전에 묶은 이름도 따라간다.
    await decideName({ ja: '凪ひかる', other: '新名', main: '新名' });
    expect(db.prepare("SELECT 대표, 이름, 상태 FROM 배우_활동명 WHERE 대표 = '新名' ORDER BY 이름").all()).toEqual([
        { 대표: '新名', 이름: '凪ひかる', 상태: '확인' }, { 대표: '新名', 이름: '新名', 상태: '확인' }, { 대표: '新名', 이름: '有栖花あか', 상태: '확인' }]);
});

it('가슴 수집 진행: 받은 배우 수와 おっぱい名鑑 전체 수(사이트에는 1시간에 한 번만 묻는다)', async () => {
    const { oppaiProgress } = setup(vi.fn());
    const turso = fetch;
    const site = vi.fn(async () => new Response('[]', { headers: { 'X-WP-Total': '821' } }));
    vi.stubGlobal('fetch', (src, init) => (src.startsWith('https://oppaimeikan.com/') ? site(src, init) : turso(src, init)));
    expect(await oppaiProgress()).toEqual({ done: 0, total: 821 });
    db.exec("INSERT INTO 가슴 (ja) VALUES ('甲'), ('乙')");
    expect(await oppaiProgress()).toEqual({ done: 2, total: 821 });
    expect(site).toHaveBeenCalledTimes(1);
});

it('가슴 수집 진행: 전체 수를 못 받으면 받은 수만 준다', async () => {
    const { oppaiProgress } = setup(vi.fn());
    const turso = fetch;
    vi.stubGlobal('fetch', (src, init) => (src.startsWith('https://oppaimeikan.com/') ? new Response('', { status: 500 }) : turso(src, init)));
    expect(await oppaiProgress()).toEqual({ done: 0, total: null });
});

// 바쿠사이 여배우 게시판(bid=49). 로그인 없는 줄인 가짜 HTML을 쓴다.
const BOARD = 'https://bakusai.com/thr_tl/acode=3/ctgid=122/bid=49/';
const thread = tid => `https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=${tid}/`;
const threadList = (threads, pages) => `<div id="thrListInner"><ul>${Object.entries(threads).map(([tid, title]) => `<li><a href="${new URL(thread(tid)).pathname}tp=1/" title="${title}">${title}</a></li>`).join('')}</ul></div>
    <div class="paging">${pages.map(n => `<a href="/thr_tl/acode=3/ctgid=122/bid=49/p=${n}/">${n}</a>`).join('')}</div>`;
const threadPage = (title, body) => `<div id="title_thr"><strong>${title}</strong></div><dl id="res_list"><div class="res_list_article">
    <span class="resnumb">#1</span><span itemprop="commentTime">2026/12/17 18:20</span><dd class="body"><div class="resbody">${body}</div></dd></div></dl>`;
const GROUP = '{"title": "몸매", "rank": 1, "lines": [{"say": "몸매 좋다", "no": 1}], "note": "", "nos": [1]}';

function setupBakusai(pages, groupReplies) {
    const fetchPage = vi.fn(async (address) => {
        if (!pages[address]) throw new Error(`읽으면 안 되는 주소: ${address}`);
        return pages[address];
    });
    const feed = setup(fetchPage, undefined, undefined, undefined, undefined, { groupReplies });
    db.exec("INSERT INTO 배우정보 VALUES ('市川京子', '이치카와 쿄코', ''), ('紗倉まな', '사쿠라 마나', ''), ('本真ゆり', '혼마 유리', ''), ('相内つかさ', '아이우치 츠카사', '本真ゆり')");
    vi.stubGlobal('setTimeout', fn => setImmediate(fn));   // 쪽 사이 3초를 기다리지 않는다
    return { ...feed, asked: () => fetchPage.mock.calls.map(([address]) => address) };
}
const tags = () => db.prepare('SELECT "게시글 주소" AS url, 종류, 값 FROM 게시글_태그 ORDER BY 1, 3').all();

it('바쿠사이 여배우 게시판: 제목으로 먼저 거르고, 제목의 배우에게만 평가를 붙이며 품번은 저장하지 않는다', async () => {
    const { collect, asked } = setupBakusai({
        [BOARD]: threadList({ 1: '《Lカップ》市川京子❤', 2: '人気の女優さんは？', 3: '市川京子の本名' }, [2, 3]),
        [`${BOARD}p=2/`]: threadList({ 4: '本真ゆり（相内つかさ）' }, [1, 3]),
        [thread(1)]: threadPage('《Lカップ》市川京子❤', '紗倉まなよりスタイルがいい SSIS-001'),
        [thread(4)]: threadPage('本真ゆり（相内つかさ）', '紗倉まなよりスタイルがいいと思う'),
    }, async () => GROUP);
    expect(await collect({ url: BOARD, pages: 2 })).toMatchObject({
        found: 2, read: 2, skipped: 0, failed: [], empty: [],
        filtered: [{ url: thread(2), title: '人気の女優さんは？', reason: '제목에 아는 배우가 없음' }, { url: thread(3), title: '市川京子の本名', reason: '미성년자·신상 관련 제목' }],
    });
    expect(asked()).toEqual([BOARD, `${BOARD}p=2/`, thread(1), thread(4)]);
    expect(tags()).toEqual([{ url: thread(1), 종류: '배우', 값: '市川京子' }, { url: thread(4), 종류: '배우', 값: '本真ゆり' }]);
    // 거른 글은 DB 어디에도 적지 않는다.
    expect(db.prepare('SELECT 주소, 상태 FROM 게시글 ORDER BY 주소').all()).toEqual([{ 주소: thread(1), 상태: '읽음' }, { 주소: thread(4), 상태: '읽음' }]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM 게시글_확인').get().n).toBe(2);
});

it('바쿠사이 p=3 목록: pages 1이면 그 쪽만, 2면 3·4쪽. 모두 걸러진 쪽이 있어도 다음 쪽을 읽는다', async () => {
    const pages = { [`${BOARD}p=3/`]: threadList({ 1: '総合' }, [1, 2, 4]), [`${BOARD}p=4/`]: threadList({ 2: '雑談' }, [1, 2, 3]) };
    const { collect, asked } = setupBakusai(pages, async () => GROUP);
    expect(await collect({ url: `${BOARD}p=3/` })).toMatchObject({ found: 0, filtered: { length: 1 } });
    expect(asked()).toEqual([`${BOARD}p=3/`]);
    expect(await collect({ url: `${BOARD}p=3/`, pages: 5 })).toMatchObject({ found: 0, filtered: { length: 2 } });
    expect(asked().slice(1)).toEqual([`${BOARD}p=3/`, `${BOARD}p=4/`]);
});

it('바쿠사이 요약: AI가 실패하면 저장하지 않고 다음에 다시 읽고, 있던 요약은 남기며, 묶을 평가가 없으면 넣지 않는다', async () => {
    const pages = { [BOARD]: threadList({ 1: '市川京子' }, []), [thread(1)]: threadPage('市川京子', 'スタイルがいいと思う') };
    const ask = vi.fn().mockRejectedValueOnce(new Error('사용량 한도')).mockResolvedValueOnce('{"none": true}').mockResolvedValue(GROUP);
    const { collect, bakusaiReact } = setupBakusai(pages, ask);
    const saved = () => db.prepare('SELECT 상태, 요약 FROM 게시글').all();
    expect(await collect({ url: BOARD })).toMatchObject({ read: 0, failed: [{ url: thread(1), error: '사용량 한도' }] });
    expect(saved()).toEqual([]);
    expect(await collect({ url: BOARD })).toMatchObject({ read: 0, failed: [], filtered: [{ reason: '묶을 평가가 없음' }] });
    expect(saved()).toEqual([]);
    pages[thread(1)] = pages[thread(1)].replace('</dl>', '<div class="res_list_article"><span class="resnumb">#2</span><div class="resbody">最高のスタイルです</div></div></dl>');
    ask.mockResolvedValue(GROUP.replaceAll('1]', '2]'));
    expect(await collect({ url: BOARD })).toMatchObject({ read: 1, failed: [] });
    const [before] = saved();
    expect(before).toMatchObject({ 상태: '읽음', 요약: expect.stringContaining('몸매 좋다') });
    ask.mockRejectedValueOnce(new Error('사용량 한도'));
    expect(await bakusaiReact({ url: thread(1), fresh: true })).toMatchObject({ read: 0, failed: { length: 1 } });
    ask.mockResolvedValueOnce('{"none": true}');
    expect(await bakusaiReact({ url: thread(1), fresh: true })).toMatchObject({ read: 0, filtered: { length: 1 } });
    expect(saved()).toEqual([before]);
});

it('바쿠사이 글 주소를 직접 줘도 거를 제목이면 저장하지 않고, 보류한 게시판은 읽지 않는다', async () => {
    const ask = vi.fn();
    const { collect, bakusaiReact, asked } = setupBakusai({ [thread(1)]: threadPage('市川京子 女子高生時代', 'スタイルがいいと思う'), [thread(2)]: threadPage('雑談', '紗倉まながいい') }, ask);
    expect(await collect({ url: thread(1) })).toMatchObject({ read: 0, filtered: [{ reason: '미성년자·신상 관련 제목' }] });
    expect(await collect({ url: thread(2) })).toMatchObject({ read: 0, empty: [], filtered: [{ reason: '제목에 아는 배우가 없음' }] });
    await expect(bakusaiReact({ url: thread(1), dry: true })).rejects.toThrow('읽지 않는 스레드');
    expect(db.prepare('SELECT COUNT(*) AS n FROM 게시글').get().n).toBe(0);
    expect(ask).not.toHaveBeenCalled();
    const count = asked().length;
    const held = thread(1).replace('bid=49', 'bid=245');
    await expect(collect({ url: held })).rejects.toThrow('수집할 수 있는 목록 주소가 아닙니다');
    await expect(bakusaiReact({ url: held, dry: true })).rejects.toThrow('읽지 않기로 한');
    expect(asked()).toHaveLength(count);
});

const replyGroup = (who, nos) => JSON.stringify({ title: '몸매', who, rank: 1, lines: [{ say: `${who || '제목 배우'} 좋다`, no: nos[0] }], nos });
const manyReplies = (title, count) => threadPage(title, 'x').replace(/<div class="res_list_article">.*<\/div><\/dd><\/div>/s, Array.from({ length: count }, (_, i) =>
    `<div class="res_list_article"><span class="resnumb">#${i + 1}</span><div class="resbody">紗倉まなと本真ゆりの話 その${i + 1}</div></div>`).join(''));
const reviews = () => db.prepare('SELECT 값, 내용 FROM 게시글_태그 ORDER BY rowid').all().map(row => [row.값, row.내용.split('\n').at(-1)]);

it('바쿠사이 배우별 평가: 제목에 없는 배우는 자기 평가 레스가 2개 이상일 때만 태그하고, 전체 요약은 제목의 배우 이야기만', async () => {
    const answer = [replyGroup('', [1, 2]), replyGroup('紗倉まな', [3, 4]), replyGroup('相内つかさ', [5]), replyGroup('모르는 배우', [6])].join('\n');
    const { collect, bakusaiReact } = setupBakusai({ [thread(1)]: manyReplies('市川 京子', 6) }, async () => answer);
    const first = await collect({ url: thread(1) });
    expect(first).toMatchObject({ read: 1, reactions: { calls: 1 } });
    expect(reviews()).toEqual([['市川京子', '- "제목 배우 좋다" #1'], ['紗倉まな', '- "紗倉まな 좋다" #3']]);
    expect(db.prepare('SELECT 요약 FROM 게시글').get().요약).not.toContain('紗倉まな');
    // 새 레스가 없으면 AI를 부르지 않고 같은 결과를 낸다.
    expect(await bakusaiReact({ url: thread(1) })).toMatchObject({ read: 1, reactions: { calls: 0 } });
    expect(reviews()).toHaveLength(2);
});

it('바쿠사이 다시 분석: 저장한 bid=245 글만 되고, 예전 묶음은 모은 레스로 다시 묶으며, 태그를 지우거나 이름만으로 더하지 않는다', async () => {
    const held = thread(1).replace('bid=49', 'bid=245');
    const ask = vi.fn().mockRejectedValueOnce(new Error('사용량 한도')).mockResolvedValue([replyGroup('', [1]), replyGroup('紗倉まな', [2])].join('\n'));
    const { collect, bakusaiReact, show } = setupBakusai({ [held]: manyReplies('推しのＡＶ女優', 3) }, ask);
    await show().catch(() => {});   // 표를 만든다
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태, 요약) VALUES ('${held}', 'bakusai.com', '推しのＡＶ女優', '', '읽음', '옛 요약');
        INSERT INTO 게시글_태그 VALUES ('${held}', '배우', '市川京子', ''), ('${held}', '배우', '紗倉まな', '')`);
    mkdirSync(join(dir, 'bakusai-react'));
    const file = join(dir, 'bakusai-react', '1.json');
    const old = JSON.stringify({ url: held, title: '推しのＡＶ女優', first: 1, last: 3, summary: '옛 요약', groups: [{ title: '옛', rank: 1, lines: [], note: '', nos: [1] }],
        replies: [1, 2, 3].map(no => ({ no, date: '', text: `紗倉まなと本真ゆりの話 その${no}` })) });
    writeFileSync(file, old);
    expect(await bakusaiReact({ url: held })).toMatchObject({ read: 0, failed: [{ error: '사용량 한도' }] });
    expect(readFileSync(file, 'utf-8')).toBe(old);
    expect(await bakusaiReact({ url: held, dry: true })).toMatchObject({ newReplies: 0, calls: 1, actors: [{ ja: '紗倉まな', count: 1 }] });
    expect(readFileSync(file, 'utf-8')).toBe(old);
    expect(reviews()).toEqual([['市川京子', ''], ['紗倉まな', '']]);
    expect(await bakusaiReact({ url: held })).toMatchObject({ read: 1, failed: [], empty: [] });
    // 이미 붙은 태그는 평가가 1개여도 내용을 채우고, 이름만 나온 本真ゆり는 더하지 않는다.
    expect(reviews()).toEqual([['市川京子', ''], ['紗倉まな', '- "紗倉まな 좋다" #2']]);
    expect(db.prepare('SELECT 상태, 요약 FROM 게시글').get()).toMatchObject({ 상태: '읽음', 요약: expect.stringContaining('[사쿠라마나]') });
    await expect(collect({ url: held })).rejects.toThrow('수집할 수 있는 목록 주소가 아닙니다');
});

it('수집 관리와 피드의 수집 목록에는 표에 수집기가 남아 있어도 읽지 않기로 한 주소가 나오지 않는다', async () => {
    const { admin, show } = setup(vi.fn());
    db.exec(`DROP TABLE 배우정보;
        CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '', 생년월일 TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '', 배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '');`);
    await show();   // 표를 만든다
    const insert = db.prepare("INSERT INTO 사이트_주소 (주소, 도메인, 이름, 구분, 수집기) VALUES (?, '', ?, '수동 모니터링', 'blog')");
    for (const address of ['https://etoland.co.kr/b/r_board/list', 'https://etoland.co.kr/b/star02/list', 'https://etoland.co.kr/b/star_pop/list', BOARD, BOARD.replace('bid=49', 'bid=245')]) insert.run(address, address);
    const left = ['https://etoland.co.kr/b/r_board/list', BOARD].sort();
    expect((await admin()).sources.map(source => source.url).sort()).toEqual(left);
    expect((await show()).sources.map(source => source.url).sort()).toEqual(left);
});

it('반응 요약: 대표가 서로를 가리키거나 자기를 가리키거나 사슬이어도 X 게시물이 사라지지 않는다', async () => {
    const { updateReactions } = setup(vi.fn(), undefined, undefined, undefined, vi.fn(async () => null));
    await updateReactions({});
    db.exec(`INSERT INTO 배우정보 VALUES ('甲', '', '乙'), ('乙', '', '甲'), ('自', '', '自'), ('A', '', 'B'), ('B', '', 'C'), ('C', '', ''), ('無', '', '없는 대표');
        INSERT INTO 배우_SNS글 (ja, 계정, 원문) VALUES ('甲', 'x', '1'), ('乙', 'x', '2'), ('自', 'x', '3'), ('A', 'x', '4'), ('B', 'x', '5'), ('B', 'x', '6'), ('C', 'x', '6'), ('無', 'x', '7')`);
    await updateReactions({});
    await updateReactions({});
    // B의 '6'은 C에 같은 게시물이 있어 하나로 합쳐진다.
    expect(db.prepare('SELECT ja, 원문 FROM 배우_SNS글 ORDER BY 원문').all().map(row => row.ja + row.원문)).toEqual(['甲1', '乙2', '自3', 'A4', 'C5', 'C6', '無7']);
});

it('코네 글: 품번 조회로 얻은 배우는 끝까지 따라간 대표 이름으로 태그하고, 대표가 서로를 가리키면 원래 이름을 쓴다', async () => {
    const address = 'https://kone.gg/s/pornvideo/' + 'a'.repeat(22);
    const cast = ['旧', '甲', '新人'].map(ja => ({ ja, ko: '', sizes: '' }));
    const { collectPost } = setup(async () => '<a href="/saved"></a><main><article><h1>SONE-991</h1></article></main>', undefined, async () => ({ titleJa: '題', cast }));
    db.exec(`DROP TABLE 배우정보; CREATE TABLE 배우정보 (ja TEXT PRIMARY KEY, ko TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '', main TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT, "일본어 제목" TEXT, 배우 TEXT, 발매일 TEXT, 쓰리사이즈 TEXT);
        INSERT INTO 배우정보 (ja, main) VALUES ('旧', '中'), ('中', '今'), ('今', ''), ('甲', '乙'), ('乙', '甲')`);
    await collectPost({ url: address });
    expect(db.prepare("SELECT 값 FROM 게시글_태그 WHERE 종류 = '배우' ORDER BY rowid").all().map(row => row.값)).toEqual(['今', '甲', '新人']);
});

it('글 주소 직접 입력: 같은 바쿠사이 스레드는 주소 모양이 달라도 한 줄만 저장한다', async () => {
    const { collect } = setupBakusai({ [thread(1)]: threadPage('市川京子', 'スタイルがいいと思う') }, async () => GROUP);
    const base = 'https://bakusai.com/thr_res';
    for (const [i, path] of ['acode=3/ctgid=122/bid=49/tid=1/tp=1/', 'ctgid=122/acode=3/bid=49/tid=1/p=2/', 'acode=3/ctgid=122/bid=49/tid=1/?utm=1#x', 'acode=4/ctgid=122/bid=49/tid=1/'].entries()) {
        expect(await collect({ url: `${base}/${path}` })).toMatchObject({ read: i ? 0 : 1, skipped: i ? 1 : 0, failed: [] });
    }
    expect(db.prepare('SELECT 주소 FROM 게시글').all()).toEqual([{ 주소: thread(1) }]);
});

it('글 주소 직접 입력: 블로그 글은 쿼리·해시·www·끝 빗금을 맞춰 한 줄만 저장하고, ?p= 주소는 목록으로 둔다', async () => {
    const { collect } = setup(vi.fn());
    const turso = fetch;
    const asked = [];
    vi.stubGlobal('fetch', async (src, init) => {
        if (!src.startsWith('https://avloveko.com/')) return turso(src, init);
        asked.push(src);
        return new Response('<h1 class="entry-title">글</h1><div class="entry-content"><p>본문</p></div>');
    });
    for (const address of ['https://avloveko.com/202701debut?utm_source=x', 'https://www.avloveko.com/202701debut/#top', 'https://avloveko.com/202701debut/']) {
        expect((await collect({ url: address })).failed).toEqual([]);
    }
    expect(db.prepare('SELECT 주소 FROM 게시글').all()).toEqual([{ 주소: 'https://avloveko.com/202701debut/' }]);
    await collect({ url: 'https://avloveko.com/?p=123' });
    expect(asked.at(-1)).toBe('https://avloveko.com/?p=123');
});

it('홈과 관리 목록은 집계를 나눠 쓰고 새로고침하면 요약 대기와 글 수를 다시 센다', async () => {
    const feed = setup(vi.fn());
    db.exec(`ALTER TABLE 배우정보 ADD COLUMN 생년월일 TEXT DEFAULT '';
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT, "일본어 제목" TEXT, 배우 TEXT, 발매일 TEXT);
        INSERT INTO 작품정보 VALUES ('ABC-001', '', '작품', '', '')`);
    await feed.prepare();
    db.exec(`INSERT INTO 게시글 (주소, 도메인, 제목, "정규화 제목", 상태) VALUES ('1','t','가','','읽음'),
        ('2','t','나','','읽음'), ('3','t','다','','읽음');
        INSERT INTO 게시글_태그 VALUES ('1','품번','ABC-001','소개'), ('2','품번','ABC-001',''), ('3','품번','ABC-001','');`);
    const first = await feed.status();
    expect(first.waiting.summaries).toBe(1);
    expect(first.waiting.summaries).toBe((await feed.workSummaryTodo({})).codes.length);
    db.exec(`DELETE FROM 게시글 WHERE 주소 = '3'; DELETE FROM 게시글_태그 WHERE "게시글 주소" = '2';`);
    expect((await feed.admin()).empty).toHaveLength(0);
    expect(await feed.status()).toBe(first);
    expect(await feed.status({ refresh: true })).toMatchObject({ read: 2, waiting: { summaries: 0 } });
    expect((await feed.admin()).empty).toHaveLength(1);
});

it('보기 전용의 홈과 현황은 SELECT만 보내고 동시에 요청해도 10분 동안 한 번만 집계한다', async () => {
    const feed = setup(vi.fn(), undefined, undefined, undefined, undefined, { viewer: true });
    db.exec(`ALTER TABLE 배우정보 ADD COLUMN 생년월일 TEXT DEFAULT '';
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY, "한국어 제목" TEXT, "일본어 제목" TEXT, 배우 TEXT, 발매일 TEXT)`);
    for (const [sql] of feedSchema) db.exec(sql);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
        const [first, other] = await Promise.all([feed.status(), feed.status()]);
        expect(first).toBe(other);
        expect(first.read).toBe(0);
        now.mockReturnValue(600999);
        expect(await feed.status()).toBe(first);
        expect(fetch).toHaveBeenCalledTimes(1);
        const steps = JSON.parse(fetch.mock.calls[0][1].body).requests[0].batch.steps;
        for (const { stmt } of steps.slice(1, -2)) expect(stmt.sql).toMatch(/^SELECT /);
        now.mockReturnValue(601000);
        expect(await feed.status()).not.toBe(first);
        expect(fetch).toHaveBeenCalledTimes(2);
    } finally { now.mockRestore(); }
});
