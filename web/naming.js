// 새 폴더명 규칙. 서버와 페이지가 함께 쓴다.
// 형식과 제한은 folder-renamer의 build_new_name과 같다: {품번} {한국어제목} {한국어배우명}#{일본어배우명}({쓰리사이즈})
const MAX_BYTES = 240;
const bytes = (text) => new TextEncoder().encode(text).length;
const sanitize = (text) => text.replace(/[\\/:*?"<>|]/g, '').trim();

// 직접 정리한 폴더는 건드리지 않는다. 제외할 이유를 돌려주고, 대상이면 빈 문자열.
export function skipReason(folder) {
    const name = folder.normalize('NFC');
    if (/\[삭제\]|(?<![A-Za-z0-9])A{2,}(?![A-Za-z0-9-])/.test(name)) return '평가 있음';
    const title = name
        .replace(/[가-힣]+(?: [가-힣]+)?\s*#.*$/, '')      // 배우 정보(한국어명#일본어명)
        .replace(/동영상(?:을)? ?무료 ?시청/, '');           // 사이트에서 붙은 문구
    return /[가-힣]/.test(title) ? '한글 제목 있음' : '';
}

export function newName(code, titleKo, actress) {
    const person = actress?.ko ? `${actress.ko}#${actress.ja}${actress.sizes ? `(${actress.sizes})` : ''}` : '';
    let title = sanitize(titleKo || '');
    if (person && title.endsWith(actress.ko)) title = title.slice(0, -actress.ko.length).replace(/[\s\-–—·,~|/]+$/, '');

    // 길면 제목만 줄인다.
    const limit = MAX_BYTES - bytes(sanitize(`${code} ${person}`)) - 1;
    if (bytes(title) > limit) {
        const chars = [...title];
        while (bytes(chars.join('')) > limit) chars.pop();
        title = chars.join('').trimEnd();
    }
    return title || person ? sanitize([code, title, person].filter(Boolean).join(' ')) : '';
}
