import { expect, it } from 'vitest';
import { nameCandidates, topName } from '../web/stage-names.js';

it('이름이 바뀐 듯하거나 겹치는 배우를 짝으로 고르고, 이미 묶거나 정한 배우는 뺀다', () => {
    const people = [{ ja: '青空光', ko: '아오조라 히카리', main: '' }, { ja: '青空ひかり', ko: '아오조라히카리', main: '' }, { ja: '凪ひかる', ko: '나기 히카루', main: '' },
        { ja: '旧', ko: '구', main: '新' }, { ja: '新', ko: '신', main: '' }, { ja: '無関係', ko: '무관', main: '' }];
    const sources = { people, titles: ['아스카 아카(나기 히카루) 작품', '신(구) 작품'], comments: [['旧', '활동명을 바꿨다'], ['無関係', '인기']], tweets: [['無関係', '別人が改名']] };
    expect(nameCandidates(sources)).toEqual([
        { ja: '青空光', ko: '아오조라 히카리', other: '青空ひかり', otherKo: '아오조라히카리', why: '한국어명이 같음' },
        { ja: '凪ひかる', ko: '나기 히카루', other: '', otherKo: '', why: '글 제목: 아스카 아카(나기 히카루) 작품' },
        { ja: '新', ko: '신', other: '', otherKo: '', why: '소개 글: 활동명을 바꿨다' },
    ]);
    expect(nameCandidates({ ...sources, seen: new Set(['青空光', '凪ひかる', '新']) }).map(({ ja }) => ja)).toEqual(['青空光']);   // 짝 중 하나만 정했으면 남긴다.
});

it('글에 적힌 이전 예명을 후보로 더하고, 배우 정보에 없으면 글의 한국어명을 쓴다', () => {
    const people = [{ ja: '旧', ko: '구', main: '新' }, { ja: '新', ko: '신', main: '' }, { ja: '凪ひかる', ko: '나기 히카루', main: '' }];
    const aliases = [['旧', '昔の名', '옛이름', 'https://a.example/1'], ['凪ひかる', '新', '', 'https://b.example/2']];
    expect(nameCandidates({ people, titles: [], comments: [], tweets: [], aliases })).toEqual([
        { ja: '新', ko: '신', other: '昔の名', otherKo: '옛이름', why: '글에 적힌 이전 예명: https://a.example/1' },
        { ja: '凪ひかる', ko: '나기 히카루', other: '新', otherKo: '신', why: '글에 적힌 이전 예명: https://b.example/2' },
    ]);
    expect(nameCandidates({ people, titles: [], comments: [], tweets: [], aliases, seen: new Set(['新', '昔の名']) }).map(({ other }) => other)).toEqual(['新']);
});

it('대표 이름을 끝까지 따라가고, 서로를 가리키면 빈 값을 준다', () => {
    const mains = new Map([['A', 'B'], ['B', 'C'], ['C', ''], ['X', 'Y'], ['Y', 'X'], ['Z', 'X'], ['S', 'S']]);
    expect(['A', 'B', 'C', '없음', 'X', 'Y', 'Z', 'S'].map(ja => topName(ja, mains))).toEqual(['C', 'C', 'C', '없음', '', '', '', '']);
});
