// 피드 DB의 글 정리를 구글 시트 「뮤즈-게시판」(글 × 배우), 「뮤즈-작품」(품번 × 게시판)과 같은 열·같은 키의 줄로 만든다.
// 시트에 이미 있는 줄(같은 키)은 시트 칸이 빈 열만 채운다(뮤즈-지침). 수집 횟수는 우리 값이 클 때, 최종 수집일은 더 늦을 때만 고친다.

export const BOARD_HEADER = ['키', '게시판', '구분', '분류', '배우(한국어)', '배우(원문)', '품번', '지역', '플랫폼', '공식/팬', '순위',
    '메모', '요약', '평가 태그', '쓰리사이즈', '생년월일', '글 제목', '원문 URL', '최초 수집일', '최종 수집일', '수집 횟수'];
export const WORK_HEADER = ['키', '품번', '작품 제목', '출연 배우(한국어)', '출연 배우(원문)', '게시판/출처', '순위', '분류', '메모', '요약',
    '평가 태그', '팔로우', '글 제목', '원문 URL', '최초 수집일', '최종 수집일', '수집 횟수'];

// 사이트마다 뮤즈의 '구분'(글 성격). 그 밖은 블로그 요약 글로 본다.
const KIND = { 'kone.gg': '게시판 화제', 'eenuki.ldblog.jp': '반응' };

const firstLine = text => String(text || '').split('\n').map(line => line.trim()).find(Boolean)?.slice(0, 60) || '';

// 글 × 태그 한 줄씩 받은 DB 줄(museRows 쿼리 결과)을 시트 줄로 바꾼다.
// row: { 주소, 도메인, 제목, 글분류, 게시판, 종류, 값, 내용, 세부분류, 메모, 요약, 평가태그, 쓰리사이즈, 생년월일,
//        최초, 최종, 횟수, 순위, ko, sizes, birth, 작품제목, 작품배우, 지역, 플랫폼, 공식 }
export function boardRows(rows) {
    return rows.filter(row => row.종류 === '배우').map(row => ({
        키: `${row.주소}|${row.값}|`,
        게시판: row.게시판,
        구분: KIND[row.도메인] || '요약',
        분류: row.세부분류 || row.글분류,
        '배우(한국어)': row.ko,
        '배우(원문)': row.값,
        품번: row.품번 || '',
        지역: row.지역, 플랫폼: row.플랫폼 || (row.도메인 === 'eenuki.ldblog.jp' ? 'X' : '게시판'), '공식/팬': row.공식,
        순위: row.순위 ? String(row.순위) : '',
        메모: row.메모 || firstLine(row.내용),
        요약: row.요약 || row.내용,
        '평가 태그': row.평가태그,
        쓰리사이즈: row.쓰리사이즈 || row.sizes,
        생년월일: row.생년월일 || row.birth,
        '글 제목': row.제목, '원문 URL': row.주소,
        '최초 수집일': row.최초, '최종 수집일': row.최종, '수집 횟수': String(row.횟수),
    }));
}

// 품번 × 게시판으로 묶는다. 글 제목·주소·정리는 가장 최근에 본 글, 수집 횟수는 글들의 합.
export function workRows(rows) {
    const groups = new Map();
    for (const row of rows.filter(row => row.종류 === '품번')) {
        const key = `${row.값}|${row.게시판}`;
        const group = groups.get(key);
        if (!group) { groups.set(key, { latest: row, first: row.최초, count: Number(row.횟수), rank: row.순위 }); continue; }
        if (row.최종 > group.latest.최종) group.latest = row;
        if (row.최초 < group.first) group.first = row.최초;
        group.count += Number(row.횟수);
        if (row.순위 && (!group.rank || Number(row.순위) < Number(group.rank))) group.rank = row.순위;
    }
    return [...groups].map(([key, { latest: row, first, count, rank }]) => {
        const cast = String(row.작품배우 || '').split(', ').filter(Boolean);
        return {
            키: key, 품번: row.값, '작품 제목': row.작품제목,
            '출연 배우(한국어)': cast.map(name => name.match(/^(.*)\((.*)\)$/)?.[1] || '').filter(Boolean).join(', '),
            '출연 배우(원문)': cast.map(name => name.match(/^(.*)\((.*)\)$/)?.[2] || name).join(', '),
            '게시판/출처': row.게시판, 순위: rank ? String(rank) : '', 분류: row.세부분류 || row.글분류,
            메모: row.메모 || firstLine(row.내용), 요약: row.요약 || row.내용, '평가 태그': row.평가태그, 팔로우: '',
            '글 제목': row.제목, '원문 URL': row.주소, '최초 수집일': first, '최종 수집일': row.최종, '수집 횟수': String(count),
        };
    });
}

// sheets.gs doPost의 changes 모드로 보낼 묶음. 키가 같으면 그 줄을 고치고 없으면 새 줄. 빈 값은 빼서 시트 값을 지우지 않는다.
export function sheetChanges(name, header, rows) {
    return {
        name, header, key: '키',
        changes: rows.map(row => ({
            id: `${String(row.키).trim().normalize('NFC')}\u0001${0}`,
            values: Object.fromEntries(header.filter(title => row[title] !== '' && row[title] != null).map(title => [title, String(row[title])])),
        })),
    };
}

// 뮤즈-지침 규칙으로 보낼 묶음을 고른다. sheetRows는 시트 내용(첫 줄 머리글).
// 새 키는 빈 값을 뺀 전부, 있는 키는 시트 칸이 빈 열만 채우되 수집 횟수는 우리 값이 클 때(숫자),
// 최종 수집일은 우리 값이 늦을 때(YYYY-MM-DD HH:MM 문자열)만 덮어쓴다. 시트에만 있는 줄은 건드리지 않는다.
export function museChanges(name, header, made, sheetRows) {
    const [top = [], ...data] = sheetRows;
    const cell = (row, title) => String(top.indexOf(title) < 0 ? '' : row[top.indexOf(title)] ?? '').trim();
    const existing = new Map(data.map(row => [cell(row, '키').normalize('NFC'), row]));
    const wins = (title, ours, theirs) => title === '수집 횟수' ? Number(ours) > Number(theirs || 0)
        : title === '최종 수집일' ? ours > theirs : !theirs;
    let added = 0;
    const changes = sheetChanges(name, header, made).changes.flatMap(({ id, values }) => {
        const row = existing.get(id.split('\u0001')[0]);
        if (!row) { added++; return [{ id, values }]; }
        const fill = Object.entries(values).filter(([title, value]) => title !== '키' && wins(title, value, cell(row, title)));
        return fill.length ? [{ id, values: { 키: values.키, ...Object.fromEntries(fill) } }] : [];
    });
    return { changes, added, updated: changes.length - added, same: made.length - changes.length };
}
