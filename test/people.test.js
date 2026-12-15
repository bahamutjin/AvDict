import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createPeople } from '../web/people.js';
import { toRows } from '../web/history.js';

describe('people', () => {
    let dir;
    let store;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'avdict-people-'));
        store = createPeople(dir);
    });
    afterEach(() => rmSync(dir, { recursive: true }));
    const write = (text) => writeFileSync(join(dir, 'actress_sizes.csv'), text);
    const rows = () => toRows(readFileSync(join(dir, 'actress_sizes.csv'), 'utf-8'));
    const mains = () => Object.fromEntries(rows().map(row => [row.ja, row.main]));
    const lookups = () => JSON.parse(readFileSync(join(dir, 'size_lookups.json'), 'utf-8'));

    it('CSV에서 배우를 읽고 사이즈가 여럿이면 used 값을 쓴다', () => {
        write('ja,ko,sizes,used,source\r\n末広純,스에히로 준,,true,"a, ""b"""\r\n'
            + '初川みなみ,하츠카와 미나미,B88-W56-H88,false,x\r\n初川みなみ,하츠카와 미나미,B86-W59-H88,true,x\r\n');
        expect(store.people()).toEqual({
            末広純: { ko: '스에히로 준', sizes: '' }, 初川みなみ: { ko: '하츠카와 미나미', sizes: 'B86-W59-H88' },
        });
    });

    it('다른 이름(main)은 대표의 정보를 준다', () => {
        write('ja,ko,sizes,used,main\r\n旧名,옛 이름,B80-W55-H80,true,新名\r\n新名,새 이름,B82-W56-H82,true,\r\n別名,다른 이름,,true,없음\r\n');
        expect(store.people()).toEqual({
            新名: { ko: '새 이름', sizes: 'B82-W56-H82' },
            旧名: { ko: '새 이름', sizes: 'B82-W56-H82', main: '新名', from: '옛 이름' },
            別名: { ko: '다른 이름', sizes: '' },
        });
    });

    it('등록할 때 쓴 폴더명에서 품번별 배우를 읽는다', () => {
        write('ja,ko,sizes,used,source,original\r\n'
            + 'JULIA,줄리아,,true,MIDE-192 제목,MIDE-192 제목\r\n五条恋,고조 렌,,true,(수동 편집),[삭제]SONE-169 제목\r\n末広純,스에히로 준,,true,(AvDict),(AvDict)\r\n');
        expect(store.codes()).toEqual({ 'MIDE-192': ['JULIA'], 'SONE-169': ['五条恋'] });
    });

    it('없는 배우만 추가하고, 그날 처음 고치기 전 파일을 남긴다', () => {
        expect(store.people()).toEqual({});
        store.add('新川空', '아라카와 소라');
        expect(readdirSync(dir)).toEqual(['actress_sizes.csv']);
        const before = readFileSync(join(dir, 'actress_sizes.csv'), 'utf-8');
        expect(before.startsWith('\uFEFFja,ko,')).toBe(true);
        store.add('新川空', '다른 이름');
        store.add('JULIA', '줄리아');
        store.add('AIKA', '아이카');
        expect(rows().map(row => [row.ja, row.ko])).toEqual([['AIKA', '아이카'], ['JULIA', '줄리아'], ['新川空', '아라카와 소라']]);
        const [copy, ...others] = readdirSync(join(dir, 'backup'));
        expect(others).toEqual([]);
        expect(readFileSync(join(dir, 'backup', copy), 'utf-8')).toBe(before);
    });

    it('대표 이름은 한 단계로 유지하고, 서로 바꾸거나 풀 수 있다', () => {
        for (const ja of ['A', 'B', 'C']) store.add(ja, ja);
        store.link('A', 'B');
        store.link('B', 'C');
        expect(mains()).toEqual({ A: 'C', B: 'C', C: '' });
        store.link('C', 'A');
        expect(mains()).toEqual({ A: '', B: 'A', C: 'A' });
        store.link('새이름', 'B');
        expect(mains().새이름).toBe('A');
        store.link('새이름', '');
        expect(mains()).toEqual({ A: '', B: 'A', C: 'A', 새이름: '' });   // 풀어도 줄은 남는다.
        expect(() => store.link('A', 'A')).toThrow('같은 이름');
        expect(() => store.link('A', '없음')).toThrow('배우 정보에 없습니다');
    });

    it('값을 고쳐도 다른 값과 등록한 폴더명을 남긴다', () => {
        write('ja,ko,sizes,used,source,original,updated,main\r\nA,에이,B80-W55-H80,true,MIDE-192 제목,,,\r\nA,에이,B81-W55-H80,false,x,x,,\r\n');
        store.update('A', 'A', '에이', 'B90-W60-H90');
        expect(rows()).toMatchObject([
            { sizes: 'B90-W60-H90', used: 'true', source: '(수동 편집)', original: 'MIDE-192 제목' }, { sizes: 'B81-W55-H80', used: 'false', original: 'x' }]);
        expect(lookups().A.chosen).toMatchObject({ site: '(수동 편집)', sizes: 'B90-W60-H90' });
    });

    it('일본어명을 바꾸면 묶인 이름이 따라가고, 이미 있는 이름이면 고르게 한다', () => {
        for (const ja of ['旧名', '新名', '他人']) store.add(ja, ja);
        store.link('旧名', '新名');
        store.update('新名', '別名', '새 이름', '');
        expect(mains()).toEqual({ 他人: '', 別名: '', 旧名: '別名' });
        store.update('旧名', '旧姓', '옛 이름', '');
        expect(mains()).toEqual({ 他人: '', 別名: '', 旧姓: '別名' });
        expect(store.update('他人', '別名', '고친 값', 'B1').conflict).toEqual({
            existing: { ja: '別名', ko: '새 이름', sizes: '' }, proposed: { ja: '別名', ko: '고친 값', sizes: 'B1' } });
        expect(mains()).toHaveProperty('他人');
        store.update('他人', '別名', '고친 값', '', { resolve: 'existing' });
        expect(rows().map(row => [row.ja, row.ko])).toEqual([['別名', '새 이름'], ['旧姓', '옛 이름']]);
    });

    it('일본어명이 겹칠 때 있던 값은 people()처럼 사이즈가 있는 줄에서 가져온다', () => {
        write('ja,ko,sizes,used\r\nA,new,,true\r\nA,ko3,S3,false\r\nB,b,,true\r\n');
        expect(store.update('B', 'A', 'b', '').conflict.existing).toEqual({ ja: 'A', ko: 'ko3', sizes: 'S3' });
        expect(store.people().A).toEqual({ ko: 'ko3', sizes: 'S3' });
    });

    it('사이트 값을 기록하고 등록하며, 못 읽은 사이트의 이전 값과 이미 등록된 사이즈는 지킨다', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const page = async (url) => {
            if (url.includes('erodougazo')) throw new Error('차단');
            return url.includes('avwikidb') ? '<p>新川空 T159 B84(F) W58 H88</p>' : '<p>없음</p>';
        };
        writeFileSync(join(dir, 'size_lookups.json'), JSON.stringify({ 新川空: { sites: { 'erodougazo.com': 'B80-W50-H80' } } }));
        expect(await store.findSizes('新川空', '아라카와 소라', page, async () => '')).toEqual({ differs: false, failed: ['erodougazo.com'] });
        expect(store.people().新川空).toEqual({ ko: '아라카와 소라', sizes: 'B84(F컵)-W58-H88' });
        expect(store.sizeResults()('新川空')).toEqual([{ site: 'erodougazo.com', sizes: 'B80-W50-H80' }, { site: 'avwikidb.com', sizes: 'B84(F컵)-W58-H88' }]);

        store.chooseSize('新川空', '아라카와 소라', 'erodougazo.com');
        await store.findSizes('新川空', '아라카와 소라', page, async () => '');
        expect(store.people().新川空.sizes).toBe('B80-W50-H80');
        expect(lookups().新川空.chosen.site).toBe('erodougazo.com');
        expect(() => store.chooseSize('新川空', '', 'x.com')).toThrow('조회 기록에 없는');
        error.mockRestore();
    });

    it('구글 시트의 배우 정보를 합친다: 빈 칸만 채우고, 없는 배우와 열은 추가하고, 다른 값은 CSV를 따른다', () => {
        write('ja,ko,sizes,used,source,original,updated,main\r\n新名,새 이름,B80-W55-H80,true,x,x,,\r\n新名,새 이름,,false,y,y,,\r\n');
        expect(store.mergeSheet([['ja', 'ko', 'sizes', '생년월일'], ['新名', '다른 이름', 'B90-W60-H90', '2000-01-01'],
            ['新名', '새 이름', 'B81-W55-H80', ''], ['新名', '셋째', 'B82', ''], ['他人', '타인', '', '1999-09-09']])).toEqual({ added: 1, filled: 2 });
        expect(rows().map(({ ja, ko, sizes, 생년월일 }) => [ja, ko, sizes, 생년월일])).toEqual([
            ['他人', '타인', '', '1999-09-09'], ['新名', '새 이름', 'B80-W55-H80', '2000-01-01'], ['新名', '새 이름', 'B81-W55-H80', ''],
        ]);
        expect(readFileSync(join(dir, 'actress_sizes.csv'), 'utf-8').split('\r\n')[0]).toBe('\uFEFFja,ko,sizes,used,source,original,updated,main,생년월일');
        expect(store.mergeSheet([['ja', 'ko'], ['新名', '새 이름']])).toEqual({ added: 0, filled: 0 });
    });

    it('사이즈를 찾으면 이름만 있던 줄에 채우고 줄과 모르는 열을 지우지 않는다', () => {
        const csv = 'ja,ko,sizes,used,source,original,updated,main,생년월일\r\n'
            + 'A,에이,B80-W55-H80,true,x,x,,,\r\nA,에이,,true,MIDE-192 제목,MIDE-192 제목,,,2000-01-01\r\nB,비,,true,y,y,,,1999-09-09\r\n';
        write(csv);
        const before = store.people();
        store.update('B', 'B', '비', 'B84-W58-H88');
        expect(rows().filter(row => row.ja === 'B')).toMatchObject([{ sizes: 'B84-W58-H88', used: 'true', original: 'y', 생년월일: '1999-09-09' }]);
        store.update('A', 'A', '에이', 'B90-W60-H90');
        expect(rows().map(({ ja, sizes, used, original, 생년월일 }) => [ja, sizes, used, original, 생년월일])).toEqual([
            ['A', 'B80-W55-H80', 'false', 'x', ''], ['A', 'B90-W60-H90', 'true', 'MIDE-192 제목', '2000-01-01'], ['B', 'B84-W58-H88', 'true', 'y', '1999-09-09']]);
        expect(store.people()).toEqual({ ...before, A: { ko: '에이', sizes: 'B90-W60-H90' }, B: { ko: '비', sizes: 'B84-W58-H88' } });
        expect(store.codes()).toEqual({ 'MIDE-192': ['A'] });
    });

    it('사이즈가 있는 배우의 이름만 있는 줄도 남기고, 고르는 값은 전과 같다', () => {
        write('ja,ko,sizes,used,source,original,updated,main,생년월일\r\n'
            + 'A,에이,B80-W55-H80,true,x,x,,,\r\nA,,,true,y,y,,,2000-01-01\r\nM,엠,,true,z,z,,A,\r\n');
        const before = store.people();
        expect(before).toEqual({ A: { ko: '에이', sizes: 'B80-W55-H80' }, M: { ko: '에이', sizes: 'B80-W55-H80', main: 'A', from: '엠' } });
        store.add('C', '씨');
        expect(rows()).toHaveLength(4);
        expect(rows()[1]).toMatchObject({ ja: 'A', sizes: '', 생년월일: '2000-01-01' });
        expect(store.people()).toEqual({ ...before, C: { ko: '씨', sizes: '' } });
        store.link('M', '');
        expect(rows().map(row => row.ja)).toEqual(['A', 'A', 'C', 'M']);
    });

    it('시트와 합친 줄로 CSV를 바꾸고, 그날 처음이면 이전 파일을 남긴다', () => {
        write('ja,ko,sizes,used,source,original,updated,main\r\nB,비,,true,x,x,,\r\n');
        const before = readFileSync(join(dir, 'actress_sizes.csv'), 'utf-8');
        store.writeSheet([['ja', 'ko', 'sizes', '생년월일'], ['B', '비', 'B1', '1999-09-09'], ['A', '에이', '', ''], ['', '빈칸', '', ''], ['B', '', '', '2000-01-01']]);
        expect(rows().map(({ ja, ko, sizes, used, 생년월일 }) => [ja, ko, sizes, used, 생년월일])).toEqual([
            ['A', '에이', '', '', ''], ['B', '비', 'B1', '', '1999-09-09'], ['B', '', '', '', '2000-01-01']]);
        store.writeSheet([['ja', 'ko'], ['A', '에이']]);
        const [copy, ...others] = readdirSync(join(dir, 'backup'));
        expect(others).toEqual([]);
        expect(readFileSync(join(dir, 'backup', copy), 'utf-8')).toBe(before);
    });

    it('배우 CSV 위치를 따로 줄 수 있다', () => {
        const other = mkdtempSync(join(tmpdir(), 'avdict-csv-'));
        try {
            const file = join(other, 'actress_sizes.csv');
            writeFileSync(file, 'ja,ko,sizes,used\r\nA,에이,,true\r\n');
            const shared = createPeople(dir, { csv: file });
            expect(shared.people()).toEqual({ A: { ko: '에이', sizes: '' } });
            shared.add('B', '비');
            expect(readdirSync(dir)).toEqual([]);
            expect(readdirSync(other).sort()).toEqual(['actress_sizes.csv', 'backup']);
            expect(toRows(readFileSync(file, 'utf-8')).map(row => row.ja)).toEqual(['A', 'B']);
        } finally {
            rmSync(other, { recursive: true });
        }
    });

    it('한국어 번역만 저장한다', () => {
        store.saveTranslation('原題', '번역 제목');
        expect(store.translated('原題')).toBe('번역 제목');
        for (const bad of ['原題', '번역불가', '죄송합니다']) expect(() => store.saveTranslation('他', bad)).toThrow('받지 못했습니다');
        expect(store.translated('他')).toBeUndefined();
    });
});
