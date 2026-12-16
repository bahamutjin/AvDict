import { expect, it } from 'vitest';
import { parseKskList, parseKskPost, parseSizes, snsLinks } from '../web/ksk.js';

const page = (title, body, section = '신인 데뷔') => `<html><head>
    <meta property="article:published_time" content="2026-11-30T20:00:00+09:00">
    <meta property="article:section" content="${section}">
    <meta property="og:image" content="https://blog.kskjapan-store.com/wp-content/uploads/a.png"></head>
    <body><article><h1>${title}</h1><div class="entry-content">${body}</div></article></body></html>`;

it('쓰리사이즈를 배우 정보와 같은 형식으로 바꾼다', () => {
    expect(parseSizes('신장 167cm / B103(K)-W67-H90')).toBe('B103(K컵)-W67-H90');
    expect(parseSizes('B83-W57-H82')).toBe('B83-W57-H82');
    expect(parseSizes('B92(G)-W56')).toBe('');
});

it('본인 SNS 계정만 남기고 게시물·공유 주소는 버린다', () => {
    const text = 'SNS: X(메인) @a_b(https://x.com/a_b) / X(서브) @c(https://x.com/c) / Instagram @d.e(https://www.instagram.com/d.e/) '
        + '/ TikTok @f(https://www.tiktok.com/@f) 본인 X(https://x.com/a_b/status/1) https://www.instagram.com/p/XYZ/ '
        + 'https://x.com/intent/tweet?text=1 공식 블로그(https://g.blog.jp/)';
    expect(snsLinks(text)).toEqual([
        { kind: 'X', account: 'a_b', url: 'https://x.com/a_b', role: '메인' },
        { kind: 'X', account: 'c', url: 'https://x.com/c', role: '서브' },
        { kind: 'Instagram', account: 'd.e', url: 'https://www.instagram.com/d.e', role: '' },
        { kind: 'TikTok', account: 'f', url: 'https://www.tiktok.com/@f', role: '' },
        { kind: '블로그', account: 'g.blog.jp', url: 'https://g.blog.jp', role: '' },
    ]);
});

it('단독 글은 제목의 배우와 프로필 줄을 읽는다', () => {
    const post = parseKskPost(page('키즈키 아마네(希月あまね/Amane Kizuki): IdeaPocket 신인', `
        <p>데뷔: 2026년 10월 2일 공개 시작, 10월 6일 발매레이블: IdeaPocket(「FIRST IMPRESSION」 194) 소속사: T-Powers생년월일: 2001년 8월 16일(데뷔 당시 25세) 출신지: 가나가와현 혈액형: O형프로필: 167cm / B103(K)-W67-H90취미: 영화 감상</p>
        <p>SNS: X @Kizukiamane(https://x.com/Kizukiamane)</p><p>데뷔작은 IPZZ-123이다.</p>`, '스포트라이트'));
    expect(post).toMatchObject({ date: '2026-11-30', category: '스포트라이트', codes: ['IPZZ-123'] });
    expect(post.actors).toEqual([{
        ko: '키즈키 아마네', ja: '希月あまね', roman: 'Amane Kizuki', debut: '2026-10-02', label: 'IdeaPocket', agency: 'T-Powers',
        birth: '2001-08-16', home: '가나가와현', height: '167cm', sizes: 'B103(K컵)-W67-H90',
        sns: [{ kind: 'X', account: 'Kizukiamane', url: 'https://x.com/Kizukiamane', role: '' }], tweets: [],
    }]);
});

it('총정리는 공개일 아래 배우마다, 여러 명이면 이름으로 시작하는 문단만 그 배우의 것으로 읽는다', () => {
    const post = parseKskPost(page('2026년 11월 데뷔 신인 총정리', `
        <h2>들어가며</h2><p>소속사는 LINX.</p>
        <h2>11월 5일 공개</h2>
        <h3>마시로 유리네(茉白ゆりね/Yurine Mashiro)・사가라 치나(相楽ちな/China Sagara)</h3>
        <p>같은 날 데뷔했다.</p>
        <p>마시로 유리네: 소속사는 Rhythm Promotion(리듬 프로모션). 2000년 3월 4일생, 도쿄도 출신, 신장 154cm, B105(K)-W64-H95.</p>
        <p>사가라 치나: 소속사는 LINX였습니다. 신장 161cm.</p>
        <p>사가라 치나 게시물: 본인 X(https://x.com/china/status/1) 계정 https://x.com/china_s</p>`));
    expect(post.actors.map(actor => actor.tweets)).toEqual([[], ['1']]);
    expect(post.actors.map(({ ko, debut, agency, birth, home, height, sizes, sns }) => ({ ko, debut, agency, birth, home, height, sizes, sns: sns.length })))
        .toEqual([
            { ko: '마시로 유리네', debut: '2026-11-05', agency: 'Rhythm Promotion', birth: '2000-03-04', home: '도쿄도', height: '154cm', sizes: 'B105(K컵)-W64-H95', sns: 0 },
            { ko: '사가라 치나', debut: '2026-11-05', agency: 'LINX', birth: '', home: '', height: '161cm', sizes: '', sns: 1 },
        ]);
});

it('랭킹은 순위 제목의 소속사와 연도만 있는 데뷔를 읽는다', () => {
    const post = parseKskPost(page('데뷔가 오래된 배우 랭킹 2026', `
        <h2>랭킹 개요</h2><p>소개</p>
        <h2>1위: 카자마 유미(風間ゆみ・鈴川ちか/Yumi Kazama) (캡슐 에이전시 소속)</h2>
        <p>데뷔: 1997년 커리어: 약 29년생년월일: 1979년 2월 22일 출신지: 도쿄도(제3자 프로필)</p>`, '랭킹'));
    expect(post.actors[0]).toMatchObject({ ja: '風間ゆみ', debut: '1997', agency: '캡슐 에이전시', birth: '1979-02-22', home: '도쿄도' });
});

it('목록에서 그 분류의 글과 마지막 페이지를 읽는다', () => {
    const html = `<a href="https://blog.kskjapan-store.com/ko/rankings-ko/a-ko/">a</a>
        <a href="https://blog.kskjapan-store.com/ko/newcomers-ko/b-ko/">b</a>
        <a href="https://blog.kskjapan-store.com/ko/category/rankings-ko/page/2/">2</a>`;
    expect(parseKskList(html, 'https://blog.kskjapan-store.com/ko/category/rankings-ko/'))
        .toEqual({ urls: ['https://blog.kskjapan-store.com/ko/rankings-ko/a-ko/'], lastPage: 2 });
    expect(() => parseKskList(html, 'https://blog.kskjapan-store.com/ko/rankings-ko/a-ko/')).toThrow(/분류/);
});
