import { expect, it, vi } from 'vitest';
import { extractCodes, parseKoneList, parseKonePost, unpadCode } from '../web/kone.js';
import { LoginRequired } from '../web/login.js';

const url = 'https://kone.gg/s/pornvideo?q=title%3Altx&p=3';
const saved = '<a href="/saved">저장</a>';
const row = (id, category, title, time) => `
    <a class="group/article relative block" href="https://kone.gg/s/pornvideo/${id.repeat(22)}?q=ltx">
        <div class="hidden md:block"><div title="${title}" class="md:grid grid-cols-[4rem_minmax(0,1fr)_6rem_4.5rem_3.5rem_3.5rem]">
            <div>${category}</div><div><!--[0--><span class="overflow-hidden text-nowrap text-ellipsis">${title}</span> [3]</div>
            <div>cookoo</div><div>${time}</div><div>3,489</div><div>0</div>
        </div></div><div class="md:hidden">모바일 사본</div>
    </a>`;

it('데스크톱 목록에서 공지, 품번, 한국 날짜와 마지막 페이지를 읽는다', () => {
    vi.useFakeTimers();
    try {
        vi.setSystemTime(new Date('2026-01-01T15:57:00Z'));
        const title = '(복구요청)LTX 모파 MIDE 594 + STARS-147 / 14.8GB';
        const result = parseKoneList(saved + row('a', '🔔공지', '안내', '24.05.03')
            + row('b', '🙏요청', title, '00:57') + row('c', 'AV', '[ltx] KTB-104 [7.95GB]', '12.31')
            + row('d', 'AV', 'SSIS-924', '12. 16.') + row('e', 'AV', 'STAR-561', '25. 1. 2.') + row('f', 'AV', 'XVSR-859', '2024. 03. 04.')
            + '<a href="/s/pornvideo?q=title%3Altx&p=5">5</a><a href="/s/pornvideo?q=title%3Altx&p=31">31</a>', url);
        expect(result).toMatchObject({ loggedIn: true, lastPage: 31, posts: [
            { notice: true, date: '2024-05-03' },
            { title, notice: false, time: '00:57', date: '2026-01-02', author: 'cookoo', views: '3,489',
                likes: '0', comments: '3', codes: ['MIDE-594', 'STARS-147'], url: 'https://kone.gg/s/pornvideo/' + 'b'.repeat(22) },
            { codes: ['KTB-104'], ltx: true, date: '2025-12-31' },
            { time: '12. 16.', date: '2025-12-16' },
            { date: '2025-01-02' },
            { date: '2024-03-04' },
        ] });
    } finally {
        vi.useRealTimers();
    }
});

it('로그아웃 상태에서 목록도 없어야 로그인을 요청한다', () => {
    expect(() => parseKoneList('<a href="/account/signin">로그인</a>', url)).toThrow(LoginRequired);
    expect(parseKoneList(saved, url)).toEqual({ loggedIn: true, lastPage: 3, posts: [] });
    expect(parseKoneList(row('d', 'AV', 'SSIS924', '01.01'), url)).toMatchObject({
        loggedIn: false, posts: [{ codes: ['SSIS-924'] }],
    });
});

it('글 머리와 본문 이미지만 읽고 공유 링크와 중복 이미지는 버린다', () => {
    vi.useFakeTimers();
    try {
        vi.setSystemTime(new Date('2026-12-17T00:00:00Z'));
        const post = parseKonePost(`<article><header><h1>PRED-153</h1><span class="author">cookoo</span>
            <time>12. 16. 20:09</time><span class="category">AV</span><span class="views">10944</span>
            <span class="likes">11</span><span class="comments">0</span></header>
            <div class="article-body"><img class="rounded-full" src="https://gimel.mittere.io/a">
            <img class="object-cover h-full w-full" src="https://gimel.mittere.io/b">
            <img src="https://gimel.mittere.io/c?v=1"><img src="//gimel.mittere.io/c?v=2">
            <img src="https://example.org/d">aHR0cHM6Ly9leGFtcGxlLm9yZw==</div></article>`);
        expect(post).toEqual({
            title: 'PRED-153', author: 'cookoo', category: 'AV', date: '2026-12-16 20:09',
            views: '10944', likes: '11', comments: '0', images: ['https://gimel.mittere.io/c?v=1'], expires: '',
        });
        expect(JSON.stringify(post)).not.toContain('aHR0cHM6');
    } finally {
        vi.useRealTimers();
    }
});

