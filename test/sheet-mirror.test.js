import { expect, it } from 'vitest';
import { actorInfoRows, breastRows, cupAdded, diffRows, nameRows, reactionRows, REACTION_HEADER, KO_SOURCE, MASTER_SOURCE } from '../web/sheet-mirror.js';

it('컵만 더한 쓰리사이즈를 알아본다', () => {
    expect(cupAdded('B88-W58-H83', 'B88(E컵)-W58-H83')).toBe(true);
    expect(cupAdded('B88-W58-H83', 'B89(E컵)-W58-H83')).toBe(false);
    expect(cupAdded('B88(D컵)-W58-H83', 'B88(E컵)-W58-H83')).toBe(false);
    expect(cupAdded('', 'B88(E컵)-W58-H83')).toBe(false);
});

it('배우 정보에 마스터의 빈 ko·컵 더한 sizes·추정 한국어명 출처를 얹는다', () => {
    const header = ['ja', 'ko', 'sizes', 'source', '생년월일'];
    const rows = [
        { ja: '美咲', ko: '', sizes: 'B88-W58-H83', source: '(수동 편집)', 생년월일: '' },
        { ja: '森', ko: '모리', sizes: 'B80(C컵)-W57-H85', source: '', 생년월일: '2000-01-01' },
    ];
    const master = [
        { ja: '美咲', ko: '미사키', sizes: 'B88(E컵)-W58-H83', source: '(AI 발음)', 생년월일: '1999-02-03' },
        { ja: '森', ko: '모리', sizes: 'B81(D컵)-W57-H85', source: '(수동 편집)', 생년월일: '' },
    ];
    const result = actorInfoRows({ header, rows }, master);
    expect(result.header).toEqual([...header, KO_SOURCE]);
    expect(result.rows[0]).toMatchObject({ ko: '미사키', sizes: 'B88(E컵)-W58-H83', 생년월일: '1999-02-03', [KO_SOURCE]: '(AI 발음)' });
    expect(result.rows[1]).toEqual(rows[1]);   // 치수가 다르면(컵만 더한 값이 아님) 그대로
});

it('바뀐 줄만 보내고 빈 값은 빼며 시트에만 있는 줄은 센다', () => {
    const table = { header: ['키', '이름', '메모'], key: '키', rows: [
        { 키: 'a', 이름: '가', 메모: '' },        // 시트 메모 유지, 이름 같음 → 같음
        { 키: 'b', 이름: '나2', 메모: 'x' },     // 바뀜
        { 키: 'c', 이름: '다', 메모: '' },        // 새 줄
        { 키: '', 이름: '키 없음', 메모: '' },    // 보내지 않음
    ] };
    const sheet = [['키', '이름', '메모'], ['a', '가', '뮤즈 메모'], ['b', '나', ''], ['z', '시트 전용', '']];
    const result = diffRows(table, sheet);
    expect(result).toMatchObject({ rows: 4, added: 1, updated: 1, same: 1, sheetOnly: 1 });
    expect(result.changes).toEqual([
        { id: 'b\u00010', values: { 키: 'b', 이름: '나2', 메모: 'x' } },
        { id: 'c\u00010', values: { 키: 'c', 이름: '다' } },
    ]);
});

it('같은 키가 여러 줄이면 몇 번째 줄인지로 맞추고, 시트에 없는 열은 바뀐 것으로 본다', () => {
    const table = { header: ['일시', '품번', '새 열'], key: '일시', rows: [
        { 일시: 't', 품번: 'A', '새 열': '' }, { 일시: 't', 품번: 'B', '새 열': '값' },
    ] };
    const result = diffRows(table, [['일시', '품번'], ['t', 'A'], ['t', 'B']]);
    expect(result).toMatchObject({ added: 0, updated: 1, same: 1 });
    expect(result.changes[0].id).toBe('t\u00011');
});

it('시트 쓰리사이즈에 컵이 있으면 컵 없는 DB 값으로 덮지 않는다', () => {
    const table = { header: ['품번', '쓰리사이즈'], key: '품번', rows: [{ 품번: 'A-1', 쓰리사이즈: 'B85-W53-H85' }] };
    const result = diffRows(table, [['품번', '쓰리사이즈'], ['A-1', 'B85(F컵)-W53-H85']]);
    expect(result).toMatchObject({ updated: 0, same: 1, changes: [] });
});

