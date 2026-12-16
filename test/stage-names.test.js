import { expect, it, vi } from 'vitest';
import { findActorNames, parseActorNames } from '../web/avdbs.js';
import { decideNames, nameCandidates } from '../web/stage-names.js';

const page = (ko, ja, others, birth = '1998-02-17') => `<a href="/logout">x</a><script>{"sameAs": ["https://twitter.com/_nagihikaru"]}</script>
    <span class="inner_name_kr">${ko}</span><span class="inner_name_cn">${ja}</span>
    ${others.map(name => `<span class="actor_onm">#${name}</span>`).join('')}<span class="profile_birth">생년월일 : ${birth} (28세)</span>`;

it('avdbs 배우 페이지에서 지금 이름, 예전 활동명, 다른 표기를 나눈다', () => {
    expect(parseActorNames(page('나기 히카루', '凪ひかる', ['아스카 아카(有栖花あか)', '시오세(汐世)', '나기 히카루(凪ひかる)', '일본어 모름', '본명: 홍길동(本名子)']))).toEqual({
        ja: '凪ひかる', ko: '나기 히카루', birth: '1998-02-17', x: '_nagihikaru',
        aliases: [{ ja: '有栖花あか', ko: '아스카 아카', kind: '예전 활동명' }, { ja: '汐世', ko: '시오세', kind: '예전 활동명' }],
    });
    expect(parseActorNames(page('카와키타 사이카', '河北彩花（河北彩伽）', ['세이나 아리사(聖菜アリサ/聖奈ありさ)'])).aliases.map(({ ja, kind }) => [ja, kind]))
        .toEqual([['河北彩伽', '표기 차이'], ['聖菜アリサ', '예전 활동명'], ['聖奈ありさ', '예전 활동명']]);
});

it('예전 이름으로 찾아도 배우 페이지에서 확인하고, 이름이 같은 배우가 여럿이면 생년월일로 고른다', async () => {
    const list = items => `<a href="/logout">x</a>${items.map(([id, name]) => `<li data-idx="${id}"><p class="e_name">${name}</p></li>`).join('')}`;
    const read = pages => vi.fn(async url => pages[url.match(/actor_idx=(\d+)/)?.[1] ?? 'list']);
    const old = read({ list: list([[1, 'Hikaru Nagi(凪ひかる)']]), 1: page('나기 히카루', '凪ひかる', ['아스카 아카(有栖花あか)']) });
    expect(await findActorNames('有栖花あか', '', old)).toMatchObject({ ja: '凪ひかる', url: 'https://www.avdbs.com/menu/actor.php?actor_idx=1' });
    expect(await findActorNames('없는 이름', '', old)).toBe(null);
    const twins = { list: list([[1, 'A(愛)'], [2, 'B(愛)']]), 1: page('아이', '愛', [], '1990-01-01'), 2: page('아이', '愛', [], '2000-01-01') };
    expect(await findActorNames('愛', '2000-01-01', read(twins))).toMatchObject({ birth: '2000-01-01' });
    expect(await findActorNames('愛', '', read(twins))).toBe(null);
});

it('본인 계정에 쓰는 이름을 대표로 하고, 다른 사람일 수 있는 이름은 후보로 둔다', () => {
    const actor = { ja: '新', ko: '신', birth: '2000-01-01', aliases: [{ ja: '旧名子', ko: '구명자', kind: '예전 활동명' }, { ja: '別人子', ko: '별인자', kind: '예전 활동명' }] };
    expect(decideNames(actor, [], [{ ja: '別人子', ko: '별인자', birth: '1990-01-01' }, { ja: '旧名子', ko: '', birth: '' }, { ja: '新字', ko: '신', birth: '' }, { ja: '同音', ko: '신', birth: '1999-01-01' }, { ja: '묶임', ko: '신', birth: '', main: '新' }])).toEqual({ main: { ja: '新', ko: '신' }, rows: [
        { ja: '旧名子', ko: '구명자', kind: '예전 활동명', state: '확인' }, { ja: '別人子', ko: '별인자', kind: '예전 활동명', state: '후보' },
        { ja: '新字', ko: '신', kind: '표기 차이', state: '후보' }] });
    expect(decideNames(actor, ['旧名 子💍'], []).main.ja).toBe('旧名子');
    const renamed = { ...actor, aliases: [{ ja: '新しい名', ko: '새이름', kind: '예전 활동명' }] };
    expect(decideNames(renamed, [], [], { 新: 4, 新しい名: 12 }).main.ja).toBe('新しい名');
    expect(decideNames(renamed, [], [], { 新: 5, 新しい名: 12 }).main.ja).toBe('新');
});

it('이름이 바뀐 듯한 배우만 고르고 대표 이름으로 준다', () => {
    const people = [{ ja: '青空光', ko: '아오조라 히카리', main: '' }, { ja: '青空ひかり', ko: '아오조라히카리', main: '' }, { ja: '凪ひかる', ko: '나기 히카루', main: '' },
        { ja: '旧', ko: '구', main: '新' }, { ja: '無関係', ko: '무관', main: '' }];
    expect(nameCandidates({ people, titles: ['아스카 아카(나기 히카루) 작품'], comments: [['旧', '활동명을 바꿨다'], ['無関係', '인기']], tweets: [['無関係', '別人が改名']] }))
        .toEqual(['青空光', '青空ひかり', '凪ひかる', '新']);
});