it('article이 없으면 main의 본문(article-prose)에서 이미지를 읽고 아래 목록의 썸네일은 버린다', () => {
    const post = parseKonePost(`<main><header><h1>[LTX] PRED-153</h1></header>
        <div class="article-prose"><div class="tiptap"><img src="https://gimel.mittere.io/body?v=1"></div></div>
        <a class="group/article" href="/s/pornvideo/x"><img class="max-h-40" src="https://gimel.mittere.io/thumb"></a></main>`);
    expect(post.images).toEqual(['https://gimel.mittere.io/body?v=1']);
});

it('공유 글의 기간으로 만료일을 계산하고, 공유 글이 아니거나 기간이 없으면 비운다', () => {
    vi.useFakeTimers();
    try {
        vi.setSystemTime(new Date('2026-12-17T00:00:00Z'));
        const code = 'A'.repeat(68);
        const expires = body => parseKonePost(`<main><header><h1>제목</h1><time>12. 16. 20:09</time></header>
            <div class="article-prose">${body}</div></main>`).expires;
        expect(expires(`<p>1 테라 30일간 입니다</p><p>${code}</p>`)).toBe('2027-01-15');
        expect(expires(`<p>1</p><p>14일ㅍㅍ</p>${code}`)).toBe('2026-12-30');
        expect(expires(`<p>${code}</p>ㄱㄱ 30ㅂㅂ`)).toBe('2027-01-15');
        expect(expires(`<p>${code}</p>공유기간 2일`)).toBe('2026-12-18');
        expect(expires(`<p>${code}</p>12월 8일에 올린 글, 3일 전 작품`)).toBe('');
        expect(expires(`<p>${code}</p>`)).toBe('');
        expect(expires('<p>작업에 3일 걸림</p>')).toBe('');
    } finally {
        vi.useRealTimers();
    }
});

it('지워진 코네 글은 로그인 필요가 아니라 없는 글 오류', () => {
    const html = '<html><body><main><h1></h1><p>게시글을 찾을 수 없습니다</p></main></body></html>';
    expect(() => parseKonePost(html)).toThrow('삭제되었거나 없는 글');
});

it('품번 바로 뒤의 v 한 글자(LTX 영상 표시)는 받고, 낱말·버전·용량은 품번으로 읽지 않는다', () => {
    expect(extractCodes('LTX모파 START-630v 미나모 자막파일포함(9.9GB)')).toEqual(['START-630']);
    expect(extractCodes('LTX모파 START-498v 아오조라 히카리')).toEqual(['START-498']);
    expect(extractCodes('IPX-123vol 테스트')).toEqual([]);
    expect(extractCodes('ABC-123v2 테스트')).toEqual([]);
    expect(extractCodes('Ltx 모파 줄리아 모음 v45 344gb julia')).toEqual([]);
    expect(extractCodes('LTX MEYD-607 [4.27GB]')).toEqual(['MEYD-607']);
});

it('앞 숫자 접두 품번: 하이픈·공백으로 나뉜 꼴은 숫자 3자리까지, 붙여 쓴 cid 꼴은 예전처럼 접두를 뗀다', () => {
    expect(extractCodes('[삭제] 300NTK-387 아야노 퍼플')).toEqual(['300NTK-387']);
    expect(extractCodes('세나 히카리 FC2PPV-2714057(726ANKK-009) 리뉴얼')).toEqual(['FC2-PPV-2714057', '726ANKK-009']);
    expect(extractCodes('259LUXU 1497 사장')).toEqual(['259LUXU-1497']);
    expect(extractCodes('118abp00123')).toEqual(['ABP-123']);
    expect(extractCodes('20240510SSIS-001 1080SSIS-002')).toEqual(['SSIS-001', 'SSIS-002']);
    expect(extractCodes('500GB 123 모음')).toEqual([]);
});

it('5자리 0 채움 품번만 0을 떼어 최소 3자리로 맞춘다', () => {
    expect(['SNOS-00299', 'DWD-00006', 'SAVR-01253', '300NTK-00387'].map(unpadCode)).toEqual(['SNOS-299', 'DWD-006', 'SAVR-1253', '300NTK-387']);
    for (const code of ['HODV-21878', 'SSIS-001', 'ABC-0123', 'FC2-PPV-01234', 'FC2-PPV-1234567']) expect(unpadCode(code)).toBe(code);
    expect(extractCodes('SONE-00991 / SONE 991 / HODV-21878')).toEqual(['SONE-991', 'HODV-21878']);
});