it('가슴 줄: 플레이·작품·댓글을 요약하고 사진 열은 넣지 않는다', () => {
    const [row] = breastRows({
        breasts: [{ ja: '美咲', '사이트 이름': '美咲', 주소: 'https://oppaimeikan.com/oppai/x/', 크기: '거유', '크기 평점': '4', '가슴 사진': 'feed/a.jpg', '읽은 날': '2026-12-18' }],
        plays: [{ ja: '美咲', 플레이: 'パイズリ', '작품 수': '3' }, { ja: '美咲', 플레이: '手コキ', '작품 수': '9' }],
        comments: [{ ja: '美咲', 번호: '1', 날짜: '2026-01-01', 내용: '첫' }, { ja: '美咲', 번호: '2', 날짜: '2026-02-01', 내용: '둘째\n줄' }],
        works: [{ ja: '美咲', 품번: 'A-1', 발매일: '2025-01-01', 평점: '4' }, { ja: '美咲', 품번: 'A-2', 발매일: '2026-01-01', 평점: '' }],
    }, [{ ja: '美咲', ko: '미사키', source: '(읽기 변환)' }]);
    expect(row).toMatchObject({
        키: '美咲', '배우(한국어)': '미사키', [KO_SOURCE]: '(읽기 변환)', '원문 URL': 'https://oppaimeikan.com/oppai/x/',
        '자주 보는 플레이': '手コキ(9), パイズリ(3)', '작품 수': '2', '평가 작품 수': '1', '평균 작품 평점': '4.0',
        '최근 작품': 'A-2(2026-01-01), A-1(2025-01-01)', '댓글 수': '2', '최근 댓글': '2026-02-01 둘째 줄\n2026-01-01 첫',
    });
    expect(Object.keys(row)).not.toContain('가슴 사진');
});

it('배우 반응: X 요약과 바쿠사이 스레드 요약을 키를 나눠 한 줄씩', () => {
    const rows = reactionRows({
        reactions: [{ ja: '美咲', 소식: '소식', 반응: '반응', '글 수': '5', 날짜: '2026-12-17', 갱신일: '2026-12-17' }],
        bakusai: [{ ja: '美咲', 주소: 'https://bakusai.com/thr_res/tid=1/', 제목: '美咲スレ', 요약: '반응 2가지 · 레스 #1~#9 중 7개\n1. 몸매', '글 날짜': '', '읽은 날': '2026-12-18' }],
    }, [{ ja: '美咲', ko: '미사키' }]);
    expect(rows.map(row => row.키)).toEqual(['美咲|X', '美咲|바쿠사이|https://bakusai.com/thr_res/tid=1/']);
    expect(rows[1]).toMatchObject({ 출처: '바쿠사이', '배우(한국어)': '미사키', '글 수': '7', 갱신일: '2026-12-18' });
});

it('바쿠사이 배우반응: 자기 평가만 내보내고, 이미 나간 잘못된 줄은 (이름만 나옴)으로 바뀐다', () => {
    const url = 'https://bakusai.com/thr_res/tid=2/';
    const row = (ja, 내용 = '') => ({ ja, 내용, 주소: url, 제목: '市川京子❤', 요약: '반응 1가지 · 레스 #1~#9 중 8개', '글 날짜': '', '읽은 날': '2026-12-18' });
    const master = [{ ja: '市川京子', ko: '이치카와 쿄코', main: '' }, { ja: '紗倉まな', ko: '사쿠라 마나', main: '' }];
    const rows = reactionRows({ reactions: [], bakusai: [row('市川京子'), row('紗倉まな')] }, master);
    expect(rows.map(r => [r.반응, r['글 수']])).toEqual([['반응 1가지 · 레스 #1~#9 중 8개', '8'], ['(이름만 나옴)', '0']]);
    const sheet = [['키', '반응', '글 수'], [`紗倉まな|바쿠사이|${url}`, '반응 1가지 · 레스 #1~#9 중 8개', '8']];
    const { changes } = diffRows({ header: REACTION_HEADER, key: '키', rows: rows.slice(1) }, sheet);
    expect(changes[0].values).toMatchObject({ 반응: '(이름만 나옴)', '글 수': '0' });
    const own = reactionRows({ reactions: [], bakusai: [row('市川京子', '쿄코 평가 중 5개'), row('紗倉まな', '마나 평가 중 2개')] }, master);
    expect(own.map(r => [r.반응, r['글 수']])).toEqual([['쿄코 평가 중 5개', '5'], ['마나 평가 중 2개', '2']]);
});

