import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { addHistory, movedOutside, readHistory, replacePaths, savedImages, undoableRenames } from '../web/history.js';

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

    describe('앱 밖에서 바뀐 폴더명', () => {
        const saved = (폴더, 품번 = 'A-01') => ({ 작업: '이미지 저장', 폴더, 품번, 결과: '완료' });
        const renamed = (before, 폴더, 품번 = 'A-01') => ({ 작업: '폴더명 변경', 폴더, 품번, 결과: '완료', 메모: `이전 경로: ${before}` });
        const now = (...paths) => paths.map(path => ({ code: 'A-01', path }));
        const gone = async () => true;
        const find = async (items, isGone, ...entries) => {
            await addHistory(file, entries);
            return movedOutside(await readHistory(file), items, isGone);
        };

        it('이력의 경로를 지금 이름으로 덮어쓰고 원본을 백업한다', async () => {
            const moves = await find(now('/v/A-01 다 $&'), gone, saved('/v/A-01'), renamed('/v/A-01', '/v/A-01 나'), saved('/v/B-02', 'B-02'), saved('/v/A-01 나/C-03', 'C-03'));
            expect(moves).toEqual([['/v/A-01 나', '/v/A-01 다 $&']]);
            const before = readFileSync(file, 'utf-8');
            replacePaths(file, moves);
            const rows = await readHistory(file);
            expect([...savedImages(rows).keys()].sort()).toEqual(['/v/A-01 다 $&', '/v/A-01 다 $&/C-03', '/v/B-02']);
            expect(undoableRenames(rows)).toMatchObject([{ path: '/v/A-01 다 $&', name: 'A-01' }]);
            expect(rows[0].일시).toMatch(/^\d{4}-/);
            const backup = readdirSync(dir).filter(name => /^history\.backup-\d{14}\.csv$/.test(name));
            expect(backup).toHaveLength(1);
            expect(readFileSync(join(dir, backup[0]), 'utf-8')).toBe(before);
            expect(await movedOutside(rows, now('/v/A-01 다 $&'), gone)).toEqual([]);
        });

        it('모은 폴더는 되돌리기 목록에 넣지 않고, 이름 변경은 옮긴 곳까지 따라간다', async () => {
            await addHistory(file, [renamed('/v/A-01', '/v/A-01 나'), { ...renamed('/v/A-01 나', '/w/A-01 나'), 작업: '폴더 이동' }]);
            expect(undoableRenames(await readHistory(file))).toMatchObject([{ path: '/w/A-01 나', name: 'A-01' }]);
        });

        it('원래 이름으로 직접 되돌렸으면 되돌릴 것이 없다', async () => {
            replacePaths(file, await find(now('/v/A-01'), gone, renamed('/v/A-01', '/v/A-01 나')));
            expect(undoableRenames(await readHistory(file))).toEqual([]);
        });

        it('다른 폴더일 수 있으면 바꾸지 않는다', async () => {
            expect(await find(now('/v/A-01 다'), async () => false, saved('/v/A-01'))).toEqual([]);   // 옛 폴더가 남아 있음
            expect(await movedOutside(await readHistory(file), now('/v/A-01 다', '/v/A-01 라'), gone)).toEqual([]);   // 같은 품번이 둘
            expect(await find(now('/v/A-01 다'), gone, saved('/v/A-01 다'), saved('/v/A-01'))).toEqual([]);   // 함께 있던 폴더
        });
    });
});
