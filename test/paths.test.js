import { describe, it, expect } from 'vitest';
import { movePath, nameOf, parentOf, rootOf, separatorOf } from '../web/paths.js';
import { movedOutside, savedImages, undoableRenames } from '../web/history.js';

describe('Windows 경로', () => {
    it('이름과 상위 폴더를 나눈다', () => {
        expect(nameOf('G:\\영상\\A-1 ▶ 제목')).toBe('A-1 ▶ 제목');
        expect(parentOf('G:\\영상\\A-1')).toBe('G:\\영상');
        expect(nameOf('A-1')).toBe('A-1');
    });

    it('드라이브, 공유 폴더, 맥 볼륨의 루트를 찾고, 맥 시동 디스크는 모른다고 본다', () => {
        expect(rootOf('G:\\영상\\A-1')).toBe('G:\\');
        expect(rootOf('\\\\nas\\영상\\가\\A-1')).toBe('\\\\nas\\영상\\');
        expect(rootOf('/Volumes/NAS/A-1')).toBe('/Volumes/NAS/');
        expect(rootOf('/Users/me/A-1')).toBe('');
    });

    it('맥 경로는 /, 윈도우 경로는 \\로 잇는다', () => {
        expect(separatorOf('/Volumes/NAS/가')).toBe('/');
        expect(separatorOf('G:\\가')).toBe('\\');
        expect(separatorOf('\\\\nas\\가')).toBe('\\');
    });

    it('하위 경로만 옮기고 이름이 비슷한 폴더는 그대로 둔다', () => {
        const move = (path) => movePath(path, 'G:\\A-1', 'G:\\A-1 가');
        expect(move('G:\\A-1')).toBe('G:\\A-1 가');
        expect(move('g:\\A-1\\B-2')).toBe('G:\\A-1 가\\B-2');
        expect(move('G:\\A-10')).toBe('G:\\A-10');
        expect(movePath('\\\\nas\\v\\A-1\\B-2', '\\\\nas\\v\\A-1', '\\\\nas\\v\\C')).toBe('\\\\nas\\v\\C\\B-2');
    });

    it('상위 폴더 이름이 바뀌어도 하위 폴더의 이력과 되돌리기가 이어진다', async () => {
        const move = (before, 폴더) => ({ 작업: '폴더명 변경', 폴더, 품번: 'X-1', 결과: '완료', 메모: `이전 경로: ${before}` });
        const rows = [
            { 작업: '이미지 저장', 폴더: 'G:\\A-1\\B-2', 품번: 'B-2', 결과: '완료', 메모: '' },
            move('G:\\A-1\\B-2', 'G:\\A-1\\B-2 가'),
            move('g:\\A-1', 'G:\\A-1 나'),
        ];
        expect([...savedImages(rows).keys()]).toEqual(['G:\\A-1 나\\B-2 가']);
        expect(undoableRenames(rows).map(({ path, name }) => [path, name])).toEqual([['G:\\A-1 나', 'A-1'], ['G:\\A-1 나\\B-2 가', 'B-2']]);
        expect(await movedOutside(rows, [{ code: 'B-2', path: 'G:\\A-1 나\\B-2 다' }], async () => true))
            .toEqual([['G:\\A-1 나\\B-2 가', 'G:\\A-1 나\\B-2 다']]);
    });
});
