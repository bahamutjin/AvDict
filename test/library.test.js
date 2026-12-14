import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { actorFolder, actorsIn, createLibrary } from '../web/library.js';

const PEOPLE = {
    葵つかさ: { ko: '아오이 츠카사', sizes: 'B88-W58-H86' }, 'Ayano Purple': { ko: '아야노 퍼플', sizes: '' }, 村上悠華: { ko: '무라카미 유카', sizes: '' },
    三上悠亜: { ko: '미카미 유아', sizes: '' }, 舞原聖: { ko: '마이하라 히지리', sizes: '' }, 聖ひばり: { ko: '마이하라 히지리', main: '舞原聖', from: '히지리 히바리' },
};
const names = (...path) => actorsIn(join('G:\\', ...path), PEOPLE).map(({ ja, ko }) => `${ko}#${ja}`);

describe('actorFolder', () => {
    it.each([
        ['호시 마리아#星まりあ(아마네 마히나)(B78(G컵)-W58-H82) (얼굴8 몸매8)', { ko: '호시 마리아', ja: '星まりあ' }],
        ['스즈모리 레무 涼森れむ AAAAA (얼굴9 몸매8)', { ko: '스즈모리 레무', ja: '涼森れむ' }],
        ['20260326 정리 완료', null],
        ['배우별 정리', null],
        ['SSIS-001 제목 아오이 츠카사#葵つかさ', null],
        ['Caribbeancom 060716-179 제목 마시로 아이리#真白愛梨', null],
    ])('%s', (name, actor) => expect(actorFolder(name)).toEqual(actor));
});

describe('actorsIn', () => {
    it('폴더명의 배우를 모두 찾고 다른 이름은 대표 이름으로 바꾼다', () => {
        expect(names('CJOD-362 제목 오츠 앨리스#乙アリス 야요이 미즈키#弥生みづき')).toEqual(['오츠 앨리스#乙アリス', '야요이 미즈키#弥生みづき']);
        expect(names('DLDSS-100 제목 히지리 히바리#聖ひばり')).toEqual(['마이하라 히지리#舞原聖']);
    });

    it('띄어 쓴 영문 이름을 알아보고, 이름에 붙은 메모는 뗀다', () => {
        expect(names('NTK-387 제목 아야노 퍼플#Ayano Purple(B83-W58-H85)')).toEqual(['아야노 퍼플#Ayano Purple']);
        expect(names('SSIS-853 제목 무라카미 유카#村上悠華B(B85-W59-H88)')).toEqual(['무라카미 유카#村上悠華']);
        expect(names('FC2-PPV-1234567 문의#DM')).toEqual([]);
    });

    it('이름이 없으면 상위 배우 폴더, 제목에 적힌 이름 순서로 찾는다', () => {
        expect(names('배우별', '스즈모리 레무 涼森れむ AAAAA', 'ABP-001 제목')).toEqual(['스즈모리 레무#涼森れむ']);
        expect(names('TEK-072 絶頂 三上悠亜 (Yua Mikami)')).toEqual(['미카미 유아#三上悠亜']);
        expect(names('PPPD-904 AAAAA 데뷔 楪カレン 유즈리하 카렌')).toEqual(['유즈리하 카렌#楪カレン']);
        expect(names('ABP-001 한글 제목')).toEqual([]);
    });
});

