import { expect, it } from 'vitest';
import { BOARD_HEADER, boardRows, sheetChanges, workRows } from '../web/muse-sheet.js';

const base = { 주소: 'https://a.jp/1', 도메인: 'a.jp', 제목: '글', 글분류: '신인', 게시판: 'A-신인', 내용: '첫 줄\n둘째 줄', 세부분류: '', 메모: '', 요약: '',
    평가태그: '', 쓰리사이즈: '', 생년월일: '', 최초: '2026-12-15 10:00', 최종: '2026-12-16 10:00', 횟수: 2, 순위: '', ko: '미사키', sizes: 'B90', birth: '',
    작품제목: '', 작품배우: '', 지역: 'JP', 플랫폼: '', 공식: '' };

it('글 × 배우를 뮤즈-게시판 줄로 만든다(비면 내용으로 메모·요약)', () => {
    const [row] = boardRows([{ ...base, 종류: '배우', 값: '美咲' }]);
    expect(row).toMatchObject({ 키: 'https://a.jp/1|美咲|', 구분: '요약', 분류: '신인', 메모: '첫 줄', 요약: '첫 줄\n둘째 줄', 쓰리사이즈: 'B90', 플랫폼: '게시판', '수집 횟수': '2' });
});

it('품번 × 게시판으로 묶어 수집 횟수를 더하고 최근 글을 쓴다', () => {
    const rows = workRows([
        { ...base, 종류: '품번', 값: 'ABC-001', 작품배우: '미사키(美咲), 森', 순위: 3 },
        { ...base, 종류: '품번', 값: 'ABC-001', 주소: 'https://a.jp/2', 최초: '2026-12-14 09:00', 최종: '2026-12-17 09:00', 횟수: 1, 순위: 1 },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ 키: 'ABC-001|A-신인', '원문 URL': 'https://a.jp/2', '최초 수집일': '2026-12-14 09:00', '수집 횟수': '3', 순위: '1' });
    expect(workRows([{ ...base, 종류: '품번', 값: 'X-1', 작품배우: '미사키(美咲), 森' }])[0]).toMatchObject({ '출연 배우(한국어)': '미사키', '출연 배우(원문)': '美咲, 森' });
});

it('빈 값은 보내지 않는다(뮤즈가 채운 칸을 지우지 않게)', () => {
    const { changes } = sheetChanges('뮤즈-게시판', BOARD_HEADER, [{ 키: 'k', 메모: 'm', 요약: '' }]);
    expect(changes).toEqual([{ id: 'k\u00010', values: { 키: 'k', 메모: 'm' } }]);
});
