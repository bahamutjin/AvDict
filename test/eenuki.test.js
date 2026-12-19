import { expect, it } from 'vitest';
import { parseEenukiList, parseEenukiPost } from '../web/eenuki.js';

const url = id => `https://eenuki.ldblog.jp/archives/${id}.html`;

const article = id => `<article class="article"><h1 class="article-title"><a href="${url(id)}">글</a></h1>
  <div class="article-body-inner"><span class="article-continue"><a href="${url(id)}#more">続きを読む</a></span></div></article>`;

const post = (title, body) => `<html><head><meta property="og:image" content="https://parts.example/og.png"></head><body><div id="main">
  <article><h1 class="article-title"><a href="#">${title}</a></h1>
  <p class="article-date"><time datetime="2026-12-17T01:32:31+09:00">2026年12月17日</time></p>
  <div class="article-body"><div class="article-body-inner">${body}</div></div></article></div></body></html>`;

const ads = `<div><h3>今売れている動画</h3><ul><li><a href="https://al.fanza.co.jp/?lurl=x">
  <img src="https://pics.dmm.co.jp/real00963pl.jpg"></a><a>광고 작품 REAL-963</a></li></ul></div>`;

it('목록에서 본문 글 주소와 마지막 쪽만 읽는다', () => {
    const html = `<div id="main">${article(3)}${article(2)}${article(3)}
      <div class="pager"><ul class="index-navigator"><li class="paging-number"><ol class="paging-number">
      <li>1</li><li><a href="/?p=2">2</a></li></ol>...</li><li class="paging-last"><a href="/?p=3989">3989</a></li></ul></div></div>
      <aside id="sidebar"><a href="${url(9)}">最新</a><a href="https://eenuki.ldblog.jp/archives/2026-12.html">12月</a></aside>`;
    expect(parseEenukiList(html)).toEqual({ urls: [url(3), url(2)], lastPage: 3989 });
});

it('마지막 쪽을 보고 있으면 링크가 아닌 지금 쪽 번호를 쓴다', () => {
    const html = '<div class="pager"><li class="paging-number"><ol class="paging-number"><li><a href="/?p=1">1</a></li><li>2</li></ol></li></div>';
    expect(parseEenukiList(html).lastPage).toBe(2);
});

it('글에서 배우, 품번, 이미지, X 게시물을 읽고 광고는 뺀다', () => {
    const result = parseEenukiPost(post('藤森里穂 | おっぱいまとめ', `<h2><a>藤森里穂</a></h2><style>.x{}</style>${ads}
      <div><h3>画像</h3><ul><li><img src="https://img.example/a.jpg"></li><li><img src="https://img.example/a.jpg"></li>
      <li><img src="https://img.example/b.jpg"></li></ul></div>
      <div><h3>#藤森里穂のツイート</h3><ul><li><blockquote><p>返信先:@abc他2人藤森里穂のPPPE-151とPPPE-151 site.com/DASS-515/ を今日見た、最高</p>&mdash; える (@eru_1) <a>December 16, 2026</a></blockquote>
      <blockquote><p>藤森里穂 最新作はこちらから見てください ABC-999 #PR</p>— 宣伝 (@ad) December 16, 2026</blockquote>
      <blockquote><p>藤森里穂 #藤森里穂</p>— 名前 (@only) December 16, 2026</blockquote>
      <script>ABC-123</script></li></ul></div>`));
    expect(result).toEqual({
        title: '藤森里穂 | おっぱいまとめ',
        date: '2026-12-17',
        image: 'https://img.example/a.jpg',
        actor: '藤森里穂',
        codes: ['PPPE-151'],
        images: ['https://img.example/a.jpg', 'https://img.example/b.jpg'],
        tweets: [{ name: 'える', account: 'eru_1', date: '2026-12-16', text: '藤森里穂のPPPE-151とPPPE-151 を今日見た、最高', pics: [] }],
    });
});

it('본문 이미지가 광고뿐이면 og:image를 쓴다', () => {
    const result = parseEenukiPost(post('つばさ舞 | エロ画像まとめ', ads));
    expect(result).toMatchObject({ actor: 'つばさ舞', images: [], codes: [], image: 'https://parts.example/og.png' });
});

it('배우명이 없는 제목은 actor를 비운다', () => {
    for (const title of ['巨乳 | 画像まとめ', '今日のおすすめ動画まとめ', '人気の人妻 | 動画', '藤森里穂 | お知らせ']) {
        expect(parseEenukiPost(post(title, '')).actor).toBe('');
    }
});

it('빈 HTML이면 빈 값을 돌려준다', () => {
    expect(parseEenukiList('')).toEqual({ urls: [], lastPage: 1 });
    expect(parseEenukiPost('')).toEqual({ title: '', date: '', image: '', actor: '', codes: [], images: [], tweets: [] });
});

it('og:image가 livedoor 공통 로고면 쓰지 않는다', () => {
    const html = post('つばさ舞 | エロ画像まとめ', '').replace('https://parts.example/og.png', 'https://parts.blog.livedoor.jp/img/usr/cmn/ogp_image/livedoor.png');
    expect(parseEenukiPost(html).image).toBe('');
});

it('영문이나 ・이 든 배우명을 읽고, 일반 낱말이 든 이름은 아는 배우일 때만 읽는다', () => {
    expect(parseEenukiPost(post('JULIA | エロ画像', '')).actor).toBe('JULIA');
    expect(parseEenukiPost(post('メロディー・雛・マークス | おっぱい', '')).actor).toBe('メロディー・雛・マークス');
    expect(parseEenukiPost(post('桃尻うらら | 動画', '')).actor).toBe('');
    expect(parseEenukiPost(post('桃尻うらら | 動画', ''), new Set(['桃尻うらら'])).actor).toBe('桃尻うらら');
});

it('X 게시물의 사진 링크(pic.x.com 글자의 t.co)를 모은다', () => {
    const html = `<h1 class="article-title">藤森里穂 | おっぱいまとめ</h1><div class="article-body-inner"><div><h3>#藤森里穂のツイート</h3>
        <blockquote><p>今日の撮影おわりました、ありがとう！ <a href="https://t.co/abc123">pic.x.com/abc123</a> <a href="https://t.co/zzz">example.com/x</a></p>— 藤森里穂 (@rihofujimori) December 16, 2026</blockquote></div></div>`;
    expect(parseEenukiPost(html).tweets[0].pics).toEqual(['https://t.co/abc123']);
});

it('0 채움 품번은 0을 떼고, 같은 품번은 한 번만 준다', () => {
    const html = '<h1 class="article-title">SNOS-00299 SNOS-299 HODV-21878</h1><div class="article-body-inner"></div>';
    expect(parseEenukiPost(html).codes).toEqual(['SNOS-299', 'HODV-21878']);
});
