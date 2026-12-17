import { describe, expect, it } from 'vitest';
import { castSizes, chooseFill, chooseFound, isBlocked, lookupSize } from '../scripts/fill-sizes.mjs';

describe('castSizes', () => {
    it('배우가 한 명이면 값 하나와 짝짓는다', () => {
        expect(castSizes('고조 렌(五条恋)', 'B105(J컵)-W59-H80')).toEqual([['五条恋', 'B105(J컵)-W59-H80']]);
        expect(castSizes('新ありな', 'B84-W56-H83')).toEqual([['新ありな', 'B84-W56-H83']]);
    });
    it('여러 명이면 값 앞의 한국어명으로만 짝짓는다', () => {
        expect(castSizes('카에데 카렌(楓カレン), 新ありな', '카에데 카렌 B82(D컵)-W59-H81, 아라타 아리나 B84-W56-H83'))
            .toEqual([['楓カレン', 'B82(D컵)-W59-H81']]);
        expect(castSizes('A(甲), B(乙)', 'B82(D컵)-W59-H81, B84-W56-H83')).toEqual([]);
    });
});

describe('lookupSize', () => {
    it('고른 값, 모두 같은 값, pickSize 순서', () => {
        expect(lookupSize({ sites: { 'avwikidb.com': 'B85(C컵)-W58-H86' }, chosen: { sizes: 'B85(D컵)-W58-H86' } })).toBe('B85(D컵)-W58-H86');
        expect(lookupSize({ sites: { 'ja.wikipedia.org': 'B85-W58-H86', 'avwikidb.com': 'B85(C컵)-W58-H86' } })).toBe('B85-W58-H86');
        expect(lookupSize({ sites: { 'ja.wikipedia.org': null } })).toBe('');
    });
});

describe('chooseFill', () => {
    const list = [['프로필', 'B85-W58-H86'], ['작품', 'B86(E컵)-W58-H86'], ['글', 'B85(D컵)-W58-H86']];
    it('빈 칸이면 컵이 있는 첫 값', () => {
        expect(chooseFill('', list)).toEqual({ source: '작품', sizes: 'B86(E컵)-W58-H86' });
    });
    it('컵만 없으면 숫자가 같은 값의 컵만 더한다', () => {
        expect(chooseFill('B85-W58-H86', list)).toEqual({ source: '글', sizes: 'B85(D컵)-W58-H86' });
        expect(chooseFill('B90-W58-H86', list)).toBeNull();
    });
    it('컵이 있거나 읽을 수 없는 값은 덮지 않는다', () => {
        expect(chooseFill('B85(C컵)-W58-H86', list)).toBeNull();
        expect(chooseFill('메모', list)).toBeNull();
    });
});

describe('chooseFound', () => {
    const found = [['ja.wikipedia.org', 'B82(B컵)-W58-H86'], ['avwikidb.com', 'B82(B컵)-W58-H86'], ['www.minnano-av.com', 'B83-W57-H86']];
    it('빈 칸이면 people.js와 같은 고르기', () => {
        expect(chooseFound('', found)).toEqual({ source: 'avwikidb.com', sizes: 'B82(B컵)-W58-H86' });
    });
    it('컵만 없으면 숫자가 같고 컵이 있는 값만', () => {
        expect(chooseFound('B82-W58-H86', found)?.sizes).toBe('B82(B컵)-W58-H86');
        expect(chooseFound('B83-W57-H86', found)).toBeNull();
        expect(chooseFound('B82(B컵)-W58-H86', found)).toBeNull();
    });
});

it('isBlocked: 사람 확인 화면', () => {
    expect(isBlocked('<html><title>Just a moment...</title>')).toBe(true);
    expect(isBlocked('<html><title>石川澪</title>')).toBe(false);
});

it('isBlocked: 보통 페이지의 감시 스크립트는 사람 확인이 아니다', () => {
    expect(isBlocked("<title>石川澪</title><script>var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js'</script>")).toBe(false);
    expect(isBlocked('{"wgConfirmEditCaptchaNeededForGenericEdit":"hcaptcha"}')).toBe(false);
    expect(isBlocked('<script>window._cf_chl_opt={}</script>')).toBe(true);
});
