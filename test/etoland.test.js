import { expect, it } from 'vitest';
import { etolandPostUrl, parseEtolandList, parseEtolandPost } from '../web/etoland.js';

// 샘플 페이지에서 구조만 잘라 줄였다. 작성자 이름은 가짜다.
const NOW = new Date('2026-12-17T19:31:00+09:00');
const CDN = 'https://btcdn.etoland.co.kr';

const writer = name => `<div class="w-[120px]"><a class="justify-start gap-1 text-etoText-2" href="/member/1"><div class="flex items-center">
  <div class="inline-flex-center "><img src="${CDN}/static/media/rank/rank_00.gif" alt="rank" class="member-icon"></div>
  <span class="nickname leading-none caption-m font-gulim">${name}</span></div></a></div>`;
const cells = (date, likes, views) => `<div class="caption-s w-11 text-center">${date}</div>
  <div class="caption-xs w-7 text-center font-bold text-good">${likes}</div><div class="caption-s w-12 text-center">${views}</div>`;

// 연예인 게시판: 분류가 제목 앞 [배우] 버튼, 썸네일 있음
const starRow = (no, slug, title, comments, date, likes, views) => `<li class="flex h-20 items-center gap-1">
  <div class="caption-m w-14 text-center text-etoText-2">${no}</div>
  <div class="inline-flex flex-1 gap-1 truncate pr-4"><div class="mx-3 flex"><div class="relative h-16 w-16"><img data-src="${CDN}/static/media/star02/2026/1217/thumb.jpg" alt="thumbnail"></div></div>
  <div class="inline-flex items-center gap-1 overflow-hidden p-0.5"><a href="/b/star02/list?category=%EB%B0%B0%EC%9A%B0"><button data-slot="button">[<!-- -->배우<!-- -->]</button></a>
  <a class="body-m truncate" href="/b/star02/view/${slug}-${no}?category=%EB%B0%B0%EC%9A%B0">${title}</a></div>
  <div class="subject-right inline-flex">${comments === null ? '' : `<a class="comment-xs font-bold" href="/b/star02/view/${slug}-${no}?category=%EB%B0%B0%EC%9A%B0#comment-section">(<!-- -->${comments}<!-- -->)</a>`}
  <img src="${CDN}/static/media/images/icon/new.svg" alt="new"></div></div>
  ${writer('가짜회원')}${cells(date, likes, views)}</li>`;

const header = `<div class="flex h-[30px] items-center gap-1"><div class="w-14">번호</div><div class="w-14">카테고리</div><div class="flex-1">제목</div>
  <div class="w-[120px]">글쓴이</div><div class="w-11">날짜</div><div class="w-8">추천</div><div class="w-12">조회</div></div>`;

const page = (rows, extra = '') => `<html><body><div><aside><section><ul>
  <li><a href="/b/star02/view/%EC%82%AC%EC%9D%B4%EB%93%9C-9000001">옆 인기글</a></li></ul></section></aside>
  <main><section class="mb-4"><ul class="grid"><li><a title="인기" href="/b/star02/view/%EC%9D%B8%EA%B8%B0-9000002"><span>1</span><span class="subject">인기글</span></a></li></ul></section>
  <section class="my-4">${header}<ul class="divide-y divide-etoDivider-1">${rows}</ul>${extra}</section></main></div></body></html>`;

