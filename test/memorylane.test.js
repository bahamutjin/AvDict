import { expect, it } from 'vitest';
import { parseMemoryLaneList } from '../web/memorylane.js';

const pageUrl = 'https://memory-lane.co.kr/category/%EC%8B%A0%EC%9D%B8%EC%86%8C%EA%B0%9C/';
const slug = name => 'https://memory-lane.co.kr/' + encodeURIComponent(name) + '/';

// 신인소개 카테고리 저장본의 카드·페이지 번호만 남기고, 품번이 있는 카드 하나를 같은 구조로 넣었다.
const html = `
<main id="main" class="site-main"><div class="ml-archive">
<header class="ml-archive-header"><h1>신인소개</h1></header>
<div class="ml-archive-grid">
<article class="ml-archive-card"><a class="ml-archive-image" href="https://memory-lane.co.kr/2027%eb%85%84-1%ec%9b%94-av-%ec%8b%a0%ec%9d%b8-%eb%b0%b0%ec%9a%b0-2/?utm=1"><img src="https://i0.wp.com/memory-lane.co.kr/wp-content/uploads/2026/12/2027-january-av-rookie-actresses.webp?fit=760,507&amp;ssl=1" class="wp-post-image" alt="" /></a><h2 class="ml-archive-post-title"><a href="https://memory-lane.co.kr/2027%eb%85%84-1%ec%9b%94-av-%ec%8b%a0%ec%9d%b8-%eb%b0%b0%ec%9a%b0-2/?utm=1">2027년 1월 AV 신인 배우 6명 ②｜요코야마 리논부터 키사라기 미유까지</a></h2><time class="ml-archive-date" datetime="2026-12-16T00:21:48+09:00">2026.12.16</time></article>
<article class="ml-archive-card"><a class="ml-archive-image" href="https://memory-lane.co.kr/2027%eb%85%84-1%ec%9b%94-av-%ec%8b%a0%ec%9d%b8-%eb%b0%b0%ec%9a%b0/"><img src="https://i0.wp.com/memory-lane.co.kr/wp-content/uploads/2026/12/2027-january-av-new-actresses-debut-5.webp?fit=760,549&amp;ssl=1" class="wp-post-image" alt="" /></a><h2 class="ml-archive-post-title"><a href="https://memory-lane.co.kr/2027%eb%85%84-1%ec%9b%94-av-%ec%8b%a0%ec%9d%b8-%eb%b0%b0%ec%9a%b0/">2027년 1월 AV 신인 배우 5명, 새해를 시작하는 기대주</a></h2><time class="ml-archive-date" datetime="2026-12-07T13:58:07+09:00">2026.12.07</time></article>
<article class="ml-archive-card"><a class="ml-archive-image" href="/ltx-pred-153/"><img class="wp-post-image" alt="" /></a><h2 class="ml-archive-post-title"><a href="/ltx-pred-153/">[LTX] PRED-153 SSIS924</a></h2><time class="ml-archive-date">2026.11.26</time></article>
</div>
<nav class="ml-archive-pagination" aria-label="페이지 이동"><ul class="page-numbers">
<li><span aria-current="page" class="page-numbers current">1</span></li>
<li><a class="page-numbers" href="https://memory-lane.co.kr/category/%EC%8B%A0%EC%9D%B8%EC%86%8C%EA%B0%9C/page/2/">2</a></li>
<li><a class="page-numbers" href="https://memory-lane.co.kr/category/%EC%8B%A0%EC%9D%B8%EC%86%8C%EA%B0%9C/page/5/">5</a></li>
<li><a class="next page-numbers" href="https://memory-lane.co.kr/category/%EC%8B%A0%EC%9D%B8%EC%86%8C%EA%B0%9C/page/2/">다음</a></li>
</ul></nav>
</div></main>
<aside id="secondary" class="widget-area"><aside class="widget widget_recent_entries"><ul class="wp-block-latest-posts"><li><a href="https://memory-lane.co.kr/sidebar-recent-ssis-111/">최근 글 SSIS-111 LTX</a></li></ul>
<article class="ml-archive-card"><h2 class="ml-archive-post-title"><a href="https://memory-lane.co.kr/widget-card/">위젯 카드 MIDV-001</a></h2></article>
</aside></aside>
<nav class="site-header"><a href="https://memory-lane.co.kr/partnership/">후원 안내</a></nav>`;

it('카테고리 카드의 주소, 제목, 날짜, 썸네일, 품번과 마지막 페이지를 읽는다', () => {
    const result = parseMemoryLaneList(html, pageUrl);
    expect(result.lastPage).toBe(5);
    expect(result.posts).toEqual([
        {
            id: '2027년-1월-av-신인-배우-2', url: slug('2027년-1월-av-신인-배우-2'),
            title: '2027년 1월 AV 신인 배우 6명 ②｜요코야마 리논부터 키사라기 미유까지',
            date: '2026-12-16', category: '신인소개',
            thumbnail: 'https://i0.wp.com/memory-lane.co.kr/wp-content/uploads/2026/12/2027-january-av-rookie-actresses.webp?fit=760,507&ssl=1',
            codes: [], ltx: false, notice: false,
        },
        {
            id: '2027년-1월-av-신인-배우', url: slug('2027년-1월-av-신인-배우'),
            title: '2027년 1월 AV 신인 배우 5명, 새해를 시작하는 기대주',
            date: '2026-12-07', category: '신인소개',
            thumbnail: 'https://i0.wp.com/memory-lane.co.kr/wp-content/uploads/2026/12/2027-january-av-new-actresses-debut-5.webp?fit=760,549&ssl=1',
            codes: [], ltx: false, notice: false,
        },
        {
            id: 'ltx-pred-153', url: 'https://memory-lane.co.kr/ltx-pred-153/',
            title: '[LTX] PRED-153 SSIS924', date: '2026-11-26', category: '신인소개', thumbnail: '',
            codes: ['PRED-153', 'SSIS-924'], ltx: true, notice: false,
        },
    ]);
    const urls = result.posts.map(post => post.url);
    for (const url of [
        'https://memory-lane.co.kr/sidebar-recent-ssis-111/',
        'https://memory-lane.co.kr/widget-card/',
        'https://memory-lane.co.kr/partnership/',
    ]) expect(urls).not.toContain(url);
});

it('페이지 번호가 없으면 lastPage는 1이고 분류는 주소에서 읽는다', () => {
    const result = parseMemoryLaneList(
        '<article class="ml-archive-card"><h2 class="ml-archive-post-title"><a href="https://memory-lane.co.kr/only-post/">제목만</a></h2></article>',
        pageUrl);
    expect(result).toEqual({
        lastPage: 1,
        posts: [{
            id: 'only-post', url: 'https://memory-lane.co.kr/only-post/', title: '제목만',
            date: '', category: '신인소개', thumbnail: '', codes: [], ltx: false, notice: false,
        }],
    });
});
