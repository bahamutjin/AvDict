import { expect, it } from 'vitest';
import { bustLabel, parseSizes, sizesLabel } from '../web/body-tags.js';

it('쓰리사이즈를 읽는다: 컵은 없을 수 있고 읽을 수 없으면 null', () => {
    expect(parseSizes('B90(F컵)-W57-H88')).toEqual({ b: 90, cup: 'F', w: 57, h: 88 });
    expect(parseSizes('B83-W57-H88')).toEqual({ b: 83, cup: '', w: 57, h: 88 });
    expect(parseSizes('')).toBe(null);
    expect(parseSizes(undefined)).toBe(null);
    expect(parseSizes(null)).toBe(null);
    expect(parseSizes('비공개')).toBe(null);
});

it('가슴 메뉴는 가슴 크기와 컵, 배우 메뉴는 쓰리사이즈를 짧게 쓴다. 값이 없으면 빈 글', () => {
    expect(bustLabel('B88(E컵)-W58-H86')).toBe('88cm E컵');
    expect(bustLabel('B110-W56-H89')).toBe('110cm');
    expect(bustLabel('')).toBe('');
    expect(sizesLabel('B88(E컵)-W58-H86')).toBe('B88(E) W58 H86');
    expect(sizesLabel('B84-W56-H83')).toBe('B84 W56 H83');
    expect(sizesLabel(undefined)).toBe('');
});
