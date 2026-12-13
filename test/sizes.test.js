import { describe, it, expect, vi } from 'vitest';
import { agreedSize, findCup, parseAvwikidb, parseErodougazo, parseLoose, parseSite, parseStrict, pickSize, readSizes, SITES, textOf } from '../web/sizes.js';

const [M, W, K, A, E] = SITES.map(site => site.name);
const site = (name) => SITES.find(s => s.name === name);

const WIKI = `姫咲はな\n身長 / 体重\n156 cm / ― kg\nスリーサイズ\n100 - 62 - 94 cm\nブラサイズ\nI\n身長 / 体重\n5 ft 1 in / ― lb
スリーサイズ\n39 - 24 - 37 in\n本文で Eカップ と書かれた別の話題`;
// 다른 배우의 광고가 섞인 페이지
const AD = `隠れHカップの隠れ性豪ミセス Iカップ着衣巨乳インフルエンサー ${'作品紹介 '.repeat(60)}`;
const ERO = `${AD}女優名： 姫咲はな\nおっぱい：Iカップ　スリーサイズ：B102 / W60 / H90　身長：156cm`;

describe('쓰리사이즈 해석', () => {
    it('엄격한 형식', () => {
        expect(parseStrict('T170 / B90(Fカップ) / W60 / H94 / S')).toBe('B90(F컵)-W60-H94');
        expect(parseStrict('B85 / W58 / H86')).toBe('B85-W58-H86');
        expect(parseStrict('정보 없음')).toBeNull();
    });

    it('유연한 형식은 cm 값과 라벨 주변의 컵만 읽는다', () => {
        expect(parseLoose(WIKI)).toBe('B100(I컵)-W62-H94');
        expect(parseLoose('スリーサイズ\t93 - 60 - 87 cm ブラサイズ: H')).toBe('B93(H컵)-W60-H87');
        expect(parseLoose('3サイズ B90cm W55cm H86cm')).toBe('B90-W55-H86');
        expect(parseLoose('スリーサイズ\n39 - 24 - 37 in\nブラサイズ\nF')).toBeNull();
        expect(parseLoose(`${AD}スリーサイズ 87 - 58 - 86 cm`)).toBe('B87-W58-H86');
        expect([findCup('ブラサイズ: K'), findCup('バストはJカップ'), findCup('カップ数はGカップ')]).toEqual(['K', 'J', 'G']);
    });

    it('avwikidb와 erodougazo 전용 형식', () => {
        expect(parseAvwikidb('T156 B100(I) W62 H94')).toBe('B100(I컵)-W62-H94');
        expect(parseErodougazo(ERO)).toBe('B102(I컵)-W60-H90');
        expect(parseErodougazo(ERO.replace('おっぱい：Iカップ', 'おっぱい：—'))).toBe('B102-W60-H90');
        expect(parseErodougazo(AD)).toBeNull();
    });

    it('다른 배우의 페이지는 읽지 않는다', () => {
        expect(parseSite(site(E), ERO, '姫咲はな')).toBe('B102(I컵)-W60-H90');
        expect(parseSite(site(E), ERO, '広瀬ゆり')).toBeNull();
        expect(parseSite(site(W), WIKI, '広瀬ゆり')).toBeNull();
        expect(parseSite(site(K), '広瀬ゆり スリーサイズ ８７-５８-８６', '広瀬ゆり')).toBe('B87-W58-H86');
    });

    it('보이는 글만 읽는다', () => {
        expect(textOf('<p>a<b>b</b></p><script>c</script><style>d</style><!-- e --><noscript><i>f</i></noscript>&amp;', '|')).toBe('a|b|f|&');
    });
});

describe('사이트 값 고르기', () => {
    it('모두 같으면 우선 사이트의 값이나 컵까지 있는 값을 쓴다', () => {
        expect(agreedSize([[A, 'B87(F컵)-W58-H86'], [W, 'B87-W58-H86']])).toEqual({ site: W, sizes: 'B87-W58-H86' });
        expect(agreedSize([[M, 'B87(F컵)-W58-H86'], [E, 'B87-W58-H86'], [W, null]])).toEqual({ site: E, sizes: 'B87-W58-H86' });
        expect(agreedSize([[M, 'B87-W58-H86'], [A, 'B87(F컵)-W58-H86']])).toEqual({ site: A, sizes: 'B87(F컵)-W58-H86' });
    });

    it('수치나 컵이 다르거나 값이 없으면 일치하지 않는다', () => {
        expect(agreedSize([[W, 'B85(D컵)-W58-H86'], [A, 'B85(C컵)-W58-H86']])).toBeNull();
        expect(agreedSize([[W, 'B95(H컵)-W70-H95'], [A, 'B86(F컵)-W58-H86']])).toBeNull();
        expect(agreedSize([[W, null]])).toBeNull();
    });

    it('3곳 이상 같은 값을 먼저 쓰고, 아니면 정한 순서로 고른다', () => {
        expect(pickSize([[M, 'B85-W58-H86'], [W, 'B85(D컵)-W58-H86'], [K, 'B85-W58-H86'], [A, 'B90-W60-H90']])).toEqual({ site: W, sizes: 'B85(D컵)-W58-H86' });
        expect(pickSize([[M, 'B85-W58-H86'], [W, 'B86-W58-H86'], [E, 'B87-W58-H86']])).toEqual({ site: E, sizes: 'B87-W58-H86' });
        expect(pickSize([[M, null]])).toBeNull();
    });
});

describe('readSizes', () => {
    it('검색 결과의 첫 항목으로 들어가고, 못 읽은 사이트는 따로 알린다', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const detail = 'https://av-kenkyukai.com/1/';
        const fetchPage = vi.fn(async (url) => {
            if (url.includes('erodougazo')) throw new Error('차단');
            if (url === detail) return '<p>広瀬ゆり T157 / B87(Fカップ) / W58 / H86</p>';
            if (url.includes('av-kenkyukai')) return `<a href="/category/広瀬ゆり/">広瀬ゆり</a><a href="/1/">広瀬ゆりの作品</a>`;
            return '<p>見つかりません</p>';
        });
        const { found, failed } = await readSizes('広瀬ゆり', fetchPage, async () => '');
        expect(found).toEqual([[M, null], [W, null], [K, 'B87(F컵)-W58-H86'], [A, null]]);
        expect(failed).toEqual([E]);
        expect(fetchPage.mock.calls[0][0]).toContain(encodeURIComponent('広瀬ゆり'));
        error.mockRestore();
    });
});
