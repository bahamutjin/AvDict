import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createFolderRenamer } from '../web/folder-renamer.js';

describe('folder-renamer', () => {
    let dir;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'avdict-renamer-')); });
    afterEach(() => rmSync(dir, { recursive: true }));

    it('JSON과 CSV의 배우를 합쳐 읽는다', () => {
        writeFileSync(join(dir, 'actresses.json'), JSON.stringify({ 新川空: { ja: '新川空', ko: '아라카와 소라', sizes: 'B87-W57-H86' } }));
        writeFileSync(join(dir, 'actress_sizes.csv'), 'ja,ko,sizes,used,source\r\n末広純,스에히로 준,,true,"a, ""b"""\r\n');
        expect(createFolderRenamer(dir).people()).toEqual({
            末広純: { ko: '스에히로 준', sizes: '' }, 新川空: { ko: '아라카와 소라', sizes: 'B87-W57-H86' },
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
