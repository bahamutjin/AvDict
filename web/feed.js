import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { koreaToday, parseKoneList } from './kone.js';
import { tursoRun, tursoTarget } from './turso.js';

const schema = [
    [`CREATE TABLE IF NOT EXISTS 게시글 (
        주소 TEXT PRIMARY KEY, 도메인 TEXT, "글 ID" TEXT, "출처 주소" TEXT, 분류 TEXT,
        제목 TEXT, "정규화 제목" TEXT, 작성자 TEXT, "글 날짜" TEXT, "시간 원문" TEXT,
        조회 TEXT, 추천 TEXT, 댓글 TEXT, LTX TEXT, "찾은 날" TEXT, 상태 TEXT DEFAULT '새 글'
    )`],
    ['CREATE UNIQUE INDEX IF NOT EXISTS 게시글_제목 ON 게시글 (도메인, "정규화 제목")'],
    [`CREATE TABLE IF NOT EXISTS 게시글_태그 (
        "게시글 주소" TEXT, 종류 TEXT, 값 TEXT, PRIMARY KEY ("게시글 주소", 종류, 값)
    )`],
];

export function createFeed({ envFile, fetchPage }) {
    async function collectPage({ url, page = 1 }) {
        const source = URL.canParse(url) ? new URL(url) : null;
        if (source?.origin !== 'https://kone.gg' || source.username || source.password || source.protocol !== 'https:') {
            throw new Error('코네 목록 주소를 확인하세요.');
        }
        if (!Number.isSafeInteger(page) || page < 1) throw new Error('페이지 번호는 양의 정수여야 합니다.');
        const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf-8')) : {};
        const target = tursoTarget(env.TURSO_URL);
        if (!target || !env.TURSO_TOKEN) throw new Error('.env에 TURSO_URL과 TURSO_TOKEN을 넣으세요.');

        source.searchParams.set('p', page);
        const html = await fetchPage(source.href, 'a[href="/saved"], a[href*="/account/signin"]');
        const { posts, lastPage } = parseKoneList(html, source.href);
        const rows = posts.filter(post => !post.notice);
        const statements = [...schema];
        const inserts = [];
        const today = koreaToday();
        for (const post of rows) {
            const normalized = post.title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
            inserts.push(statements.length);
            statements.push([`INSERT OR IGNORE INTO 게시글
                (주소, 도메인, "글 ID", "출처 주소", 분류, 제목, "정규화 제목", 작성자,
                 "글 날짜", "시간 원문", 조회, 추천, 댓글, LTX, "찾은 날")
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING 주소`, [
                post.url, source.hostname, post.id, url, post.category, post.title, normalized, post.author,
                post.date, post.time, post.views, post.likes, post.comments, post.ltx ? 'LTX' : '', today,
            ]]);
            const tags = post.codes.map(code => ['품번', code]);
            if (post.ltx) tags.push(['LTX', 'LTX']);
            // 바로 앞 INSERT가 새 글을 넣은 경우에만 태그를 함께 넣는다.
            if (tags.length) statements.push([`INSERT INTO 게시글_태그
                SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]')
                FROM json_each(?) WHERE changes() = 1`, [post.url, JSON.stringify(tags)]]);
        }
        const results = await tursoRun(target, env.TURSO_TOKEN, statements);
        const newOnPage = rows.filter((_, i) => results[inserts[i]].rows.length);
        const added = newOnPage.length;
        return { page, lastPage, found: rows.length, added, skipped: rows.length - added, newOnPage };
    }
    return { collectPage };
}
