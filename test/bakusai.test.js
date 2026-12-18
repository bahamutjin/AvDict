import { expect, it } from 'vitest';
import { bakusaiLastPage, bakusaiListPage, bakusaiListPageUrl, bakusaiThreadUrl, parseBakusaiList, parseBakusaiThread } from '../web/bakusai.js';

const LIST = 'https://bakusai.com/thr_tl/acode=3/ctrid=0/ctgid=122/bid=49/';
// 일본 시각 2026-12-17 19:31
const NOW = new Date('2026-12-17T10:31:00Z');

const row = (href, title, time, views, comments) => `<li>
  <span class="thrNumber">1</span><a href="${href}" class="adult_thr_title thr_status_icon" title="${title}">${title}</a>
  <span class="thrListContent"><span> ${time} </span>
    <span class="chart_count_area"><span class="thrlis_chart_space"><i class="fa fa-bar-chart"></i><span class="chart_balloon newslis_count">閲覧数</span></span><span>${views}</span></span>
    <span class="comment_count_area newslis_count"><span class="thrlis_comment_space"><i class="fa fa-comment-o"></i><span class="comment_balloon newslis_count">レス数</span></span><span>${comments}</span></span>
  </span></li>`;

it('목록에서 같은 게시판(bid) 스레드만 읽고 상대 시각을 일본 시각으로 바꾼다', () => {
    const html = `<div class="headerNews"><a href="/thr_res/acode=3/ctgid=137/bid=1098/tid=13671552/" title="ニュース"><span>ニュース</span></a></div>
      <div id="recommend"><span class="hotIcon">HOT!</span>オススメ！&nbsp;⇒&nbsp;<a href="/thr_tl/acode=3/ctrid=0/ctgid=122/bid=6042/">大人のおもちゃ</a></div>
      <div id="thrListInner"><ul>
      ${row('/thr_res/acode=3/ctgid=122/bid=49/tid=9905435/tp=1/', '《Lカップ》市川京子❤', '4分前', 23229, 886)}
      ${row('/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/tp=1/', '波多野結衣-AV界のチーリン- ⑤', '2時間前', 27935, 918)}
      ${row('/thr_res/acode=3/ctgid=122/bid=245/tid=13219518/tp=1/', '別の板', '6分前', 1, 1)}
      ${row('/thr_res/acode=3/ctgid=122/bid=49/tid=13603689/tp=1/', '人気のＡＶ女優さんは？', '25時間前', '', '')}
      ${row('/thr_res/acode=3/ctgid=122/bid=49/tid=8836/tp=1/', '古いスレ', '12/14 20:55', 10, 3)}
      ${row('/thr_res/acode=3/ctgid=122/bid=49/tid=8837/tp=1/', '去年のスレ', '12/31 23:00', 10, 3)}
      ${row('/thr_res/acode=3/ctgid=122/bid=49/tid=8838/tp=1/', '日付だけ', '2025/09/18 00:23', 10, 3)}
      </ul></div>`;
    const url = tid => `https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=${tid}/`;
    expect(parseBakusaiList(html, LIST, NOW)).toEqual([
        { url: url(9905435), title: '《Lカップ》市川京子❤', updated: '2026-12-17 19:27', views: 23229, comments: 886 },
        { url: url(12855505), title: '波多野結衣-AV界のチーリン- ⑤', updated: '2026-12-17 17:31', views: 27935, comments: 918 },
        { url: url(13603689), title: '人気のＡＶ女優さんは？', updated: '2026-12-16 18:31', views: null, comments: null },
        { url: url(8836), title: '古いスレ', updated: '2026-12-14 20:55', views: 10, comments: 3 },
        { url: url(8837), title: '去年のスレ', updated: '2025-12-31 23:00', views: 10, comments: 3 },
        { url: url(8838), title: '日付だけ', updated: '2025-09-18 00:23', views: 10, comments: 3 },
    ]);
});

it('모르는 시각은 빈 값이고, 스레드가 없으면 빈 목록이다', () => {
    const html = `<div id="thrListInner"><ul>${row('/thr_res/acode=3/ctgid=122/bid=49/tid=1/', 'スレ', 'さっき', 5, 2)}</ul></div>`;
    expect(parseBakusaiList(html, LIST, NOW)[0].updated).toBe('');
    expect(parseBakusaiList('<html><body></body></html>', LIST, NOW)).toEqual([]);
});

