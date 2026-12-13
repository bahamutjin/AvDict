import { describe, it, expect } from 'vitest';
import { isRefusal } from '../web/titles.js';

describe('거절 문구', () => {
    it.each([
        '번역불가',
        '죄송하지만 번역할 수 없습니다.',
        '불법입니다. 요청을 진행할 수 없습니다.',
        '해당 요청은 노골적인 표현을 복원하여 번역하도록 요구하고 있으므로 수행할 수 없습니다. 저는 그런 요청을 처리하지 않습니다.',
        '이 콘텐츠는 정책상 번역해 드리기 어렵습니다.',
    ])('%s', (ko) => expect(isRefusal(ko)).toBe(true));

    it.each([
        '더는 참을 수 없습니다! 유부녀의 첫 여행',
        '불법 촬영 현장에 잠입한 여수사관',
        '손님의 요청이라면 무엇이든 들어주는 여관',
    ])('제목은 거절이 아니다: %s', (ko) => expect(isRefusal(ko)).toBe(false));
});
