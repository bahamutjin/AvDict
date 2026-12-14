import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// 시험용 폴더는 한 드라이브에 있으므로, crossDrive이면 다른 드라이브로 옮길 때의 오류를 흉내 낸다.
const state = vi.hoisted(() => ({ crossDrive: false, free: null, broken: false }));
vi.mock('fs/promises', async (original) => {
    const real = await original();
    return {
        ...real,
        rename: (from, to) => (state.crossDrive && !from.includes('.avdict-moving-')
            ? Promise.reject(Object.assign(new Error('EXDEV'), { code: 'EXDEV' })) : real.rename(from, to)),
        statfs: (path) => (state.free === null ? real.statfs(path) : Promise.resolve({ bavail: state.free, bsize: 1 })),
        utimes: async (path, ...times) => {
            if (state.broken) await real.writeFile(path, '');
            return real.utimes(path, ...times);
        },
    };
});
const { moveInto } = await import('../web/move.js');

describe('moveInto', () => {
    let root;
    let from;
    let to;
    beforeEach(() => {
        Object.assign(state, { crossDrive: false, free: null, broken: false });
        root = mkdtempSync(join(tmpdir(), 'avdict-move-'));
        from = join(root, 'G', 'SSIS-001 제목');
        to = join(root, 'E', '아오이 츠카사#葵つかさ');
        mkdirSync(join(from, '안쪽', '빈 폴더'), { recursive: true });
        mkdirSync(join(root, 'E'));
        writeFileSync(join(from, 'a.mp4'), '영상 내용');
        writeFileSync(join(from, '안쪽', 'a.srt'), '자막');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    const expectMoved = (path) => {
        expect(path).toBe(join(to, 'SSIS-001 제목'));
        expect(readFileSync(join(path, 'a.mp4'), 'utf8')).toBe('영상 내용');
        expect(readFileSync(join(path, '안쪽', 'a.srt'), 'utf8')).toBe('자막');
        expect(existsSync(join(path, '안쪽', '빈 폴더'))).toBe(true);
        expect(existsSync(from)).toBe(false);
        expect(readdirSync(to)).toEqual(['SSIS-001 제목']);
    };
    const expectKept = () => {
        expect(readFileSync(join(from, 'a.mp4'), 'utf8')).toBe('영상 내용');
        expect(readFileSync(join(from, '안쪽', 'a.srt'), 'utf8')).toBe('자막');
    };

    it('같은 드라이브에서는 배우 폴더를 만들어 바로 옮긴다', async () => expectMoved((await moveInto(from, to)).path));

    it('다른 드라이브면 모두 복사하고 확인한 뒤 원본을 지운다', async () => {
        state.crossDrive = true;
        const { mtimeMs } = statSync(join(from, 'a.mp4'));
        const progress = [];
        const { path, left } = await moveInto(from, to, (...values) => progress.push(values));
        expectMoved(path);
        expect(left).toBe('');
        expect(progress.at(-1)[0]).toBe(progress.at(-1)[1]);
        expect(Math.abs(statSync(join(path, 'a.mp4')).mtimeMs - mtimeMs)).toBeLessThan(2000);
    });

    it('복사한 파일이 다르면 원본을 지우지 않고 복사본을 치운다', async () => {
        Object.assign(state, { crossDrive: true, broken: true });
        await expect(moveInto(from, to)).rejects.toThrow('원본은 그대로');
        expectKept();
        expect(readdirSync(to)).toEqual([]);
    });

    it('공간이 부족하면 복사하지 않는다', async () => {
        Object.assign(state, { crossDrive: true, free: 3 });
        await expect(moveInto(from, to)).rejects.toThrow('공간이 부족');
        expectKept();
    });

    it('같은 이름이 있거나, 자기 안이거나, 이미 그곳이면 옮기지 않는다', async () => {
        mkdirSync(join(to, 'ssis-001 제목'), { recursive: true });
        await expect(moveInto(from, to)).rejects.toThrow('같은 이름');
        await expect(moveInto(from, from)).rejects.toThrow('자기 안');
        await expect(moveInto(from, join(from, '안쪽'))).rejects.toThrow('자기 안');
        await expect(moveInto(from, join(root, 'G'))).rejects.toThrow('이미 이 폴더');
        expectKept();
    });
});