it('목록에서 그 게시판 글만 읽고 공지·광고·다른 게시판 글·인기글은 뺀다', () => {
    const notice = `<li class="flex items-center gap-1 h-9 bg-etoBg-2"><div class="w-14"><img src="${CDN}/static/media/images/icon/notice.gif" alt="notice"></div>
      <div class="w-14 text-center"><a href="/b/star02/list?category=%EA%B3%B5%EC%A7%80">공지</a></div>
      <div class="inline-flex flex-1"><a class="body-m truncate" href="/b/star02/view/%EC%9D%B4%EC%9A%A9%EC%95%88%EB%82%B4-8649625?category=%EB%B0%B0%EC%9A%B0">※ 이용안내</a></div>
      ${writer('운영자')}${cells('09-03', 35, 521616)}</li>`;
    const ad = `<li class="flex items-center"><div class="caption-m w-14 text-center">9667998</div>
      <div class="w-14 text-center"><a href="/b/freebbs/list?category=%EC%83%9D%ED%99%9C%EA%B4%80">생활관</a></div>
      <div class="inline-flex flex-1"><a class="body-m truncate" href="/b/freebbs/view/%EB%94%B8%EA%B8%B0-9667998">마트에 딸기</a></div>
      ${writer('가짜회원2')}${cells('19:26', 0, 13)}</li>`;
    const other = `<ul class="divide-y divide-etoDivider-1">${starRow(9665030, 'other', '아래 목록 글', 3, '12-16', 1, 10)}</ul>`;
    const html = page(notice + ad
        + starRow(9667649, '%EC%A1%B0%EC%9D%B4%ED%98%84-%EC%9D%B8%EB%B3%84', '조이현 인별', 4, '16:22', 8, 153)
        + starRow(9665012, '%EB%B0%95%EC%9C%A0%EB%A6%BC', '박유림 투명검스 각선미', null, '12-16', 7, 407), other);
    expect(parseEtolandList(html, 'https://etoland.co.kr/b/star02/list?category=배우', NOW)).toEqual([
        { url: 'https://etoland.co.kr/b/star02/view/%EC%A1%B0%EC%9D%B4%ED%98%84-%EC%9D%B8%EB%B3%84-9667649', title: '조이현 인별',
          date: '2026-12-17 16:22', views: 153, likes: 8, comments: 4, category: '배우' },
        { url: 'https://etoland.co.kr/b/star02/view/%EB%B0%95%EC%9C%A0%EB%A6%BC-9665012', title: '박유림 투명검스 각선미',
          date: '2026-12-16', views: 407, likes: 7, comments: 0, category: '배우' },
    ]);
});

it('분류 칸이 따로 있는 성인 게시판 목록과 날짜 칸을 읽는다', () => {
    const row = (no, slug, title, date) => `<li class="flex h-9.5 items-center gap-1"><div class="caption-m w-14 text-center">${no}</div>
      <div class="w-14 text-center"><a href="/b/r_board/list?category=%EC%9E%90%EC%9C%A0">자유</a></div>
      <div class="inline-flex flex-1"><div class="inline-flex items-center"><img src="${CDN}/static/media/images/icon/subject.gif" alt="pc">
      <a class="body-m truncate" href="/b/r_board/view/${slug}-${no}">${title}</a></div></div>
      ${writer('가짜회원')}${cells(date, 1, '1,184')}</li>`;
    const result = parseEtolandList(page(row(9667808, 'sone-991-%EC%84%B8%ED%86%A0', 'SONE-991 세토 칸나', '17:45')
        + row(9665650, 'sauna', '사우나', '20:47') + row(9600000, 'old', '작년 글', '12-20') + row(9500000, 'older', '오래된 글', '2024-03-05')),
    'https://etoland.co.kr/b/r_board/list', NOW);
    expect(result.map(p => [p.title, p.date, p.category, p.views, p.comments])).toEqual([
        ['SONE-991 세토 칸나', '2026-12-17 17:45', '자유', 1184, 0],
        ['사우나', '2026-12-16 20:47', '자유', 1184, 0], // 지금(19:31)보다 늦은 시각이면 어제 글
        ['작년 글', '2025-12-20', '자유', 1184, 0],
        ['오래된 글', '2024-03-05', '자유', 1184, 0],
    ]);
    expect(result[0].url).toBe('https://etoland.co.kr/b/r_board/view/sone-991-%EC%84%B8%ED%86%A0-9667808');
});

