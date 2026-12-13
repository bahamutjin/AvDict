// 새 폴더명 규칙. 서버와 페이지가 함께 쓴다.
// 형식: {품번} {한국어제목} {한국어배우명}#{일본어배우명}({쓰리사이즈})
// Windows는 끝의 점과 공백도 허용하지 않는다.
const sanitize = (text) => text.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');

// Windows 자체의 한계. 경로 길이 제한을 풀어도 폴더 이름 하나는 255자까지다.
const MAX_CHARS = 255;
// 제한 대비 길이. 1을 넘으면 쓸 수 없다.
export const usage = (name) => name.length / MAX_CHARS;
export const fits = (name) => usage(name) <= 1;

// ignore_phrases.txt의 내용을 문구 목록으로 바꾼다. 긴 문구부터 지워야 일부만 남지 않는다.
export const parsePhrases = (text) => text.split('\n').map(line => line.normalize('NFC').trim())
    .filter(line => line && !line.startsWith('#')).sort((a, b) => b.length - a.length);

// 띄어쓰기가 달라도 같은 문구로 본다.
const phrasePattern = (phrase) => new RegExp([...phrase.replace(/\s/g, '')].map(c => c.replace(/[.*+?^${}()|[\]\\]/, '\\$&')).join('\\s*'), 'gi');

