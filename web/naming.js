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
// keep: 이미 정리한 이름을 고칠 때. [삭제]나 소문자 품번으로 시작해도 되고, 품번의 숫자만 남아 있으면 된다.
export function nameProblem(code, name, keep = false) {
    if (typeof name !== 'string') return '이름이 없습니다.';
    if (keep ? !name.includes(code.split('-').pop()) : !name.startsWith(`${code} `)) return keep ? '품번이 빠졌습니다.' : `"${code} "로 시작해야 합니다.`;
    if (sanitize(name) !== name) return '쓸 수 없는 문자(\\ / : * ? " < > |)가 있거나 점·공백으로 끝납니다.';
    return fits(name) ? '' : '너무 깁니다. Mac에서 안 보일 수 있으니 길이를 100% 이하로 줄이세요.';
}

// 이미 정리한 폴더명에서 배우(한국어명#일본어명)를 찾는다: [{ ja, start, end, hasSizes }]
// '천국 #023'처럼 이름이 아닌 것과 '舞原聖(히지리 히바리#聖ひばり)'의 괄호 안 별명은 뺀다.
const PERSON = /([가-힣]+(?: [가-힣]+)?)\s*#\s*([A-Za-z\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー・]+)/gu;
const SIZES = /\(\s*B?\d{2,3}(?:\([^)]*\))?\s*-\s*W?\d{2}/;

export function peopleIn(name) {
    const found = [...name.matchAll(PERSON)].filter(m => name[m.index - 1] !== '(');
    return found.map((m, i) => ({
        ja: m[2], start: m.index, end: m.index + m[0].length,
        hasSizes: SIZES.test(name.slice(m.index + m[0].length, found[i + 1]?.index)),
    }));
}

// 이미 정리한 폴더명에 빠진 정보만 넣는다. 제목과 평가는 그대로 둔다.
// sizes: { 일본어명: 쓰리사이즈 }, actress: 이름에 배우가 없을 때 넣을 배우(written: 폴더명 끝에 적힌 한국어명)
// aliases: 대표 이름으로 바꿀 다른 이름 { 일본어명: { from: 원래 한국어명, ja, ko, sizes } }
export function completeName(folder, sizes, actress, aliases = {}) {
    let name = sanitize(folder);
    const people = peopleIn(name);
    for (const { ja, start, end, hasSizes } of people.reverse()) {
        const main = aliases[ja];
        const korean = name.slice(start, end).replace(/\s*#.*$/, '');
        // 한국어명 앞에 제목이 붙어 있을 수 있어, 아는 이름으로 끝날 때만 바꾼다.
        const written = main && [main.from, main.ko].find(ko => ko && korean.endsWith(ko));
        if (written) {
            const at = start + korean.length - written.length;
            const value = main.sizes || sizes[ja];
            const rest = value && hasSizes ? name.slice(end).replace(/^\s*\((?:[^()]|\([^()]*\))*\)/, '') : name.slice(end);
            name = `${name.slice(0, at)}${personOf({ ...main, sizes: value })}${rest}`;
        } else if (!hasSizes && sizes[ja]) name = `${name.slice(0, end)}(${sizes[ja]})${name.slice(end)}`;
    }
    if (!people.length && actress?.ko) {
        const person = personOf({ ...actress, sizes: sizes[actress.ja] || actress.sizes });
        const written = actress.written || actress.ko;
        name = name.endsWith(` ${written}`) ? name.slice(0, -written.length) + person : `${name} ${person}`;
    }
    if (fits(name)) return name;
    // 길면 배우 정보는 지키고 제목 끝만 줄인다.
    const start = peopleIn(name)[0]?.start ?? name.length;
    const title = [...name.slice(0, start).trimEnd()];
    const rest = name.slice(start);
    const join = () => sanitize(`${title.join('').trimEnd()} ${rest}`);
    while (!fits(join()) && title.length) title.pop();
    return join();
}
