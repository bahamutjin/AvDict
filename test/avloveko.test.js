import { expect, it } from 'vitest';
import { fanzaCode, parseAvlovekoList, parseAvlovekoPost } from '../web/avloveko.js';

const shop = cid => `https://al.fanza.co.jp/?lurl=https%3A%2F%2Fvideo.dmm.co.jp%2Fav%2Fcontent%2F%3Fid%3D${cid}&amp;af_id=x-007&amp;ch=search_link`;
const card = (slug, title) => `<dl class="clearfix"><dt><a href="https://avloveko.com/${slug}/"><img src="https://avloveko.com/wp-content/uploads/a.webp"></a></dt>
  <dd><h3><a href="https://avloveko.com/${slug}/">${title}</a></h3><div class="blog_info"><p>2026/12/14</p></div></dd></dl>`;

const post = body => `<html><head>
  <meta property="og:title" content="２０２６年１２月デビューのＡＶ女優">
  <meta property="og:image" content="https://avloveko.com/wp-content/uploads/2026/11/cawb00070-2.webp">
  <meta property="article:published_time" content="2026-11-24T12:06:50+09:00" /></head><body>
  <div id="contentInner"><main><article><div class="post"><h1 class="entry-title">２０２６年１２月デビューのＡＶ女優</h1>
  <div class="mainbox"><div id="nocopy"><div class="entry-content">${body}</div></div></div></div></article></main></div>
  <div id="side"><img src="https://avloveko.com/wp-content/uploads/side.jpg"></div></body></html>`;

const profile = `<h3 class="wp-block-heading">白羽根すぅ（しらはねすぅ）</h3>
  <p>女優プロフィール</p>
  <div class="wp-block-columns">
  <div class="wp-block-column"><div class="wp-block-image"><figure><a href="${shop('1sdam00184')}">
    <img src="data:image/png;base64,iVBORw0KGgo=" data-src="https://avloveko.com/wp-content/uploads/2026/11/1sdam00184ps.webp" />
    <noscript><img data-src="https://avloveko.com/wp-content/uploads/2026/11/1sdam00184ps.webp" /></noscript></a></figure></div></div>
  <div class="wp-block-column"><figure class="wp-block-table"><table><tbody>
    <tr><td>女優名</td><td>白羽根すぅ（しらはねすぅ）</td></tr>
    <tr><td>生年月日</td><td>２０００年２月１０日</td></tr>
    <tr><td>身長/３サイズ</td><td>１６４/Ｂ８２（Ｄ）W６０Ｈ９２</td></tr>
    <tr><td>SNS（Ｘ）</td><td><a href="https://x.com/shirahane_su">https://x.com/shirahane_su</a></td></tr>
  </tbody></table></figure></div></div>
  <p class="wp-block-paragraph">ゲーム配信者 白羽根すぅさん AVデビュー</p>
  <div style="margin:0"><a href="${shop('1sdam00184')}" rel="sponsored"><img src="data:image/gif;base64,R0lGOD=" data-src="https://pics.dmm.co.jp/digital/video/1sdam00184/1sdam00184pl.jpg" class="lazyload" /><span>ゲーム配信者 白羽根すぅさん AVデビュー</span></a><p>白羽根すぅ</p></div>
  <figure class="wp-block-table"><table><tbody><tr><td>発売日</td><td>２０２６年１２月３日</td></tr><tr><td>メーカー</td><td>SODクリエイト</td></tr><tr><td>収録時間</td><td>１２１分</td></tr></tbody></table></figure>`;

const blank = `<h3 class="wp-block-heading">日奈波菜（ひなはな）</h3>
  <div class="wp-block-columns"><div class="wp-block-column"><figure class="wp-block-table"><table><tbody>
    <tr><td>女優名</td><td>日奈波菜（ひなはな）</td></tr><tr><td>生年月日</td><td>－年－月－日</td></tr>
    <tr><td>身長/３サイズ</td><td>－/Ｂ－（－）W－Ｈ－</td></tr></tbody></table></figure></div></div>
  <div><a href="${shop('h_1711maan01177')}"><img data-src="https://pics.dmm.co.jp/digital/video/h_1711maan01177/h_1711maan01177pl.jpg"><span>作品</span></a><p>日奈波菜</p></div>
  <p>次の記事 <a href="https://avloveko.com/202701debut/"><img data-src="https://avloveko.com/wp-content/uploads/2026/12/mida00886-2.webp"></a></p>`;

