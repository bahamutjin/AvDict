import { expect, it } from 'vitest';
import { parseMemoryLaneRanking, rankingKind } from '../web/memorylane-rank.js';

const page = (title, body) => `<meta property="article:published_time" content="2026-09-02T10:00:00+09:00"><h1>${title}</h1><div class="entry-content">${body}</div>`;
const img = name => `<img src="https://i0.wp.com/memory-lane.co.kr/${name}.webp?resize=1%2C2&amp;ssl=1">`;
const link = name => `https://memory-lane.co.kr/${name}/`;
const profile = `<p>${img('top')}</p><ul><li>생년월일 : 1999-06-11</li><li>신체사이즈 : 152cm B85-W58-H86 F컵</li><li>2020년 09월 데뷔</li></ul><p>평가<a href="${link('a')}"></a></p>`;
const parsed = { birth: '1999-06-11', height: '152cm', sizes: 'B85(F컵)-W58-H86', debut: '2020-09', comment: '평가', gallery: link('a'), image: 'https://i0.wp.com/memory-lane.co.kr/top.webp?ssl=1' };

it('h4 제목과 목록 프로필, 클래스 없는 가로 표를 읽는다', () => {
    const { entries, period, source } = parseMemoryLaneRanking(page('2026년 8월 FANZA 판매 랭킹', `
        <table><tr><td>12위</td><td>11위</td></tr><tr><td>${img('x')}</td><td>${img('y')}</td></tr>
        <tr><td><a href="${link('x')}">오자키 에리카</a><br>\nErika Ozaki<br>\n尾崎えりか</td><td><a href="${link('y')}">아이카</a><br>\nAIKA</td></tr></table>
        <h4>2위 사츠키 에나(Ena Satsuki, 沙月恵奈)</h4>${profile}<h4>1위 줄리아(JULIA)</h4><p>1위 평가</p><h4>분석</h4><p>맺음말</p>`));
    expect([period, source]).toEqual(['2026-08', 'FANZA DVD']);
    expect(entries.map(e => [e.rank, e.ko, e.ja])).toEqual([[1, '줄리아', 'JULIA'], [2, '사츠키 에나', '沙月恵奈'], [11, '아이카', 'AIKA'], [12, '오자키 에리카', '尾崎えりか']]);
    expect(entries[0].comment).toBe('1위 평가');
    expect(entries[1]).toMatchObject(parsed);
    expect(entries[3]).toMatchObject({ roman: 'Erika Ozaki', gallery: link('x'), image: 'https://i0.wp.com/memory-lane.co.kr/x.webp?ssl=1', comment: '' });
});

it('h2 제목, 프로필 표, av-ranking 표를 읽고 작품 수 줄은 이름으로 쓰지 않는다', () => {
    const { entries } = parseMemoryLaneRanking(page('AV 배우 작품 수 순위', `
        <table class="av-ranking"><tr><td>11위</td></tr><tr><td>273 작품</td></tr><tr><td><a href="${link('m')}">미나미 하루</a><span class="av-name-en">Haru Minami</span><span class="av-name-jp">みなみ羽琉</span></td></tr></table>
        <h2>10위 이치카(Ichika, いち花)</h2><table class="profile-table"><tr><td>생년월일</td><td>1995년 8월 18일</td></tr><tr><td>데뷔 품번</td><td>JUR-061</td></tr></table>`));
    expect(entries).toMatchObject([{ rank: 10, birth: '1995-08-18', debutWork: 'JUR-061' }, { rank: 11, ko: '미나미 하루', roman: 'Haru Minami', ja: 'みなみ羽琉' }]);
});

it('한 칸짜리 표로 된 제목과 한국어명만 있는 세로 표를 읽는다', () => {
    const { entries } = parseMemoryLaneRanking(page('2026년 1분기 AV 시장 총결산', `
        <table><tr><td>100위</td><td><a href="${link('n')}">나가하마 미츠리</a></td><td>99위</td><td>모리 히나코</td></tr></table>
        <table><tr><td>2위 유즈리하 카렌(Karen, 楪カレン)</td></tr></table>${profile}
        <table><tr><td>1위 모모(Momo, もも)</td></tr></table><p>끝</p>`));
    expect(entries.map(e => [e.rank, e.ko, e.ja, e.comment])).toEqual([
        [1, '모모', 'もも', '끝'], [2, '유즈리하 카렌', '楪カレン', '평가'], [99, '모리 히나코', '', ''], [100, '나가하마 미츠리', '', '']]);
});

it('품번 순위 글은 순위마다 품번을 읽는다', () => {
    const { entries } = parseMemoryLaneRanking(page('2025년 AV 시장 총결산! 인기 품번 TOP 50', `
        <table><tr><td rowspan="2">50위</td><td rowspan="2">${img('k')}</td><td><a href="${link('k')}">코다마 나나미(Nanami Kodama, 兒玉七海)</a><br>\n<a href="${link('l')}">무라카미 유카(Yuka, 村上悠華)</a></td></tr><tr><td>SONE-616</td></tr></table>
        <h5><table><tr><td>2위 시도 루이(Rui Shido, 紫堂るい)</td></tr></table></h5><ul><li>품번 : SNOS-008</li></ul><p>평</p>
        <h5>1위 MIDA-039(카에데 카렌, 아라타 아리나)</h5><p>공동</p>`));
    expect(entries.map(e => [e.rank, e.code, e.ko, e.ja])).toEqual([
        [1, 'MIDA-039', '카에데 카렌', ''], [2, 'SNOS-008', '시도 루이', '紫堂るい'], [50, 'SONE-616', '코다마 나나미', '兒玉七海']]);
});

it('제목에 연도가 없으면 글 날짜로 기간을 정한다', () => {
    expect(rankingKind('BOOKMATE 10월 AV 여배우 순위', '2026-11-02')).toEqual({ period: '2026-10', source: 'BOOKMATE' });
    expect(rankingKind('BOOKMATE 12월 순위', '2027-01-02').period).toBe('2026-12');
    expect(rankingKind('2026년 상반기 판매 랭킹, FANZA·BOOKMATE 종합 순위')).toEqual({ period: '2026-상반기', source: '종합' });
});
