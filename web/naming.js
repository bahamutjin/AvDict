// 새 폴더명 규칙. 서버와 페이지가 함께 쓴다.
// 형식은 folder-renamer의 build_new_name과 같다: {품번} {한국어제목} {한국어배우명}#{일본어배우명}({쓰리사이즈})
const bytes = (text) => new TextEncoder().encode(text).length;
// Windows는 끝의 점과 공백도 허용하지 않는다.
const sanitize = (text) => text.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').trim().replace(/[. ]+$/, '');

// Windows에서 경로 길이 제한을 풀어도 폴더 이름 하나는 255자까지다(NTFS).
// Mac에서 SMB로 열 때는 NFC 512바이트, NFD 1023바이트를 넘으면 이름을 바꾸지 못하거나
// 상위 폴더 목록 전체를 읽지 못하므로(실측) 여유를 두고 함께 제한한다.
const MAX_CHARS = 250;
const MAX_NFC_BYTES = 500;
const MAX_NFD_BYTES = 1000;
const fits = (name) => name.length <= MAX_CHARS && bytes(name) <= MAX_NFC_BYTES && bytes(name.normalize('NFD')) <= MAX_NFD_BYTES;

// ignore_phrases.txt의 내용을 문구 목록으로 바꾼다. 긴 문구부터 지워야 일부만 남지 않는다.
export const parsePhrases = (text) => text.split('\n').map(line => line.normalize('NFC').trim())
    .filter(line => line && !line.startsWith('#')).sort((a, b) => b.length - a.length);

// 띄어쓰기가 달라도 같은 문구로 본다.
const phrasePattern = (phrase) => new RegExp([...phrase.replace(/\s/g, '')].map(c => c.replace(/[.*+?^${}()|[\]\\]/, '\\$&')).join('\\s*'), 'gi');

// 직접 정리한 폴더는 건드리지 않는다. 제외할 이유를 돌려주고, 대상이면 빈 문자열.
export function skipReason(folder, phrases = []) {
    const name = folder.normalize('NFC');
    if (/\[삭제\]|(?<![A-Za-z0-9])A{2,}(?![A-Za-z0-9-])/.test(name)) return '평가 있음';
    const title = phrases.reduce((text, phrase) => text.replace(phrasePattern(phrase), ''),
        name.replace(/[가-힣]+(?: [가-힣]+)?\s*#.*$/, ''));      // 배우 정보(한국어명#일본어명)
    return /[가-힣]/.test(title) ? '한글 제목 있음' : '';
}

const personOf = (actress) => (actress?.ko ? `${actress.ko}#${actress.ja}${actress.sizes ? `(${actress.sizes})` : ''}` : '');

// 길이 제한을 적용하지 않은 이름
export function fullName(code, titleKo, actress) {
    const person = personOf(actress);
    let title = sanitize(titleKo || '');
    if (person && title.endsWith(actress.ko)) title = title.slice(0, -actress.ko.length).replace(/[\s\-–—·,~|/]+$/, '');
    return title || person ? sanitize([code, title, person].filter(Boolean).join(' ')) : '';
}

// 제한을 넘으면 간략한 제목(titleShort)을 쓰고, 없거나 그래도 길면 제목 끝을 자른다.
export function newName(code, titleKo, actress, titleShort) {
    const full = fullName(code, titleKo, actress);
    if (fits(full)) return full;
    const chars = [...sanitize(titleShort || titleKo)];
    let name;
    do name = fullName(code, chars.join(''), actress);
    while (!fits(name) && chars.pop());
    return name;
}

// 제목에 쓸 수 있는 글자 수. 한글은 3바이트로 센다.
export function titleRoom(code, actress) {
    const rest = sanitize(`${code} ${personOf(actress)}`);
    return Math.min(MAX_CHARS - rest.length, Math.floor((MAX_NFC_BYTES - bytes(rest)) / 3)) - 1;
}

// 페이지에서 받은 이름을 폴더명으로 써도 되는지
export const isValidName = (code, name) => typeof name === 'string' && name.startsWith(`${code} `) && sanitize(name) === name && fits(name);