it('스레드 주소를 tp·쪽수 없이 정리한다', () => {
    const url = 'https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/';
    expect(bakusaiThreadUrl('/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/tp=1/')).toBe(url);
    expect(bakusaiThreadUrl('https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/p=10/tp=1/#down')).toBe(url);
    expect(bakusaiThreadUrl('/thr_res/acode=3/ctgid=122/bid=49/tid=12855505')).toBe(url);
    expect(bakusaiThreadUrl('/thr_tl/acode=3/ctrid=0/ctgid=122/bid=49/')).toBe('');
    expect(bakusaiThreadUrl('/thr_res_show/acode=3/ctgid=122/bid=49/tid=12855505/rrid=861/')).toBe('');
    expect(bakusaiThreadUrl('https://example.com/thr_res/acode=3/ctgid=122/bid=49/tid=1/')).toBe('');
});

const res = (no, time, body, extra = '') => `<div class="article res_list_article" itemscope id="res${no}"><hr><dt><div class="res_meta_wrap">
  <span class="resnumb"><a href="#pos_box" title="#${no}へ返信">#${no}</a></span> <span itemprop="commentTime">${time}</span></div></dt>
  <dd class="body "><div class="resbody" itemprop="commentText">${body}</div>${extra}<br><div class="clear"></div></dd>
  <div class="name_goodbad_box"><span class="name-wapper"><dd class="name">[匿名さん]</dd></span>
  <div class="rating_good_bad good_bad_Res notLogin"><button class="good_Button"><span class="good_bad_loading"><img src="https://img2.bakusai.com/p/img/loading/ring.gif"></span><span class="good_counter">0</span><span class="good_balloon">Good!</span></button></div></div></div>`;

const thread = list => `<html><head><title>👫波多野結衣-AV界のチーリン- ⑤ - AV女優・男優掲示板｜918レス｜爆サイ.com東京版</title></head><body>
  <div class="headerNews"><a href="/thr_res/acode=3/ctgid=137/bid=1149/tid=13669518/"><img class="headerNewsThumb" src="https://img2.bakusai.com/m/imagebbs/_nosync/318/483/23127682/120.jpeg"></a></div>
  <dl class="thr_top restitle_sticky"><dt class="titleheader"><span class="thr_id"><a href="#pos_box">NO.12855505</a></span>
    <span class="posts" itemprop="datePublished">2025/09/18 00:23</span>
    <div class="title_thr_wrap"><div id="title_thr"><strong class="thr_status_icon" itemprop="headline" content="波多野結衣-AV界のチーリン- ⑤" title="波多野結衣-AV界のチーリン- ⑤">波多野結衣-AV界のチーリン- ⑤</strong></div></div></dt></dl>
  <dl id="thr_top"><dd class="body"><div id="threadBody" itemprop="articlebody">スレ立ての文です<br>二行目</div></dd>
    <div class="author_shoppr_wrap"><dd class="name">[<span class="lightred" itemprop="name">スレ主</span>]</dd><div class="repo_good_wrap"><div class="repo_imp_wrap">
    <a href="/thr_repo02/acode=3/ctgid=122/bid=49/tid=12855505/p=1/"><img width="15" height="15" src="https://img2.bakusai.com/p/img/icons/repo.svg">報告</a>
    <span class="thrListContent"><span class="chart_count_area"><span class="reslis_chart_space"><span class="chart_balloon">閲覧数</span></span><span>27935</span></span>
    <span class="comment_count_area"><span class="reslis_comment_space"><span class="comment_balloon">レス数</span></span><span>918</span></span></span></div></div></div></dl>
  <dl id="res_list">${list}</dl>
  <div id="stamp_cate"><img class="stamp_lazy" src="https://img2.bakusai.com/p/img/dummyM.gif" data-original="https://img2.bakusai.com/p/img/stamp/thumbnail/22_thumbnail.png?v=6"></div>
  </body></html>`;

