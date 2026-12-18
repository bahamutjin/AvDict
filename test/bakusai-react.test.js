import { expect, it, vi } from 'vitest';
import { errorOf, newState, redoAll, tsvUrls } from '../scripts/bakusai-react.mjs';
import {
    bakusaiPageUrl, bakusaiReactionText, bakusaiReviews, chunkReplies, cleanBakusaiReplies, groupBakusaiReplies, groupPrompt, isChildLike, mergePrompt, parseBakusaiPage,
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

it('AI 답 검증: 없는 번호·겹친 번호·형식이 틀린 줄·말 줄이 없는 묶음을 뺀다', () => {
    const answer = ['```',
        '{"title": "몸매 칭찬", "rank": 1, "lines": [{"say": "\\"가슴 존나 이뻐\\"", "no": 3}, {"say": "핑보라서 좋음", "no": 98}, {"say": "nice"}], "note": "", "nos": [1, 2, 3, 99]}',
        '{"title": "나이 얘기", "rank": 99, "lines": ["30대 후반이래"], "note": "프로필 정리한 글도 있음", "nos": [3, 4]},',
        '{"title": "말 없음", "lines": [], "nos": [5]}',
        '{"title": "빈 묶음", "lines": [{"say": "번호가 없다", "no": 77}], "nos": [77]}',
        'not json'].join('\n');
    expect(parseReplyGroups(answer, [1, 2, 3, 4, 5])).toEqual([
        { who: '', title: '몸매 칭찬', rank: 1, lines: [{ say: '가슴 존나 이뻐', no: 3 }, { say: '핑보라서 좋음', no: null }], note: '', nos: [1, 2, 3] },
        { who: '', title: '나이 얘기', rank: 10, lines: [{ say: '30대 후반이래', no: null }], note: '프로필 정리한 글도 있음', nos: [4] },
    ]);
    const groups = [
        { id: 'a1', title: 'A', rank: 1, lines: [{ say: '슬렌더라 좋다', no: 1 }], note: '', nos: [1, 2] },
        { id: 'b1', title: 'B', rank: 2, lines: [{ say: '몸매 관리 잘하네', no: 3 }], note: '', nos: [3] },
        { id: 'b2', title: 'C', rank: 3, lines: [{ say: '다', no: 4 }], note: '', nos: [4] },
        { id: 'c1', title: '싸움', lines: [{ say: '자작극이라고 싸움', no: 5 }], note: '', nos: [5] },
    ];
    expect(parseMergedGroups('{"title": "합침", "lines": [{"say": "슬렌더라 좋음", "no": 1}, {"say": "관리 잘함", "no": 4}], "note": "칭찬 일색", "from": ["a1", "b1", "zz"]}\n'
        + '{"title": "또", "lines": [{"say": "a1을 또 씀"}], "from": ["a1"]}\n'
        + '{"title": "말 빠짐", "from": ["b2"]}\n{"skip": ["c1"]}', groups)).toEqual([
        { who: '', title: '합침', rank: 1, lines: [{ say: '슬렌더라 좋음', no: 1 }, { say: '관리 잘함', no: null }], note: '칭찬 일색', nos: [1, 2, 3] },
        { who: '', title: '말 빠짐', rank: 3, lines: [{ say: '다', no: 4 }], note: '', nos: [4] },
    ]);
});

it('레스가 많으면 나눠 묶고 합치며(호출 = 나눈 수 + 1), 순위 순(같으면 레스 많은 순)으로 글을 만든다', async () => {
    const replies = range(1, 6).map(no => ({ no, date: '', text: `本文${no}`.padEnd(20, 'あ') }));
    const prompts = [];
    const ask = async (prompt) => {
        prompts.push(prompt);
        if (prompt.includes('#1:')) return '{"title": "출연 수", "rank": 6, "lines": [{"say": "4000편 가깝게 찍음", "no": 2}], "nos": [1, 2, 3]}';
        if (prompt.includes('#4:')) return '{"title": "가슴", "rank": 2, "lines": [{"say": "가슴 존나 이뻐", "no": 4}], "nos": [4]}\n{"title": "가슴2", "rank": 2, "lines": [{"say": "핑보라서 좋아", "no": 5}], "nos": [5]}\n{"title": "몸매", "rank": 1, "lines": [{"say": "슬렌더라 좋다", "no": 6}], "nos": [6]}';
        return '{"title": "출연 수", "rank": 6, "lines": [{"say": "4000편 가깝게 찍음", "no": 2}], "from": ["a1"]}\n'
            + '{"title": "가슴", "rank": 2, "lines": [{"say": "가슴 존나 이뻐", "no": 4}, {"say": "핑보라서 좋아", "no": 5}], "note": "가슴 얘기가 제일 많음", "from": ["b1", "b2"]}\n'
            + '{"title": "몸매", "rank": 1, "lines": [{"say": "슬렌더라 좋다", "no": 6}], "from": ["b3"]}';
    };
    const { groups, calls } = await groupBakusaiReplies({ title: 'スレ', replies, ask, size: 90, target: 2 });
    expect(calls).toBe(3);
    expect(prompts[2]).toContain('a1 (순위 6, 레스 3개) 출연 수\n- 4000편 가깝게 찍음 #2');
    expect(prompts[0]).not.toContain('순화');
    expect(prompts[0]).toContain('다리·각선미');
    expect(prompts[0]).toContain('유두·유륜(색, 크기, 모양, 도드라짐)');
    expect(prompts[0]).toContain('3. 부위별 움직임·반응');
    expect(prompts[0]).toContain('테크닉(입)');
    expect(prompts[0]).toContain('테크닉(몸)');
    expect(prompts[0]).toContain('4. 감각 묘사');
    expect(groups.map(g => [g.title, g.nos.length])).toEqual([['몸매', 1], ['가슴', 2], ['출연 수', 3]]);
    expect(bakusaiReactionText({ groups, first: 1, last: 8 })).toBe([
        '반응 3가지 · 레스 #1~#8 중 6개',
        '1. 몸매 (1개)', '- "슬렌더라 좋다" #6',
        '2. 가슴 (2개)', '- "가슴 존나 이뻐" #4', '- "핑보라서 좋아" #5', '→ 가슴 얘기가 제일 많음',
        '3. 출연 수 (3개)', '- "4000편 가깝게 찍음" #2'].join('\n'));
    // 지난번 상태 파일의 옛 묶음(summary만 있음)도 합치기에 넘기고 글로 만든다.
    expect(bakusaiReactionText({ groups: [{ title: '옛 묶음', summary: '옛 요약이다.', nos: [1] }], first: 1, last: 1 }))
        .toBe('반응 1가지 · 레스 #1~#1 중 1개\n1. 옛 묶음 (1개)\n→ 옛 요약이다.');

    // 한 번에 넘길 만큼이면 1번만 부른다. 이전 묶음이 있으면 합친다.
    const one = await groupBakusaiReplies({ title: 'スレ', replies: replies.slice(0, 3), ask });
    expect(one.calls).toBe(1);
    await expect(groupBakusaiReplies({ title: 'スレ', replies, ask: async () => 'エラー' })).rejects.toThrow('형식이 다른 답');
});

it('새 레스가 모두 뺄 레스({"none": true})거나 정리하고 남은 게 없으면 지난 묶음을 그대로 두고, 형식 오류에는 답 앞부분을 붙인다', async () => {
    const previous = range(1, 11).map(no => ({ title: `묶음${no}`, rank: 1, lines: [{ say: '가슴 존나 이뻐', no }], note: '', nos: [no] }));
    const replies = [{ no: 20, date: '', text: '自作自演乙ですね本当に' }];
    const none = await groupBakusaiReplies({ title: 'スレ', replies, previous, ask: async () => '{"none": true}' });
    expect(none.calls).toBe(1);
    expect(none.groups).toHaveLength(11);
    const ask = vi.fn();
    expect(await groupBakusaiReplies({ title: 'スレ', replies: [], previous, ask })).toEqual({ groups: previous, calls: 0 });
    expect(ask).not.toHaveBeenCalled();
    await expect(groupBakusaiReplies({ title: 'スレ', replies, previous, ask: async () => '묶을 게 없습니다' })).rejects.toThrow('형식이 다른 답입니다("묶을 게 없습니다")');
});

it('묶기·합치기 프롬프트에 신상 이야기를 빼라는 규칙이 있다', () => {
    for (const prompt of [groupPrompt('スレ', [{ no: 1, text: '本文' }]), mergePrompt('スレ', [{ id: 'a1', title: 'A', rank: 1, lines: [], note: '', nos: [1] }])]) {
        expect(prompt).toContain('본명·주소·학교·직장·가족·남자관계 같은 신상 이야기는 빼');
    }
});

it('배우를 아이에 빗댄 레스는 통째로 AI에 넘기지 않고, 아이와 무관한 흔한 말은 거르지 않는다', async () => {
    const bad = ['清楚系ロリが好き', 'スレンダーつるぺた / 顔はまぁまぁかな', '幼児体形だけど好きだった', '子供みたいな体だが感度は良い', '胸から下が小学生みたいな体つき', '中学生のような胸',
        '顔は子供 あそこ大人', '幼い感じもグー', '少女っぽかった', 'ＪＫっぽい', '１５歳くらいに見える', 'ﾛﾘ顔で巨乳', '合法ロリータ', '声がガキくさい'];
    const good = ['子供がいるらしい', '子供作ろう', '息子がお世話になってます', '美少女系で綺麗', '結婚して子供欲しいなら辞めどき', '小学生の弟がハマった', 'ペロリしたい', 'ポロリがある', 'トロリとした目',
        '35歳に見えない綺麗さ', '19歳でデビュー', '28歳くらいに見える', '制服が似合う', '童貞くせークソガキが', '中3回中2回', '幼馴染の役が良い', '30代みたい', '一応、三十代らしい', 'スピードが良い', '幼稚な発想', '可愛い娘'];
    expect(bad.filter(text => !isChildLike(text))).toEqual([]);
    expect(good.filter(isChildLike)).toEqual([]);

    const prompts = [];
    const ask = async (prompt) => { prompts.push(prompt); return line('', 2); };
    const { groups } = await groupBakusaiReplies({ title: 'スレ', replies: [{ no: 1, date: '', text: 'ロリな身体、凄い喘ぎ' }, { no: 2, date: '', text: '腰のくびれが綺麗' }], ask });
    expect(prompts[0]).toContain('#2: 腰のくびれが綺麗');
    expect(prompts[0]).not.toContain('凄い喘ぎ');
    expect(prompts[0]).toContain('그 레스 전체를 쓰지 마');
    expect(groups.map(group => group.nos)).toEqual([[2]]);
});

const KYOKO = { ja: '市川京子', ko: '이치카와쿄코', names: ['市川京子'], titled: true };
const MANA = { ja: '紗倉まな', ko: '사쿠라마나', names: ['紗倉まな', '紗倉'], titled: false };
const line = (who, no, title = '몸매') => JSON.stringify({ title, who, rank: 1, lines: [{ say: `말 ${no}`, no }], nos: [no] });

it('묶음의 배우: 이름이 없으면 제목의 배우, 후보에 없는 이름은 버리고, 같은 사람의 다른 이름과 띄어쓰기는 대표 이름으로', () => {
    const answer = [line('', 1), line('紗倉', 2), line('市川 京子', 3), line('知らない人', 4), line('사쿠라 마나', 5)].join('\n');
    expect(parseReplyGroups(answer, [1, 2, 3, 4, 5], [KYOKO, MANA]).map(group => [group.who, group.nos[0]]))
        .toEqual([['市川京子', 1], ['紗倉まな', 2], ['市川京子', 3], ['紗倉まな', 5]]);
    // 제목에 배우가 없는 글: 이름이 없거나 후보에 없으면 배우 없이 둔다.
    expect(parseReplyGroups(answer, [1, 2, 3, 4, 5], [{ ...KYOKO, titled: false }, MANA]).map(group => group.who))
        .toEqual(['', '紗倉まな', '市川京子', '', '紗倉まな']);
    const prompt = groupPrompt('市川京子', [{ no: 1, text: '本文' }], 10, [KYOKO, MANA]);
    expect(prompt).toContain('제목의 배우: 市川京子(이치카와쿄코)');
    expect(prompt).toContain('레스에 이름이 나온 배우: 紗倉まな(紗倉, 사쿠라마나)');
    expect(prompt).toContain('이름이 없는 레스는 市川京子 이야기로 봐');
    expect(groupPrompt('推し', [{ no: 1, text: '本文' }], 10, [MANA])).toContain('알 수 없는 레스');
    expect(groupPrompt('推し', [{ no: 1, text: '本文' }])).not.toContain('who');
});

it('합치기: 서로 다른 배우의 묶음을 합친 답은 쓰지 않고 그대로 둔다', () => {
    const group = (id, who, no) => ({ id, who, title: id, rank: 1, lines: [{ say: '말', no }], note: '', nos: [no] });
    const groups = [group('a1', '市川京子', 1), group('b1', '市川京子', 2), group('b2', '紗倉まな', 3)];
    expect(parseMergedGroups('{"title": "섞임", "from": ["a1", "b2"]}\n{"title": "맞음", "from": ["a1", "b1"]}', groups).map(g => [g.title, g.who, g.nos]))
        .toEqual([['맞음', '市川京子', [1, 2]], ['b2', '紗倉まな', [3]]]);
    expect(mergePrompt('スレ', groups)).toContain('b2 (배우 紗倉まな, 순위 1, 레스 1개)');
});

it('전체 요약은 제목의 배우 이야기만, 배우별 평가는 따로. 제목에 배우가 없으면 이름을 붙여 담는다', async () => {
    const replies = range(1, 4).map(no => ({ no, date: '', text: `本文です${no}` }));
    const answer = [line('', 1, '쿄코 몸매'), line('紗倉まな', 2, '마나 얼굴'), line('누구지', 3)].join('\n');
    const titled = await groupBakusaiReplies({ title: '市川京子', replies, people: [KYOKO, MANA], ask: async () => answer });
    expect(titled.calls).toBe(1);
    const own = bakusaiReviews({ ...titled, first: 1, last: 4, people: [KYOKO, MANA] });
    expect(own.summary).toBe('반응 1가지 · 레스 #1~#4 중 1개\n1. 쿄코 몸매 (1개)\n- "말 1" #1');
    expect(own.actors).toEqual([{ ja: '市川京子', text: own.summary, count: 1 }, { ja: '紗倉まな', text: '반응 1가지 · 레스 #1~#4 중 1개\n1. 마나 얼굴 (1개)\n- "말 2" #2', count: 1 }]);
    const open = [{ ...KYOKO, titled: false }, MANA];
    const many = await groupBakusaiReplies({ title: '推し', replies, people: open, ask: async () => answer });
    // 누구 이야기인지 모르는 레스 하나짜리 묶음은 빼고, 둘 이상이면 이름 없이 담는다.
    const openText = groups => bakusaiReviews({ groups, first: 1, last: 4, people: open }).summary;
    expect(openText(many.groups)).toContain('반응 1가지 · 레스 #1~#4 중 1개\n1. [사쿠라마나] 마나 얼굴');
    expect(openText(many.groups.map(group => (group.who ? group : { ...group, nos: [1, 4] })))).toContain('1. 쿄코 몸매 (2개)');
    // 후보에 없는 배우 이야기뿐이면 형식 오류가 아니라 묶을 평가가 없는 것이다.
    expect((await groupBakusaiReplies({ title: '市川京子', replies, people: [KYOKO], ask: async () => line('누구지', 1) })).groups).toEqual([]);
});

it('다시 분석 명령: TSV의 주소를 한 번씩, 시작·완료를 적어 이어서 하고, 한도나 사람 확인이면 바로 멈춘다', async () => {
    expect(tsvUrls('게시판\t주소\t값\nb\tu1\tx\nb\tu1\ty\r\nb\tu2\tz\n')).toEqual(['u1', 'u2']);
    expect(() => tsvUrls('a\tb\n')).toThrow('주소');
    expect(errorOf({ failed: [{ error: '가' }], reactionError: '나' })).toBe('가 / 나');
    const state = newState();
    const saved = [];
    const save = () => saved.push(JSON.parse(JSON.stringify(state)));
    const answers = { a: {}, b: { failed: [{ error: '형식이 다른 답' }] }, c: { failed: [{ error: 'Gemini AI Pro 사용량 한도에 걸려 쉬는 중입니다.' }] } };
    const asked = [];
    const react = async (url) => { asked.push(url); return answers[url]; };
    expect(await redoAll(['a', 'b', 'c', 'd'], state, { react, save })).toBe('limit');
    expect(asked).toEqual(['a', 'b', 'c']);
    expect(saved.at(-1)).toMatchObject({ now: { url: 'c' }, done: [{ url: 'a' }], failed: [{ url: 'b' }] });
    Object.assign(answers, { b: {}, c: { error: '바쿠사이 사람 확인이 필요합니다.' } });
    asked.length = 0;
    expect(await redoAll(['a', 'b', 'c', 'd'], state, { react, save })).toBe('human');
    expect(asked).toEqual(['b', 'c']);
    expect(state).toMatchObject({ done: [{ url: 'a' }, { url: 'b' }], failed: [] });
});
