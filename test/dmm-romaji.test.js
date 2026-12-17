import { describe, expect, it } from 'vitest';
import { dmmCandidates, hangulToDmm, hepburnToDmm, kanaToDmm, shorten, splitByKo } from '../web/dmm-romaji.js';

describe('FANZA 사진 이름(훈령식)', () => {
    it('가나를 훈령식으로 바꾼다', () => {
        expect(kanaToDmm('たかはししょうこ')).toBe('takahasisyouko');
        expect(kanaToDmm('ふじもり')).toBe('huzimori');
        expect(kanaToDmm('ハットリ')).toBe('hattori');
        expect(kanaToDmm('つつみ')).toBe('tutumi');
    });
    it('한국어명을 훈령식 후보로 바꾼다', () => {
        expect(hangulToDmm('후지모리')).toEqual(['huzimori']);
        expect(hangulToDmm('난조')).toEqual(['nanzo', 'nanzyo']);
        expect(hangulToDmm('핫토리')).toEqual(['hattori']);
        expect(hangulToDmm('Abc')).toEqual([]);
    });
    it('헵번식을 훈령식으로 바꾼다', () => {
        expect(hepburnToDmm('Takahashi')).toBe('takahasi');
        expect(hepburnToDmm('Shōko')).toBe('syouko');
        expect(hepburnToDmm('Fujimori')).toBe('huzimori');
    });
    it('장음을 줄인다', () => expect(shorten('satouyuumi')).toBe('satoyumi'));
    it('가나 읽기를 한국어명 띄어쓰기로 나눈다', () => {
        expect(splitByKo('さとうゆうみ', '사토 유미')).toEqual(['さとう', 'ゆうみ']);
        expect(splitByKo('くろさわななみ', '쿠로사와 나나미')).toEqual(['くろさわ', 'ななみ']);
        expect(splitByKo('くろさわななみ', '다른 이름')).toBeNull();
    });
    it('후보는 가나 읽기를 먼저, 장음을 하나씩 넣은 것을 뒤에 둔다', () => {
        expect(dmmCandidates({ ja: '佐藤ゆうみ', reading: 'さとうゆうみ', ko: '사토 유미' }).map((c) => c.name))
            .toEqual(['satou_yuumi', 'sato_yumi', 'sato_yuumi', 'satou_yumi']);
        expect(dmmCandidates({ ja: '高橋しょう子', ko: '타카하시 쇼코' }).map((c) => c.name).slice(0, 2))
            .toEqual(['takahasi_syoko', 'takahasi_syouko']);
        expect(dmmCandidates({ ja: '麻生希', ko: '아소 노조미' }).map((c) => c.name).slice(0, 2)).toEqual(['aso_nozomi', 'asou_nozomi']);
        expect(dmmCandidates({ ja: 'ここみ', ko: '코코미' })).toEqual([]);
    });
});
