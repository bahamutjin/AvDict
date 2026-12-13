import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { watchVersion } from '../web/version.js';

describe('코드 버전', () => {
    afterEach(() => vi.useRealTimers());

    it('켠 뒤에 코드 내용이 바뀌었을 때만 옛 버전으로 본다', () => {
        vi.useFakeTimers();
        const root = mkdtempSync(join(tmpdir(), 'avdict-version-'));
        for (const dir of ['lib', 'web']) mkdirSync(join(root, dir));
        const write = (text) => writeFileSync(join(root, 'web/a.js'), text);
        write('1');
        const version = watchVersion(root);
        const later = () => { vi.advanceTimersByTime(4000); return version.isOld(); };
        write('1');
        writeFileSync(join(root, 'web/words.txt'), '사용자가 고치는 목록');
        expect(later()).toBe(false);
        write('2');
        expect(later()).toBe(true);
        write('1');
        expect(later()).toBe(false);
        rmSync(root, { recursive: true });
    });
});