it('활동명: 확인한 이름, 활동명에 없는 예명 후보, 활동 기간', () => {
    const rows = nameRows({
        names: [{ 대표: '美咲', 이름: '旧名', 한국어명: '큐메이', 구분: '예전 활동명', 순서: '1', 상태: '확인', '근거 주소': 'u', '찾은 날': '2026-12-17' }],
        candidates: [{ ja: '美咲', 이름: '旧名', 한국어명: '', '출처 주소': 'v', '찾은 날': '' }, { ja: '美咲', 이름: '別名', 한국어명: '벳메이', '출처 주소': 'v', '찾은 날': '' }],
        periods: [{ ja: '美咲', '출처 주소': 'w', '활동 시작': '2013', '활동 끝': '2022', 복귀일: '', '활동 원문': '2013 – 2022', '찾은 날': '' }],
    }, [{ ja: '美咲', ko: '미사키' }]);
    expect(rows.map(row => row.키)).toEqual(['美咲|旧名', '美咲|別名', '美咲|활동 기간|w']);
    expect(rows[1]).toMatchObject({ 구분: '예명 후보', 상태: '확인 전', '대표(한국어)': '미사키' });
    expect(rows[2]).toMatchObject({ '활동 시작': '2013', '활동 끝': '2022' });
});

it('배우 정보에 마스터에만 있는 배우를 뒤에 새 줄로 붙이고, 정보 없는 배우는 뺀다', () => {
    const header = ['ja', 'ko', 'sizes', 'used', 'source', 'updated', 'original', 'main', '생년월일'];
    const rows = [{ ja: '森', ko: '모리', sizes: '', used: 'true', source: '', updated: '', original: '', main: '', 생년월일: '' }];
    const master = [
        { ja: '森', ko: '모리', sizes: '', source: '', 생년월일: '' },
        { ja: '美咲'.normalize('NFD'), ko: '미사키', sizes: 'B88(E컵)-W58-H83', source: '(AI 발음)', 생년월일: '1999-02-03' },
        { ja: '新人', ko: '', sizes: '', source: '(수동 편집)', 생년월일: '' },
        { ja: '別人', ko: '벳닌', sizes: '', source: '(수동 편집)', 생년월일: '' },
    ];
    const result = actorInfoRows({ header, rows }, master);
    expect(result.rows.map(row => row.ja)).toEqual(['森', '美咲', '別人']);
    expect(result.rows[1]).toEqual({ ja: '美咲', ko: '미사키', sizes: 'B88(E컵)-W58-H83', used: 'true', source: MASTER_SOURCE, 생년월일: '1999-02-03', [KO_SOURCE]: '(AI 발음)' });
    expect(result.rows[2]).not.toHaveProperty(KO_SOURCE);
});

it('fillOnly 표는 시트에 있는 줄의 빈 칸만 채우고 새 줄은 다 보낸다', () => {
    const table = { header: ['품번', '제목', '배우'], key: '품번', fillOnly: true, rows: [
        { 품번: 'A-1', 제목: 'DB 제목', 배우: '美咲' },   // 제목은 시트 값 유지, 배우만 채움
        { 품번: 'A-2', 제목: 'DB 제목', 배우: '' },       // 시트에 값이 있어 같음
        { 품번: 'A-3', 제목: '새 제목', 배우: '森' },      // 새 줄
    ] };
    const sheet = [['품번', '제목', '배우'], ['A-1', '시트 제목', ''], ['A-2', '시트 제목', '']];
    const result = diffRows(table, sheet);
    expect(result).toMatchObject({ added: 1, updated: 1, same: 1 });
    expect(result.changes).toEqual([
        { id: 'A-1\u00010', values: { 배우: '美咲' } },
        { id: 'A-3\u00010', values: { 품번: 'A-3', 제목: '새 제목', 배우: '森' } },
    ]);
});
