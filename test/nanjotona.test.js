import { expect, it } from 'vitest';
import { parseNanjotonaList, parseNanjotonaPost } from '../web/nanjotona.js';

const url = id => `https://nanjotona.blog.jp/archives/${id}.html`;
const article = (id, title) => `<article class="article"><div class="article-first-image"><a href="${url(id)}"><img src="https://resize.blogsys.jp/x.jpg"></a></div>
  <header class="article-header"><h2 class="article-title"><a href="${url(id)}">${title}</a></h2></header>
  <a class="article-read-button" href="${url(id)}">記事を読む</a></article>`;

const res = (no, date, body) => `<div class="thread-res" id="res-${no}"><div class="thread-res-header">
  <span class="thread-res-number">${no}：</span><span class="thread-res-name">それでも動く名無し</span>
  <span class="thread-res-date">${date}</span><span class="thread-res-id">ID:abc</span></div>
  <div class="thread-res-body">${body}</div></div>`;

const card = actor => `<aside class="thread-product-card"><div class="thread-product-label">PR・関連作品</div>
  <a class="thread-product-image-link" href="https://click.duga.jp/ppv/glory-3819/49193-01"><img class="thread-product-image" src="https://pic.duga.jp/unsecure/glory/3819/noauth/jacket.jpg"></a>
  <div class="thread-product-note">${actor}の関連作品</div></aside>`;

const post = thread => `<html><head><meta property="og:image" content="https://livedoor.blogimg.jp/yorumatome/imgs/8/8/88abf2c3.jpg" /></head><body>
  <aside id="sidebar-left"><img src="https://livedoor.blogimg.jp/yorumatome/imgs/side.jpg"></aside>
  <main id="main"><div id="main-inner"><article class="article detail-article">
  <header class="article-header"><h1 class="article-title"><a href="${url(16254317)}">おすすめav女優作品教えてください！</a></h1>
  <div class="matome-entry-meta"><time datetime="2026-12-16T00:15:18+09:00" itemprop="datePublished">2026/12/16 00:15</time></div></header>
  <div class="article-body"><div class="article-body-inner">
  <div class="yoru-lang-switch"><span class="yoru-lang-switch__icon">🌐</span><button>한국어</button></div>
  <div class="matome-auto-thumbnail-wrap"><a href="https://click.duga.jp/ppv/glory-3819/49193-01"><img class="pict" src="https://livedoor.blogimg.jp/yorumatome/imgs/8/8/88abf2c3.jpg"></a></div>
  ${thread}
  </div></div></article></div></main></body></html>`;

it('목록에서 글 주소와 마지막 쪽을 읽는다', () => {
    const html = `<main id="main"><div id="main-inner">
      <div class="pager"><ul class="index-navigator"><li class="paging-number"><ol class="paging-number">
      <li class="current"><span>1</span></li><li><a href="https://nanjotona.blog.jp/?p=2">2</a></li></ol></li>
      <li class="paging-last"><a href="https://nanjotona.blog.jp/?p=11">11</a></li></ul></div>
      ${article(16263076, '【画像】俺の至高のAVコレクションを見ろー！')}${article(16258582, '感度がよすぎるAV女優っておるんか？')}</div></main>
      <aside id="sidebar-right"><a href="${url(1)}">人気記事</a></aside>`;
    expect(parseNanjotonaList(html)).toEqual({ urls: [url(16263076), url(16258582)], lastPage: 11 });
});

it('글에서 댓글, 배우, 품번, 사진을 읽고 광고와 번역 사본은 뺀다', () => {
    const ja = `<div class="matome-thread">
      ${res(1, '26/12/15(火) 21:06:02', 'おすすめ教えて<br />SSIS-924 よかった<br /><a href="https://tadaup.jp/CWL9GRWE.jpg">https://tadaup.jp/CWL9GRWE.jpg</a><br /><a href="https://example-share.cloud/f/abc">https://example-share.cloud/f/abc</a>')}
      <div class="thread-res-row thread-res-row-has-product">${res(3, '2026/12/15(火) 21:07:24.51', '並木杏梨')}${card('並木杏梨')}</div>
      ${res(4, '26/12/15(火) 21:08:00', '<a class="thread-anchor" href="#res-3">&gt;&gt;3</a><br />鷲尾めい<img src="https://parts.blog.livedoor.jp/img/emoji/1/a.gif">')}
      ${res(5, '26/12/15(火) 21:09:00', '<a href="https://tadaup.jp/CWL9GRWE.jpg">https://tadaup.jp/CWL9GRWE.jpg</a>')}
    </div>`;
    const html = post(`<div class="yoru-lang-panel" data-lang="ja">${ja}</div>
      <div class="yoru-lang-panel" data-lang="ko" hidden=""><div class="matome-thread">${res(1, '26/12/15(火) 21:06:02', '추천해 줘 ABC-123')}${card('번역')}</div></div>`);
    const result = parseNanjotonaPost(html, new Set(['鷲尾めい', '河北彩花']));
    expect(result).toEqual({
        title: 'おすすめav女優作品教えてください！',
        date: '2026-12-16',
        image: 'https://tadaup.jp/CWL9GRWE.jpg',
        actors: [{ ja: '並木杏梨' }, { ja: '鷲尾めい' }],
        codes: ['SSIS-924'],
        text: 'おすすめ教えて\nSSIS-924 よかった\n並木杏梨\n鷲尾めい',
        images: ['https://tadaup.jp/CWL9GRWE.jpg'],
        res: [
            { no: 1, date: '2026-12-15', text: 'おすすめ教えて\nSSIS-924 よかった' },
            { no: 3, date: '2026-12-15', text: '並木杏梨' },
            { no: 4, date: '2026-12-15', text: '鷲尾めい' },
        ],
    });
});

it('빈 글이면 빈 값을 준다', () => {
    expect(parseNanjotonaPost('<html><body></body></html>')).toEqual({
        title: '', date: '', image: '', actors: [], codes: [], text: '', images: [], res: [],
    });
});
