import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createActresses } from '../web/actresses.js';

const article = (code, ...names) => `<article class="archive-list"><ul class="post-meta"><li class="actress-name">${
    names.map(name => `<a>${name}</a>`).join(' #')}</li><li>${code}</li></ul></article>`;
const wiki = (...pages) => {
    const fetch = vi.fn(async () => new Response(pages.length > 1 ? pages.shift() : pages[0] ?? ''));
    vi.stubGlobal('fetch', fetch);
    return fetch;
};

describe('actresses', () => {
    let dir;
    let shared;
    let lookups;
    let actresses;
    let toKorean;
    let lookup;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-actress-'));
        shared = {
            people: () => ({ 新川空: { ko: '아라카와 소라', sizes: 'B87-W57-H86' } }),
            codes: () => ({ 'ABC-001': ['新川空'] }),
            sizeResults: () => (ja) => lookups[ja] || [],
            add: vi.fn(), findSizes: vi.fn(), chooseSize: vi.fn(), canFindSizes: true,
        };
        lookups = {};
        toKorean = vi.fn(async ja => ({ 河合あすな: '카와이 아스나', 葵つかさ: '아오이 츠카사', 柊紗栄子: '히이라기 사에코', 植木翔子: '우에키 쇼코' })[ja] ?? '');
        lookup = vi.fn(async () => ({}));
        actresses = createActresses(join(dir, 'own.json'), shared, toKorean);
    });
    afterEach(() => { vi.unstubAllGlobals(); rmSync(dir, { recursive: true }); });

    it('공유 자료에 있는 배우는 검색 없이 한국어명을 붙인다', () => {
        const data = { source: 'JAVBUS', actresses: ['新川空'] };
        expect(actresses.castOf('START-389', data)).toMatchObject([{ ja: '新川空', ko: '아라카와 소라' }]);
        expect(actresses.needsSearch('START-389', data)).toBe(false);
    });

    it.each([
        ['배우가 없을 때', { source: 'JAVBUS', actresses: [] }],
        ['모르는 배우뿐일 때', { source: 'JAVBUS', title: 'x', actresses: ['そら'] }],
        ['NJAV일 때', { source: 'NJAV', actresses: ['新川'] }],
    ])('%s 공유 자료에 품번이 있으면 검색하지 않는다', async (_, data) => {
        const fetch = wiki('');
        expect(actresses.castOf('ABC-001', data)).toMatchObject([{ ja: '新川空', ko: '아라카와 소라', sizes: 'B87-W57-H86' }]);
        expect(actresses.needsSearch('ABC-001', data)).toBe(false);
        await actresses.find('ABC-001', data, lookup);
        expect(fetch).not.toHaveBeenCalled();
        await actresses.find('ABC-001', data, lookup, true);   // 직접 다시 찾을 때는 검색하고, 못 찾으면 유지한다.
        expect(fetch).toHaveBeenCalled();
        expect(actresses.castOf('ABC-001', data)).toMatchObject([{ ja: '新川空' }]);
    });

    it('정리한 폴더의 배우를 품번이나 이름 끝의 한국어명으로 안다', () => {
        const sora = { ja: '新川空', ko: '아라카와 소라', sizes: 'B87-W57-H86' };
        expect(actresses.knownActress('ABC-001', 'ABC-001 제목')).toEqual(sora);
        expect(actresses.knownActress('X-1', 'X-1 제목 아라카와 소라')).toEqual({ ...sora, written: '아라카와 소라' });
        expect(actresses.knownActress('X-1', 'X-1 아라카와 소라 제목')).toBe(null);
        shared.people = () => ({ a: { ko: '모모타 미츠키', sizes: '' }, b: { ko: '모모타 미츠키', sizes: '' } });
        expect(actresses.knownActress('X-1', 'X-1 모모타 미츠키')).toBe(null);
        const twoSizes = (a, b) => () => ({ a: { ko: '모모타 미츠키', sizes: a }, b: { ko: '모모타 미츠키', sizes: b } });
        shared.people = twoSizes('B100-W57-H89', 'B90-W57-H89');
        expect(actresses.knownActress('X-1', 'X-1 모모타 미츠키')).toBe(null);
        shared.people = twoSizes('B100-W57-H89', 'B100-W57-H89');
        expect(actresses.knownActress('X-1', 'X-1 모모타 미츠키')).toMatchObject({ ja: 'a' });
    });

    it('다른 이름은 어디서 조회되어도 대표 이름과 사이즈로 바꾼다', async () => {
        const main = { ko: '새 이름', sizes: 'B82-W56-H82' };
        shared.people = () => ({ 新名: main, 旧名: { ...main, main: '新名', from: '옛 이름' }, さえこ: { ...main, main: '新名', from: '' } });
        const person = { ja: '新名', ...main };
        for (const names of [['旧名'], ['さえこ'], ['旧名', '新名']]) {
            const data = { source: 'JAVBUS', title: names.join(' '), actresses: names };
            expect(actresses.castOf('X-1', data)).toMatchObject([person]);
            expect(actresses.castOf('X-1', data)).toHaveLength(1);
            expect(actresses.needsSearch('X-1', data)).toBe(false);
        }
        expect(actresses.knownActress('X-1', 'X-1 제목 옛 이름')).toEqual({ ...person, written: '옛 이름' });
        expect(actresses.aliases()).toEqual({ 旧名: { from: '옛 이름', ...person }, さえこ: { from: '', ...person } });
        await actresses.findSizes('旧名');
        expect(shared.findSizes.mock.calls[0].slice(0, 2)).toEqual(['新名', '새 이름']);
    });

    it('한국어명이 없는 배우만 발음으로 적어 추정으로 등록한다', async () => {
        const data = { source: 'JAVDB', title: '新川空 河合あすな', actresses: ['新川空', '河合あすなさん', '助演'] };
        const fetch = wiki('');
        await actresses.find('LUXU-1927', data, lookup);
        expect(fetch).not.toHaveBeenCalled();   // 아는 배우가 있으면 다른 사이트를 보지 않는다.
        expect(toKorean.mock.calls).toEqual([['河合あすな']]);
        expect(actresses.castOf('LUXU-1927', data)[1]).toMatchObject({ ja: '河合あすな', ko: '카와이 아스나' });
        expect(shared.add.mock.calls).toEqual([['河合あすな', '카와이 아스나', true]]);
        shared.people = () => ({ 河合あすな: { ko: '카와이 아스나', sizes: '', guessed: true } });
        expect(actresses.castOf('LUXU-1927', data)[1].guessed).toBe(true);
    });

    it.each([
        ['배우가 비어 있으면', { source: 'JAVBUS', actresses: [] }],
        ['NJAV 결과이면', { source: 'NJAV', actresses: ['葵司'] }],
    ])('%s av-wiki에서 품번으로 찾고, 다시 찾을 때 없으면 유지한다', async (_, data) => {
        wiki(article('SSIS-0012', '別人') + article('SSIS-001', '葵つかさ'), '');
        await actresses.find('SSIS-001', data, lookup);
        expect(lookup).not.toHaveBeenCalled();
        expect(actresses.castOf('SSIS-001', data)).toMatchObject([{ ja: '葵つかさ', ko: '아오이 츠카사' }]);
        expect(actresses.needsSearch('SSIS-001', data)).toBe(false);
        await actresses.find('SSIS-001', data, lookup, true);
        expect(actresses.castOf('SSIS-001', data)).toMatchObject([{ ja: '葵つかさ' }]);
        wiki(article('SSIS-001', '河合あすな'));
        await actresses.find('SSIS-001', data, lookup, true);
        expect(actresses.castOf('SSIS-001', data)).toMatchObject([{ ja: '河合あすな', ko: '카와이 아스나' }]);
    });

    it('av-wiki 버튼은 품번이 정확히 같은 작품의 배우로 바꾸고, 없으면 그대로 둔다', async () => {
        const data = { source: 'JAVBUS', title: 'DDH-076 作品', actresses: ['さえこ'] };
        wiki(article('DDH-0761', '別人'));
        expect(await actresses.findOnWiki('DDH-076', data)).toBe(false);
        expect(actresses.castOf('DDH-076', data)).toMatchObject([{ ja: 'さえこ', ko: '' }]);
        wiki(article('DDH-0761', '別人') + article('498DDH-076', '柊紗栄子', '助演'));
        expect(await actresses.findOnWiki('DDH-076', data)).toBe(true);
        expect(actresses.castOf('DDH-076', data)).toMatchObject([{ ja: '柊紗栄子', ko: '히이라기 사에코' }]);
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
        await expect(actresses.findOnWiki('DDH-076', data)).rejects.toThrow('HTTP 503');
    });

    it('av-wiki에 접속하지 못하면 다른 사이트에서 같은 작품의 배우만 쓰고, 기계 번역 이름은 발음으로 적지 않는다', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('접속 실패')));
        const data = { id: 'NHMS-001', source: 'JAVBUS', title: 'NHMS-001 しょうこさん', actresses: [], releaseDate: '2021-08-18' };
        const other = { id: 'NHMS-001', title: 'NHMS-001 別の作品', actresses: ['九井スナオ'], releaseDate: '2025-10-28' };
        const same = { id: 'NHMS-001', title: 'しょうこさん', actresses: ['植木翔子'], releaseDate: '2021-08-18' };
        await actresses.find('NHMS-001', data, async (_, source) => (source === 'javdb' ? { status: 'error' } : { data: other }));
        expect(actresses.castOf('NHMS-001', data)).toEqual([]);
        await actresses.find('NHMS-001', data, async () => ({ data: same }));
        expect(actresses.castOf('NHMS-001', data)).toMatchObject([{ ja: '植木翔子', ko: '우에키 쇼코' }]);

        toKorean.mockClear();
        await actresses.find('SSIS-001', { ...data, source: 'NJAV', actresses: ['葵司'] }, lookup);
        expect(toKorean).not.toHaveBeenCalled();
    });

    it('사이즈가 없는 배우는 조회 대상이고, 등록한 값과 다른 사이트 값만 선택지로 준다', async () => {
        const cast = () => actresses.castOf('X-1', { title: '新川空 葵つかさ', actresses: ['新川空', '葵つかさ'] });
        expect(cast().map(a => a.needsSize)).toEqual([false, false]);   // 한국어명을 모르면 아직 조회하지 않는다.
        await expect(actresses.findSizes('モデル')).rejects.toThrow('먼저 배우명');
        await actresses.findSizes('葵つかさ');
        expect(shared.findSizes.mock.calls[0].slice(0, 2)).toEqual(['葵つかさ', '아오이 츠카사']);

        shared.people = () => ({ 葵つかさ: { ko: '아오이 츠카사', sizes: '' } });
        expect(cast()[1].needsSize).toBe(true);

        shared.people = () => ({ 葵つかさ: { ko: '아오이 츠카사', sizes: 'B88(E컵)-W58-H86' } });
        lookups.葵つかさ = [
            { site: 'a', sizes: 'B88(E컵)-W58-H86' }, { site: 'b', sizes: 'B88-W58-H87' }, { site: 'c', sizes: 'B88-W58-H86' },
        ];
        expect(cast()[1]).toMatchObject({ needsSize: false, choices: [{ site: 'b', sizes: 'B88-W58-H87' }] });
        await actresses.chooseSize('葵つかさ', 'b');
        expect(shared.chooseSize).toHaveBeenCalledWith('葵つかさ', '아오이 츠카사', 'b');
    });
});
