import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { toRows } from '../web/history.js';
import { titleInFolder } from '../web/naming.js';
import { updateWorks, worksIn } from '../web/works.js';

describe('titleInFolder', () => {
    it('품번, 평가, 배우 정보를 떼고 한국어 제목만 남긴다', () => {
        const names = ['葵', '아오이', '혼다 미사키'];
        expect(titleInFolder('[삭제]529STCV-396 AAAA(아쉽 A) 첫 번째 제목 아오이#葵(B88(E컵)-W60-H84)', 'STCV-396', names)).toBe('첫 번째 제목');
        expect(titleInFolder('BANK-150 A(내용 아쉽) 제목 A', 'BANK-150', names)).toBe('제목 A');
        expect(titleInFolder('ssis-001 자막 AAA 제목 #021 혼다 미사키#本田岬', 'SSIS-001', names)).toBe('제목 #021');
        expect(titleInFolder('제목'.normalize('NFD') + ' SSIS-001', 'SSIS-001', names)).toBe('제목');
        expect(titleInFolder('SSIS-001 [FHD] 아오이#葵', 'SSIS-001', names)).toBe('');
    });
});

describe('worksIn', () => {
    it('품번별로 한 줄씩, 저장된 번역을 먼저 쓰고 없으면 폴더명의 긴 제목을 쓴다', () => {
        const row = (품번, 폴더, 제목 = '', more = {}) => ({ 작업: '조회', 결과: '완료', 메모: '', 품번, 폴더, 제목, ...more });
        const rows = [
            row('AB-001', '/a/AB-001 폴더 제목', 'AB-001 タイトル 葵', { 배우: '葵', 발매일: '2020-01-02' }),
            row('AB-002', '/a/AB-002'),
            row('AB-003', '/a/AB-003 긴', 'AB-003 ながい', { 작업: '폴더명 변경', 메모: '이전 경로: /a/AB-003 긴 제목' }),
            row('AB-001', '/a/AB-001', '', { 배우: '아오이(葵)' }),
            row('AB-001', '/a/AB-001'),
        ];
        expect(worksIn(rows, { 葵: { ko: '아오이' } }, title => ({ タイトル: '번역 제목' })[title])).toEqual([
            { 품번: 'AB-001', '한국어 제목': '번역 제목', '일본어 제목': 'タイトル', 배우: '아오이(葵)', 발매일: '2020-01-02', oldCasts: ['葵'] },
            { 품번: 'AB-003', '한국어 제목': '긴 제목', '일본어 제목': 'ながい', 배우: '', 발매일: '', oldCasts: [] },
        ]);
    });
});

describe('worksIn의 배우', () => {
    const people = { 葵: { ko: '아오이' }, 蒼: { ko: '아오이', main: '葵', from: '소라' } };
    const row = (폴더, 배우 = '') => ({ 작업: '이미지 저장', 결과: '완료', 메모: '', 품번: 'AB-001', 폴더, 제목: 'AB-001 題', 배우 });
    const cast = (...rows) => worksIn(rows, people, () => '').map(({ 배우, oldCasts }) => [배우, oldCasts])[0];

    it('이력에 없으면 폴더명에서 읽고, 있으면 이력을 쓴다', () => {
        expect(cast(row('/a/AB-001 제목 소라#蒼(B88(E컵)-W60-H84) 혼다 미사키#本田岬'.normalize('NFD')))).toEqual(['아오이(葵), 本田岬', []]);
        expect(cast(row('/a/AB-001 제목 #021'))).toEqual(['', []]);
        expect(cast(row('/a/AB-001 제목#本田岬'), row('/a/AB-001 제목 아오이#葵'))).toEqual(['아오이(葵)', ['本田岬']]);
        expect(cast(row('/a/AB-001', '本田岬'), row('/a/AB-001 제목 아오이#葵'))).toEqual(['本田岬', ['아오이(葵)']]);
    });
});

