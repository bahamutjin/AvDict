import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { createFolderRenamer } from '../web/folder-renamer.js';

const REAL = fileURLToPath(new URL('../../folder-renamer', import.meta.url));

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

    it('다른 이름(main)은 대표의 정보를 준다', () => {
        writeFileSync(join(dir, 'actress_sizes.csv'), 'ja,ko,sizes,used,main\r\n旧名,옛 이름,B80-W55-H80,true,新名\r\n新名,새 이름,B82-W56-H82,true,\r\n別名,다른 이름,,true,없음\r\n');
        expect(createFolderRenamer(dir).people()).toEqual({
            新名: { ko: '새 이름', sizes: 'B82-W56-H82' },
            旧名: { ko: '새 이름', sizes: 'B82-W56-H82', main: '新名', from: '옛 이름' },
            別名: { ko: '다른 이름', sizes: '' },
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

    // web의 Python 스크립트는 folder-renamer의 함수를 쓰므로, 그쪽이 바뀌어 깨지는 것을 실제 코드의 복사본으로 확인한다.
    it.skipIf(!existsSync(join(REAL, 'venv/bin/python')))('실제 folder-renamer 코드로 번역·배우·대표 이름을 저장한다', async () => {
        for (const file of readdirSync(REAL).filter(name => name.endsWith('.py') || name === 'sites.txt')) copyFileSync(join(REAL, file), join(dir, file));
        symlinkSync(join(REAL, 'venv'), join(dir, 'venv'));
        const shared = createFolderRenamer(dir);

        await shared.translate('原題1', '번역 제목1');
        await shared.translate('原題2', '번역 제목2');
        expect([shared.translated('原題1'), shared.translated('原題2')]).toEqual(['번역 제목1', '번역 제목2']);

        await shared.add('新名', '새 이름');
        await shared.add('旧名', '옛 이름');
        await shared.link('旧名', '新名');
        expect(shared.people().旧名).toEqual({ ko: '새 이름', sizes: '', main: '新名', from: '옛 이름' });

        writeFileSync(join(dir, 'size_lookups.json'), JSON.stringify({ 新名: { sites: { 'a.com': 'B80(C컵)-W55-H80' } } }));
        await shared.chooseSize('新名', '새 이름', 'a.com');
        expect(shared.people().旧名.sizes).toBe('B80(C컵)-W55-H80');

        // 시트의 배우 정보를 합친다: CSV의 빈 칸만 채우고, 없는 배우와 열은 추가하고, 다른 값은 CSV를 따른다.
        expect(await shared.mergeSheet([['ja', 'ko', 'sizes', '생년월일'], ['新名', '다른 이름', 'B90-W60-H90', '2000-01-01'],
            ['新名', '새 이름', 'B81-W55-H80', ''], ['他人', '타인', '', '1999-09-09']])).toEqual({ added: 1, filled: 1 });
        expect(shared.people().新名).toEqual({ ko: '새 이름', sizes: 'B80(C컵)-W55-H80' });
        expect(shared.people().他人).toEqual({ ko: '타인', sizes: '' });
        expect(readFileSync(join(dir, 'actress_sizes.csv'), 'utf-8')).toContain('2000-01-01');
        expect(await shared.mergeSheet([['ja', 'ko'], ['新名', '새 이름']])).toEqual({ added: 0, filled: 0 });
    }, 60000);
});
