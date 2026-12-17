import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { claudeCli, reactionsWithClaude, summarizeReactions } from '../web/claude.js';

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'claude-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const fake = (body) => {
    const file = join(dir, 'claude');
    writeFileSync(file, `#!/usr/bin/env node\nlet text = '';\nprocess.stdin.on('data', d => { text += d; }).on('end', () => { ${body} });\n`);
    chmodSync(file, 0o755);
    return file;
};
const posts = [{ account: 'a', text: '最高', own: false }];

it.skipIf(process.platform === 'win32')('게시물을 표준 입력으로 주고 답을 소식, 반응, 대표 글로 나눈다', async () => {
    const cli = fake("console.log(JSON.stringify({ result: text.includes('@a: 最高') && process.argv.includes('--strict-mcp-config') ? '반응: 좋아한다.\\n1: 최고' : '' }))");
    expect(await reactionsWithClaude('배우', posts, cli)).toEqual({ news: [], mood: ['좋아한다.'], works: [], quotes: [{ at: 0, text: '최고' }] });
});

it.skipIf(process.platform === 'win32')('오류와 형식이 다른 답은 실패로 본다', async () => {
    await expect(reactionsWithClaude('배우', posts, fake("console.log(JSON.stringify({ is_error: true, result: '한도' }))"))).rejects.toThrow('한도');
    await expect(reactionsWithClaude('배우', posts, fake("console.log(JSON.stringify({ result: '요약할 수 없습니다' }))"))).rejects.toThrow('형식');
    await expect(reactionsWithClaude('배우', posts, fake(''))).rejects.toThrow('응답');
});

it('Gemini가 실패할 때만 Claude가 이어받는다', async () => {
    const ok = { news: [], mood: [], quotes: [] };
    const claude = vi.fn(async () => ok);
    expect(await summarizeReactions('배우', posts, { agy: async () => ok, claude })).toBe(ok);
    expect(claude).not.toHaveBeenCalled();
    const agy = async () => { throw new Error('quota'); };
    expect(await summarizeReactions('배우', posts, { agy, claude })).toBe(ok);
    await expect(summarizeReactions('배우', posts, { agy })).rejects.toThrow('quota');
    expect(await summarizeReactions('배우', posts, {})).toBe(null);
    expect(claudeCli(dir)).toBe('');
});
