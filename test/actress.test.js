import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/fetcher.js', () => ({ search: vi.fn() }));

import { search } from '../lib/fetcher.js';
import { leadActresses, searchLeadActresses } from '../lib/actress.js';

describe('leadActresses', () => {
    it.each([
        ['标题中的多位女优都是主演', '3日間。 葵つかさ 乙白さやか', ['葵つかさ', '乙白さやか', '別の人'], ['葵つかさ', '乙白さやか']],
        ['去掉敬称后匹配标题', '【神乳】河合あすなAV監督', ['河合あすなさん'], ['河合あすな']],
        ['忽略空格和别名', '作品 新川 空', ['他の人', '新川空（別名）'], ['新川空']],
        ['标题中没有女优时取第一位', '総集編', ['A子', 'B子'], ['A子']],
        ['没有女优', '作品', [], []],
    ])('%s', (_, title, actresses, expected) => expect(leadActresses({ title, actresses })).toEqual(expected));
});

describe('searchLeadActresses', () => {
    beforeEach(() => { search.mockReset(); });   // 返回值会被 vitest 当作清理函数执行，需用花括号

    it('女优为空或访问失败时查询下一个数据源，不使用 NJAV', async () => {
        search.mockResolvedValueOnce({ title: '', actresses: [] })
            .mockRejectedValueOnce(new Error('login required'))
            .mockResolvedValueOnce({ title: '新川空', actresses: ['新川空'] });

        expect(await searchLeadActresses('START-389')).toEqual(['新川空']);
        expect(search.mock.calls.map(call => call[2])).toEqual(['javbus', 'javdb', 'javlibrary']);
    });

    it('未收录返回空数组，全部无法访问时抛出异常', async () => {
        search.mockResolvedValue(null);
        expect(await searchLeadActresses('ZZZZ-99999')).toEqual([]);
        search.mockRejectedValue(new Error('HTTP 403'));
        await expect(searchLeadActresses('ZZZZ-99999')).rejects.toThrow('HTTP 403');
    });
});
