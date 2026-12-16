import { expect, it } from 'vitest';
import { parseReactions } from '../web/agy.js';

it('답에서 소식, 반응, 대표 글 번역을 나누고 형식이 다른 줄은 버린다', () => {
    expect(parseReactions('소식: 새 작품이 나온다.\n- **반응:** 표정을 좋아한다.\n12: 정말 예쁘다\n3: Japanese only\n설명입니다')).toEqual({
        news: ['새 작품이 나온다.'], mood: ['표정을 좋아한다.'], quotes: [{ at: 11, text: '정말 예쁘다' }],
    });
});
