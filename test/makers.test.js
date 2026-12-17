import { describe, it, expect } from 'vitest';
import { MAKERS, normalizeMaker, groupMakers } from '../web/makers.js';

// 피드에서 실제로 긁어온 제작사 값과 건수(98개).
const ACTUAL = [
    ['마돈나', 97],
    ['무디즈', 95],
    ['S1 넘버원 스타일', 90],
    ['아이디어 포켓', 69],
    ['SOD크리에이트', 39],
    ['S1 NO.1 STYLE', 37],
    ['DAHLIA', 34],
    ['카와이', 25],
    ['E-BODY', 22],
    ['어태커즈', 20],
    ['MADONNA', 19],
    ['프레스티지', 18],
    ['IDEAPOCKET', 17],
    ['프리미엄', 14],
    ['다슷!', 13],
    ['TAMEIKE', 13],
    ['FALENO', 13],
    ['혼나카', 11],
    ['Madonna', 11],
    ['FALENO / FALENO star', 11],
    ['MOODYZ', 10],
    ['타메이케', 9],
    ['MUTEKI', 8],
    ['센터 빌리지', 7],
    ['무디즈 / MOODYZ DIVA', 6],
    ['kawaii*', 6],
    ['PRESTIGE', 6],
    ['팔레노', 5],
    ['아이디어포켓', 5],
    ['나가에스타일', 5],
    ['SOD Create', 5],
    ['Fitch', 5],
    ['타카라 영상', 4],
    ['치녀 헤븐', 4],
    ['글로리퀘스트', 4],
    ['SOD', 4],
    ['ROYAL', 4],
    ['MARRION', 4],
    ['플라넷플라스', 3],
    ['프레스티지 / ABSOLUTELY FANTASIA', 3],
    ['타메이케고로', 3],
    ['카와이(kawaii)', 3],
    ['완즈 팩토리', 3],
    ['VENUS', 3],
    ['JET 영상', 3],
    ['IDEA POCKET', 3],
    ['DEEP’S', 3],
    ['Alice Japan', 3],
    ['프리미엄 / 에레간스', 2],
    ['타메이케 고로', 2],
    ['옵파이', 2],
    ['무디즈(MOODIZ)', 2],
    ['드림 티켓', 2],
    ['h.m.p', 2],
    ['SOD크리에이트 / SOD star', 2],
    ['SHIGEKI', 2],
    ['S1 No.1 Style', 2],
    ['S1', 2],
    ['PRIMIUM', 2],
    ['FALENO TUBE', 2],
    ['CANDY', 2],
    ['피치', 1],
    ['프리미엄 / プレミアムステージ', 1],
    ['프리미엄 / プレミアムな人妻たち', 1],
    ['카루마', 1],
    ['치녀 헤븐 / おっぱい祭り', 1],
    ['아이디어 포켓 / 티슈', 1],
    ['뿌라무', 1],
    ['무디즈 / 만키츠', 1],
    ['무디즈 / きれいなお姉さんは好きですか', 1],
    ['무디즈 / MOODYZ HARD', 1],
    ['모모타로 영상 출판', 1],
    ['맥싱', 1],
    ['마돈나 / MONROE', 1],
    ['마더', 1],
    ['딥스', 1],
    ['게인코포레이션', 1],
    ['青春リクリエイター', 1],
    ['素人CLOVER', 1],
    ['本中', 1],
    ['ラハイナ東海', 1],
    ['なまなま', 1],
    ['SOD 크리에이트', 1],
    ['SOD CTEATE', 1],
    ['SOD CREATE', 1],
    ['S1 넘버원스타일', 1],
    ['S1 NO.1 STYLE / おっぱい祭り', 1],
    ['ROOKIE', 1],
    ['PREMIUM', 1],
    ['OPPAI', 1],
    ['MAX-A', 1],
    ['KUKI', 1],
    ['JIMMY SCANDAL', 1],
    ['Hsoda', 1],
    ['First Star', 1],
    ['FALENO star', 1],
    ['DOC', 1],
    ['BeFree', 1],
];

// 확인 필요: 다른 회사일 수 있어 일부러 묶지 않은 이름.
// - 'SOD': SOD Create인지, SOD 그룹의 다른 레이블(SOD star 등)인지 원문만으로 알 수 없다.
// - '피치': Fitch(ファイチ)의 한국어 표기로 보이지만 Peach 등 다른 곳일 수 있다.
const NEEDS_REVIEW = ['SOD', '피치'];

