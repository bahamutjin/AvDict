import { expect, it } from 'vitest';
import { aiNamesPrompt, compareKo, decideAiKo, decideKo, isNameJa, kanaToKo, parseAiNames, readingNames, ruleKo, titleKo } from '../web/kana-ko.js';

// 고정값은 2026-12-18 가슴 표 배우로 한 시험에서 가져왔다.
it('가나를 커뮤니티 표기로 바꾼다: つ→츠, ん·っ 받침, 장음은 적지 않는다', () => {
    expect(kanaToKo('しろさきゆず')).toBe('시로사키유즈');
    expect(kanaToKo('いっしきゆの')).toBe('잇시키유노');
    expect(kanaToKo('かのんうらら')).toBe('카논우라라');
    expect(kanaToKo('おしかわゆうり')).toBe('오시카와유리');
    expect(kanaToKo('くどうらら')).toBe('쿠도라라');
    expect(kanaToKo('ナツキ')).toBe('나츠키');
    expect(kanaToKo('ほしのくりすてぃーな')).toBe('호시노쿠리스티나');
});

it('한자와 가나가 섞인 이름은 가나 부분에서 성·이름을 나눈다', () => {
    expect(ruleKo('一色ゆの', 'いっしきゆの')).toEqual({ ko: '잇시키 유노', how: '가나 이름' });
    expect(ruleKo('かたよせ萩花', 'かたよせしゅうか')).toEqual({ ko: '카타요세 슈카', how: '가나 성' });
    // 연탁으로 가나가 읽기와 다르면 나누지 않는다.
    expect(ruleKo('花衣つばき', 'はないづばき').how).toBe('가나가 읽기와 다름');
});

it('한자만인 이름은 같은 한자 성을 쓰는 배우의 한국어 성으로 나누고, 장음 앞에서는 자르지 않는다', () => {
    const known = [{ ja: '佐藤ゆか', ko: '사토 유카' }, { ja: '小野寺ゆか', ko: '오노데라 유카' }];
    expect(ruleKo('佐藤明日菜', 'さとうあすな', known).ko).toBe('사토 아스나');
    expect(ruleKo('小野寺舞', 'おのでらまい', known).ko).toBe('오노데라 마이');
    expect(ruleKo('花柳杏奈', 'はなやぎあんな')).toEqual({ ko: '하나야기 안나', how: '글자 수 비율' });
});

it('가나 이름인 배우는 한국어명 없이도 나누기 사전에 넣는다', () => {
    expect(readingNames([{ ja: '結月りあ', reading: 'ゆづきりあ' }, { ja: '花柳杏奈', reading: 'はなやぎあんな' }]))
        .toEqual([{ ja: '結月りあ', ko: '유즈키 리아' }]);
});

it('두 한국어명을 비교하고, 글 제목에서 규칙 결과와 가까운 한국어명을 고른다', () => {
    expect(compareKo('카논 우라라', '카논 우라라')).toBe('같음');
    expect(compareKo('사쿠라 와카나', '사쿠라와 카나')).toBe('띄어쓰기');
    expect(compareKo('오시카와 유리', '오시카와 유우리')).toBe('장음');
    expect(compareKo('키자키 유즈', '시로사키 유즈')).toBe('다름');
    expect(titleKo(['LTX 모파 RCTD-353 카논 우라라 (5.82GB)'], '카논 우라라').ko).toBe('카논 우라라');
    expect(titleKo(['SSIS-001 아무 제목'], '카논 우라라')).toBe(null);
});

