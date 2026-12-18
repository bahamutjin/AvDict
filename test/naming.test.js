import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { completeName, fits, fullName, headOf, nameProblem, peopleIn, newName, parsePhrases, refreshName, skipReason, titleRoom } from '../web/naming.js';
import { isKorean, titleBody } from '../web/titles.js';

describe('skipReason', () => {
    const phrases = parsePhrases(readFileSync(new URL('../web/ignore_phrases.txt', import.meta.url), 'utf-8'));

    it.each([
        ['PRED-742 AAAAA', ''],
        ['[삭제] START-257', '[삭제] 있음'],
        ['SIRO-5251 AAAA(아앙아앙)', ''],
        ['MIDA-493 AAAAA(젖꼭지) 이노우에 모모', '한글 제목 있음'],
        ['PFES-083 출장지에서 집중호우 츠키노에 스이#月野江すい(B85(E컵)-W55-H83)', '한글 제목 있음'],
        ['PFES-083 출장지에서'.normalize('NFD'), '한글 제목 있음'],
        ['START-389', ''],
        ['AA-123', ''],
        ['SNOS-125ch', ''],
        ['NTK-615 동영상을 무료 시청', ''],
        ['DDH-076 영상을 무료 시청', ''],
        ['DDH-076 무료 시청', ''],
        ['DDH-076 무료 시청하는 누나', '한글 제목 있음'],
        ['ABW-241 働く痴女系お姉さん vol.18', ''],
        [`ABW-241 ${'긴 제목 '.repeat(40)}`, '한글 제목 있음'],
        [`ABW-241 AAA ${'긴 제목 '.repeat(40)}`, '한글 제목 있음'],
        ['START-389 아라카와 소라#新川空(B87(F컵)-W57-H86)', ''],
    ])('%s → %s', (folder, reason) => expect(skipReason(folder, phrases)).toBe(reason));

    it('문구 목록은 설명과 빈 줄을 빼고, 특수문자와 띄어쓰기 차이를 처리한다', () => {
        const custom = parsePhrases('\uFEFF# 설명\r\n\r\n 다운 \r\n[무료] 다운.com\r\n');
        expect(custom).toEqual(['[무료] 다운.com', '다운']);
        expect(skipReason('SSIS-001 [무료]다운.com', custom)).toBe('');
        expect(skipReason('SSIS-001 [무료] 다운xcom', custom)).toBe('한글 제목 있음');
    });
});

describe('headOf', () => {
    it.each([
        ['SSIS-001 AAAAA 日本語', 'SSIS-001 AAAAA'],
        ['SSIS-001 AAAA(젖꼭지B) 제목', 'SSIS-001 AAAA(젖꼭지B)'],
        ['시마노 하루카 嶋野遥香 SSIS-001 AAA', 'SSIS-001 AAA'],
        ['SSIS-001 AAAAAA 제목', 'SSIS-001 AAAAAA'],
        ['SSIS-001 A', 'SSIS-001 A'],
        ['SSIS-001 A(자막) 제목', 'SSIS-001 A(자막)'],
        ['SSIS-001 AA 제목 아오이#葵(B88(A컵)-W58-H86)', 'SSIS-001 AA'],
        ['SSIS-001', 'SSIS-001'],
        ['SSIS-001 A Girl', 'SSIS-001'],
        ['SSIS-001 AV 데뷔 AIKA#AIKA(B79(A컵)-W52-H78)', 'SSIS-001'],
    ])('%s → %s', (folder, head) => expect(headOf(folder, 'SSIS-001')).toBe(head));

    it('평가를 새 이름에 남기고, 길어서 줄여도 지킨다', () => {
        const head = headOf('SSIS-001 AAAA(젖꼭지B) 옛 제목', 'SSIS-001');
        expect(newName(head, '새 제목', { ja: '葵', ko: '아오이' })).toBe('SSIS-001 AAAA(젖꼭지B) 새 제목 아오이#葵');
        const long = newName(head, '가'.repeat(400), { ja: '葵', ko: '아오이' });
        expect(long).toHaveLength(255);
        expect(long.startsWith('SSIS-001 AAAA(젖꼭지B) 가')).toBe(true);
    });
});