describe('normalizeMaker', () => {
    it('한국어·영문·대소문자·공백 차이를 같은 대표 이름으로 묶는다', () => {
        for (const raw of ['S1 넘버원 스타일', 'S1 넘버원스타일', 'S1 NO.1 STYLE', 'S1 No.1 Style', 'S1']) {
            expect(normalizeMaker(raw).maker).toBe('S1 NO.1 STYLE');
        }
        for (const raw of ['마돈나', 'MADONNA', 'Madonna']) expect(normalizeMaker(raw).maker).toBe('Madonna');
        for (const raw of ['아이디어 포켓', '아이디어포켓', 'IDEAPOCKET', 'IDEA POCKET']) {
            expect(normalizeMaker(raw).maker).toBe('IDEA POCKET');
        }
        for (const raw of ['SOD크리에이트', 'SOD 크리에이트', 'SOD Create', 'SOD CREATE', 'SOD CTEATE']) {
            expect(normalizeMaker(raw).maker).toBe('SOD Create');
        }
    });

    it('전각 문자와 NFD 한글도 같게 본다', () => {
        expect(normalizeMaker('ＭＯＯＤＹＺ').maker).toBe('MOODYZ');
        expect(normalizeMaker('무디즈'.normalize('NFD')).maker).toBe('MOODYZ');
        expect(normalizeMaker('DEEP’S').maker).toBe("DEEP'S");
    });

    it("'제작 / 레이블'은 앞을 제작사, 뒤를 레이블로 나눈다", () => {
        expect(normalizeMaker('S1 / S1 NO.1 STYLE')).toEqual({
            maker: 'S1 NO.1 STYLE', label: 'S1 NO.1 STYLE', raw: 'S1 / S1 NO.1 STYLE', known: true,
        });
        expect(normalizeMaker('무디즈 / MOODYZ DIVA')).toMatchObject({ maker: 'MOODYZ', label: 'MOODYZ DIVA' });
        expect(normalizeMaker('프레스티지 / ABSOLUTELY FANTASIA')).toMatchObject({ maker: 'PRESTIGE', label: 'ABSOLUTELY FANTASIA' });
    });

    it('괄호 표기는 괄호 밖이나 안 중 아는 쪽으로 찾는다', () => {
        expect(normalizeMaker('카와이(kawaii)').maker).toBe('kawaii*');
        expect(normalizeMaker('무디즈(MOODIZ)').maker).toBe('MOODYZ');
    });

    it('레이블 이름만 있으면 상위 제작사로 묶고 레이블을 채운다', () => {
        expect(normalizeMaker('FALENO star')).toMatchObject({ maker: 'FALENO', label: 'FALENO star', known: true });
        expect(normalizeMaker('FALENO TUBE')).toMatchObject({ maker: 'FALENO', label: 'FALENO TUBE', known: true });
    });

    it('모르는 이름은 정리한 원문을 그대로 두고 known: false', () => {
        expect(normalizeMaker('  없는   회사 ')).toEqual({ maker: '없는 회사', label: '', raw: '  없는   회사 ', known: false });
        expect(normalizeMaker('')).toMatchObject({ maker: '', known: false });
        expect(normalizeMaker(null)).toMatchObject({ maker: '', known: false });
    });

    it('대표 이름은 모두 자기 자신으로 찾아진다', () => {
        for (const m of MAKERS) expect(normalizeMaker(m.name).maker).toBe(m.name);
    });
});

describe('실제 목록', () => {
    it('확인 필요한 이름을 빼고 모두 known이다', () => {
        const unknown = ACTUAL.map(([n]) => n).filter((n) => !normalizeMaker(n).known);
        expect(unknown.sort()).toEqual([...NEEDS_REVIEW].sort());
    });
});

describe('groupMakers', () => {
    it('대표 이름별로 건수를 합치고 모르는 이름을 따로 모은다', () => {
        const { groups, unknown } = groupMakers(ACTUAL.map(([name, count]) => ({ name, count })));
        const byName = Object.fromEntries(groups.map((g) => [g.maker, g]));
        expect(byName.Madonna.count).toBe(97 + 19 + 11 + 1);
        expect(byName.MOODYZ.count).toBe(95 + 10 + 6 + 2 + 1 + 1 + 1);
        expect(groups[0].maker).toBe('S1 NO.1 STYLE');
        expect(unknown).toEqual([{ name: 'SOD', count: 4 }, { name: '피치', count: 1 }]);
        const total = ACTUAL.reduce((s, [, c]) => s + c, 0);
        expect(groups.reduce((s, g) => s + g.count, 0) + 5).toBe(total);
    });
});
