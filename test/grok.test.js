import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { grokCli, grokKey, translateWithCli, translateWithGrok } from '../web/grok.js';

const reply = (body, status = 200) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
const output = (text) => ({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text }] }] });

describe('grok', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('키는 .env에서 읽고, 없거나 비어 있으면 빈 문자열이다', () => {
        const dir = mkdtempSync(join(tmpdir(), 'avdict-env-'));
        const file = join(dir, '.env');
        expect(grokKey(file)).toBe('');
        writeFileSync(file, 'XAI_API_KEY=\n');
        expect(grokKey(file)).toBe('');
        writeFileSync(file, 'XAI_API_KEY="test-key"\n');
        expect(grokKey(file)).toBe('test-key');
        rmSync(dir, { recursive: true });
    });

    it('Grok CLI는 설치와 로그인이 모두 되어 있을 때만 쓰고, 도구가 없을 때만 번역을 돌려준다', async () => {
        const home = mkdtempSync(join(tmpdir(), 'avdict-grok-'));
        const cli = join(home, '.grok/bin/grok');
        mkdirSync(join(home, '.grok/bin'), { recursive: true });
        const answer = (...events) => writeFileSync(cli,
            `#!/bin/sh\ncat <<'END'\n${events.map(event => JSON.stringify(event)).join('\n')}\nEND\n`, { mode: 0o755 });
        const init = { type: 'system', subtype: 'init', tools: [] };
        const result = { type: 'result', is_error: false, result: '혼자 떠난 여행' };

        answer(init, result);
        expect(grokCli(home)).toBe('');
        writeFileSync(join(home, '.grok/auth.json'), '{}');
        expect(grokCli(home)).toBe(cli);
        expect(await translateWithCli('一人旅', cli)).toBe('혼자 떠난 여행');

        answer({ ...init, tools: ['use_tool'] }, result);
        await expect(translateWithCli('一人旅', cli)).rejects.toThrow('도구가 꺼지지 않았습니다');
        answer(result);
        await expect(translateWithCli('一人旅', cli)).rejects.toThrow('확인하지 못했습니다');
        answer(init, { type: 'result', is_error: true, result: 'usage limit' });
        await expect(translateWithCli('一人旅', cli)).rejects.toThrow('usage limit');
        answer();
        await expect(translateWithCli('一人旅', cli)).rejects.toThrow('응답하지 않습니다');
        await expect(translateWithCli('一人旅', join(home, '없음'))).rejects.toThrow('응답하지 않습니다');
        rmSync(home, { recursive: true });
    });

    it('번역 한 줄만 돌려주고 서버 보관을 끈다', async () => {
        vi.stubGlobal('fetch', reply(output('혼자 떠난 여행\n설명')));
        expect(await translateWithGrok('一人旅', 'test-key')).toBe('혼자 떠난 여행');
        const body = JSON.parse(fetch.mock.calls[0][1].body);
        expect(body.store).toBe(false);
        expect(body.input).toContain('一人旅');
    });

    it.each([
        ['거절', reply(output('죄송하지만 번역할 수 없습니다.')), '번역하지 않았습니다'],
        ['원문 반환', reply(output('一人旅')), '번역하지 않았습니다'],
        ['잘못된 키', reply({ error: 'Incorrect API key provided.' }, 400), 'Incorrect API key'],
        ['알 수 없는 오류', vi.fn().mockResolvedValue(new Response('x', { status: 502 })), 'HTTP 502'],
    ])('%s이면 오류로 알린다', async (_, fetch, message) => {
        vi.stubGlobal('fetch', fetch);
        await expect(translateWithGrok('一人旅', 'test-key')).rejects.toThrow(message);
    });
});
