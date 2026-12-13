// 새 폴더명 규칙. 서버와 페이지가 함께 쓴다.
// 형식은 folder-renamer의 build_new_name과 같다: {품번} {한국어제목} {한국어배우명}#{일본어배우명}({쓰리사이즈})
const bytes = (text) => new TextEncoder().encode(text).length;
// Windows는 끝의 점과 공백도 허용하지 않는다.
const sanitize = (text) => text.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');

// Windows에서 경로 길이 제한을 풀어도 폴더 이름 하나는 255자까지다(NTFS).
// Mac은 SMB 폴더 이름이 NFD(자모로 푼 형태)로 512바이트를 넘으면 오류 없이 목록에서 숨긴다(실측).
const MAX_CHARS = 250;
const MAX_NFD_BYTES = 500;
const nfdBytes = (text) => bytes(text.normalize('NFD'));
// 제한 대비 길이. 1을 넘으면 쓸 수 없다.
export const usage = (name) => Math.max(name.length / MAX_CHARS, nfdBytes(name) / MAX_NFD_BYTES);
export const fits = (name) => usage(name) <= 1;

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
    // 이름이 너무 길어 Mac에서 안 보이는 폴더는 줄일 수 있게 대상에 넣는다.
    return /[가-힣]/.test(title) && fits(name) ? '한글 제목 있음' : '';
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

// 제목에 쓸 수 있는 대략의 글자 수. 한글은 NFD로 6~9바이트지만 공백과 숫자가 섞이므로 7바이트로 센다.
export function titleRoom(code, actress) {
    const rest = sanitize(`${code} ${personOf(actress)}`);
    return Math.min(MAX_CHARS - rest.length, Math.floor((MAX_NFD_BYTES - nfdBytes(rest)) / 7)) - 1;
}

// 폴더명으로 쓸 수 없는 이유. 쓸 수 있으면 빈 문자열.
export function nameProblem(code, name) {
    if (typeof name !== 'string' || !name.startsWith(`${code} `)) return `"${code} "로 시작해야 합니다.`;
    if (sanitize(name) !== name) return '쓸 수 없는 문자(\\ / : * ? " < > |)가 있거나 점·공백으로 끝납니다.';
    return fits(name) ? '' : '너무 깁니다. Mac에서 안 보일 수 있으니 길이를 100% 이하로 줄이세요.';
}
