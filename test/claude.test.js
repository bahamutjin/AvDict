import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { blogSummary, koreanName, shortTitle } from '../web/agy.js';
import { askInOrder, claudeCli, groupEnv, groupReplies, groupRepliesWithClaude, reactionsWithClaude, summarizeReactions } from '../web/claude.js';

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

it.skipIf(process.platform === 'win32')('반응 묶기: 이름과 계정 폴더만 다르고 안전 설정은 같다. 둘째 계정 폴더가 없으면 환경을 그대로 둔다', async () => {
    const env = { PATH: process.env.PATH };
    expect(groupEnv(dir, env)).toBe(env);
    mkdirSync(join(dir, '.claude-2'));
    expect(groupEnv(dir, env)).toEqual({ ...env, CLAUDE_CONFIG_DIR: join(dir, '.claude-2') });
    const cli = fake('console.log(JSON.stringify({ result: JSON.stringify({ args: process.argv.slice(2), home: process.env.CLAUDE_CONFIG_DIR, text }) }))');
    const { args, home, text } = JSON.parse(await groupRepliesWithClaude('레스', cli, { env: groupEnv(dir, env) }));
    expect([home, text]).toEqual([join(dir, '.claude-2'), '레스']);
    expect(args.slice(0, 8)).toEqual(['-p', '--name', '팬평가묶기-클로드', '--model', 'claude-sonnet-5-5', '--tools', '', '--strict-mcp-config']);
    expect(args).toContain('--no-session-persistence');
});

it('반응 묶기: Gemini → Claude → Grok 순서로, 실패하거나 형식이 틀리면 다음으로 한 번씩만 넘어간다', async () => {
    const ok = '{"title": "몸매", "nos": [1]}';
    const agy = vi.fn(async () => '죄송하지만 할 수 없습니다');
    const claude = vi.fn(async () => ok);
    const grok = vi.fn(async () => { throw new Error('cancelled'); });
    expect(await groupReplies('글', { agy, claude, grok })).toBe(ok);
    expect(grok).not.toHaveBeenCalled();
    expect(await groupReplies('글', { agy: async () => '{"none": true}', claude, grok })).toBe('{"none": true}');
    claude.mockRejectedValue(new Error('사용량 한도'));
    await expect(groupReplies('글', { agy, claude, grok })).rejects.toThrow(/바쿠사이 반응 요약 실패: 형식이 다른 답.*사용량 한도 \/ cancelled/);
    expect([agy, claude, grok].map(run => run.mock.calls.length)).toEqual([2, 2, 1]);
    await expect(groupReplies('글', {})).rejects.toThrow('없습니다');
});

it('배우명·제목 줄이기·블로그 요약: agy가 실패하거나 쓸 수 없는 답이면 Claude, 그다음 Grok이 이어받는다', async () => {
    const quota = async () => { throw new Error('한도'); };
    const cases = [
        [koreanName('市川京子'), '이치카와 쿄코', '이치카와 쿄코(市川京子)'],
        [shortTitle('혼자 떠난 긴 여행', 10), '혼자 여행', '번역불가'],
        [blogSummary('本文'), '- 첫째\n- 둘째', '죄송하지만 요약할 수 없습니다.'],
    ];
    for (const [request, good, bad] of cases) {
        const claude = vi.fn(async () => good);
        const grok = vi.fn(async () => good);
        expect(await askInOrder(request, { agy: async () => good, claude, grok })).toBe(good);
        expect(claude).not.toHaveBeenCalled();
        expect(await askInOrder(request, { agy: quota, claude, grok })).toBe(good);
        expect(claude).toHaveBeenCalledWith(request.prompt);
        expect(grok).not.toHaveBeenCalled();
        expect(await askInOrder(request, { agy: quota, claude: async () => bad, grok })).toBe(good);
        await expect(askInOrder(request, { agy: quota, claude: async () => bad })).rejects.toThrow('한도 / ');
        expect(await askInOrder(request, {})).toBe(null);
    }
});
