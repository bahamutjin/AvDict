import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { addDiffs, checkPost, compareOcr, fillStatements, parseOcr, sameTitle } from '../web/post-ocr.js';

// MIMK-154 글(kone.gg/s/pornvideo/bVlOO0nIkdQNDXmWMoFAib) 사진을 macOS Vision으로 읽은 실제 결과
const MIMK = {
    ja: 'ぴケ\n乳首っで\n四券彼め\n気持ちいい\n1M:154\nV\n新井リマ\n販売報20,000超え\nMIMK-154販売数20，000超\nえ！乳首責め特化の人気作\nを実写化！！ちくび当てゲ\nームにハマった幼馴染一実\n写版一新井リマー 叫\n20,0000 ！ 召\n香出：新井リマ（001引叶）\n香人：2024-07-16\nH智人：120号\n',
    ko: 'FLitC\n1MK 154\nV\n"\n빽#1시\n(5TR20,000배지\nMIMK-154 표치는※20, 000원\nㅊ!뽀파톨ㆀ4‡LOㅅ늦샤\n춘콧트I!! 5<U대H\n-5F1시>t&트곳-콧\n5HR- #U 시-판매수\n20, 000이상 ! 젖꼭지 공격\n특화의 인기 작품을 실사\n화! ! 젖꼭지 맞추기 게임에\n빠진 소꿉친구 -실사판- 아라이\n리마\n출연 : *F# 1J시(아라이 리마)\n출시일 : 2024-07-16\n재생시간 : 120분\n',
};
const TITLE_JA = '販売数20，000超え！乳首責め特化の人気作を実写化！！ ちくび当てゲームにハマった幼馴染―実写版― 新井リマ';

describe('parseOcr', () => {
    it('MIMK-154 사진에서 품번·제목·배우·출시일·재생시간을 뽑는다', () => {
        const parsed = parseOcr(MIMK);
        expect(parsed.codes).toEqual(['MIMK-154']);
        expect(sameTitle(parsed.titleJa, TITLE_JA)).toBe(true);
        expect(parsed.titleJa).not.toMatch(/MIMK|叫/);
        expect(parsed.titleKo).toBe('판매수 20, 000이상 ! 젖꼭지 공격 특화의 인기 작품을 실사 화! ! 젖꼭지 맞추기 게임에 빠진 소꿉친구 -실사판- 아라이 리마');
        expect(parsed.actors).toEqual([{ ja: '新井リマ', ko: '아라이 리마' }]);
        expect(parsed.date).toBe('2024-07-16');
        expect(parsed.runtime).toBe('120');
    });

    it('깨끗하게 읽힌 한 줄짜리 형식과 여러 배우', () => {
        const text = 'ABC-123 テスト作品 - 테스트 작품\n출연 : 山田花子(야마다 하나코), 佐藤愛(사토 아이)\n출시일 : 2025-1-5\n재생시간 : 95분';
        const parsed = parseOcr({ ja: text, ko: text });
        expect(parsed).toMatchObject({ codes: ['ABC-123'], titleJa: 'テスト作品', titleKo: '테스트 작품', date: '2025-01-05', runtime: '95' });
        expect(parsed.actors).toEqual([{ ja: '山田花子', ko: '야마다 하나코' }, { ja: '佐藤愛', ko: '사토 아이' }]);
    });

    it('품번 줄이 없으면 빈 결과', () => {
        expect(parseOcr({ ja: '表紙\n출시일 : 2024-07-16', ko: '' })).toMatchObject({ codes: [], titleJa: '', titleKo: '' });
    });

    it('출시일 줄이 없는 표지만 있는 사진은 품번만 읽고 대조하지 않는다', () => {
        const parsed = parseOcr({ ja: 'KTB-104\n選全下年★タイガース', ko: '' });
        expect(parsed).toMatchObject({ info: false, codes: ['KTB-104'], titleJa: '' });
        expect(compareOcr(parsed, { tags: ['KTB-104'], work: { '일본어 제목': '痴●団地' } })).toEqual({ code: 'KTB-104', fills: [], diffs: [] });
    });

    it('두 줄로 이어진 출연 줄과 예전 이름(=)', () => {
        const parsed = parseOcr({
            ja: 'NAMH-039 中出し本気\n汁ザーメン子宮に注入8発\n木下ひまり- 豆計\n香：木下ひまり（ヲ上AE 引叶引）＝花沢ひまり（計Lトト引叶\n叫）\n香人 ：2025-08-21\nA：90号',
            ko: 'NAMH-039 *TU\n입 8발 키노시타 히마리\n출연 : *TUㅊ D(키노시타 히마리)=tt RU* D(하나자와 히마\n리)\n출시일 : 2025-08-21\n재생시간 : 90분',
        });
        expect(parsed).toMatchObject({ titleJa: '中出し本気汁ザーメン子宮に注入8発木下ひまり', actors: [{ ja: '木下ひまり', ko: '키노시타 히마리' }], runtime: '90' });
    });

    it('구분 기호가 깨지면 배우 이름까지를 일본어 제목으로 본다', () => {
        const parsed = parseOcr({
            ja: 'ADN-503私を舐め●す義父\nの接吻白峰ミウーL幸O\n香出：白峰ミウ（三叫 叶早）\n人：2023-11-07\n人2：120号',
            ko: 'ADN-503 최춘폼&•ㅎ#X\nOt푯M 타U솥= O -나를 핥아\n범하는 시아버지의 키스 시로\n미네 미우\n출연 : 솥= 5(시로미네 미우)\n출시일 :2023-11-07\n재생시간 : 120분',
        });
        expect(parsed).toMatchObject({ titleJa: '私を舐め●す義父の接吻白峰ミウ', titleKo: '나를 핥아 범하는 시아버지의 키스 시로 미네 미우', actors: [{ ja: '白峰ミウ', ko: '시로미네 미우' }] });
    });
});

