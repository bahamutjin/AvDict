import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { renameFolder } from '../web/rename.js';
import { savedImages, undoableRenames } from '../web/history.js';

describe('renameFolder', () => {
    let root;
    beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'avdict-rename-')); });
    afterEach(() => rmSync(root, { recursive: true }));

    it('내용을 유지한 채 이름을 바꾸고 전체 제목을 폴더 안에 남긴다', async () => {
        mkdirSync(join(root, 'SSIS-001'));
        writeFileSync(join(root, 'SSIS-001/a.mp4'), 'x');
        const target = await renameFolder(join(root, 'SSIS-001'), 'SSIS-001 여행', { file: 'SSIS-001_title.txt', text: '전체' });
        expect(target).toBe(join(root, 'SSIS-001 여행'));
        expect(readdirSync(target).sort()).toEqual(['SSIS-001_title.txt', 'a.mp4']);
        expect(readFileSync(join(target, 'SSIS-001_title.txt'), 'utf-8')).toBe('전체');
        expect(existsSync(join(root, 'SSIS-001'))).toBe(false);
    });

    it('같은 이름의 폴더가 있으면 비어 있어도 덮어쓰지 않는다', async () => {
        mkdirSync(join(root, 'ssis-001'));
        mkdirSync(join(root, 'SSIS-001 여행'.normalize('NFD')));
        await expect(renameFolder(join(root, 'ssis-001'), 'SSIS-001 여행', { file: 'x.txt', text: '' })).rejects.toThrow('이미 있습니다');
        expect(readdirSync(join(root, 'ssis-001'))).toEqual([]);
    });
});

describe('savedImages', () => {
    it('이미지를 저장한 뒤 바뀐 폴더명과 상위 폴더명을 따라간다', () => {
        const move = (before, 폴더, 결과 = '완료') => ({ 작업: '폴더명 변경', 폴더, 결과, 메모: `이전 경로: ${before}` });
        const saved = { 작업: '이미지 저장', 폴더: '/v/A-1/B-2', 결과: '완료', 메모: '' };
        const rows = [saved, move('/v/A-1/B-2', '/v/A-1/B-2 제목'), move('/v/A-1', '/v/A-1 제목'), move('/v/A-1 제목', '/v/X', '실패')];
        expect([...savedImages(rows).keys()]).toEqual(['/v/A-1 제목/B-2 제목']);
    });
});

describe('undoableRenames', () => {
    const move = (before, 폴더, 작업 = '폴더명 변경', 결과 = '완료') => ({ 작업, 폴더, 결과, 메모: `이전 경로: ${before}` });
    const undoable = (...rows) => undoableRenames(rows).map(({ id, path, name }) => [id, path, name]);

    it('여러 번 바꾼 폴더는 마지막 변경부터 하나씩 되돌린다', () => {
        const rows = [move('/v/A-1', '/v/A-1 가'), move('/v/A-1 가', '/v/A-1 나'), move('/v/B-2', '/v/B-2 가', '폴더명 변경', '실패')];
        expect(undoable(...rows)).toEqual([[1, '/v/A-1 나', 'A-1 가']]);
        rows.push(move('/v/A-1 나', '/v/A-1 가', '폴더명 되돌리기'));
        expect(undoable(...rows)).toEqual([[0, '/v/A-1 가', 'A-1']]);
        rows.push(move('/v/A-1 가', '/v/A-1', '폴더명 되돌리기'));
        expect(undoable(...rows)).toEqual([]);
    });

    it('상위 폴더를 바꾸거나 되돌려도 하위 폴더의 지금 경로를 따라간다', () => {
        const rows = [move('/v/A-1/B-2', '/v/A-1/B-2 가'), move('/v/A-1', '/v/A-1 가')];
        expect(undoable(...rows)).toEqual([[1, '/v/A-1 가', 'A-1'], [0, '/v/A-1 가/B-2 가', 'B-2']]);
        rows.push(move('/v/A-1 가', '/v/A-1', '폴더명 되돌리기'));
        expect(undoable(...rows)).toEqual([[0, '/v/A-1/B-2 가', 'B-2']]);
    });
});
