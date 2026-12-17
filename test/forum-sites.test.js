import { expect, it } from 'vitest';
import { codesIn } from '../web/forum-sites.js';

it('제목의 품번: -가 빠져도 찾고 연도는 뺀다', () => {
    expect(codesIn('sone 991 세토 칸나')).toEqual(['SONE-991']);
    expect(codesIn('SNOS517 아오이 스즈')).toEqual(['SNOS-517']);
    expect(codesIn('ITZY 2024 예지')).toEqual([]);
    expect(codesIn('후기', '본문 IPX-811 언급')).toEqual(['IPX-811']);
});
