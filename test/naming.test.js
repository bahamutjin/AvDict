import { describe, it, expect } from 'vitest';
import { newName, skipReason } from '../web/naming.js';
import { isKorean, titleBody } from '../web/titles.js';

describe('skipReason', () => {
    it.each([
        ['PRED-742 AAAAA', '평가 있음'],
        ['[삭제] START-257', '평가 있음'],
        ['MIDA-493 AAAAA(젖꼭지) 이노우에 모모', '평가 있음'],
        ['PFES-083 출장지에서 집중호우 츠키노에 스이#月野江すい(B85(E컵)-W55-H83)', '한글 제목 있음'],
        ['PFES-083 출장지에서'.normalize('NFD'), '한글 제목 있음'],
        ['START-389', ''],
        ['AA-123', ''],
        ['SNOS-125ch', ''],
        ['NTK-615 동영상을 무료 시청', ''],
        ['ABW-241 働く痴女系お姉さん vol.18', ''],
        ['START-389 아라카와 소라#新川空(B87(F컵)-W57-H86)', ''],
    ])('%s → %s', (folder, reason) => expect(skipReason(folder)).toBe(reason));
});

describe('newName', () => {
    const actress = { ja: '新川空', ko: '아라카와 소라', sizes: 'B87(F컵)-W57-H86' };

    it('품번, 제목, 배우 순서로 만들고 금지 문자와 겹치는 배우명을 뺀다', () => {
        expect(newName('START-389', '혼자 떠난 여행? 아라카와 소라', actress)).toBe('START-389 혼자 떠난 여행 아라카와 소라#新川空(B87(F컵)-W57-H86)');
        expect(newName('START-389', '여행', { ...actress, sizes: '' })).toBe('START-389 여행 아라카와 소라#新川空');
        expect(newName('START-389', '여행', { ja: '新川空', ko: '' })).toBe('START-389 여행');
        expect(newName('START-389', '', undefined)).toBe('');
    });

    it('240바이트를 넘으면 제목만 줄인다', () => {
        const name = newName('START-389', '아주긴제목'.repeat(40), actress);
        expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(240);
        expect(name).toMatch(/^START-389 아주긴제목.* 아라카와 소라#新川空\(B87\(F컵\)-W57-H86\)$/);
    });
});

describe('titleBody', () => {
    it.each([
        [{ id: 'START-389', title: 'START-389 一人旅 新川空 あらかわそら', actresses: ['新川空'] }, '一人旅'],
        [{ id: 'SSIS-001', title: 'SSIS-001 3日間。 葵つかさ 乙白さやか', actresses: ['葵つかさ（別名）', '乙白さやか'] }, '3日間。'],
        [{ id: 'SSIS-001', title: '葵つかさの休日', actresses: ['葵つかさ'] }, '葵つかさの休日'],
        [{ id: 'FC2-PPV-4445826', title: 'FC2-PPV-4445826', actresses: [] }, ''],
    ])('품번과 끝의 배우명을 뗀다: %o', (data, body) => expect(titleBody(data)).toBe(body));

    it('한국어 제목은 번역하지 않는다', () => {
        expect(isKorean('메치 카바 iDolafluight')).toBe(true);
        expect(isKorean('一人旅')).toBe(false);
    });
});
