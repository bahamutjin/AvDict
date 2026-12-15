import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { isCensored, parseWords, restore, toTranslate, translateInOrder } from '../web/uncensor.js';

const words = parseWords(readFileSync(new URL('../web/censored_words.txt', import.meta.url), 'utf-8'));

describe('가린 단어', () => {
    it.each([
        ['痴●電車でレ●プ', '痴漢電車でレイプ'],
        ['チ○ポとマ＊コ', 'チンポとマンコ'],
        ['近●相姦 中●し', '近親相姦 中出し'],
        ['強●魔の奴●', '強姦魔の奴隷'],
        ['いいなり温泉旅行', 'いいなり温泉旅行'],
        ['調教×催淫三角木馬×危険日', '調教×催淫三角木馬×危険日'],
    ])('%s → %s', (title, expected) => expect(restore(title, words)).toBe(expected));

    it('가린 제목만 원래 단어로 바꿔 부탁하고, 목록에 없으면 문맥으로 번역하게 한다', () => {
        expect(toTranslate('痴●電車', words)).toMatch(/^痴漢電車\n\(참고: (?!.*문맥)/);
        expect(toTranslate('強●クスリ漬け', words)).toMatch(/^強●クスリ漬け\n\(참고: .*문맥/);
        for (const title of ['いいなり温泉旅行', '5月○日の旅行 ■ 総集編']) expect(toTranslate(title, words)).toBe(title);
    });

    it('미성년자를 가리키는 말이 있는 제목은 그대로 둔다', () => {
        for (const title of ['女子●生のレ●プ', '女子校生 痴●電車', 'ロ●ータ', 'J● 中●し', '소녀 ●생 이야기', '여●생의 감●']) {
            expect(isCensored(title)).toBe(false);
            expect(toTranslate(title, words)).toBe(title);
        }
        for (const title of ['監●された人妻', '女●師の調●', '유부녀를 감● 조●']) expect(isCensored(title)).toBe(true);
    });

    it('中●し는 中学으로 보지 않고 中出し로 되살려 나카다시로 번역하게 한다', () => {
        expect(isCensored('人妻 中●し')).toBe(true);
        expect(toTranslate('人妻 中●し', words)).toMatch(/^人妻 中出し\n\(참고: .*나카다시/);
        for (const title of ['中●生', '中●の制服']) expect(isCensored(title)).toBe(false);
    });

    it('직접 추가한 단어를 긴 것부터 쓰고, 설명과 잘못된 줄은 무시한다', () => {
        const custom = parseWords('﻿# 설명 ● = x\r\nA●B = 짧음\r\nA●BC = 긺\r\n가림없음 = x\r\n●만\r\n');
        expect(restore('A●BC A*B 가림없음', custom)).toBe('긺 짧음 가림없음');
    });
});

describe('번역을 부탁하는 순서', () => {
    const good = (ko) => !ko.includes('●');
    const way = (name, answers) => [name, async (text) => {
        if (!answers[text]) throw new Error(`${name} 거절`);
        return answers[text];
    }];

    it('거절하거나 가린 글자를 남기면 가린 제목으로 낮추기 전에 다음 번역기에 부탁한다', async () => {
        const refuses = way('Gemini', { 가림: '감●' });
        expect(await translateInOrder([refuses, way('Grok', { 원래: '감금' })], ['원래', '가림'], good)).toEqual({ name: 'Grok', ko: '감금' });
        expect(await translateInOrder([way('Gemini', { 원래: '감●' }), way('Grok', { 원래: '감금' })], ['원래', '가림'], good)).toEqual({ name: 'Grok', ko: '감금' });
    });

    it('모두 거절하면 가린 제목으로 부탁하고, 그래도 안 되면 이유를 모두 알린다', async () => {
        const ways = [way('Gemini', { 가림: '감●' }), way('Grok', {})];
        expect(await translateInOrder(ways, ['원래', '가림'], good)).toEqual({ name: 'Gemini', ko: '감●' });
        await expect(translateInOrder(ways, ['원래'], good)).rejects.toThrow('Gemini 거절 / Grok 거절');
    });
});
