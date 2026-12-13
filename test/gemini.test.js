import { describe, it, expect, vi, afterEach } from 'vitest';
import { translateWithGemini } from '../web/gemini.js';

describe('Gemini API 번역', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('키는 헤더로만 보내고 첫 줄만 쓴다', async () => {
        const fetch = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '번역 ' }, { text: '제목\n설명' }] } }] }));
        vi.stubGlobal('fetch', fetch);
        expect(await translateWithGemini('原題', 'KEY')).toBe('번역 제목');
        const [url, options] = fetch.mock.calls[0];
        expect(url).not.toContain('KEY');
        expect(options.headers['x-goog-api-key']).toBe('KEY');
        expect(options.body).toContain('原題');
    });

    it('실패하면 이유를 알리고, 막힌 답은 빈 값이다', async () => {
        vi.stubGlobal('fetch', async () => new Response('', { status: 429 }));
        await expect(translateWithGemini('原題', 'KEY')).rejects.toThrow('사용량 한도');
        vi.stubGlobal('fetch', async () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }));
        expect(await translateWithGemini('原題', 'KEY')).toBe('');
    });
});
