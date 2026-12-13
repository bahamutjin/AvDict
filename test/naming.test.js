import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fullName, nameProblem, newName, parsePhrases, skipReason, titleRoom } from '../web/naming.js';
import { isKorean, titleBody } from '../web/titles.js';

describe('skipReason', () => {
    const phrases = parsePhrases(readFileSync(new URL('../web/ignore_phrases.txt', import.meta.url), 'utf-8'));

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
        ['DDH-076 영상을 무료 시청', ''],
        ['DDH-076 무료 시청', ''],
        ['DDH-076 무료 시청하는 누나', '한글 제목 있음'],
        ['ABW-241 働く痴女系お姉さん vol.18', ''],
        [`ABW-241 ${'긴 제목 '.repeat(40)}`, ''],
        [`ABW-241 AAA ${'긴 제목 '.repeat(40)}`, '평가 있음'],
        ['START-389 아라카와 소라#新川空(B87(F컵)-W57-H86)', ''],
    ])('%s → %s', (folder, reason) => expect(skipReason(folder, phrases)).toBe(reason));

    it('문구 목록은 설명과 빈 줄을 빼고, 특수문자와 띄어쓰기 차이를 처리한다', () => {
        const custom = parsePhrases('\uFEFF# 설명\r\n\r\n 다운 \r\n[무료] 다운.com\r\n');
        expect(custom).toEqual(['[무료] 다운.com', '다운']);
        expect(skipReason('SSIS-001 [무료]다운.com', custom)).toBe('');
        expect(skipReason('SSIS-001 [무료] 다운xcom', custom)).toBe('한글 제목 있음');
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

    const isSafe = (name) => name.length <= 250 && Buffer.byteLength(name.normalize('NFD')) <= 500;

    it('제한 안에서는 제목을 줄이지 않는다', () => {
        const title = '긴 제목 '.repeat(15).trim();
        expect(newName('START-389', title, actress)).toContain(title);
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
        for (const name of [undefined, 'START-389', '../START-389 여행', 'START-389 ../../여행', 'START-389 여행.', 'START-389 여행?', `START-389 ${'가'.repeat(200)}`]) {
            expect(nameProblem('START-389', name)).not.toBe('');
        }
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