describe('newName', () => {
    const actress = { ja: '新川空', ko: '아라카와 소라', sizes: 'B87(F컵)-W57-H86' };

    it('품번, 제목, 배우 순서로 만들고 금지 문자와 겹치는 배우명을 뺀다', () => {
        expect(newName('START-389', '혼자 떠난 여행? 아라카와 소라', actress)).toBe('START-389 혼자 떠난 여행 아라카와 소라#新川空(B87(F컵)-W57-H86)');
        expect(newName('START-389', '여행', { ...actress, sizes: '' })).toBe('START-389 여행 아라카와 소라#新川空');
        expect(newName('START-389', '여행', { ja: '新川空', ko: '' })).toBe('START-389 여행');
        expect(newName('START-389', '', undefined)).toBe('');
    });

    const isSafe = (name) => name.length <= 255;

    it('제한 안에서는 제목을 줄이지 않는다', () => {
        const title = '가'.repeat(titleRoom('START-389', actress));
        const name = newName('START-389', title, actress);
        expect(name).toContain(title);
        expect(name).toHaveLength(255);
    });

    it.each(['아주긴제목', '각', 'a', 'が'])('제한을 넘으면 제목만 줄인다: %s', (unit) => {
        const name = newName('START-389', unit.repeat(400), actress);
        expect(isSafe(name)).toBe(true);
        expect(name.startsWith(`START-389 ${unit}`)).toBe(true);
        expect(name.endsWith(' 아라카와 소라#新川空(B87(F컵)-W57-H86)')).toBe(true);
    });

    it('간략한 제목은 제한을 넘을 때만 쓴다', () => {
        expect(newName('START-389', '가'.repeat(400), actress, '짧은 제목')).toBe('START-389 짧은 제목 아라카와 소라#新川空(B87(F컵)-W57-H86)');
        expect(newName('START-389', '여행', actress, '짧은 제목')).toBe(fullName('START-389', '여행', actress));
        expect(isSafe(newName('START-389', '가'.repeat(400), actress, '나'.repeat(400)))).toBe(true);
        expect(newName('START-389', '가'.repeat(400), actress, '나'.repeat(titleRoom('START-389', actress)))).toContain('나'.repeat(titleRoom('START-389', actress)));
    });

    it('폴더명으로 쓸 수 없는 이름을 거른다', () => {
        expect(newName('START-389', '여행...', undefined)).toBe('START-389 여행');
        expect(newName('START-389', '여행 / 바다', undefined)).toBe('START-389 여행 바다');
        expect(nameProblem('START-389', 'START-389 여행')).toBe('');
        for (const name of [undefined, 'START-389', '../START-389 여행', 'START-389 ../../여행', 'START-389 여행.', 'START-389 여행?', `START-389 ${'가'.repeat(246)}`]) {
            expect(nameProblem('START-389', name)).not.toBe('');
        }
    });
});

