import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseWords, restore, toTranslate } from '../web/uncensor.js';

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

    it('목록에 없는 가린 단어가 남았을 때만 AI에 문맥으로 번역하게 한다', () => {
        expect(toTranslate('痴●電車', words)).toBe('痴漢電車');
        expect(toTranslate('強●クスリ漬け', words)).toMatch(/^強●クスリ漬け\n\(참고: /);
        expect(toTranslate('5月○日の旅行 ■ 総集編', words)).not.toContain('참고');
    });

    it('직접 추가한 단어를 긴 것부터 쓰고, 설명과 잘못된 줄은 무시한다', () => {
        const custom = parseWords('﻿# 설명 ● = x\r\nA●B = 짧음\r\nA●BC = 긺\r\n가림없음 = x\r\n●만\r\n');
        expect(restore('A●BC A*B 가림없음', custom)).toBe('긺 짧음 가림없음');
    });
});
