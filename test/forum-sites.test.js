import { expect, it } from 'vitest';
import { bakusaiPost, codesIn, etolandPost } from '../web/forum-sites.js';
import { matchActors } from '../web/feed.js';

it('제목의 품번: -가 빠져도 찾고 연도는 뺀다', () => {
    expect(codesIn('sone 991 세토 칸나')).toEqual(['SONE-991']);
    expect(codesIn('SNOS517 아오이 스즈')).toEqual(['SNOS-517']);
    expect(codesIn('ITZY 2024 예지')).toEqual([]);
    expect(codesIn('후기', '본문 IPX-811 언급')).toEqual(['IPX-811']);
    expect(codesIn('300MIUM-161 후기', '본문 1300NTK-387')).toEqual(['300MIUM-161']);
});

it('이토랜드 배우: 띄어쓰기와 상관없이 찾고, 더 긴 이름 안의 짧은 이름은 따로 세지 않는다', () => {
    const html = '<main><section><h1>SNOS-517 아오이 스즈</h1></section><div class="view-content"><p>아오이 스즈 신작</p></div></main>';
    const known = new Map([['아오이스즈', '蒼井すず'], ['아오이', '葵']]);
    const post = etolandPost(html, known);
    expect(post.actors.map(actor => actor.ja)).toEqual(['蒼井すず']);
});

it('글 제목 배우(코네): 더 긴 한국어명 안의 짧은 이름은 빼고, 따로 적힌 짧은 이름은 남긴다', () => {
    const names = [
        { ja: '田野憂', ko: '타노유', main: '' },
        { ja: '波多野結衣', ko: '하타노유이', main: '' },
        { ja: '葵', ko: '아오이', main: '' },
    ];
    expect(matchActors('LTX_CJOD-539 하타노 유이 (4.96GB)', names)).toEqual(['波多野結衣']);
    expect(matchActors('하타노 유이, 타노 유 합본', names)).toEqual(['波多野結衣', '田野憂']);
});

it('바쿠사이 배우: 긴 일본어명 안의 짧은 이름은 따로 세지 않는다', () => {
    const post = bakusaiPost('<div id="title_thr"><strong>七海ティナ総合</strong></div>', new Set(['七海', '七海ティナ']));
    expect(post.actors.map(actor => actor.ja)).toEqual(['七海ティナ']);
});