// 폴더명에 적어 둔 내 평가(A~AAAAAA)와 바로 뒤의 괄호 메모. 예: AAAA(젖꼭지B)
// A 하나는 영어 제목의 관사일 수 있어, 따로 떨어져 있고 뒤에 영어 단어가 없을 때만 평가로 본다.
const RATING = /(?:(?<![A-Za-z0-9#])A{2,}(?![A-Za-z0-9-])|(?<=^|\s)A(?=\s*\(|\s|$)(?!\s+[A-Za-z]))(?:\s*\((?!B?\d)[^)]*\))?/;

// 직접 정리한 폴더는 건드리지 않는다. 평가(A~AAAAAA)만 있으면 새 이름에 남기므로 대상이다. 제외할 이유를 돌려주고, 대상이면 빈 문자열.
export function skipReason(folder, phrases = []) {
    const name = folder.normalize('NFC');
    if (name.includes('[삭제]')) return '[삭제] 있음';
    const title = phrases.reduce((text, phrase) => text.replace(phrasePattern(phrase), ''),
        name.replace(/[가-힣]+(?: [가-힣]+)?\s*#.*$/, '').replace(RATING, ' '));      // 배우 정보(한국어명#일본어명)
    return /[가-힣]/.test(title) ? '한글 제목 있음' : '';
}

// 새 이름의 앞부분: 품번과, 폴더명에 있던 평가
export const headOf = (folder, code) => sanitize(`${code} ${folder.normalize('NFC').match(RATING)?.[0] ?? ''}`);

const personOf = (actress) => (actress?.ko ? `${actress.ko}#${actress.ja}${actress.sizes ? `(${actress.sizes})` : ''}` : '');

// 번역 제목 끝에 배우명이 또 있으면 뗀다.
function titleOnly(titleKo, actress) {
    let title = sanitize(titleKo || '');
    // 번역 끝에 'AIKA 아이카'처럼 두 이름이 함께 남기도 한다.
    for (const name of actress?.ko ? [actress.ko, actress.ja] : []) {
        if (name && title.endsWith(name)) title = title.slice(0, -name.length).replace(/[\s\-–—·,~|/]+$/, '');
    }
    return title;
}

// 길이 제한을 적용하지 않은 이름. head: 품번이나 headOf()의 결과
export function fullName(head, titleKo, actress) {
    const person = personOf(actress);
    const title = titleOnly(titleKo, actress);
    return title || person ? sanitize([head, title, person].filter(Boolean).join(' ')) : '';
}

// 제한을 넘으면 간략한 제목(titleShort)을 쓰고, 없거나 그래도 길면 제목 끝을 자른다.
export function newName(head, titleKo, actress, titleShort) {
    const full = fullName(head, titleKo, actress);
    if (fits(full)) return full;
    const chars = [...sanitize(titleShort || titleKo)];
    let name;
    do name = fullName(head, chars.join(''), actress);
    while (!fits(name) && chars.pop());
    return name;
}

// 제목에 쓸 수 있는 글자 수
export function titleRoom(head, actress) {
    return MAX_CHARS - sanitize(`${head} ${personOf(actress)}`).length - 1;
}

// 폴더명으로 쓸 수 없는 이유. 쓸 수 있으면 빈 문자열.
// keep: 이미 정리한 이름을 고칠 때. [삭제]나 소문자 품번으로 시작해도 되고, 품번의 숫자만 남아 있으면 된다.
export function nameProblem(code, name, keep = false) {
    if (typeof name !== 'string') return '이름이 없습니다.';
    if (keep ? !name.includes(code.split('-').pop()) : !name.startsWith(`${code} `)) return keep ? '품번이 빠졌습니다.' : `"${code} "로 시작해야 합니다.`;
    if (sanitize(name) !== name) return '쓸 수 없는 문자(\\ / : * ? " < > |)가 있거나 점·공백으로 끝납니다.';
    return fits(name) ? '' : `Windows는 폴더 이름을 ${MAX_CHARS}자까지만 허용합니다.`;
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
    return cutTitle(name);
}

// 길면 배우 정보는 지키고 제목 끝만 줄인다.
function cutTitle(name) {
    if (fits(name)) return name;
    const start = peopleIn(name)[0]?.start ?? name.length;
    const title = [...name.slice(0, start).trimEnd()];
    const rest = name.slice(start);
    const join = () => sanitize(`${title.join('').trimEnd()} ${rest}`);
    while (!fits(join()) && title.length) title.pop();
    return join();
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 정리한 폴더명에서 한국어 제목만 남긴다. 품번, 평가, 배우 정보를 떼고, 한글이 남지 않으면 빈 문자열.
// names: 아는 배우 이름(한국어, 일본어)
export function titleInFolder(folder, code, names) {
    const [letters, digits] = [code.slice(0, code.lastIndexOf('-')), code.slice(code.lastIndexOf('-') + 1)];
    let title = folder.normalize('NFC')
        .replace(/#(?!\d).*$/, '')      // 배우 정보. '#021' 같은 번호는 제목이다.
        .replace(new RegExp(`\\d*${escape(letters)}-?0*${digits}(?!\\d)`, 'i'), ' ')
        .replace(/\[(삭제|자막)\]/g, ' ')
        .replace(/(?<![A-Za-z0-9])(A+\s*\([^)]*\)|A{2,}(?![A-Za-z0-9-]))/g, ' ')
        .replace(/^\s*자막\s/, ' ')
        .replace(/\s+/g, ' ').trim();
    const known = names.filter(Boolean).sort((a, b) => b.length - a.length);
    for (let name; (name = known.find(n => title === n || title.endsWith(` ${n}`)));) title = title.slice(0, -name.length).trim();
    return /[가-힣]/.test(title) ? title : '';
}

// 다시 조회한 정보로 정리한 폴더명을 고친다: { name, notes: 고치지 못한 이유 }. 품번과 평가는 그대로 둔다.
// titleKo: 새 제목(없으면 제목을 그대로 둔다), actress: 다시 찾은 배우(주지 않으면 배우 정보를 그대로 둔다), people: 아는 배우 [{ ja, ko, sizes }]
export function refreshName(folder, code, { titleKo, actress, people }) {
    let name = sanitize(folder);
    const notes = [];
    if (titleKo) {
        const title = titleOnly(titleKo, actress ?? people.find(({ ja }) => ja === peopleIn(name)[0]?.ja));
        const old = titleInFolder(name, code, people.flatMap(({ ja, ko }) => [ja, ko]));
        const at = old ? name.indexOf(old) : -1;
        // 배우의 한국어명을 모르면 어디까지 제목인지 알 수 없다.
        const [lead] = peopleIn(name);
        const written = lead && name.slice(lead.start, lead.end).replace(/\s*#.*$/, '');
        if (lead && !people.some(({ ja, ko }) => ja === lead.ja && ko && written.endsWith(ko))) notes.push(`배우 자료에 ${lead.ja}의 한국어명이 없거나 달라 제목은 그대로 둠`);
        else if (at >= 0) name = name.slice(0, at) + title + name.slice(at + old.length);
        else if (old) notes.push('제목 사이에 평가가 있어 제목은 그대로 둠');
        else {
            const start = peopleIn(name)[0]?.start ?? name.length;
            name = sanitize(`${name.slice(0, start)} ${title} ${name.slice(start)}`);
        }
    }
    const found = peopleIn(name);
    for (const { ja, start, end, hasSizes } of actress === undefined ? [] : [...found].reverse()) {
        const written = name.slice(start, end).replace(/\s*#.*$/, '');
        // 배우가 여럿이면 누구를 바꿀지 알 수 없으므로 각자의 쓰리사이즈만 맞춘다.
        const person = (found.length === 1 && actress?.ko && actress) || people.find(p => p.ja === ja);
        if (!person?.ko) continue;
        // 한국어명 앞에 제목이 붙어 있을 수 있어, 아는 이름으로 끝날 때만 바꾼다.
        const ko = people.filter(p => p.ja === ja).map(p => p.ko).concat(person.ko).find(text => text && written.endsWith(text));
        if (!ko) {
            notes.push(`폴더명의 ${ja} 한국어명이 등록된 이름과 달라 그대로 둠`);
            continue;
        }
        const rest = hasSizes && person.sizes ? name.slice(end).replace(/^\s*\((?:[^()]|\([^()]*\))*\)/, '') : name.slice(end);
        name = `${name.slice(0, start + written.length - ko.length)}${personOf(person)}${rest}`;
    }
    return { name: cutTitle(found.length ? name : completeName(name, {}, actress)), notes };
}