describe('sameTitle', () => {
    it('공백·전각/반각·장음 차이와 줄인 제목은 같다고 본다', () => {
        expect(sameTitle('ＡＢＣ　テスト―作品', 'abc テストー作品')).toBe(true);
        expect(sameTitle('とても長いタイトルの作品です', 'とても長いタイトルの作品です 新井リマ')).toBe(true);
        expect(sameTitle('全然違うタイトル', 'まったく別の作品名')).toBe(false);
    });
});

describe('compareOcr', () => {
    const parsed = parseOcr(MIMK);
    it('DB가 비어 있으면 채울 값만 낸다', () => {
        const result = compareOcr(parsed, { tags: ['MIMK-154'] });
        expect(result.code).toBe('MIMK-154');
        expect(result.diffs).toEqual([]);
        expect(result.fills.map(f => `${f.table}.${f.column}`)).toEqual(['작품정보.일본어 제목', '작품정보.한국어 제목', '작품정보.배우', '작품정보.발매일', '작품_글정보.출시일']);
        expect(result.fills.find(f => f.column === '배우').value).toBe('아라이 리마(新井リマ)');
    });

    it('값이 있으면 덮지 않고 다른 것만 목록으로', () => {
        const result = compareOcr(parsed, {
            tags: ['MIMK-154'],
            work: { '일본어 제목': TITLE_JA, '한국어 제목': '', 배우: '아라이 리마(新井リマ)', 발매일: '2024-07-15' },
            note: { 출시일: '2024-07-16' },
        });
        expect(result.fills).toEqual([{ table: '작품정보', column: '한국어 제목', value: parsed.titleKo }]);
        expect(result.diffs).toEqual([{ 항목: '발매일', 'DB 값': '2024-07-15', '사진 값': '2024-07-16' }]);
    });

    it('사진 제목 끝의 배우 이름, 0 채운 품번, 예전 이름, 주연만 적은 DB는 다르다고 보지 않는다', () => {
        const base = { info: true, codes: ['SONE-615'], titleKo: '', date: '', runtime: '' };
        const titled = compareOcr({ ...base, titleJa: '接客態度のわるいデリヘル嬢を犯して追姦レxプ。地獄の9連発中出し姦！！西宮ゆめ', actors: [{ ja: '西宮ゆめ', ko: '' }] },
            { tags: ['SONE-615'], work: { '일본어 제목': '接客態度のわるいデリヘル嬢を犯して追姦レ×プ。 地獄の9連発中出し姦！！' } });
        expect(titled.diffs).toEqual([]);
        const actors = [{ ja: '木下ひまり', ko: '', aliases: ['花沢ひまり'] }, { ja: '通野未帆', ko: '' }];
        expect(compareOcr({ ...base, titleJa: '', actors }, { tags: ['SONE-615'], work: { 배우: '하나자와 히마리(花沢ひまり)' } }).diffs).toEqual([]);
        expect(parseOcr({ ja: 'SONE-00615 タイトル\n출시일 : 2025-01-28', ko: '' }).codes).toEqual(['SONE-615']);
    });

    it('한국어 제목 차이는 다른 값 목록에 남기지 않는다', () => {
        const result = compareOcr(parsed, { tags: ['MIMK-154'], work: { '한국어 제목': '전혀 다른 번역 제목' } });
        expect(result.diffs.find(d => d.항목 === '한국어 제목')).toBeUndefined();
        expect(result.fills.find(f => f.column === '한국어 제목')).toBeUndefined();
    });

    it('배우 일본어명이 한 글자 정도 다르게 읽혀도 같다고 본다', () => {
        const result = compareOcr({ ...parsed, actors: [{ ja: '神宮寺ナ才', ko: '' }] }, { tags: ['MIMK-154'], work: { 배우: '진구지 나오(神宮寺ナオ)' } });
        expect(result.diffs.find(d => d.항목 === '배우')).toBeUndefined();
    });

    it('사진의 품번이 글의 품번 태그와 다르면 채우지 않는다', () => {
        const result = compareOcr(parsed, { tags: ['MIMK-155'] });
        expect(result).toEqual({ code: '', fills: [], diffs: [{ 항목: '품번', 'DB 값': 'MIMK-155', '사진 값': 'MIMK-154' }] });
    });
});

