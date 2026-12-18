import { afterEach, expect, it, vi } from 'vitest';
import { findActressesOnWiki } from '../web/avwiki.js';

const page = code => `<article class="archive-list"><ul class="post-meta"><li>${code}</li></ul><div class="actress-name"><a># 綾乃パープル</a></div></article>`;

afterEach(() => vi.unstubAllGlobals());

it('av-wiki: 앞 숫자 접두가 어느 쪽에 붙어 있어도 같은 품번으로 본다', async () => {
    for (const [site, code] of [['300NTK-387', 'NTK-387'], ['300NTK-387', '300NTK-387'], ['NTK-387', '300NTK-387']]) {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => page(site) })));
        expect(await findActressesOnWiki(code)).toEqual(['綾乃パープル']);
    }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => page('300NTK-388') })));
    expect(await findActressesOnWiki('300NTK-387')).toEqual([]);
});