describe('정리한 폴더명', () => {
    const sizes = { 新川空: 'B87(F컵)-W57-H86', 夢実かなえ: 'B90-W58-H88', 舞原聖: 'B91-W60-H89', AIKA: 'B79-W52-H78' };
    const actress = { ja: '新川空', ko: '아라카와 소라', sizes: '' };

    it.each([
        ['START-315 AAAAA 제목 아라카와 소라#新川空(B90(F컵)-W57-H88)', [['新川空', true]]],
        ['JUFE-525 제목 모모조노 레나#桃園怜奈(97(I컵)-W56-H91)', [['桃園怜奈', true]]],
        ['MIDV-542 이치고 에리카#一心えりか (B93(H컵)-W55-H91)', [['一心えりか', true]]],
        ['SAME-090 제목... 나나미 티나#七海ティナ', [['七海ティナ', false]]],
        ['FYD-067 오오타니 후타바#大谷双葉 & 유메미 카나에#夢実かなえ', [['大谷双葉', false], ['夢実かなえ', false]]],
        ['DLDSS-206 마이하라 히지리#舞原聖(히지리 히바리#聖ひばり)', [['舞原聖', false]]],
        ['PAK-033 난(Nand)가틱 천국 #023', []],
        ['CHUC-038 날라리 OL 미즈키(24) 야요이 미즈키', []],
    ])('배우와 사이즈 유무를 읽는다: %s', (name, expected) => {
        expect(peopleIn(name).map(p => [p.ja, p.hasSizes])).toEqual(expected);
    });

    it.each([
        ['[삭제]FRD-008 AAA 제목. 아라카와 소라#新川空', '[삭제]FRD-008 AAA 제목. 아라카와 소라#新川空(B87(F컵)-W57-H86)'],
        ['MKMP-624 대집합 아이카#AIKA', 'MKMP-624 대집합 아이카#AIKA(B79-W52-H78)'],
        ['FYD-067 오오타니 후타바#大谷双葉 & 유메미 카나에#夢実かなえ', 'FYD-067 오오타니 후타바#大谷双葉 & 유메미 카나에#夢実かなえ(B90-W58-H88)'],
        ['DLDSS-206 마이하라 히지리#舞原聖(히지리 히바리#聖ひばり)', 'DLDSS-206 마이하라 히지리#舞原聖(B91-W60-H89)(히지리 히바리#聖ひばり)'],
        ['START-1 제목 아라카와 소라#新川空(B80-W57-H80)', 'START-1 제목 아라카와 소라#新川空(B80-W57-H80)'],
    ])('빠진 사이즈만 넣는다: %s', (name, expected) => expect(completeName(name, sizes, actress)).toBe(expected));

    it('배우가 없으면 끝에 넣고, 이미 있는 한국어명은 겹치지 않게 한다', () => {
        expect(completeName('pred-179 AAA(젖꼭지) 동창회', sizes, actress)).toBe('pred-179 AAA(젖꼭지) 동창회 아라카와 소라#新川空(B87(F컵)-W57-H86)');
        expect(completeName('CLOT-042 가정교사 아라카와 소라', sizes, actress)).toBe('CLOT-042 가정교사 아라카와 소라#新川空(B87(F컵)-W57-H86)');
        expect(completeName('CLOT-042 가정교사', {}, undefined)).toBe('CLOT-042 가정교사');
    });

    it.each([
        ['ABC-1 AAA 제목 옛 이름#旧名(B80(C컵)-W55-H80)', 'ABC-1 AAA 제목 새 이름#新名(B82-W56-H82)'],
        ['ABC-1 제목 옛 이름#旧名', 'ABC-1 제목 새 이름#新名(B82-W56-H82)'],
        ['ABC-1 아라카와 소라#新川空(B80-W57-H80) & 옛 이름#旧名 무삭제', 'ABC-1 아라카와 소라#新川空(B80-W57-H80) & 새 이름#新名(B82-W56-H82) 무삭제'],
        ['ABC-1 제목 모르는 이름#旧名(B80-W55-H80)', 'ABC-1 제목 모르는 이름#旧名(B80-W55-H80)'],
    ])('다른 이름을 대표 이름으로 바꾼다: %s', (name, expected) => {
        const aliases = { 旧名: { from: '옛 이름', ja: '新名', ko: '새 이름', sizes: 'B82-W56-H82' } };
        expect(completeName(name, {}, undefined, aliases)).toBe(expected);
    });

    it('이름 끝에 적힌 옛 한국어명을 대표 이름으로 바꾼다', () => {
        expect(completeName('ABC-1 제목 옛 이름', {}, { ja: '新名', ko: '새 이름', sizes: '', written: '옛 이름' })).toBe('ABC-1 제목 새 이름#新名');
    });

    it('길면 앞의 평가와 배우 정보를 지키고 제목 끝만 줄인다', () => {
        for (const name of [`SSIS-1 AAAAA ${'긴 제목 '.repeat(50)}`, `SSIS-1 AAAAA ${'긴 제목 '.repeat(50)}아라카와 소라#新川空`]) {
            const result = completeName(name, sizes, actress);
            expect(fits(result)).toBe(true);
            expect(result).toMatch(/^SSIS-1 AAAAA 긴 제목 .* 아라카와 소라#新川空\(B87\(F컵\)-W57-H86\)$/);
        }
    });

    it('이미 정리한 이름은 품번 앞의 표시를 허용한다', () => {
        expect(nameProblem('FRD-008', '[삭제]frd-008 제목', true)).toBe('');
        expect(nameProblem('FRD-008', '제목', true)).not.toBe('');
        expect(nameProblem('FRD-008', 'FRD-008 ../제목', true)).not.toBe('');
    });
});

describe('titleBody', () => {
    it.each([
        [{ id: 'START-389', title: 'START-389 一人旅 新川空 あらかわそら', actresses: ['新川空'] }, '一人旅'],
        [{ id: 'SSIS-001', title: 'SSIS-001 3日間。 葵つかさ 乙白さやか', actresses: ['葵つかさ（別名）', '乙白さやか'] }, '3日間。'],
        [{ id: 'SSIS-001', title: '葵つかさの休日', actresses: ['葵つかさ'] }, '葵つかさの休日'],
        [{ id: 'FC2-PPV-4445826', title: 'FC2-PPV-4445826', actresses: [] }, ''],
        [{ id: '529STCV-396', title: 'STCV-396 【白GAL】', actresses: [] }, '【白GAL】'],
        [{ id: 'STCV-396', title: '529STCV-396 【白GAL】', actresses: [] }, '【白GAL】'],
    ])('품번과 끝의 배우명을 뗀다: %o', (data, body) => expect(titleBody(data)).toBe(body));

    it('한국어 제목은 번역하지 않는다', () => {
        expect(isKorean('메치 카바 iDolafluight')).toBe(true);
        expect(isKorean('一人旅')).toBe(false);
    });
});

describe('refreshName', () => {
    const people = [{ ja: '新川空', ko: '아라카와 소라', sizes: 'B87-W57-H86' }, { ja: '葵', ko: '아오이', sizes: 'B88-W58-H86' }, { ja: 'AIKA', ko: '아이카', sizes: '' }];
    const [sora, aoi] = people;
    const name = (folder, values) => refreshName(folder, 'SSIS-001', { people, ...values }).name;

    it('제목과 평가는 두고 배우 정보만 새 값으로 바꾼다', () => {
        expect(name('[삭제] SSIS-001 AAA 지난 여행 아오이#葵(B80-W50-H80) 메모', { actress: aoi })).toBe('[삭제] SSIS-001 AAA 지난 여행 아오이#葵(B88-W58-H86) 메모');
        expect(name('SSIS-001 지난 여행 아오이#葵(B80-W50-H80)', { actress: sora })).toBe('SSIS-001 지난 여행 아라카와 소라#新川空(B87-W57-H86)');
        expect(name('SSIS-001 지난 여행', { actress: sora })).toBe('SSIS-001 지난 여행 아라카와 소라#新川空(B87-W57-H86)');
        expect(name('SSIS-001 지난 여행 아이카#AIKA(B80-W50-H80)', { actress: people[2] })).toBe('SSIS-001 지난 여행 아이카#AIKA(B80-W50-H80)');
    });

    it('새 제목을 주면 제목만 바꾸고, 없던 제목은 넣는다', () => {
        expect(name('[삭제]ssis-001 AAA 지난 여행 아오이#葵(B88-W58-H86)', { titleKo: '새 제목? 아오이', actress: aoi })).toBe('[삭제]ssis-001 AAA 새 제목 아오이#葵(B88-W58-H86)');
        expect(name('SSIS-001 아오이#葵', { titleKo: '새 제목', actress: aoi })).toBe('SSIS-001 새 제목 아오이#葵(B88-W58-H86)');
    });

    it('배우가 여럿이면 바꾸지 않고 각자의 쓰리사이즈만 맞춘다', () => {
        expect(name('SSIS-001 여행 아오이#葵 아라카와 소라#新川空(B80-W50-H80)', { actress: sora })).toBe('SSIS-001 여행 아오이#葵(B88-W58-H86) 아라카와 소라#新川空(B87-W57-H86)');
    });

    it('배우를 주지 않으면 제목만 바꾼다', () => {
        const only = (folder) => refreshName(folder, 'SSIS-001', { titleKo: '새 제목', people });
        expect(only('SSIS-001 AAA 감● 여행 아오이#葵(B80-W50-H80)')).toEqual({ name: 'SSIS-001 AAA 새 제목 아오이#葵(B80-W50-H80)', notes: [] });
        expect(refreshName('SSIS-001 감● 아오이#葵', 'SSIS-001', { titleKo: '새 제목 葵 아오이', people }).name).toBe('SSIS-001 새 제목 아오이#葵');
        expect(only('SSIS-001 감● 여행')).toEqual({ name: 'SSIS-001 새 제목', notes: [] });
        expect(only('SSIS-001 감● AAA 여행 아오이#葵')).toEqual({ name: 'SSIS-001 감● AAA 여행 아오이#葵', notes: ['제목 사이에 평가가 있어 제목은 그대로 둠'] });
        expect(only('SSIS-001 감● 여행 모르는 배우#誰').name).toBe('SSIS-001 감● 여행 모르는 배우#誰');
    });

    it('고칠 위치를 알 수 없으면 그대로 두고 이유를 알린다', () => {
        expect(refreshName('SSIS-001 지난 AAA 여행 다른이름#葵', 'SSIS-001', { titleKo: '새 제목', actress: aoi, people }))
            .toEqual({ name: 'SSIS-001 지난 AAA 여행 다른이름#葵', notes: ['배우 자료에 葵의 한국어명이 없거나 달라 제목은 그대로 둠', '폴더명의 葵 한국어명이 등록된 이름과 달라 그대로 둠'] });
    });
});
