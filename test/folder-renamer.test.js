import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createFolderRenamer } from '../web/folder-renamer.js';

describe('folder-renamer', () => {
    let dir;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'avdict-renamer-')); });
    afterEach(() => rmSync(dir, { recursive: true }));

    it('CSV에서 배우를 읽고 사이즈가 여럿이면 used 값을 쓴다', () => {
        writeFileSync(join(dir, 'actress_sizes.csv'), 'ja,ko,sizes,used,source\r\n末広純,스에히로 준,,true,"a, ""b"""\r\n'
            + '初川みなみ,하츠카와 미나미,B88-W56-H88,false,x\r\n初川みなみ,하츠카와 미나미,B86-W59-H88,true,x\r\n');
        expect(createFolderRenamer(dir).people()).toEqual({
            末広純: { ko: '스에히로 준', sizes: '' }, 初川みなみ: { ko: '하츠카와 미나미', sizes: 'B86-W59-H88' },
        });
    });

    it('등록할 때 쓴 폴더명에서 품번별 배우를 읽는다', () => {
        writeFileSync(join(dir, 'actress_sizes.csv'), 'ja,ko,sizes,used,source,original\r\n'
            + 'JULIA,줄리아,,true,MIDE-192 제목,MIDE-192 제목\r\n五条恋,고조 렌,,true,(수동 편집),[삭제]SONE-169 제목\r\n末広純,스에히로 준,,true,(AvDict),(AvDict)\r\n');
        expect(createFolderRenamer(dir).codes()).toEqual({ 'MIDE-192': ['JULIA'], 'SONE-169': ['五条恋'] });
    });

    it('folder-renamer가 없으면 아무것도 쓰지 않는다', async () => {
        const shared = createFolderRenamer(join(dir, 'none'));
        expect(shared.people()).toEqual({});
        expect(shared.codes()).toEqual({});
        await shared.add('新川空', '아라카와 소라');
        expect(readdirSync(dir)).toEqual([]);
    });

    it('저장에 실패하면 알린다', async () => {
        writeFileSync(join(dir, 'common.py'), 'raise RuntimeError("broken")');
        await expect(createFolderRenamer(dir).add('新川空', '아라카와 소라')).rejects.toThrow(/추가 실패: RuntimeError: broken/);
        expect(existsSync(join(dir, 'actress_sizes.csv'))).toBe(false);
    });
});
