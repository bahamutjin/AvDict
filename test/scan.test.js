import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { extractCode, scanFolders } from '../web/scan.js';

describe('extractCode', () => {
    it.each([
        ['SSIS-001', 'SSIS-001'],
        ['ssni806', 'SSNI-806'],
        ['[2021] start-389 신카와 소라#新川空(B87(F컵)-W57-H86)', 'START-389'],
        ['hhd800.com@SSIS-001-C', 'SSIS-001'],
        ['FC2-PPV-1234567', null],
        ['part01', null],
        ['정리 완료', null],
        ['신카와 소라(B87-W57-H86)', null],
    ])('%s → %s', (name, code) => expect(extractCode(name)).toBe(code));
});

describe('scanFolders', () => {
    let root;
    beforeAll(() => {
        root = mkdtempSync(join(tmpdir(), 'avdict-scan-'));
        for (const dir of ['SSIS-001', '배우별/START-389', '.hidden/ABP-123']) mkdirSync(join(root, dir), { recursive: true });
        writeFileSync(join(root, 'IPX-001.mp4'), '');
    });
    afterAll(() => rmSync(root, { recursive: true }));

    it('하위 폴더만 재귀적으로 읽고 숨김 폴더와 파일은 제외한다', async () => {
        const result = await scanFolders(root);
        expect(result.items.map(i => i.code).sort()).toEqual(['SSIS-001', 'START-389']);
        expect(result.skipped).toEqual(['배우별']);
    });

    it('없는 폴더는 오류로 처리한다', async () => {
        await expect(scanFolders(join(root, 'none'))).rejects.toThrow('ENOENT');
    });
});