describe('fillStatements', () => {
    it('빈 칸일 때만 바꾸는 SQL을 만든다', () => {
        const statements = fillStatements('MIMK-154', 'https://kone.gg/s/pornvideo/x', [
            { table: '작품정보', column: '발매일', value: '2024-07-16' },
            { table: '작품_글정보', column: '출시일', value: '2024-07-16' },
        ], '2026-12-18');
        expect(statements[0]).toEqual(['INSERT OR IGNORE INTO 작품정보 (품번) VALUES (?)', ['MIMK-154']]);
        expect(statements[1][0]).toMatch(/WHERE 품번 = \? AND "발매일" = ''$/);
        expect(statements[2][0]).toMatch(/CASE WHEN 작품_글정보\.출시일 = ''/);
        expect(statements[2][1]).toEqual(['MIMK-154', 'https://kone.gg/s/pornvideo/x', '2024-07-16', '2026-12-18']);
    });
});

it('addDiffs는 같은 글·항목을 한 번만 적는다', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ocr-')), 'ocr-대조.csv');
    const diff = { 항목: '발매일', 'DB 값': '2024-07-15', '사진 값': '2024-07-16' };
    expect(addDiffs(file, 'u', 'MIMK-154', [diff], '2026-12-18')).toBe(1);
    expect(addDiffs(file, 'u', 'MIMK-154', [diff], '2026-12-18')).toBe(0);
    expect(readFileSync(file, 'utf8')).toContain('MIMK-154,발매일,2024-07-15,2024-07-16,u,2026-12-18');
});

it('checkPost는 빈 칸만 채우고 다른 값은 목록에 남긴다(실제 SQL)', async () => {
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE 게시글_태그 ("게시글 주소" TEXT, 종류 TEXT, 값 TEXT);
        CREATE TABLE 작품정보 (품번 TEXT PRIMARY KEY NOT NULL DEFAULT '', "한국어 제목" TEXT NOT NULL DEFAULT '', "일본어 제목" TEXT NOT NULL DEFAULT '',
            배우 TEXT NOT NULL DEFAULT '', 발매일 TEXT NOT NULL DEFAULT '', 쓰리사이즈 TEXT NOT NULL DEFAULT '');
        CREATE TABLE 작품_글정보 (품번 TEXT NOT NULL, "출처 주소" TEXT NOT NULL, 출시일 TEXT NOT NULL DEFAULT '', 제작사 TEXT NOT NULL DEFAULT '',
            "찾은 날" TEXT NOT NULL DEFAULT '', PRIMARY KEY (품번, "출처 주소"));
        INSERT INTO 게시글_태그 VALUES ('u', '품번', 'MIMK-154');
        INSERT INTO 작품정보 (품번, "일본어 제목", 발매일) VALUES ('MIMK-154', '${TITLE_JA}', '2024-07-12');`);
    const query = async statements => statements.map(([sql, args = []]) => {
        const stmt = db.prepare(sql);
        return stmt.columns().length ? stmt.all(...args).map(row => Object.values(row)) : (stmt.run(...args), []);
    });
    const dataDir = mkdtempSync(join(tmpdir(), 'ocr-'));
    const result = await checkPost({ read: async () => MIMK, query, url: 'u', image: 'x.webp', dataDir });
    expect(result.diffs).toEqual([{ 항목: '발매일', 'DB 값': '2024-07-12', '사진 값': '2024-07-16' }]);
    expect(db.prepare('SELECT 발매일, 배우, "일본어 제목" = ? AS same FROM 작품정보').get(TITLE_JA))
        .toEqual({ 발매일: '2024-07-12', 배우: '아라이 리마(新井リマ)', same: 1 });
    expect(db.prepare('SELECT 품번, 출시일 FROM 작품_글정보').all()).toEqual([{ 품번: 'MIMK-154', 출시일: '2024-07-16' }]);
    expect(readFileSync(join(dataDir, 'ocr-대조.csv'), 'utf8')).toContain('MIMK-154,발매일,2024-07-12,2024-07-16,u');
    expect(JSON.parse(readFileSync(join(dataDir, 'ocr-대조-완료.json'), 'utf8')).u).toMatchObject({ 품번: 'MIMK-154', runtime: '120' });
});