it('FANZA 작품 ID를 품번으로 바꾼다', () => {
    expect(fanzaCode('1sdam00184')).toBe('SDAM-184');
    expect(fanzaCode('h_1711maan01177')).toBe('MAAN-1177');
    expect(fanzaCode('tkk094')).toBe('TKK-094');
    expect(fanzaCode('')).toBe('');
});

it('FANZA 작품 ID: 제작사 번호는 떼고 MGS 접두 짝 그대로일 때만 남긴다(web/oppai.js codeOfCid와 같은 규칙)', () => {
    expect(fanzaCode('1start00415')).toBe('START-415');
    expect(fanzaCode('h_706naac00025b')).toBe('NAAC-025');
    expect(fanzaCode('118abp00005')).toBe('ABP-005');
    expect(fanzaCode('h_1736ntk00823')).toBe('NTK-823');
    expect(fanzaCode('529stcv372')).toBe('529STCV-372');
    expect(fanzaCode('300NTK387')).toBe('300NTK-387');
    expect(fanzaCode('406mbraa00005')).toBe('MBRAA-005');
});

it('분류 목록에서 글 주소와 마지막 쪽을 읽는다', () => {
    const html = `<main><article><div class="post"><h1 class="entry-title">デビュー</h1></div>
      <aside><div class="kanren">${card('202701debut', '２０２７年１月')}${card('2026012debut', '２０２６年１２月')}${card('202701debut', '중복')}</div>
      <div class="st-pagelink"><div class="st-pagelink-in"><span class="page-numbers current">1</span>
      <a class="page-numbers" href="https://avloveko.com/category/debut/page/2/">2</a><span class="page-numbers dots">…</span>
      <a class="page-numbers" href="https://avloveko.com/category/debut/page/5/">5</a>
      <a class="next page-numbers" href="https://avloveko.com/category/debut/page/2/">Next »</a></div></div></aside></article></main>
      <div id="side"><div class="kanren">${card('sidebar-post', '사이드')}</div></div>`;
    expect(parseAvlovekoList(html)).toEqual({
        urls: ['https://avloveko.com/202701debut/', 'https://avloveko.com/2026012debut/'],
        lastPage: 5,
    });
});

it('글에서 배우 프로필, 데뷔작, 품번을 읽고 쇼핑몰·다른 글 사진은 뺀다', () => {
    const result = parseAvlovekoPost(post(profile + blank));
    expect(result.title).toBe('２０２６年１２月デビューのＡＶ女優');
    expect(result.date).toBe('2026-11-24');
    expect(result.actors).toEqual([
        {
            ja: '白羽根すぅ', kana: 'しらはねすぅ', birth: '2000-02-10', height: '164cm', sizes: 'B82(D컵)-W60-H92',
            sns: [{ kind: 'X', account: 'shirahane_su', url: 'https://x.com/shirahane_su', role: '' }],
            image: 'https://avloveko.com/wp-content/uploads/2026/11/1sdam00184ps.webp',
        },
        { ja: '日奈波菜', kana: 'ひなはな', birth: '', height: '', sizes: '', sns: [], image: '' },
    ]);
    expect(result.works).toEqual([
        { code: 'SDAM-184', title: 'ゲーム配信者 白羽根すぅさん AVデビュー', actors: ['白羽根すぅ'], date: '2026-12-03', maker: 'SODクリエイト' },
        { code: 'MAAN-1177', title: '作品', actors: ['日奈波菜'], date: '', maker: '' },
    ]);
    expect(result.codes).toEqual(['SDAM-184', 'MAAN-1177']);
    expect(result.images).toEqual([]);
    expect(result.image).toBe('https://avloveko.com/wp-content/uploads/2026/11/cawb00070-2.webp');
    expect(result.text).toContain('ゲーム配信者 白羽根すぅさん AVデビュー');
});

it('빈 글이면 빈 값을 준다', () => {
    const result = parseAvlovekoPost('<html><body></body></html>');
    expect(result).toEqual({ title: '', date: '', image: '', actors: [], codes: [], works: [], text: '', images: [] });
});
