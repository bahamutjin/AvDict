// 몸매 태그. 서버(배우 목록 거르기, web/feed-view.js)와 화면(web/feed-tab.js, web/feed-people.js)이 함께 쓴다.

export const BODY_TAGS = ['슬렌더', '글래머', '빈유', '폭유', '육덕', '엉덩이'];

// 쓰리사이즈('B90(F컵)-W57-H88')로 붙이는 몸매 태그. 기준은 배우정보 1,067명의 분포(2026-12-17)를 보고 정했다.
// B 중앙값 87(90%선 98), W 58(25%선 57), H 88(90%선 94), H−W 29(90%선 34). 컵은 약 40%에만 있어 없으면 B로 본다.
// - 폭유: H컵 이상, 컵이 없으면 B 95 이상 / 빈유: A~C컵, 컵이 없으면 B 82 이하 / 글래머: 그 사이 E~G컵(없으면 B 89 이상)이고 H 86 이상
// - 슬렌더: H−W 28 이상이고 W 58 이하(허리가 가는 몸, 허리별 대표 배우 사진을 보고 사용자가 정함 2026-12-17) / 엉덩이: H 93 이상이거나 H−W 34 이상
// - 육덕: W 65~70이고 B 95 이상(허리순 배우 목록을 보고 사용자가 정함 2026-12-17)
// 폭유·빈유·글래머·엉덩이는 13~26%, 슬렌더는 37%, 육덕은 21명에 붙는다. 읽을 수 없는 값이면 빈 목록.
export function bodyTags(sizes = '') {
    const parsed = parseSizes(sizes);
    if (!parsed) return [];
    const { b, cup, w, h } = parsed;
    const tags = [];
    if (h - w >= 28 && w <= 58) tags.push('슬렌더');
    if (cup ? cup >= 'H' : b >= 95) tags.push('폭유');
    else if (cup ? cup <= 'C' : b <= 82) tags.push('빈유');
    else if ((cup ? cup >= 'E' : b >= 89) && h >= 86) tags.push('글래머');
    if (w >= 65 && w <= 70 && b >= 95) tags.push('육덕');
    if (h >= 93 || h - w >= 34) tags.push('엉덩이');
    return tags;
}

// 'B90(F컵)-W57-H88' → { b: 90, cup: 'F', w: 57, h: 88 }. 컵은 없을 수 있고, 읽을 수 없으면 null
export function parseSizes(sizes = '') {
    const m = (sizes || '').match(/B(\d+)(?:\(([A-Z])컵\))?-W(\d+)-H(\d+)/);
    return m ? { b: Number(m[1]), cup: m[2] ?? '', w: Number(m[3]), h: Number(m[4]) } : null;
}
// 카드에 짧게 보이는 글: 가슴 '88cm E컵', 쓰리사이즈 'B88(E) W58 H86'. 값이 없으면 ''
export const bustLabel = (sizes) => {
    const p = parseSizes(sizes);
    return p ? `${p.b}cm${p.cup ? ` ${p.cup}컵` : ''}` : '';
};
export const sizesLabel = (sizes) => {
    const p = parseSizes(sizes);
    return p ? `B${p.b}${p.cup ? `(${p.cup})` : ''} W${p.w} H${p.h}` : '';
};