describe('updateWorks', () => {
    let dir;
    let file;
    const work = (품번, ko, ja, more = {}) => ({ 품번, '한국어 제목': ko, '일본어 제목': ja, 배우: '', 발매일: '', oldCasts: [], ...more });
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-works-'));
        file = join(dir, 'works.csv');
    });
    afterEach(() => rmSync(dir, { recursive: true }));

    it('새 품번과 빈 제목만 채우고 직접 고친 내용은 지킨다', () => {
        expect(updateWorks(file, [work('AB-001', '', 'あ')], {})).toBe(true);
        expect(readFileSync(file, 'utf-8')).toBe('﻿품번,한국어 제목,일본어 제목,배우,발매일,쓰리사이즈\r\nAB-001,,あ,,,\r\n');
        expect(updateWorks(file, [work('AB-001', '', 'あ')], {})).toBe(false);

        writeFileSync(file, '품번,한국어 제목,일본어 제목,메모\nAB-001,고친 제목,,"내 메모"\nZZ-009,직접 추가,,\n');
        expect(updateWorks(file, [work('AB-001', '번역', 'あ'), work('AB-002', '둘', 'い')], {})).toBe(true);
        expect(readFileSync(file, 'utf-8')).toBe('﻿품번,한국어 제목,일본어 제목,메모,배우,발매일,쓰리사이즈\r\nAB-001,고친 제목,あ,내 메모,,,\r\nZZ-009,직접 추가,,,,,\r\nAB-002,둘,い,,,,\r\n');
    });

    it('배우는 이력에 있던 이전 값만 새 값으로 바꾸고 직접 고친 값은 지킨다', () => {
        const header = '품번,한국어 제목,일본어 제목,배우,발매일,쓰리사이즈';
        writeFileSync(file, `${header}\nAB-001,가,あ,葵,,\nAB-002,나,い,직접 고침,2000-01-01,\n`);
        const more = { 배우: '아오이(葵)', 발매일: '2020-01-02', oldCasts: ['葵'] };
        const works = [work('AB-001', '가', 'あ', more), work('AB-002', '나', 'い', more)];
        expect(updateWorks(file, works, {})).toBe(true);
        expect(readFileSync(file, 'utf-8')).toBe(`\uFEFF${header}\r\nAB-001,가,あ,아오이(葵),2020-01-02,\r\nAB-002,나,い,직접 고침,2000-01-01,\r\n`);
        expect(updateWorks(file, works, {})).toBe(false);
    });

    it('쓰리사이즈는 배우 자료를 따라 바뀐다', () => {
        const works = [['AB-001', '아오이 (옛 이름)(葵)'], ['AB-002', '아오이(葵), 本田岬, 모름'], ['AB-003', '本田岬'], ['AB-004', '']]
            .map(([code, 배우]) => work(code, '가', 'あ', { 배우 }));
        const sizes = () => toRows(readFileSync(file, 'utf-8')).map(row => row.쓰리사이즈);
        const people = { 葵: { ko: '아오이', sizes: 'B88-W60-H84' }, 本田岬: { ko: '혼다 미사키', sizes: '' } };
        updateWorks(file, works, people);
        expect(sizes()).toEqual(['B88-W60-H84', '아오이 B88-W60-H84', '', '']);
        expect(updateWorks(file, works, people)).toBe(false);

        people.本田岬.sizes = 'B80-W55-H80';
        expect(updateWorks(file, works, people)).toBe(true);
        expect(sizes()).toEqual(['B88-W60-H84', '아오이 B88-W60-H84, 혼다 미사키 B80-W55-H80', 'B80-W55-H80', '']);
    });

    it('읽을 수 없는 파일은 덮어쓰지 않는다', () => {
        for (const content of [Buffer.from([0xc7, 0xb0, 0xb9, 0xf8]), '코드,제목\nAB-001,가\n']) {
            writeFileSync(file, content);
            expect(() => updateWorks(file, [work('AB-001', '가', 'あ')], {})).toThrow();
            expect(readFileSync(file)).toEqual(Buffer.from(content));
        }
    });
});