it('글 주소를 정리한다', () => {
    expect(etolandPostUrl('/b/star02/view/itzy-%EC%9E%88%EC%A7%80-9666545?page=2&category=x#comment-section'))
        .toBe('https://etoland.co.kr/b/star02/view/itzy-%EC%9E%88%EC%A7%80-9666545');
    expect(etolandPostUrl('https://www.etoland.co.kr/b/r_board/view/sone-991-9667808'))
        .toBe('https://etoland.co.kr/b/r_board/view/sone-991-9667808');
    expect(etolandPostUrl('/b/star02/list?category=배우')).toBe('');
    expect(etolandPostUrl('https://example.com/b/star02/view/a-1')).toBe('');
    expect(etolandPostUrl('')).toBe('');
});

const post = body => `<html><body><main><article>
  <section id="view-header"><a href="/b/star02/list">연예인</a><button>목록</button></section>
  <section><div class="label-m flex"><img src="${CDN}/static/media/images/icon/hit.svg" alt="인기"><div>
    <span class="caption-m mr-1 text-etoText-2">[<!-- -->걸그룹<!-- -->]</span><h1 class="body-m inline font-semibold">ITZY (있지) 예지</h1>
    <div class="ml-1 inline-block">[댓글수 (<!-- -->10<!-- -->)]</div></div></div>
    <div class="caption-m flex h-[30px]"><a class="text-etoText-2" href="/member/1"><div class="flex"><div class="inline-flex-center ">
      <img src="${CDN}/static/media/rank/rank_00.gif" alt="rank" class="member-icon"></div><span class="nickname">가짜작성자</span></div></a>
      <div class="flex items-center gap-1.5"><span>2026-12-17<!-- --> (<!-- -->목<!-- -->) <!-- -->05:42</span><span>조회 : <!-- -->771</span>
      <span>추천 : <b class="text-etoRed-500">23</b></span><button aria-label="추천"><img src="${CDN}/static/media/etc/2026/0501/icon_good2.gif" alt="추천"></button></div></div></section>
  <div class="mb-4 content-wrapper"><div class="link-copy"><span>https://etoland.co.kr/b/star02/article/9666545</span></div>
    <div class="view-content">${body}</div>
    <section aria-label="이토랜드 공식 앱 설치"><img src="${CDN}/static/media/etc/2026/0910/app_icon.png"></section>
    <div role="group" aria-label="게시글 반응"><button id="reaction-like"><img src="${CDN}/static/media/images/icon/reaction/like1.png"></button></div>
  </div><section id="comment-section"><p>댓글 내용</p><img src="${CDN}/static/media/etc/comment.jpg"></section></article></main></body></html>`;

it('글의 제목·분류·날짜·작성자·수치·본문 사진을 읽고 아이콘·링크 사진·댓글은 뺀다', () => {
    const big = name => `${CDN}/static/media/star02/2026/1217/${name}.jpg`;
    const result = parseEtolandPost(post(`
      <p><img class="image-content" src="${CDN}/optimize/w_920,format_webp,q_90,position_entropy/${big('a')}" data-src="${big('a')}" id="image-upload-1"></p>
      <p>예지 인스타<br>오늘 사진</p>
      <p><img class="image-content" src="${CDN}/optimize/w_920,format_webp,q_90,position_entropy/${big('b')}" id="image-upload-2"></p>
      <p><img src="${CDN}/static/media/images/icon/emoticon/smile.gif"></p>
      <p><a href="https://shop.example.com/"><img src="https://shop.example.com/banner.jpg"></a></p>
      <p><a href="https://example.com/long/link">https://example.com/long/link</a></p>
      <p><img class="image-content" data-src="${big('a')}"></p>`), 'https://etoland.co.kr/b/star02/view/itzy-9666545');
    expect(result).toEqual({
        title: 'ITZY (있지) 예지',
        date: '2026-12-17 05:42',
        author: '가짜작성자',
        category: '걸그룹',
        views: 771, likes: 23, comments: 10,
        text: '예지 인스타\n오늘 사진',
        images: [big('a'), big('b')],
        videos: [],
        works: [],
        dropped: { images: 1, lines: 0 },
    });
});

