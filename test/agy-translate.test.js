import { describe, expect, it, vi } from 'vitest';
import { translateAll, translateLines } from '../.claude/agents/agy-translate.mjs';

const run = async (gemini, grok, lines = ['猫', '犬']) => {
    const ways = [['Gemini', vi.fn(gemini)], ['Grok', vi.fn(grok)]];
    return { out: await translateLines(lines, '한국어', ways, () => {}), grok: ways[1][1] };
};

describe('번역 에이전트의 재시도', () => {
    it('Gemini가 모두 번역하면 Grok을 부르지 않는다', async () => {
        const { out, grok } = await run(async () => ['고양이', '개'], async () => []);
        expect(out).toEqual(['고양이', '개']);
        expect(grok).not.toHaveBeenCalled();
    });

    it.each([['번역불가'], ['죄송하지만 번역할 수 없습니다.'], ['犬'], ['']])('실패한 줄만 Grok에 보낸다: %s', async (bad) => {
        const { out, grok } = await run(async () => ['고양이', bad], async () => ['개']);
        expect(out).toEqual(['고양이', '개']);
        expect(grok).toHaveBeenCalledWith(['犬'], '한국어', '');
    });

    it('Gemini가 오류를 내거나 줄 수가 다르면 모두 Grok에 보낸다', async () => {
        const grok = async () => ['고양이', '개'];
        expect((await run(async () => { throw new Error('한도 초과'); }, grok)).out).toEqual(['고양이', '개']);
        expect((await run(async () => ['고양이'], grok)).out).toEqual(['고양이', '개']);
    });

    it('둘 다 실패한 줄은 null로 남긴다', async () => {
        expect((await run(async () => ['고양이', '번역불가'], async () => { throw new Error('거절'); })).out).toEqual(['고양이', null]);
    });
});

describe('번역 에이전트의 가린 단어', () => {
    const all = async (lines, gemini, grok) => {
        const ways = [['Gemini', vi.fn(gemini)], ['Grok', vi.fn(grok)]];
        return { out: await translateAll(lines, '한국어', ways, () => {}), gemini: ways[0][1], grok: ways[1][1] };
    };
    const ok = (name) => async (lines) => lines.map(() => `${name} 번역`);

    it('가린 줄만 되살려 Grok에 먼저 보내고 줄 순서를 지킨다', async () => {
        const { out, gemini, grok } = await all(['猫', '', '痴●電車', '犬'], ok('제미나이'), ok('그록'));
        expect(out).toEqual(['제미나이 번역', '', '그록 번역', '제미나이 번역']);
        expect(gemini.mock.calls.map(([lines]) => lines)).toEqual([['猫', '犬']]);
        expect(grok.mock.calls.map(([lines]) => lines)).toEqual([['痴漢電車']]);
        expect(grok.mock.calls[0][2]).toContain('가리지 말고');
    });

    it('미성년자를 가리키는 말이 있거나 문서의 *강조*이면 되살리지 않는다', async () => {
        const lines = ['女子●生 中●し', 'ロ●ータ', '*重要*なお知らせ'];
        const { gemini, grok } = await all(lines, ok('제미나이'), ok('그록'));
        expect(gemini).toHaveBeenCalledWith(lines, '한국어', '');
        expect(grok).not.toHaveBeenCalled();
    });

    it('Grok이 가린 글자를 남기면 Gemini에, 둘 다 안 되면 가린 그대로 부탁한다', async () => {
        expect((await all(['痴●電車'], ok('제미나이'), async () => ['치●전철'])).out).toEqual(['제미나이 번역']);
        const { out, grok } = await all(['痴●電車'], async () => ['번역불가'], async ([text]) => [text.includes('●') ? '치●전철' : '번역불가']);
        expect(out).toEqual(['치●전철']);
        expect(grok.mock.calls.map(([lines]) => lines)).toEqual([['痴漢電車'], ['痴●電車']]);
    });
});
