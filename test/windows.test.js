import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { addHistory } from '../web/history.js';
import { renameFolder } from '../web/rename.js';
import { checkWritable, replaceFile } from '../web/save.js';
import { actualPath, hasImages, isGone, scanFolders } from '../web/scan.js';

// Excel처럼 다른 프로그램의 쓰기를 막고 파일을 연다. 돌려주는 함수로 닫는다.
async function lock(file) {
    const script = `$f = [IO.File]::Open($env:LOCK_FILE, 'Open', 'ReadWrite', 'Read'); [Console]::Out.WriteLine('ok'); [void][Console]::In.ReadLine(); $f.Close()`;
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', script], { env: { ...process.env, LOCK_FILE: file } });
    await new Promise((resolve, reject) => {
        child.stdout.once('data', resolve);
        child.once('exit', () => reject(new Error('파일을 잠그지 못했습니다.')));
    });
    return () => new Promise((resolve) => { child.once('exit', resolve); child.stdin.end('\n'); });
}

describe.runIf(process.platform === 'win32')('Windows 파일', () => {
    let root;
    beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'avdict-win-')); });
    afterEach(() => rmSync(root, { recursive: true }));

    it('다른 프로그램이 연 CSV는 바꾸지 않고 닫을 파일을 알린다', async () => {
        const file = join(root, 'history.csv');
        await addHistory(file, [{ 품번: 'A-01' }]);
        const before = readFileSync(file, 'utf-8');
        const unlock = await lock(file);
        try {
            await expect(checkWritable(file)).rejects.toThrow('history.csv에 저장할 수 없습니다');
            await expect(addHistory(file, [{ 품번: 'B-02' }])).rejects.toThrow('닫고');
            expect(() => replaceFile(file, 'x')).toThrow('닫고');
            expect(readFileSync(file, 'utf-8')).toBe(before);
            expect(readdirSync(root)).toEqual(['history.csv']);
        } finally {
            await unlock();
        }
        await checkWritable(file);
        replaceFile(file, 'x');
        expect(readFileSync(file, 'utf-8')).toBe('x');
    }, 20000);

    it('없는 파일은 만들지 않고 쓸 수 있는 것으로 본다', async () => {
        await checkWritable(join(root, 'none.csv'));
        expect(existsSync(join(root, 'none.csv'))).toBe(false);
    });

    it('폴더 안의 파일이 열려 있으면 이름을 바꾸지 않고 이유를 알린다', async () => {
        const path = join(root, 'A-01');
        mkdirSync(path);
        writeFileSync(join(path, 'a.mp4'), '');
        const unlock = await lock(join(path, 'a.mp4'));
        try {
            await expect(renameFolder(path, 'A-01 가')).rejects.toThrow('다른 프로그램이 이 폴더를 쓰고 있어');
        } finally {
            await unlock();
        }
        expect(await renameFolder(path, 'A-01 가')).toBe(join(root, 'A-01 가'));
    }, 20000);

    it('이름이 NFD인 폴더를 읽고, 이력의 NFC 경로로도 찾아 이름을 바꾼다', async () => {
        const disk = join(root, '배우별'.normalize('NFD'), 'SSIS-001 여행'.normalize('NFD'));
        mkdirSync(join(disk, '사진'.normalize('NFD')), { recursive: true });
        writeFileSync(join(disk, '사진'.normalize('NFD'), 'a.jpg'), '');
        const { items } = await scanFolders(root);
        expect(items).toEqual([{ folder: '배우별\\SSIS-001 여행', code: 'SSIS-001', path: disk }]);
        expect(await hasImages(items[0].path)).toBe(true);
        expect(await actualPath(disk.normalize('NFC'))).toBe(disk);
        expect(await isGone(disk.normalize('NFC'))).toBe(false);
        await renameFolder(disk, 'SSIS-001 여행');
        expect(readdirSync(join(root, '배우별'.normalize('NFD')))).toEqual(['SSIS-001 여행']);
    });

    it('연결이 끊긴 드라이브와 Mac 경로는 없어진 폴더로 보지 않는다', async () => {
        const free = [...'QRSTUVWXYZ'].find(letter => !existsSync(`${letter}:\\`));
        expect(await isGone(`${free}:\\A-01`)).toBe(false);
        expect(await isGone('/Volumes/NAS/A-01')).toBe(false);
        expect(await isGone(join(root, 'A-01'))).toBe(true);
    });

    it('시스템 폴더는 읽지 않고 드라이브 문자는 대문자로 맞춘다', async () => {
        for (const name of ['$RECYCLE.BIN/ABP-123', 'System Volume Information/ABP-124', 'SSIS-001']) mkdirSync(join(root, name), { recursive: true });
        const { items } = await scanFolders(root[0].toLowerCase() + root.slice(1));
        expect(items.map(item => item.path)).toEqual([join(root[0].toUpperCase() + root.slice(1), 'SSIS-001')]);
    });

    it('전체 경로가 260자를 넘어도 이름을 바꾼다', async () => {
        const parent = join(root, '가'.repeat(120), '나'.repeat(120));
        mkdirSync(join(parent, 'A-01'), { recursive: true });
        await renameFolder(join(parent, 'A-01'), 'A-01 다', { file: 'A-01_title.txt', text: '전체' });
        expect(readdirSync(join(parent, 'A-01 다'))).toEqual(['A-01_title.txt']);
    });
});
