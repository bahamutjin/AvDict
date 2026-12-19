import { expect, it } from 'vitest';
import { actorFromHash, actorHash, createListPager, gapCounts, gapLabel, gapsOf, isGuessedKo, missingList, nameLines, oppaiLines, profileRows, recentLabel, savedFilter, snsLinks, sortOf, sortReactionPosts, sortWorks, subName, toggleTag } from '../web/feed-people.js';

it('프로필 표는 빈 값을 빼고 정한 순서로, 숫자만인 키에 cm를 붙인다', () => {
    const actor = { sizes: 'B88 W58 H86', birth: '1999-01-02', height: '160', debut: '', label: 'S1', agency: ' ', home: '도쿄', active: { from: '2019', to: '', back: '', text: '', retired: false } };
    expect(profileRows(actor)).toEqual([
        ['쓰리사이즈', 'B88 W58 H86'], ['생년월일', '1999-01-02'], ['키', '160cm'], ['레이블', 'S1'], ['출신', '도쿄'], ['활동 기간', '2019 –'],
    ]);
    expect(profileRows({ height: '160cm' })).toEqual([['키', '160cm']]);
    expect(profileRows({ active: { from: '2013', to: '2022', back: '2026-02-03', retired: false } })).toEqual([['활동 기간', '2013 – 2022 · 복귀 2026-02-03']]);
    expect(profileRows({})).toEqual([]);
});

it('예전 활동명은 한국어(일본어), 다른 표기는 일본어만', () => {
    const actor = { names: [{ ja: '彩花', ko: '사이카', kind: '예전 활동명' }, { ja: '別名', ko: '', kind: '예전 활동명' }, { ja: 'さいか', ko: '사이카', kind: '표기 차이' }] };
    expect(nameLines(actor)).toEqual(['예전 활동명: 사이카(彩花), 別名', '다른 표기: さいか']);
    expect(nameLines({ names: [] })).toEqual([]);
});

it('SNS는 웹 주소만 남기고 종류·역할을 이름으로', () => {
    const actor = { sns: [{ kind: 'X', account: 'abc', url: 'https://x.com/abc', role: '서브' }, { kind: 'IG', account: 'x', url: 'javascript:alert(1)', role: '' }] };
    expect(snsLinks(actor)).toEqual([{ label: 'X 서브', url: 'https://x.com/abc', title: 'abc' }]);
});

it('이름 줄과 최근 글 수', () => {
    expect(subName({ ja: '新人', ko: '신인', roman: 'Shinjin' })).toBe('新人 · Shinjin');
    expect(subName({ ja: '新人', ko: '', roman: '' })).toBe('');
    expect(recentLabel({ recent: 1234 })).toBe('최근 30일 글 1,234개');
    expect(recentLabel({})).toBe('최근 30일 글 0개');
});

it('정렬·탭 값', () => {
    expect(sortOf('followed')).toBe('followed');
    expect(sortOf('이상한값')).toBe('recent');
    expect(savedFilter('followed')).toEqual({ followed: true });
    expect(savedFilter('saved')).toEqual({ saved: true });
    expect(sortWorks([{ code: 'B-1', date: '2024-01-01' }, { code: 'A-1' }, { code: 'C-1', date: '2025-05-05' }, { code: 'A-2', date: '2024-01-01' }]).map(w => w.code))
        .toEqual(['C-1', 'A-2', 'B-1', 'A-1']);
    expect(sortReactionPosts([{ text: 'a' }, { text: 'b', own: true }]).map(p => p.text)).toEqual(['b', 'a']);
});

it('묶음을 이어 읽고, 겹친 것은 빼고, next가 null이면 끝', async () => {
    const calls = [];
    const pages = { null: { items: [{ ja: 'a' }, { ja: 'b' }], next: 'c1' }, c1: { items: [{ ja: 'b' }, { ja: 'c' }], next: null } };
    const pager = createListPager(async (before) => { calls.push(before); return pages[before]; }, item => item.ja);
    expect((await pager.more()).map(i => i.ja)).toEqual(['a', 'b']);
    expect((await pager.more()).map(i => i.ja)).toEqual(['c']);
    expect(pager.done()).toBe(true);
    expect(await pager.more()).toBeNull();
    expect(calls).toEqual([null, 'c1']);
    expect(pager.items.map(i => i.ja)).toEqual(['a', 'b', 'c']);
});

it('읽는 중에는 다시 부르지 않고, reset 전에 온 옛 응답은 버린다', async () => {
    let release;
    const pager = createListPager(() => new Promise((resolve) => { release = resolve; }));
    const first = pager.more();
    expect(await pager.more()).toBeNull();
    pager.reset();
    release({ items: [1], next: 'x' });
    expect(await first).toBeNull();
    expect(pager.items).toEqual([]);
    expect(pager.loading).toBe(false);
});

it('같은 커서가 다시 오면 끝으로 본다', async () => {
    const pager = createListPager(async () => ({ items: [], next: 'same' }));
    await pager.more();
    expect(pager.done()).toBe(false);
    await pager.more();
    expect(pager.done()).toBe(true);
});

