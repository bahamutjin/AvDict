import { expect, it } from 'vitest';
import {
    bakusaiPageUrl, bakusaiReactionText, chunkReplies, cleanBakusaiReplies, groupBakusaiReplies, parseBakusaiPage,
    parseMergedGroups, parseReplyGroups, readBakusaiReplies,
} from '../web/bakusai.js';

const URL0 = 'https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/';

// 실제 스레드 페이지(2026-12-18)의 레스와 쪽 이동 부분을 줄인 것
const res = (no, body) => `<div class="article res_list_article" itemscope id="res${no}"><hr><dt><div class="res_meta_wrap">
  <span class="resnumb"><a href="#pos_box" title="#${no}へ返信" onclick="TextBox1 = document.directForm.body;val=TextBox1.value;TextBox1.value=val+&quot;&gt;&gt;${no}\\n&quot;">#${no}</a></span> <span itemprop="commentTime">2026/12/17 18:20</span></div></dt>
  <dd class="body "><div class="resbody" itemprop="commentText">${body}</div><br><div class="clear"></div></dd></div>`;
const next = n => `<span class="paging_nextlink"><a href="/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/p=${n}/tp=1/"><img src="https://img2.bakusai.com/p/img/page_next.gif" border="0" alt="次のページ" class="nextimage"></a></span>`;
const page = (nos, n) => `<html><body><div id="title_thr"><strong class="thr_status_icon" itemprop="headline" content="波多野結衣-AV界のチーリン- ⑤">波多野結衣-AV界のチーリン- ⑤</strong></div>
  <dl id="res_list">${nos.map(no => res(no, `レス${no}の本文です`)).join('')}</dl>
  <div class="paging"><span class="paging_prev"><img src="https://img2.bakusai.com/p/img/page_back.gif" alt="前のページ" class="previmage"></span><span class="paging_number">${n}</span>${n < 3 ? next(n + 1) : ''}</div></body></html>`;
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

it('쪽 주소와 쪽 해석: 다음 쪽 링크가 있는지 본다', () => {
    expect(bakusaiPageUrl(`${URL0}tp=1/`, 3)).toBe(`${URL0}p=3/tp=1/`);
    const first = parseBakusaiPage(page(range(101, 150), 1));
    expect(first.title).toBe('波多野結衣-AV界のチーリン- ⑤');
    expect(first.replies.map(r => r.no)).toEqual(range(101, 150));
    expect(first.next).toBe(true);
    expect(parseBakusaiPage(page(range(1, 50), 3)).next).toBe(false);
    expect(() => parseBakusaiPage('<title>Just a moment...</title>')).toThrow('사람 확인');
});

it('1쪽부터 예전 쪽으로 끝까지 읽고, 다시 읽을 때는 지난 마지막 번호에서 멈춘다', async () => {
    const pages = { 2: page(range(51, 100), 2), 3: page(range(1, 50), 3) };
    const asked = [];
    const readPage = async (url) => { asked.push(url); return pages[url.match(/p=(\d+)/)[1]]; };
    const all = await readBakusaiReplies(URL0, page(range(101, 150), 1), readPage);
    expect(all.pages).toBe(3);
    expect(all.replies.map(r => r.no)).toEqual(range(1, 150));
    expect(asked).toEqual([`${URL0}p=2/tp=1/`, `${URL0}p=3/tp=1/`]);

    asked.length = 0;
    const fresh = await readBakusaiReplies(URL0, page(range(111, 160), 1), readPage, { after: 120 });
    expect(fresh.pages).toBe(1);
    expect(fresh.replies.map(r => r.no)).toEqual(range(121, 160));
    expect(asked).toEqual([]);

    // 쪽 번호가 넘쳐 같은 쪽이 다시 오면 멈춘다.
    const same = await readBakusaiReplies(URL0, page(range(101, 150), 1), async () => page(range(101, 150), 2));
    expect(same.pages).toBe(2);
    expect(same.replies).toHaveLength(50);
});

