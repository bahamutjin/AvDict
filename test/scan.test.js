import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { extractCode, hasImages, scanFolders, subtitleFiles } from '../web/scan.js';

describe('extractCode', () => {
    it.each([
        ['SSIS-001', 'SSIS-001'],
        ['ssni806', 'SSNI-806'],
        ['[2021] start-389 신카와 소라#新川空(B87(F컵)-W57-H86)', 'START-389'],
        ['hhd800.com@SSIS-001-C', 'SSIS-001'],
        ['FC2-PPV-1234567', 'FC2-PPV-1234567'],
        ['[삭제] fc2ppv 4409072 제목', 'FC2-PPV-4409072'],
        ['FC2-4409072-1', 'FC2-PPV-4409072'],
        ['FC2 모음', null],
        ['part01', null],
        ['정리 완료', null],
        ['신카와 소라(B87-W57-H86)', null],
        // 앞 숫자 접두(MGS 素人): 하이픈 꼴이면 숫자 3자리까지 품번
        ['[삭제] 300NTK-387 AAA(아쉽) 제목', '300NTK-387'],
        ['[삭제]529STCV-396 AAAA 제목', '529STCV-396'],
        ['259luxu-1497 AAAA', '259LUXU-1497'],
        ['G:\\AV\\459TEN-059 AAAAA', '459TEN-059'],
        // 하이픈 없는 FANZA cid는 접두를 떼던 예전 그대로
        ['118abp00123', 'ABP-00123'],
        ['1sdab00123', 'SDAB-00123'],
        ['h_1234abc00123', 'ABC-00123'],
        // 숫자가 3자리가 아니거나 앞에 영문·숫자가 붙으면 접두로 보지 않음
        ['20240510SSIS-001', 'SSIS-001'],
        ['1080SSIS-001', 'SSIS-001'],
        ['13DSVR-1234', 'DSVR-1234'],
        ['hhd800.com@SSIS-001', 'SSIS-001'],
        ['x300NTK-387', 'NTK-387'],
        ['FC2-PPV-1234567 300NTK-387', 'FC2-PPV-1234567'],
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

    it('하위에 품번 폴더가 없으면 선택한 폴더의 품번 1건만 처리한다', async () => {
        const path = join(root, 'SSIS-001');
        expect((await scanFolders(path)).items).toEqual([{ folder: 'SSIS-001', code: 'SSIS-001', path }]);
        expect((await scanFolders(`${path}/`)).items).toEqual([{ folder: 'SSIS-001', code: 'SSIS-001', path }]);
    });

    it('품번 폴더가 하위에 있으면 선택한 폴더는 포함하지 않는다', async () => {
        const parent = join(root, 'ABP-100');
        mkdirSync(join(parent, 'ABP-101'), { recursive: true });
        expect((await scanFolders(parent)).items.map(i => i.code)).toEqual(['ABP-101']);
        rmSync(parent, { recursive: true });
    });

    it('사진은 폴더 안과 품번이 없는 하위 폴더에서만 찾는다', async () => {
        const dir = join(root, 'IPX-100');
        for (const sub of ['사진', 'IPX-101']) mkdirSync(join(dir, sub), { recursive: true });
        writeFileSync(join(dir, '._a.jpg'), '');
        writeFileSync(join(dir, 'a.mp4'), '');
        writeFileSync(join(dir, 'IPX-101/b.jpg'), '');
        expect(await hasImages(dir)).toBe(false);
        writeFileSync(join(dir, '사진/c.PNG'), '');
        expect(await hasImages(dir)).toBe(true);
        rmSync(dir, { recursive: true });
    });

    it('폴더와 품번이 없는 하위 폴더에서 자막 파일을 찾는다', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'avdict-subs-'));
        for (const sub of ['Subs', 'SSIS-002']) mkdirSync(join(dir, sub));
        for (const name of ['a.mp4', 'a.txt', '._a.srt', 'SSIS-002/b.srt']) writeFileSync(join(dir, name), '');
        expect(await subtitleFiles(dir)).toEqual([]);
        for (const name of ['한글.ko.SRT', 'Subs/c.smi']) writeFileSync(join(dir, name), '');
        expect(await subtitleFiles(dir)).toEqual(['한글.ko.SRT', 'c.smi']);
        rmSync(dir, { recursive: true });
        await expect(subtitleFiles(dir)).rejects.toThrow('ENOENT');
    });

    it('없는 폴더는 오류로 처리한다', async () => {
        await expect(scanFolders(join(root, 'none'))).rejects.toThrow('ENOENT');
    });
});