it('커뮤니티 표기와 맞으면 확신 높음, 규칙만이면 추정, 이상하면 확인 이유를 단다', () => {
    const community = decideKo({ ja: '花音うらら', reading: 'かのんうらら', titles: ['LTX 모파 RCTD-353 카논 우라라 (5.82GB)'] });
    expect(community).toMatchObject({ ko: '카논 우라라', sure: '높음', source: '(커뮤니티 표기)', check: '' });
    expect(decideKo({ ja: '一色ゆの', reading: 'いっしきゆの' })).toMatchObject({ ko: '잇시키 유노', sure: '추정', source: '(읽기 변환)', check: '' });
    expect(decideKo({ ja: '推川ゆうり', reading: 'おしかわゆうり', alias: '오시카와 유우리' })).toMatchObject({ ko: '오시카와 유우리', sure: '높음' });
    expect(decideKo({ ja: 'あべみかこ', reading: 'あべみかこ' }).check).toBe('띄어쓰기 미정');
    expect(decideKo({ ja: '花柳杏奈', reading: 'はなやぎあんな' }).check).toBe('성·이름 경계가 글자 수 추측');
    expect(decideKo({ ja: '星野クリスティーナ', reading: 'ほしのくりすてぃーな' }).check).toBe('외래어 가타카나');
    expect(decideKo({ ja: '蘭々', reading: 'らんらん', known: [{ ja: '蘭', ko: '란 란' }] }).check).toBe('한 글자 성·이름');
    expect(decideKo({ ja: '城崎ゆず', reading: 'しろさきゆず', alias: '키자키 유즈' }).check).toBe('커뮤니티 표기가 규칙과 다름');
});

it('가나로 나눈 한 글자 이름과 커뮤니티 표기와 맞는 이름은 그대로 채운다', () => {
    expect(decideKo({ ja: '堀北わん', reading: 'ほりきたわん' })).toMatchObject({ ko: '호리키타 완', check: '' });
    expect(decideKo({ ja: '野宮あん', reading: 'のみやあん', titles: ['LTX 모파 노미야 안 HNAMH-027'] })).toMatchObject({ ko: '노미야 안', sure: '높음', check: '' });
});

it('AI 추정: 사람 이름이 아닌 값은 묻지 않고, 여러 명을 번호로 묻고 읽는다', () => {
    expect(isNameJa('三木夏海')).toBe(true);
    expect(isNameJa('Yurara Sasamoto')).toBe(true);
    expect(isNameJa('雪平さやかゆきひらさやか)')).toBe(false);
    expect(isNameJa('M')).toBe(false);
    expect(aiNamesPrompt(['三木夏海', 'KAORI'])).toMatch(/\n1\|三木夏海\n2\|KAORI$/);
    const answer = parseAiNames('1|みき なつみ|미키 나츠미\n설명 줄\n2 ｜ かおり ｜ 카오리');
    expect([...answer]).toEqual([[0, { reading: 'みき なつみ', ko: '미키 나츠미' }], [1, { reading: 'かおり', ko: '카오리' }]]);
});

it('AI 추정: 읽기 변환과 맞으면 채우고, 장음만 다르면 읽기 변환, 다르면 확인', () => {
    expect(decideAiKo({ reading: 'みき なつみ', ko: '미키 나츠미' })).toEqual({ ko: '미키 나츠미', rule: '미키 나츠미', check: '' });
    expect(decideAiKo({ reading: 'くどう ゆうり', ko: '쿠도우 유우리' })).toMatchObject({ ko: '쿠도 유리', check: '' });
    expect(decideAiKo({ reading: 'みき なつみ', ko: '미키나츠미' })).toMatchObject({ ko: '미키 나츠미', check: '' });
    expect(decideAiKo({ reading: 'みき なつみ', ko: '미키 나쓰미' }).check).toBe('AI 한글과 읽기 변환이 다름');
    expect(decideAiKo({ reading: 'くろき まお', ko: '구로키 마오' })).toMatchObject({ ko: '쿠로키 마오', check: '' });
    expect(decideAiKo({ reading: 'こうさか けいこ', ko: '코사카 게코' }).check).toBe('AI 한글과 읽기 변환이 다름');
    expect(decideAiKo({ ja: '愛里るい', reading: 'あいりるい', ko: '아이리루이' })).toMatchObject({ ko: '아이리 루이', check: '' });
    expect(decideAiKo({ ja: '春日友紀', reading: 'かすがゆき', ko: '카스가유키' }).check).toBe('띄어쓰기 미정');
    expect(decideAiKo({ ja: 'かずみ', reading: 'かずみ', ko: '카즈미' })).toMatchObject({ ko: '카즈미', check: '' });
    expect(decideAiKo({ reading: 'mio', ko: '미오' }).check).toBe('AI 읽기가 이상함');
    expect(decideAiKo({ reading: 'みお', ko: 'Mio' }).check).toBe('AI 한국어 표기가 이상함');
});
