import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createActresses } from '../web/actresses.js';

const page = (body) => `<a href="/menu/member/logout.php">로그아웃</a>${body}`;
const person = (ko, en) => `<li data-idx="1"><p class="k_name"><a>${ko} </a></p><p class="e_name"><a>${en}</a></p></li>`;
const work = (id, code) => `<li data-idx="${id}"><p class="snum"><a><span>${code}</span></a></p></li>`;
const detail = page(`<h1 class="title"><a><span>SSIS-001</span><span>
    / <span>아오이 츠카사</span> / <span>葵つかさ（別名）</span> / <span>Tsukasa Aoi</span></span></a></h1>`);

describe('actresses', () => {
    let dir;
    let shared;
    let lookups;
    let actresses;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-actress-'));
        shared = {
            people: () => ({ 新川空: { ko: '아라카와 소라', sizes: 'B87-W57-H86' } }),
            codes: () => ({ 'ABC-001': ['新川空'] }),
            sizeResults: () => (ja) => lookups[ja] || [],
            add: vi.fn(), findSizes: vi.fn(), chooseSize: vi.fn(), canFindSizes: true,
        };
        lookups = {};
        actresses = createActresses(join(dir, 'own.json'), shared);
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
        const fetchPage = vi.fn().mockResolvedValue(page(''));
        expect(actresses.castOf('ABC-001', data)).toMatchObject([{ ja: '新川空', ko: '아라카와 소라', sizes: 'B87-W57-H86' }]);
        expect(actresses.needsSearch('ABC-001', data)).toBe(false);
        await actresses.find('ABC-001', data, fetchPage);
        expect(fetchPage).not.toHaveBeenCalled();
        await actresses.find('ABC-001', data, fetchPage, true);   // 직접 다시 찾을 때는 검색하고, 못 찾으면 유지한다.
        expect(fetchPage).toHaveBeenCalled();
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

    it('한국어명이 없는 배우만 이름이 정확히 같은 결과에서 찾아 저장한다', async () => {
        const data = { source: 'JAVDB', title: '新川空 河合あすな', actresses: ['新川空', '河合あすなさん', '助演'] };
        const fetchPage = vi.fn().mockResolvedValue(page(
            person('다른 사람', 'Other(河合あすか)') + person('카와이 아스나', 'Asuna Kawai(<span>河合あすな</span>)')));

        await actresses.find('LUXU-1927', data, fetchPage);

        expect(fetchPage).toHaveBeenCalledTimes(1);
        expect(actresses.castOf('LUXU-1927', data)[1]).toMatchObject({ ja: '河合あすな', ko: '카와이 아스나' });
        expect(actresses.needsSearch('LUXU-1927', data)).toBe(false);
        expect(shared.add.mock.calls).toEqual([['河合あすな', '카와이 아스나']]);
    });

    it.each([
        ['배우가 비어 있으면', { source: 'JAVBUS', actresses: [] }],
        ['NJAV 결과이면', { source: 'NJAV', actresses: ['葵司'] }],
    ])('%s 품번으로 찾는다', async (_, data) => {
        const fetchPage = vi.fn()
            .mockResolvedValueOnce(page(work(1, 'SSIS-0012') + work(787008, 'SSIS-001')))
            .mockResolvedValueOnce(detail);

        await actresses.find('SSIS-001', data, fetchPage);

        expect(shared.add.mock.calls).toEqual([['葵つかさ', '아오이 츠카사']]);
        expect(fetchPage.mock.calls[1][0]).toBe('https://www.avdbs.com/menu/dvd.php?dvd_idx=787008');
        expect(actresses.castOf('SSIS-001', data)).toMatchObject([{ ja: '葵つかさ', ko: '아오이 츠카사' }]);
        expect(actresses.needsSearch('SSIS-001', data)).toBe(false);
    });

    it('못 찾으면 원래 이름을 유지하고, 로그인이 풀렸으면 알린다', async () => {
        const data = { source: 'NJAV', actresses: ['葵司'] };
        await actresses.find('SSIS-001', data, async () => page(''));
        expect(actresses.castOf('SSIS-001', data)).toMatchObject([{ ja: '葵司', ko: '' }]);
        expect(shared.add).not.toHaveBeenCalled();
        await expect(actresses.find('SSIS-001', data, async () => '<a href="/menu/member/login.php"></a>'))
            .rejects.toMatchObject({ site: 'avdbs' });
    });

    it('다시 찾으면 품번으로 찾은 배우를 새 결과로 바꾸고, 못 찾으면 유지한다', async () => {
        const data = { source: 'JAVBUS', actresses: [] };
        const list = page(work(787008, 'SSIS-001'));
        const search = (html) => vi.fn().mockResolvedValueOnce(list).mockResolvedValueOnce(html);
        await actresses.find('SSIS-001', data, search(detail));

        const unused = vi.fn();
        await actresses.find('SSIS-001', data, unused);
        expect(unused).not.toHaveBeenCalled();

        await actresses.find('SSIS-001', data, async () => page(''), true);
        expect(actresses.castOf('SSIS-001', data)).toMatchObject([{ ja: '葵つかさ' }]);
        await actresses.find('SSIS-001', data, search(detail.replace('葵つかさ', '河合あすな').replace('아오이 츠카사', '카와이 아스나')), true);
        expect(actresses.castOf('SSIS-001', data)).toMatchObject([{ ja: '河合あすな', ko: '카와이 아스나' }]);
    });

    it('av-wiki에서 품번이 정확히 같은 작품의 배우로 바꾸고, 없으면 그대로 둔다', async () => {
        const article = (code, ...names) => `<article class="archive-list"><ul class="post-meta"><li class="actress-name">${
            names.map(name => `<a>${name}</a>`).join(' #')}</li><li>${code}</li></ul></article>`;
        const wiki = (html) => vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(html)));
        const data = { source: 'JAVBUS', title: 'DDH-076 作品', actresses: ['さえこ'] };
        const fetchPage = vi.fn().mockResolvedValue(page(person('히이라기 사에코', 'Saeko(柊紗栄子)')));

        wiki(article('DDH-0761', '別人'));
        expect(await actresses.findOnWiki('DDH-076', data, fetchPage)).toBe(false);
        expect(actresses.castOf('DDH-076', data)).toMatchObject([{ ja: 'さえこ', ko: '' }]);
        expect(fetchPage).not.toHaveBeenCalled();

        wiki(article('DDH-0761', '別人') + article('498DDH-076', '柊紗栄子', '助演'));
        expect(await actresses.findOnWiki('DDH-076', data, fetchPage)).toBe(true);
        expect(actresses.castOf('DDH-076', data)).toMatchObject([{ ja: '柊紗栄子', ko: '히이라기 사에코' }]);
        expect(actresses.needsSearch('DDH-076', data)).toBe(false);

        // 다시 찾아도 avdbs 결과로 되돌리지 않는다.
        fetchPage.mockClear();
        await actresses.find('DDH-076', data, fetchPage, true);
        expect(fetchPage).not.toHaveBeenCalled();
        expect(actresses.castOf('DDH-076', data)).toMatchObject([{ ja: '柊紗栄子' }]);

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
        await expect(actresses.findOnWiki('DDH-076', data, fetchPage)).rejects.toThrow('HTTP 503');
    });

    it('다른 사이트에서는 같은 작품의 배우만 쓰고, 한국어명이 없으면 발음으로 적어 등록한다', async () => {
        const people = {};
        shared.people = () => people;
        shared.add = vi.fn(async (ja, ko) => { people[ja] = { ko, sizes: '' }; });
        const data = { id: 'NHMS-001', source: 'JAVBUS', title: 'NHMS-001 しょうこさん', actresses: [], releaseDate: '2021-08-18' };
        const other = { id: 'NHMS-001', title: 'NHMS-001 別の作品', actresses: ['九井スナオ'], releaseDate: '2025-10-28' };
        const same = { id: 'NHMS-001', title: 'しょうこさん', actresses: ['植木翔子'], releaseDate: '2021-08-18' };
        const fetchPage = vi.fn().mockResolvedValue(page(''));
        const toKorean = vi.fn().mockResolvedValue('우에키 쇼코');

        const none = { lookup: async (_, source) => (source === 'javdb' ? { status: 'error' } : { data: other }), fetchPage, toKorean };
        expect(await actresses.findMore('NHMS-001', data, none)).toBe('');
        expect(actresses.castOf('NHMS-001', data)).toEqual([]);
        expect(toKorean).not.toHaveBeenCalled();

        expect(await actresses.findMore('NHMS-001', data, { ...none, lookup: async () => ({ data: same }) })).toBe('우에키 쇼코');
        expect(actresses.castOf('NHMS-001', data)).toMatchObject([{ ja: '植木翔子', ko: '우에키 쇼코' }]);

        // 일본어명을 이미 알면 다른 사이트를 조회하지 않는다.
        const lookup = vi.fn();
        const known = { ...data, actresses: ['碓井せりな'] };
        expect(await actresses.findMore('WAWA-039', known, { lookup, fetchPage, toKorean: async () => '우스이 세리나' })).toBe('우스이 세리나');
        expect(lookup).not.toHaveBeenCalled();
        // 중국어 기계 번역 이름은 발음으로 적지 않는다.
        const njav = { ...data, source: 'NJAV', actresses: ['葵司'] };
        expect(await actresses.findMore('SSIS-001', njav, { ...none, lookup: async () => ({}) })).toBe('');
    });

    it('사이즈가 없는 배우는 조회 대상이고, 등록한 값과 다른 사이트 값만 선택지로 준다', async () => {
        const cast = () => actresses.castOf('X-1', { title: '新川空 葵つかさ', actresses: ['新川空', '葵つかさ'] });
        expect(cast().map(a => a.needsSize)).toEqual([false, false]);   // 한국어명을 모르면 아직 조회하지 않는다.
        await expect(actresses.findSizes('葵つかさ', async () => page(''))).rejects.toThrow('먼저 배우명');
        await actresses.findSizes('葵つかさ', async () => page(person('아오이 츠카사', '葵つかさ')));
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
