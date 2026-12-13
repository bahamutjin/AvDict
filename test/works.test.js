import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { titleInFolder, updateWorks, worksIn } from '../web/works.js';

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
            row('AB-001', '/a/AB-001 폴더 제목', 'AB-001 タイトル 葵'),
            row('AB-002', '/a/AB-002'),
            row('AB-003', '/a/AB-003 긴', 'AB-003 ながい', { 작업: '폴더명 변경', 메모: '이전 경로: /a/AB-003 긴 제목' }),
            row('AB-001', '/a/AB-001'),
        ];
        expect(worksIn(rows, { 葵: { ko: '아오이' } }, title => ({ タイトル: '번역 제목' })[title])).toEqual([
            { 품번: 'AB-001', '한국어 제목': '번역 제목', '일본어 제목': 'タイトル' },
            { 품번: 'AB-003', '한국어 제목': '긴 제목', '일본어 제목': 'ながい' },
        ]);
    });
});

describe('updateWorks', () => {
    let dir;
    let file;
    const work = (품번, ko, ja) => ({ 품번, '한국어 제목': ko, '일본어 제목': ja });
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-works-'));
        file = join(dir, 'works.csv');
    });
    afterEach(() => rmSync(dir, { recursive: true }));

    it('새 품번과 빈 제목만 채우고 직접 고친 내용은 지킨다', () => {
        expect(updateWorks(file, [work('AB-001', '', 'あ')])).toBe(true);
        expect(readFileSync(file, 'utf-8')).toBe('﻿품번,한국어 제목,일본어 제목\r\nAB-001,,あ\r\n');
        expect(updateWorks(file, [work('AB-001', '', 'あ')])).toBe(false);

        writeFileSync(file, '품번,한국어 제목,일본어 제목,메모\nAB-001,고친 제목,,"내 메모"\nZZ-009,직접 추가,,\n');
        expect(updateWorks(file, [work('AB-001', '번역', 'あ'), work('AB-002', '둘', 'い')])).toBe(true);
        expect(readFileSync(file, 'utf-8')).toBe('﻿품번,한국어 제목,일본어 제목,메모\r\nAB-001,고친 제목,あ,내 메모\r\nZZ-009,직접 추가,,\r\nAB-002,둘,い,\r\n');
    });

    it('읽을 수 없는 파일은 덮어쓰지 않는다', () => {
        for (const content of [Buffer.from([0xc7, 0xb0, 0xb9, 0xf8]), '코드,제목\nAB-001,가\n']) {
            writeFileSync(file, content);
            expect(() => updateWorks(file, [work('AB-001', '가', 'あ')])).toThrow();
            expect(readFileSync(file)).toEqual(Buffer.from(content));
        }
    });
});
