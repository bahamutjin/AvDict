import { expect, it } from 'vitest';
import { parseMayonakabinList, parseMayonakabinPost } from '../web/mayonakabin.js';

const item = slug => `<li class="p-postList__item"><a href="https://mayonakabin.com/${slug}/" class="p-postList__link">
  <div class="p-postList__thumb"><img src="https://mayonakabin.com/wp-content/uploads/2026/12/eyecatch-${slug}.jpg"></div>
  <div class="p-postList__body"><h2 class="p-postList__title">${slug}</h2></div></a></li>`;

const post = (title, body) => `<html><head><meta property="og:image" content="https://mayonakabin.com/wp-content/uploads/2026/12/eyecatch.jpg"></head><body>
  <div id="age-gate"><p>18歳以上の方を対象としたサイトです</p></div>
  <main id="main_content"><article><div class="p-articleHead c-postTitle"><h1 class="c-postTitle__ttl">${title}</h1>
  <time class="c-postTitle__date u-thin" datetime="2026-12-16" aria-hidden="true"></time></div>
  <div class="post_content">${body}</div></article></main>
  <aside id="sidebar"><img src="https://mayonakabin.com/wp-content/uploads/side.jpg"></aside></body></html>`;

const work = (head, rows, cid) => `<h2>${head}</h2>
  <p><a href="https://al.fanza.co.jp/?lurl=https%3A%2F%2Fvideo.dmm.co.jp%2Fav%2Fcontent%2F%3Fid%3D${cid}"><img data-src="https://awsimgsrc.dmm.co.jp/pics_dig/digital/video/${cid}/${cid}pl.jpg"></a></p>
  <table><tbody>${Object.entries(rows).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>
  <p>作品の説明です。</p>
  <div><iframe data-src="https://www.dmm.co.jp/litevideo/-/part/=/cid=${cid}/"></iframe></div>`;

it('목록에서 본문 글 주소와 마지막 쪽을 읽는다', () => {
    const html = `<main id="main_content"><ul class="p-postList">${item('ntr-shinchaku-20261216')}${item('fanza-chumoku-20261214')}</ul>
      <div class="c-pagination"><span class="page-numbers current">1</span><a class="page-numbers" href="https://mayonakabin.com/page/2/">2</a>
      <span class="c-pagination__dot">...</span><a class="page-numbers -to-last" href="https://mayonakabin.com/page/27/">27</a></div></main>
      <aside id="sidebar"><ul class="p-postList">${item('sidebar-post')}</ul></aside>`;
    expect(parseMayonakabinList(html)).toEqual({
        urls: ['https://mayonakabin.com/ntr-shinchaku-20261216/', 'https://mayonakabin.com/fanza-chumoku-20261214/'],
        lastPage: 27,
    });
});

it('랭킹 글에서 작품, 배우, 순위를 읽고 쇼핑몰 사진은 뺀다', () => {
    const result = parseMayonakabinPost(post('中出しの新着人気作品4選｜無料サンプル動画つき（FANZA）', `
      <p>※本ページにはプロモーションが含まれます。</p>
      <div class="p-toc"><span class="p-toc__ttl">目次</span></div>
      <h2>選定基準</h2><ul><li>無料サンプル動画の再生回数が多い順に選定</li></ul>
      ${work('1. 中出し解禁。 奏たまき', { 出演者: '奏たまき', 配信開始日: '2026年12月11日', メーカー: 'ムーディーズ', 品番: 'mida00867' }, 'mida00867')}
      ${work('2. 不倫の日々。 彩月七緒', { 出演者: '工藤あすか（27）、彩月七緒', 発売日: '2026年11月13日（配信開始日）', メーカー: '本中', 品番: 'HMN-935' }, 'hmn00935')}`));
    expect(result).toEqual({
        title: '中出しの新着人気作品4選｜無料サンプル動画つき（FANZA）',
        date: '2026-12-16',
        image: 'https://mayonakabin.com/wp-content/uploads/2026/12/eyecatch.jpg',
        actors: [{ ja: '奏たまき' }, { ja: '工藤あすか' }, { ja: '彩月七緒' }],
        codes: ['MIDA-867', 'HMN-935'],
        works: [
            { code: 'MIDA-867', title: '中出し解禁。 奏たまき', actors: ['奏たまき'], date: '2026-12-11', maker: 'ムーディーズ' },
            { code: 'HMN-935', title: '不倫の日々。 彩月七緒', actors: ['工藤あすか', '彩月七緒'], date: '2026-11-13', maker: '本中' },
        ],
        ranks: [{ rank: 1, code: 'MIDA-867', actor: '奏たまき' }, { rank: 2, code: 'HMN-935', actor: '工藤あすか' }],
        text: expect.stringContaining('作品の説明です。'),
        images: [],
    });
    expect(result.text).not.toContain('目次');
});

it('DUGA 랭킹은 표의 총합 순위를 쓰고, 품번도 배우도 없는 순위는 뺀다', () => {
    const rows = (cast, rank) => `<table><tbody><tr><th>レーベル</th><td>足崇拝</td></tr><tr><th>出演</th><td>${cast}</td></tr>
      <tr><th>配信開始日</th><td>2026年10月28日</td></tr><tr><th>カテゴリ</th><td>M男（総合ランキング${rank}位）</td></tr></tbody></table>`;
    const result = parseMayonakabinPost(post('DUGA人気作品おすすめ4選', `
      <h2>1. 作品A</h2>${rows('表記なし', 1)}<h2>2. 作品B</h2>${rows('りの、あかり', 2)}<h2>3. 作品C</h2>${rows('神咲みく', 5)}`));
    expect(result.ranks).toEqual([{ rank: 2, code: '', actor: 'りの' }, { rank: 5, code: '', actor: '神咲みく' }]);
    expect(result.works[0]).toEqual({ code: '', title: '作品A', actors: [], date: '2026-10-28', maker: '足崇拝' });
});

it('번호 없는 소개 글은 순위를 주지 않고, 빈 글은 빈 값을 준다', () => {
    const result = parseMayonakabinPost(post('FANZA注目作品3選', work('いつでも使えるオナホ後輩 北岡果林', { 出演者: '北岡果林', 品番: 'SQTE-628' }, 'sqte00628')));
    expect(result.ranks).toEqual([]);
    expect(result.codes).toEqual(['SQTE-628']);
    expect(parseMayonakabinPost('<html><body></body></html>')).toEqual({
        title: '', date: '', image: '', actors: [], codes: [], works: [], ranks: [], text: '', images: [],
    });
});
