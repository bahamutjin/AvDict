import { expect, it } from 'vitest';
import { collectorOf, sitesFromSheet } from '../web/feed-sites.js';

const header = ['키', '구분', '이름', 'URL', '메모', '지침', '참고 건수', '마지막 검색일', '마지막 확인일', '미검출 일수', '추가일', '최종 참고일'];
const row = (구분, 이름, url, 메모 = '', 지침 = '') => ['', 구분, 이름, url, 메모, 지침, '3', '', '', '', '2026-12-15', ''];

it('시트 줄을 도메인별 사이트와 하위 주소로 나누고 수집기와 로그인 여부를 붙인다', () => {
    const { sites, addresses } = sitesFromSheet([header,
        row('수동 모니터링', '코네-비디오가게', 'https://kone.gg/s/pornvideo', '로그인 필요'),
        row('자동 참고', '코네-작품', 'https://kone.gg/s/pornvideo/abc'),
        row('수동 모니터링', 'KSK재팬-랭킹', 'https://blog.kskjapan-store.com/category/rankings/'),
        row('수동 모니터링', 'KSK재팬-신인', 'https://blog.kskjapan-store.com/ko/category/newcomers-ko/'),
        row('수동 모니터링', '메모리레인-신인', 'https://memory-lane.co.kr/category/%ec%8b%a0%ec%9d%b8%ec%86%8c%ea%b0%9'),
        row('수동 모니터링', '중복', 'https://memory-lane.co.kr/category/%ec%8b%a0%ec%9d%b8%ec%86%8c%ea%b0%9'),
        row('자동 참고', '이름만', '메모리레인-인기'),
        row('수동 모니터링', 'AVDBS-메인', 'https://www.avdbs.com/', '', '로그인 세션으로 수집한다.'),
    ]);
    expect(sites).toEqual([
        { 도메인: 'kone.gg', 이름: '코네', 로그인: true, 언어: 'ko' },
        { 도메인: 'blog.kskjapan-store.com', 이름: 'KSK재팬', 로그인: false, 언어: 'ko' },
        { 도메인: 'memory-lane.co.kr', 이름: '메모리레인', 로그인: false, 언어: 'ko' },
        { 도메인: 'avdbs.com', 이름: 'AVDBS', 로그인: true, 언어: 'ko' },
    ]);
    expect(addresses.map(a => [a.이름, a.수집기, a.경로])).toEqual([
        ['코네-비디오가게', 'kone', '/s/pornvideo'], ['코네-작품', 'kone', '/s/pornvideo/abc'],
        ['KSK재팬-랭킹', '', '/category/rankings/'], ['KSK재팬-신인', 'ksk', '/ko/category/newcomers-ko/'],
        ['메모리레인-신인', 'memorylane', '/category/%ec%8b%a0%ec%9d%b8%ec%86%8c%ea%b0%9'], ['AVDBS-메인', '', '/'],
    ]);
});

it('읽지 않기로 한 게시판: 이토랜드 연예인·해외연예인과 바쿠사이 AV총합은 수집기를 붙이지 않는다', () => {
    const bakusai = 'https://bakusai.com/thr_tl/acode=3';
    const { addresses } = sitesFromSheet([header,
        row('수동 모니터링', '이토성게', 'https://etoland.co.kr/b/r_board/list'),
        row('수동 모니터링', '배우', 'https://etoland.co.kr/b/star02/list?category=%EB%B0%B0%EC%9A%B0'),
        row('수동 모니터링', '해외연예인', 'https://etoland.co.kr/b/star_pop/list'),
        row('수동 모니터링', '품번', `${bakusai}/ctrid=0/ctgid=122/bid=245/`),
        row('수동 모니터링', '여배우', `${bakusai}/ctrid=0/ctgid=122/bid=49/`),
    ]);
    expect(addresses.map(a => [a.이름, a.수집기])).toEqual([['이토성게', 'blog'], ['배우', ''], ['해외연예인', ''], ['품번', ''], ['여배우', 'blog']]);
    expect(collectorOf('https://etoland.co.kr/b/r_board/view/a-1')).toBe('blog');
    expect(collectorOf('https://etoland.co.kr/b/star02/view/a-1')).toBe('');
    expect(collectorOf(`${bakusai}/ctgid=122/bid=49/p=3/`)).toBe('blog');
    expect(collectorOf('https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=1/')).toBe('blog');
    expect(collectorOf('https://bakusai.com/thr_res/acode=3/ctgid=122/bid=245/tid=1/')).toBe('');
    expect(collectorOf(`${bakusai}/ctgid=122/bid=491/`)).toBe('');
});
