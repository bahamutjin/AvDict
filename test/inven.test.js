import { expect, it } from 'vitest';
import { parseInvenList, parseInvenPost } from '../web/inven.js';

const url = id => `https://www.inven.co.kr/board/webzine/2097/${id}`;
const row = (id, title, notice = false) => `<tr${notice ? ' class="notice all"' : ''}><td class="tit"><div class="text-wrap"><div>
  <a class="subject-link" href="${url(id)}?p=2"><span class="category">[기타]</span> ${title}</a></div></div></td>
  <td class="user"><span class="layerNickName">글쓴이</span></td><td class="date">16:05</td></tr>`;

const post = (title, content) => `<html><head><meta property="og:title" content="${title}" />
  <meta property="og:image" content="https://static.inven.co.kr/image_2011/common/inven_logo.png" /></head><body>
  <div class="articleInfo"><div class="articleCategory">[연예]&nbsp;</div><div class="articleDate">2026-12-17 15:49</div></div>
  <div class="articleMain"><div class="articleSubject"><div class="articleTitle"><h1>${title}</h1></div>
  <div class="googleSubjectAd"><img src="https://ad.example/banner.jpg"></div></div>
  <div class="articleContent"><div id="imageCollectDiv"><div id="powerbbsContent">${content}</div></div>
  <div id="bbsViewRecom"><a class="bttnRecommend"><img src="https://static.inven.co.kr/image/recom.gif"></a></div></div></div>
  <div id="powerbbsViewSignContents"><img src="https://upload.inven.co.kr/sign.jpg"></div></body></html>`;

it('목록에서 공지를 빼고 글 주소와 보이는 가장 큰 쪽을 읽는다', () => {
    const html = `<div class="board-list"><table><tbody>${row(272928, '규정 안내', true)}${row(2764700, '질문')}${row(2764699, '유머')}${row(2764700, '중복')}</tbody></table></div>
      <ul id="paging"><li><a class="pre-btn disabled" href="javascript:nothig()">이전</a></li>
      <li><a class="on" href="https://www.inven.co.kr/board/webzine/2097?p=1">1</a></li><li><a href="https://www.inven.co.kr/board/webzine/2097?p=10">10</a></li>
      <li><a class="next-btn" href="https://www.inven.co.kr/board/webzine/2097?p=11">다음</a></li></ul>
      <div class="hotven post-list"><a href="${url(1)}">인기 글</a></div>`;
    expect(parseInvenList(html)).toEqual({ urls: [url(2764700), url(2764699)], lastPage: 11 });
});

it('글에서 한국어 배우명, 품번, 본문 사진을 읽고 링크·아이콘·동영상은 뺀다', () => {
    const result = parseInvenPost(post('카와키타 사이카(河北彩花) 신작', `<div id="BBSImageHolderTop">
      <img src="https://upload3.inven.co.kr/upload/2026/12/17/bbs/i1.webp?MW=800"><br>
      <video data-src="https://upload3.inven.co.kr/upload/2026/12/17/bbs/v.mp4"></video>
      <img src="https://static.inven.co.kr/image_2011/emoticon/1.gif">
      <a href="https://shop.example/item"><img src="https://shop.example/cover.jpg"></a></div>
      <div>신작 ssis-924 나왔고 미카미 유아도 같이 나옴</div>
      <div><a href="https://share.example/f/abc">https://share.example/f/abc</a></div>`), new Map([['미카미 유아', '三上悠亜'], ['카와키타 사이카', '河北彩花']]));
    expect(result).toEqual({
        title: '카와키타 사이카(河北彩花) 신작',
        date: '2026-12-17',
        category: '연예',
        image: 'https://upload3.inven.co.kr/upload/2026/12/17/bbs/i1.webp',
        actors: [{ ko: '카와키타 사이카', ja: '河北彩花' }, { ko: '미카미 유아', ja: '三上悠亜' }],
        codes: ['SSIS-924'],
        text: '신작 ssis-924 나왔고 미카미 유아도 같이 나옴',
        images: ['https://upload3.inven.co.kr/upload/2026/12/17/bbs/i1.webp'],
    });
});

it('known이 Set이면 일본어명 없이 한국어명만 준다', () => {
    const result = parseInvenPost(post('오늘 본 거', '<div>오구라 유나 최고</div>'), new Set(['오구라 유나']));
    expect(result.actors).toEqual([{ ko: '오구라 유나', ja: '' }]);
});

it('빈 글이면 빈 값을 준다', () => {
    expect(parseInvenPost('<html><body></body></html>')).toEqual({
        title: '', date: '', category: '', image: '', actors: [], codes: [], text: '', images: [],
    });
});
