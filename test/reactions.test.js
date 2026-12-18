import { expect, it } from 'vitest';
import { parseReactions, reactionsPrompt } from '../web/agy.js';

it('답에서 소식, 반응, 대표 글 번역을 나누고 형식이 다른 줄은 버린다', () => {
    expect(parseReactions('소식: 새 작품이 나온다.\n- **반응:** 표정을 좋아한다.\n작품 7: 「미안해…?」 서큐버스 코스프레\n작품: 번호 없는 소개\n12: 정말 예쁘다\n3: Japanese only\n설명입니다')).toEqual({
        news: ['새 작품이 나온다.'], mood: ['표정을 좋아한다.'], quotes: [{ at: 11, text: '정말 예쁘다' }],
        works: [{ at: 6, text: '「미안해…?」 서큐버스 코스프레' }, { at: -1, text: '번호 없는 소개' }],
    });
});

it('반응 요약 글: 바쿠사이와 같은 순위로 유저 말투를 살리고 다툼·잡담은 뺀다', () => {
    const prompt = reactionsPrompt('波多野結衣', [{ account: 'fan', text: 'おっぱい最高', own: false }, { account: 'hatano', text: '新作出ます', own: true }]);
    expect(prompt).toContain('1. 몸매 평가');
    expect(prompt).toContain('다리·각선미');
    expect(prompt).toContain('유두·유륜(색, 크기, 모양, 도드라짐)');
    expect(prompt).toContain('3. 부위별 움직임·반응');
    expect(prompt).toContain('테크닉(입)');
    expect(prompt).toContain('테크닉(몸)');
    expect(prompt).toContain('4. 감각 묘사');
    expect(prompt).toContain('이용자끼리 싸움');
    expect(prompt).toContain('반응: 가슴 존나 이뻐');
    expect(prompt).not.toContain('성적인 묘사');
    expect(prompt).toContain('작품 게시물 번호:');
    expect(prompt).toContain('1. @fan: おっぱい最高\n2. (본인) @hatano: 新作出ます');
});