it('레스 정리: 앵커·주소를 빼고 짧은 레스와 되풀이한 레스(기호만 다른 것 포함)를 뺀다', () => {
    const replies = [
        { no: 1, date: '', text: '>>913\n執着と言う言葉は適切ではないと思います。' },
        { no: 2, date: '', text: '>>914' },
        { no: 3, date: '', text: 'おはよう' },
        { no: 4, date: '', text: '私の◯の波多野結衣' },
        { no: 5, date: '', text: '私の○の波多野結衣' },
        { no: 6, date: '', text: '見て https://example.com/x 最高だった' },
    ];
    expect(cleanBakusaiReplies(replies)).toEqual([
        { no: 1, date: '', text: '執着と言う言葉は適切ではないと思います。' },
        { no: 4, date: '', text: '私の◯の波多野結衣' },
        { no: 6, date: '', text: '見て 最高だった' },
    ]);
    expect(chunkReplies([{ text: 'a'.repeat(10) }, { text: 'b'.repeat(10) }, { text: 'c' }], 30).map(c => c.length)).toEqual([1, 2]);
    // 고르게 나눈다: 40자 5개(240자)를 200자씩이면 4+1이 아니라 3+2
    expect(chunkReplies(Array.from({ length: 5 }, () => ({ text: 'x'.repeat(40) })), 200).map(c => c.length)).toEqual([3, 2]);
});

it('AI 답 검증: 없는 번호·겹친 번호·형식이 틀린 줄을 뺀다', () => {
    const answer = ['```',
        '{"title": "몸매 칭찬", "summary": "몸매를 칭찬하는 반응이다.", "nos": [1, 2, 3, 99], "reps": [3, 98]}',
        '{"title": "자작극 공방", "summary": "이용자끼리 자작극이라며 다툰다.", "nos": [3, 4], "reps": []},',
        '{"title": "no korean", "summary": "english", "nos": [5]}',
        '{"title": "빈 묶음", "summary": "번호가 없다.", "nos": [77]}',
        'not json'].join('\n');
    expect(parseReplyGroups(answer, [1, 2, 3, 4, 5])).toEqual([
        { title: '몸매 칭찬', summary: '몸매를 칭찬하는 반응이다.', nos: [1, 2, 3], reps: [3] },
        { title: '자작극 공방', summary: '이용자끼리 자작극이라며 다툰다.', nos: [4], reps: [4] },
    ]);
    const groups = [
        { id: 'a1', title: 'A', summary: '가', nos: [1, 2], reps: [1] },
        { id: 'b1', title: 'B', summary: '나', nos: [3], reps: [3] },
        { id: 'b2', title: 'C', summary: '다', nos: [4], reps: [4] },
    ];
    expect(parseMergedGroups('{"title": "합침", "summary": "합친 반응이다.", "from": ["a1", "b1", "zz"], "reps": [3]}\n'
        + '{"title": "또", "summary": "a1을 또 씀", "from": ["a1"]}', groups)).toEqual([
        { title: '합침', summary: '합친 반응이다.', nos: [1, 2, 3], reps: [3] },
        { title: 'C', summary: '다', nos: [4], reps: [4] },
    ]);
});

it('레스가 많으면 나눠 묶고 합치며(호출 = 나눈 수 + 1), 반응 많은 순으로 글을 만든다', async () => {
    const replies = range(1, 6).map(no => ({ no, date: '', text: `本文${no}`.padEnd(20, 'あ') }));
    const prompts = [];
    const ask = async (prompt) => {
        prompts.push(prompt);
        if (prompt.includes('#1:')) return '{"title": "칭찬", "summary": "칭찬한다.", "nos": [1, 2, 3], "reps": [2]}';
        if (prompt.includes('#4:')) return '{"title": "칭찬2", "summary": "또 칭찬한다.", "nos": [4, 5], "reps": [5]}\n{"title": "다툼", "summary": "다툰다.", "nos": [6]}';
        return '{"title": "칭찬", "summary": "많이 칭찬한다.", "from": ["a1", "b1"], "reps": [2, 5]}\n{"title": "다툼", "summary": "다툰다.", "from": ["b2"], "reps": [6]}';
    };
    const { groups, calls } = await groupBakusaiReplies({ title: 'スレ', replies, ask, size: 90, target: 2 });
    expect(calls).toBe(3);
    expect(prompts[2]).toContain('a1 (레스 3개) 칭찬');
    expect(groups.map(g => [g.title, g.nos.length])).toEqual([['칭찬', 5], ['다툼', 1]]);
    expect(bakusaiReactionText({ groups, first: 1, last: 8 })).toBe(
        '반응 2가지 · 레스 #1~#8 중 6개\n1. 칭찬 (5개): 많이 칭찬한다. #2 #5\n2. 다툼 (1개): 다툰다. #6');

    // 한 번에 넘길 만큼이면 1번만 부른다. 이전 묶음이 있으면 합친다.
    const one = await groupBakusaiReplies({ title: 'スレ', replies: replies.slice(0, 3), ask });
    expect(one.calls).toBe(1);
    await expect(groupBakusaiReplies({ title: 'スレ', replies, ask: async () => 'エラー' })).rejects.toThrow('형식이 다른 답');
});