describe('createLibrary', () => {
    let root;
    let file;
    const create = () => createLibrary(file, {
        getPeople: () => PEOPLE,
        knownActress: (code) => (code === 'ABP-002' ? { ja: '葵つかさ', ko: '아오이 츠카사' } : null),
        titles: () => new Map([['ABP-002', { title: '저장된 제목', date: '2020-01-01' }]]),
    });
    const make = (path, video) => {
        mkdirSync(join(root, path), { recursive: true });
        if (video) writeFileSync(join(root, path, video), '12345');
    };
    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'avdict-library-'));
        file = join(root, 'library.json');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('작품과 배우 폴더를 읽고, 프로그램 폴더와 같은 작품의 안쪽 폴더는 뺀다', async () => {
        make('가/SSIS-001 AAAA(메모) 한글 제목 아오이 츠카사#葵つかさ/ssis-001 원본', 'a.mp4');
        make('가/ABP-002', 'a.mkv');
        make('나/아오이 츠카사#葵つかさ (얼굴9 몸매8)/IPX-003 다른 제목');
        make('나/아오이 츠카사#葵つかさ (얼굴9 몸매8)', '낱개.mp4');
        make('프로그램/setuptools-65.6');
        const library = create();
        await library.read(['가', '나', '프로그램'].map(name => join(root, name)));
        const { items, actors, places } = await library.list();
        const brief = ({ code, title, cast, rating, size, videos, movable, date }) => [code, title, cast.join(), rating, size, videos, movable, date];
        expect(items.map(brief)).toEqual([
            ['ABP-002', '저장된 제목', '葵つかさ', '', 5, 1, true, '2020-01-01'],
            ['SSIS-001', '한글 제목', '葵つかさ', 'AAAA(메모)', 5, 1, true, ''],
            ['IPX-003', '다른 제목', '葵つかさ', '', 0, 0, true, ''],
            ['', '아오이 츠카사#葵つかさ (얼굴9 몸매8)', '葵つかさ', '', 5, 1, false, ''],
        ]);
        expect(actors).toMatchObject([{ ja: '葵つかさ', ko: '아오이 츠카사', folder: '아오이 츠카사#葵つかさ(B88-W58-H86)', homes: [{ score: '얼굴9 몸매8' }] }]);
        expect(places.map(({ online, count }) => [online, count])).toEqual([[true, 2], [true, 2], [true, 0]]);
    });

    it('모르는 배우의 한국어명은 여러 폴더명에 공통인 부분을 쓴다', async () => {
        make('JUR-029 공개 불가 데뷔 사야카#紗弥佳');
        make('JUR-030 욕심쟁이 사야카#紗弥佳');
        const library = create();
        await library.read([root]);
        expect((await library.list()).actors).toMatchObject([{ ja: '紗弥佳', ko: '사야카' }]);
    });

    it('연결이 끊긴 위치의 작품도 남기고, 상위 위치를 읽으면 합친다', async () => {
        make('외장/SSIS-001 제목 아오이 츠카사#葵つかさ', 'a.mp4');
        await create().read([join(root, '외장')]);
        rmSync(join(root, '외장'), { recursive: true });
        const library = create();   // 저장한 파일에서 다시 읽는다.
        expect((await library.list()).items).toMatchObject([{ code: 'SSIS-001', online: false, movable: false }]);
        await library.read([root]);
        expect(await library.list()).toMatchObject({ places: [{ root, count: 0 }], items: [] });
    });

    it('드라이브 전체를 읽으면 그 안의 폴더를 따로 읽은 목록과 합친다', () => {
        const item = { code: 'SSIS-001', path: 'Q:\\정리\\SSIS-001', size: 1, videos: 1 };
        const place = { time: '', items: [item], homes: [], unreadable: 0 };
        writeFileSync(file, JSON.stringify({ 'Q:\\정리': place, 'Q:\\': place, 'R:\\정리': place }));
        return create().list().then(({ places }) => expect(places.map(({ root: path }) => path)).toEqual(['Q:\\', 'R:\\정리']));
    });

    it('다른 위치를 읽을 때 이미 옮긴 폴더는 목록에서 뺀다', async () => {
        make('가/SSIS-001 제목', 'a.mp4');
        make('가/SSIS-002 제목', 'a.mp4');
        make('나');
        const library = create();
        await library.read([join(root, '가')]);
        renameSync(join(root, '가/SSIS-001 제목'), join(root, '나/SSIS-001 새 제목'));
        await library.read([join(root, '나')]);
        expect((await library.list()).items.map(({ code, title }) => [code, title])).toEqual([['SSIS-002', '제목'], ['SSIS-001', '새 제목']]);
    });

    it('번호는 마지막으로 보낸 목록에서만 쓰고, 옮긴 폴더를 따라간다', async () => {
        make('SSIS-001 제목 아오이 츠카사#葵つかさ', 'a.mp4');
        const library = create();
        await library.read([root]);
        const { id } = await library.list();
        library.follow(library.itemOf(id, 0).path, join(root, '새 곳', 'SSIS-001'));
        expect(library.itemOf(id, 0).path).toBe(join(root, '새 곳', 'SSIS-001'));
        expect(() => library.itemOf(id, 5)).toThrow('목록이 바뀌었습니다');
        await library.list();
        expect(() => library.itemOf(id, 0)).toThrow('목록이 바뀌었습니다');
    });
});