it('본문의 동영상 주소를 찾고, 배너·작은 아이콘 주소는 사진에서 뺀다', () => {
    const big = name => `${CDN}/static/media/r_board/2026/1217/${name}.jpg`;
    const result = parseEtolandPost(post(`
      <p><img class="image-content" data-src="${big('a')}"></p>
      <p><video controls src="${CDN}/static/media/r_board/2026/1217/clip.mp4"></video></p>
      <p><video><source src="/static/media/r_board/2026/1217/clip2.webm" type="video/webm"></video></p>
      <p><iframe src="https://www.youtube.com/embed/xyz"></iframe></p>
      <p><img src="${CDN}/static/media/banner/2026/top_banner.jpg"></p>
      <p><img src="${CDN}/static/media/images/icon/level/lv3.gif"></p>`), 'https://etoland.co.kr/b/r_board/view/a-9667633');
    expect(result.images).toEqual([big('a')]);
    expect(result.videos).toEqual([`${CDN}/static/media/r_board/2026/1217/clip.mp4`, 'https://etoland.co.kr/static/media/r_board/2026/1217/clip2.webm']);
    expect(result.dropped.images).toBe(2);
});

it('본문 글은 정보 줄만 남기고 다운로드·클라우드·비밀번호·인사 줄은 버린다. 출시일·제작사는 works로', () => {
    const result = parseEtolandPost(post(`
      <p>안녕하세요 오늘도 좋은 하루 되세요</p>
      <p>품번: SNOS-517<br>배우: 아오이 스즈<br>출시일 : 2026.12.09<br>제작사: S1 NO.1 STYLE</p>
      <p>청순한 얼굴에 몸매가 좋아서 추천할 만한 작품입니다</p>
      <p>다운로드: <a href="https://mega.nz/file/abc">메가 링크</a></p>
      <p>MEGA 비번 1234</p>
      <p>pw: etoland</p>
      <p>감사합니다 ^^</p>
      <p>ㅎㅎ ^^;;</p>`).replace('ITZY (있지) 예지', 'SNOS-517 아오이 스즈'), 'https://etoland.co.kr/b/r_board/view/snos-517-9667819');
    expect(result.text).toBe('품번: SNOS-517\n배우: 아오이 스즈\n출시일 : 2026.12.09\n제작사: S1 NO.1 STYLE\n청순한 얼굴에 몸매가 좋아서 추천할 만한 작품입니다');
    expect(result.text).not.toMatch(/mega|비번|pw|1234/i);
    expect(result.works).toEqual([{ code: 'SNOS-517', actors: [], date: '2026-12-09', maker: 'S1 NO.1 STYLE' }]);
    expect(result.dropped.lines).toBe(6);
});

it('본문이 없으면 오류를 내고, 로그인 화면이면 로그인이 필요하다고 알린다', () => {
    expect(() => parseEtolandPost('<html><body><main><h1>없는 글입니다</h1></main></body></html>', 'https://etoland.co.kr/b/star02/view/a-1'))
        .toThrow('이토랜드 글 본문을 찾지 못했습니다');
    expect(() => parseEtolandPost('<html><body><main><form><input name="mb_id"><input type="password" name="mb_password"><button>로그인</button></form></main></body></html>',
        'https://etoland.co.kr/b/r_board/view/a-1')).toThrow('로그인이 필요');
    expect(() => parseEtolandPost('<html><body><main><p>성인인증 후 이용하실 수 있습니다.</p></main></body></html>',
        'https://etoland.co.kr/b/r_board/view/a-1')).toThrow('로그인이 필요');
});
