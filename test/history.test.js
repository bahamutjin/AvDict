import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { addHistory, readHistory } from '../web/history.js';

describe('history', () => {
    let dir;
    let file;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-history-'));
        file = join(dir, 'history.csv');
    });
    afterEach(() => rmSync(dir, { recursive: true }));

    it('파일이 없으면 빈 이력을 반환한다', async () => {
        expect(await readHistory(file)).toEqual([]);
    });

    it('쉼표, 따옴표, 줄바꿈이 있어도 그대로 다시 읽는다', async () => {
        const entry = { 작업: '조회', 폴더: '/a, b/"c"', 품번: 'SSIS-001', 제목: '1행\n2행', 저장: 0 };
        await addHistory(file, [entry]);
        await addHistory(file, [{ 품번: 'START-389' }]);

        const rows = await readHistory(file);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({ ...entry, 저장: '0', 배우: '' });
        expect(rows[0].일시).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
        expect(rows[1].품번).toBe('START-389');
        expect(readFileSync(file, 'utf-8').match(/일시/g)).toHaveLength(1);
    });

    it('수식으로 시작하는 값은 엑셀에서 실행되지 않게 저장한다', async () => {
        await addHistory(file, [{ 제목: '=HYPERLINK("x")' }]);
        expect(readFileSync(file, 'utf-8')).toContain(`"'=HYPERLINK(""x"")"`);
        expect((await readHistory(file))[0].제목).toBe('=HYPERLINK("x")');
    });

    it('마지막 줄바꿈이 없는 파일에도 새 줄로 추가한다', async () => {
        await addHistory(file, [{ 품번: 'A-1' }]);
        appendFileSync(file, '2026-01-01 00:00:00,조회,,B-2');
        await addHistory(file, [{ 품번: 'C-3' }]);
        expect((await readHistory(file)).map(r => r.품번)).toEqual(['A-1', 'B-2', 'C-3']);
    });
});
