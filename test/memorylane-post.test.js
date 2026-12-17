import { describe, expect, it } from 'vitest';
import { parseMemoryLanePost } from '../web/memorylane-post.js';

const IMG = 'https://i0.wp.com/memory-lane.co.kr/wp-content/uploads/2026/12';
const page = (section, title, body) => `<html><head>
<meta property="article:published_time" content="2026-12-07T13:58:07+09:00">
<meta property="og:image" content="${IMG}/og.webp"><meta property="article:section" content="${section}"></head>
<body><h1 class="entry-title">${title}</h1><div class="entry-content">
<div id="ez-toc-container"><p>빠르게 핵심만 보기</p><ul><li>목차</li></ul></div><p>머리말</p>
<aside class="javrel-box javrel-top"><ul><li>다른 글 ZZZ-999</li></ul></aside>
${body}
<aside class="javrel-box javrel-bottom"><ul><li>추천 글 ZZZ-998</li></ul></aside><p>맺음말</p></div></body></html>`;
const table = rows => `<table class="profile-table"><tbody>${Object.entries(rows).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</tbody></table>`;
const img = name => `<p><img src="${IMG}/${name}.webp?resize=550%2C781&amp;ssl=1"></p>`;

describe('parseMemoryLanePost', () => {
    it('배우추천: 프로필 표와 제목 아래 문단을 읽고 맺음말은 넣지 않는다', () => {
        const post = parseMemoryLanePost(page('배우추천', '신인 배우', `
            <h2>1위 이치카(Ichika, いち花)</h2>${img('ichika')}
            ${table({ 생년월일: '1995년 8월 18일', 신체사이즈: '162cm B92-W57-H87 H컵', 데뷔일: '2026년 2월 10일', '데뷔 품번': 'JUR-061(MADONNA)' })}
            <p>첫 문단</p><div class="code-block"><script>ad()</script></div><p>둘째 문단</p>
            <h2>오다쿠라 레이카(Reika Odakura, 小田倉れいか)</h2>
            ${table({ 생년월일: '1996년생', 신체사이즈: 'N컵' })}<p>소개</p>`));
        expect(post).toMatchObject({ title: '신인 배우', date: '2026-12-07', image: `${IMG}/og.webp`, category: '배우추천', codes: ['JUR-061'], works: [] });
        expect(post.actors).toEqual([
            {
                ko: '이치카', roman: 'Ichika', ja: 'いち花', birth: '1995-08-18', height: '162cm', sizes: 'B92(H컵)-W57-H87',
                debut: '2026-02-10', debutWork: 'JUR-061', image: `${IMG}/ichika.webp?ssl=1`, comment: '첫 문단\n둘째 문단',
            },
            {
                ko: '오다쿠라 레이카', roman: 'Reika Odakura', ja: '小田倉れいか', birth: '', height: '', sizes: '',
                debut: '', debutWork: '', image: '', comment: '소개',
            },
        ]);
        expect(post.text).toContain('맺음말');
        expect(post.text).not.toMatch(/목차|추천 글|ad\(\)/);
    });

    it('신인소개: 품번과 출시일을 데뷔작으로, 소개 칸을 comment로 읽는다', () => {
        const { actors, works, codes } = parseMemoryLanePost(page('신인소개', '1월 신인', `
            <h2>히이라기 리츠(Ritsu Hiiragi, 柊りつ)</h2>${img('mida-886')}
            ${table({ 품번: 'MIDA-886', 출시일: '2027.01.05', 프로필: '<ul><li>생년월일 : 2006년 6월 21일</li><li>신체사이즈 : 160cm B90-W52-H89 G컵</li></ul>', 소개: '소개 글<a href="#">MORE →</a>' })}`));
        expect(actors).toHaveLength(1);
        expect(actors[0]).toMatchObject({ birth: '2006-06-21', height: '160cm', sizes: 'B90(G컵)-W52-H89', debut: '2027-01-05', debutWork: 'MIDA-886', comment: '소개 글' });
        expect(works).toEqual([]);
        expect(codes).toEqual(['MIDA-886']);
    });

    it('품번추천: 작품과 출연 배우를 읽고, 출시일을 데뷔일로 쓰지 않는다', () => {
        const { actors, works, codes } = parseMemoryLanePost(page('품번추천', '추천 품번', `
            <h2>JUR-106 | 두 번째 장</h2>${img('jur-106')}
            ${table({ 품번: 'JUR-106', 출시일: '2026.09.08', 내용: '줄거리', 출연: '야마다 유리(Yuri Yamada, 山田ゆり)<a href="#">MORE →</a>', 프로필: '<ul><li>생년월일 : 2001년 1월 27일</li><li>신체사이즈 : 150cm B80-W56cm-H84 E컵</li><li>2020년 3월 19일</li></ul>' })}
            <p>추천 이유</p>
            <h3>SSIS-001 | 함께 출연</h3>
            ${table({ 출연: '가나(Gana, 仮名), 다라(Dara, 多良)', 프로필: '생년월일 : 2000년 1월 1일' })}
            <h2>SSIS-002 | 생일만 있음</h2>
            ${table({ 출연: '마바(Maba, 馬場)', 프로필: '생년월일 : 2000년 1월 1일' })}`));
        expect(works).toEqual([
            { code: 'JUR-106', title: '두 번째 장', actors: ['山田ゆり'], image: `${IMG}/jur-106.webp?ssl=1`, comment: '줄거리\n추천 이유' },
            { code: 'SSIS-001', title: '함께 출연', actors: ['仮名', '多良'], image: '', comment: '' },
            { code: 'SSIS-002', title: '생일만 있음', actors: ['馬場'], image: '', comment: '' },
        ]);
        expect(actors[0]).toEqual({
            ko: '야마다 유리', roman: 'Yuri Yamada', ja: '山田ゆり', birth: '2001-01-27', height: '150cm', sizes: 'B80(E컵)-W56-H84',
            debut: '2020-03-19', debutWork: '', image: '', comment: '',
        });
        expect(actors.slice(1).map(a => [a.ko, a.birth, a.debut])).toEqual([['가나', '', ''], ['다라', '', ''], ['마바', '2000-01-01', '']]);
        expect(codes).toEqual(['JUR-106', 'SSIS-001', 'SSIS-002']);
    });

    it('예전 형식: h4·h5 제목(한 칸짜리 표 포함)과 목록 프로필을 읽는다', () => {
        const list = (...lines) => `<ul>${lines.map(line => `<li>${line}</li>`).join('')}</ul>`;
        const body = `
            <h4><span></span><table><tbody><tr><td> 소노 리논(Rinon Sono, 園梨音) </td></tr></tbody></table></h4>${img('sono')}
            ${list('품번 : SNOS-248', '출시일 : 2026.06.05', '제작사 : S1')}${list('생년월일 : 정보없음', '신체사이즈 : 165cm B87-W58-H88 F컵', '2026년 6월 데뷔')}
            <p>소개<a href="#"><img src="${IMG}/button.png"></a></p>
            <h4><table><tbody><tr><td>2010년</td></tr></tbody></table></h4>
            <h5>줄리아(JULIA)</h5>${list('생년월일 : 1987-05-25', '2010 – 2025')}<p>둘째</p><p><img src="${IMG}/button.png">${img('julia')}</p>
            <h4>추천 이유(Best)</h4><p>배우가 아님</p>`;
        const { actors } = parseMemoryLanePost(page('신인소개', '6월 신인', body));
        expect(actors).toEqual([
            {
                ko: '소노 리논', roman: 'Rinon Sono', ja: '園梨音', birth: '', height: '165cm', sizes: 'B87(F컵)-W58-H88',
                debut: '2026-06-05', debutWork: 'SNOS-248', image: `${IMG}/sono.webp?ssl=1`, comment: '소개',
            },
            {
                ko: '줄리아', roman: 'JULIA', ja: 'JULIA', birth: '1987-05-25', height: '', sizes: '',
                debut: '', debutWork: '', image: `${IMG}/julia.webp?ssl=1`, comment: '둘째',
            },
        ]);
        // 신인소개가 아닌 글의 품번은 추천 작품이고, 사진은 작품 커버다.
        const other = parseMemoryLanePost(page('품번추천', '추천', body));
        expect(other.actors[0]).toMatchObject({ debut: '2026-06', debutWork: '', image: '', comment: '' });
        expect(other.works).toEqual([{ code: 'SNOS-248', title: '', actors: ['園梨音'], image: `${IMG}/sono.webp?ssl=1`, comment: '소개' }]);
    });

    it('예전 형식: 이름 뒤의 설명을 떼고, h4 아래 표에 출연이 있으면 작품으로 읽는다', () => {
        const { actors, works } = parseMemoryLanePost(page('품번추천', '콜라보', `
            <h4>코이부치 모모나(Momona Koibuchi, 恋渕ももな)｜지방공무원 출신</h4><p>소개</p>
            <h4>가나 & 다라</h4>${img('ssni-311')}${table({ 품번: 'SSNI-311', 출연: '가나(Gana, 仮名)<br>다라(Dara, 多良)', 내용: '줄거리' })}
            <h4>10위 IPX-726(2021-09-14)</h4>${table({ 출연: '마바(Maba, 馬場)' })}`));
        expect(actors.map(a => a.ja)).toEqual(['恋渕ももな', '仮名', '多良', '馬場']);
        expect(works).toEqual([
            { code: 'SSNI-311', title: '가나 & 다라', actors: ['仮名', '多良'], image: `${IMG}/ssni-311.webp?ssl=1`, comment: '줄거리' },
            { code: 'IPX-726', title: '', actors: ['馬場'], image: '', comment: '' },
        ]);
    });

    it('추천 글에서 배우 이름 제목 아래의 품번은 추천 작품이다: 표지를 배우 사진으로, 출시일을 데뷔일로 쓰지 않는다', () => {
        const { actors, works } = parseMemoryLanePost(page('품번추천', '신작 추천', `
            <h2>가나(Gana, 仮名)</h2>${img('mida-844')}${table({ 품번: 'MIDA-844', 출시일: '2026.11.03', 내용: '줄거리' })}`));
        expect(actors[0]).toMatchObject({ ja: '仮名', debut: '', debutWork: '', image: '', comment: '' });
        expect(works).toEqual([{ code: 'MIDA-844', title: '', actors: ['仮名'], image: `${IMG}/mida-844.webp?ssl=1`, comment: '줄거리' }]);
    });

    it('빈 글이면 빈 값을 돌려준다', () => {
        expect(parseMemoryLanePost('')).toEqual({ title: '', date: '', image: '', category: '', codes: [], actors: [], works: [], text: '' });
    });
});