it('몸매 태그 거르기: 누르면 넣고, 다시 누르면 뺀다', () => {
    expect(toggleTag([], '슬렌더')).toEqual(['슬렌더']);
    expect(toggleTag(['슬렌더'], '폭유')).toEqual(['슬렌더', '폭유']);
    expect(toggleTag(['슬렌더', '폭유'], '슬렌더')).toEqual(['폭유']);
});

it('읽기 변환·AI 발음으로 채운 한국어명만 추정으로 본다', () => {
    expect(isGuessedKo({ ko: '미키 나츠미', koSource: '(AI 발음)' })).toBe(true);
    expect(isGuessedKo({ ko: '하나야기 안나', koSource: '(읽기 변환)' })).toBe(true);
    expect(isGuessedKo({ ko: '노미야 안', koSource: '(커뮤니티 표기)' })).toBe(false);
    expect(isGuessedKo({ ko: '', koSource: '(AI 발음)' })).toBe(false);
    expect(isGuessedKo({ ko: '신인' })).toBe(false);
});

it('가슴 요약 줄: 빈 값은 빼고, 가슴 정보가 없으면 빈 목록', () => {
    expect(oppaiLines(null)).toEqual([]);
    expect(oppaiLines({ size: '거유', shape: '둥근', naturalRatio: 0.8, natural: 8, fake: 2, score: 3.456 })).toEqual([
        ['크기', '거유'], ['모양', '둥근'], ['천연 비율', '80% (8:2)'], ['종합 평점', '3.5 / 5']]);
    expect(oppaiLines({ size: '', shape: '', naturalRatio: null, natural: 0, fake: 0, score: 3 })).toEqual([['종합 평점', '3.0 / 5']]);
    expect(oppaiLines({ size: '', shape: '', naturalRatio: NaN, natural: 0, fake: 0, score: 3 })).toEqual([['종합 평점', '3.0 / 5']]);
    expect(oppaiLines({ size: '', shape: '', naturalRatio: 0, natural: 0, fake: 5, score: null })).toEqual([['천연 비율', '0% (0:5)']]);
});

it('부족한 정보: 한국어명(추정도 있음으로), 컵, 대표 사진', () => {
    const photo = [{ kind: '갤러리', path: 'a.jpg' }];
    expect(gapsOf({ ko: '', sizes: 'B90-W57-H88', images: [] })).toEqual(['ko', 'cup', 'photo']);
    expect(gapsOf({ ko: '추정', koSource: '(AI 발음)', sizes: 'B90(F컵)-W57-H88', images: photo })).toEqual([]);
    expect(gapsOf({ ko: '이름', sizes: '', images: photo })).toEqual(['cup']);
    expect(gapsOf({ ko: '이름', sizes: 'B90(F컵)-W57-H88' })).toEqual(['photo']);
    expect(gapLabel('ko')).toBe('한국어명 없음');
    expect(gapLabel('cup')).toBe('컵 없음');
    expect(gapLabel('photo')).toBe('사진 없음');
});

it('부족한 순: 빠진 개수 많은 순, 같으면 받은 순서(최근 언급 순), 하나만 고르기', () => {
    const full = { ko: '가', sizes: 'B90(F컵)-W57-H88', images: [{ kind: '프로필', path: 'p.jpg' }] };
    const actors = [
        { ...full, ja: 'A' },
        { ...full, ja: 'B', ko: '' },
        { ...full, ja: 'C', ko: '', images: [] },
        { ...full, ja: 'D', images: [] },
        { ja: 'E', ko: '', sizes: '', images: [] },
    ];
    expect(missingList(actors).map(a => a.ja)).toEqual(['E', 'C', 'B', 'D']);
    expect(missingList(actors, 'photo').map(a => a.ja)).toEqual(['E', 'C', 'D']);
    expect(missingList(actors, 'cup').map(a => a.ja)).toEqual(['E']);
    expect(gapCounts(actors)).toEqual({ all: 4, ko: 3, cup: 1, photo: 3 });
    expect(gapCounts([])).toEqual({ all: 0, ko: 0, cup: 0, photo: 0 });
});

it('배우 프로필 주소의 #actor=', () => {
    expect(actorHash('相沢みなみ')).toBe(`#actor=${encodeURIComponent('相沢みなみ')}`);
    expect(actorFromHash(actorHash('相沢みなみ'))).toBe('相沢みなみ');
    expect(actorFromHash('#other')).toBe('');
    expect(actorFromHash('')).toBe('');
    expect(actorFromHash('#actor=%E0%A4%A')).toBe('');
    expect(sortOf('missing')).toBe('missing');
});

it('보관본으로 채운 목록은 next부터 이어 읽고, 이미 있는 배우는 다시 넣지 않는다', async () => {
    const calls = [];
    const pager = createListPager(async (before) => { calls.push(before); return { items: [{ ja: 'b' }, { ja: 'c' }], next: null }; }, item => item.ja);
    const round = pager.round;
    pager.seed([{ ja: 'a' }, { ja: 'b' }], 40);
    expect(pager.round).toBe(round);
    expect((await pager.more()).map(item => item.ja)).toEqual(['c']);
    expect(calls).toEqual([40]);
    expect(pager.items.map(item => item.ja)).toEqual(['a', 'b', 'c']);
    expect(pager.done()).toBe(true);
});