it('스레드에서 제목, 수, 최근 레스(앵커 유지, 이름·인용 풍선 제외)와 레스 사진을 읽는다', () => {
    const anchor = `<span data-tipso="&lt;div class=&quot;res_body&quot;&gt;引用された文&lt;/div&gt;" class="resOverlay tipso_style"><a href="/thr_res_show/acode=3/ctgid=122/bid=49/tid=12855505/rrid=861/" target="_blank">&gt;&gt;861</a></span><br>`;
    const result = parseBakusaiThread(thread([
        res(871, '2026/12/14 22:15', `${anchor}答えの一行目<br>二行目`),
        res(872, '2026/12/14 23:00', '写真です', '<div class="res_img"><a href="/img/1.jpg"><img src="https://img2.bakusai.com/m/imagebbs/res/1.jpeg"></a><img src="/m/imagebbs/res/2.jpeg"><img src="https://img2.bakusai.com/p/img/emoji/smile.png"></div>'),
        res(918, '2026/12/17 19:13', '最後のレス'),
        res(0, '0000/00/00 00:00', '\n   '),
    ].join('')), 'https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/');
    expect(result).toEqual({
        title: '波多野結衣-AV界のチーリン- ⑤',
        date: '2026-12-17 19:13',
        comments: 918,
        views: 27935,
        replies: [
            { no: 918, date: '2026-12-17 19:13', text: '最後のレス' },
            { no: 872, date: '2026-12-14 23:00', text: '写真です' },
            { no: 871, date: '2026-12-14 22:15', text: '>>861\n答えの一行目\n二行目' },
        ],
        text: '最後のレス\n写真です\n>>861\n答えの一行目\n二行目',
        images: ['https://img2.bakusai.com/m/imagebbs/res/1.jpeg', 'https://bakusai.com/m/imagebbs/res/2.jpeg'],
    });
    expect(result.text).not.toContain('匿名さん');
    expect(result.text).not.toContain('引用された文');
});

it('레스는 최근 30개까지, 본문은 4000자까지 넣는다', () => {
    const long = 'あ'.repeat(200);
    const list = Array.from({ length: 40 }, (_, i) => res(i + 1, `2026/12/${pad(1 + Math.floor(i / 2))} 10:00`, long)).join('');
    const result = parseBakusaiThread(thread(list), 'x');
    expect(result.replies).toHaveLength(30);
    expect(result.replies[0].no).toBe(40);
    expect(result.replies.at(-1).no).toBe(11);
    expect(result.text).toHaveLength(4000);
    expect(result.date).toBe('2026-12-20 10:00');
});

function pad(n) { return String(n).padStart(2, '0'); }

it('레스가 없으면 스레드 작성 시각을 쓰고, 수가 없으면 null이다', () => {
    const html = `<dl class="thr_top"><dt><span class="posts">2025/09/18 00:23</span><div id="title_thr"><strong>新スレ</strong></div></dt></dl><dl id="res_list"></dl>`;
    expect(parseBakusaiThread(html, 'x')).toEqual({ title: '新スレ', date: '2025-09-18 00:23', comments: null, views: null, replies: [], text: '', images: [] });
});

it('제목이 없으면 오류, 사람 확인 페이지면 사람 확인 오류를 낸다', () => {
    expect(() => parseBakusaiThread('<html><body><p>エラー</p></body></html>', 'x')).toThrow('바쿠사이 스레드를 찾지 못했습니다');
    const challenge = '<html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>';
    expect(() => parseBakusaiThread(challenge, 'x')).toThrow('바쿠사이 사람 확인이 필요합니다.');
    expect(() => parseBakusaiList(challenge, LIST, NOW)).toThrow('바쿠사이 사람 확인이 필요합니다.');
});

it('목록 쪽 주소와 마지막 쪽: ctrid가 있어도 없어도 되고, 있던 p=는 바꾼다', () => {
    const plain = 'https://bakusai.com/thr_tl/acode=3/ctgid=122/bid=49/';
    expect(bakusaiListPageUrl(LIST, 2)).toBe(`${LIST}p=2/`);
    expect(bakusaiListPageUrl(plain, 2)).toBe(`${plain}p=2/`);
    expect(bakusaiListPageUrl(`${plain}p=3/`, 4)).toBe(`${plain}p=4/`);
    expect(bakusaiListPageUrl(`${plain}p=3`, 4)).toBe(`${plain}p=4/`);
    expect([bakusaiListPage(plain), bakusaiListPage(`${plain}p=3/`)]).toEqual([1, 3]);
    const paging = pages => `<a href="/thr_tl/acode=3/ctgid=122/bid=49/p=99/">다른 곳</a><div class="paging">${pages.map(n => `<span class="paging_numberlink"><a href="/thr_tl/acode=3/ctgid=122/bid=49/p=${n}/">${n}</a></span>`).join('')}</div>`;
    expect(bakusaiLastPage(paging([1, 2, 4, 15]), `${plain}p=3/`)).toBe(15);
    expect(bakusaiLastPage(paging([1, 2]), `${plain}p=3/`)).toBe(3);
    expect(bakusaiLastPage('<html></html>', plain)).toBe(1);
});
