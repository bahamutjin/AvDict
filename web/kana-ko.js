// 배우 일본어명의 가나 읽기(가슴.읽기)를 한국어명으로 바꾼다. 순수 함수만 둔다(DB·네트워크 없음).
// 표기는 커뮤니티 관용을 따른다: つ→츠, 어두 탁음 그대로(가→가), 장음(おう·おお·うう·ー)은 적지 않는다(쿠도, 유리).
// 한국어명이 있는 배우 204명으로 시험해 90%가 그대로, 96%가 띄어쓰기까지 빼면 같았다(2026-12-18).
// 쓰는 곳: scripts/fill-ko-names.mjs

const toHira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const BASE = {
    あ: '아', い: '이', う: '우', え: '에', お: '오', か: '카', き: '키', く: '쿠', け: '케', こ: '코',
    が: '가', ぎ: '기', ぐ: '구', げ: '게', ご: '고', さ: '사', し: '시', す: '스', せ: '세', そ: '소',
    ざ: '자', じ: '지', ず: '즈', ぜ: '제', ぞ: '조', た: '타', ち: '치', つ: '츠', て: '테', と: '토',
    だ: '다', ぢ: '지', づ: '즈', で: '데', ど: '도', な: '나', に: '니', ぬ: '누', ね: '네', の: '노',
    は: '하', ひ: '히', ふ: '후', へ: '헤', ほ: '호', ば: '바', び: '비', ぶ: '부', べ: '베', ぼ: '보',
    ぱ: '파', ぴ: '피', ぷ: '푸', ぺ: '페', ぽ: '포', ま: '마', み: '미', む: '무', め: '메', も: '모',
    や: '야', ゆ: '유', よ: '요', ら: '라', り: '리', る: '루', れ: '레', ろ: '로', わ: '와', を: '오', ゔ: '부',
    ぁ: '아', ぃ: '이', ぅ: '우', ぇ: '에', ぉ: '오',
};
const YOON = {
    きゃ: '캬', きゅ: '큐', きょ: '쿄', ぎゃ: '갸', ぎゅ: '규', ぎょ: '교', しゃ: '샤', しゅ: '슈', しょ: '쇼',
    じゃ: '자', じゅ: '주', じょ: '조', ちゃ: '차', ちゅ: '추', ちょ: '초', ぢゃ: '자', ぢゅ: '주', ぢょ: '조',
    にゃ: '냐', にゅ: '뉴', にょ: '뇨', ひゃ: '햐', ひゅ: '휴', ひょ: '효', びゃ: '뱌', びゅ: '뷰', びょ: '뵤',
    ぴゃ: '퍄', ぴゅ: '퓨', ぴょ: '표', みゃ: '먀', みゅ: '뮤', みょ: '묘', りゃ: '랴', りゅ: '류', りょ: '료',
    ふぁ: '파', ふぃ: '피', ふぇ: '페', ふぉ: '포', てぃ: '티', でぃ: '디', とぅ: '투', うぃ: '위', うぇ: '웨', うぉ: '워',
    しぇ: '셰', じぇ: '제', ちぇ: '체', ゔぁ: '바',
};
const isOpen = (syl) => (syl.charCodeAt(0) - 0xac00) % 28 === 0;   // 받침 없는 한글
const vowelOf = (syl) => ({ 0: 'a', 5: 'e', 20: 'i', 8: 'o', 13: 'u', 12: 'o', 17: 'u', 2: 'a', 6: 'e' })[(((syl.charCodeAt(0) - 0xac00) / 28) | 0) % 21];
// 장음으로 보고 적지 않는 가나: o단 뒤 う·お, u단 뒤 う. 뒤에 모음 가나가 이어지면 장음이 아니다.
const isLong = (c, prev, next) => (c === 'う' && (prev === 'o' || prev === 'u')) || (c === 'お' && prev === 'o') ? !(next && 'あいうえお'.includes(next)) : false;

// 가나 → 한글(띄어쓰기 없음). ん은 ㄴ, っ은 ㅅ 받침.
export function kanaToKo(kana) {
    const s = toHira(kana).replace(/ー/g, '');
    const out = [];
    for (let i = 0; i < s.length; i++) {
        if (YOON[s.slice(i, i + 2)]) { out.push(YOON[s.slice(i, ++i + 1)]); continue; }
        const c = s[i];
        const prev = out.at(-1);
        if ((c === 'ん' || c === 'っ') && prev && isOpen(prev)) { out[out.length - 1] = String.fromCharCode(prev.charCodeAt(0) + (c === 'ん' ? 4 : 19)); continue; }
        if (prev && isOpen(prev) && isLong(c, vowelOf(prev), s[i + 1])) continue;
        out.push(BASE[c] ?? c);
    }
    return out.join('');
}

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}ー]+/u;
const hasKana = (s) => KANA.test(s);

// known: [{ ja, ko }] 한국어명이 있는 배우. 띄어 쓴 한국어명에서 한국어 성·이름 빈도와 "한자 성 → 한국어 성" 사전을 만든다.
function surnameData(known) {
    const dict = new Map(), freq = new Map(), given = new Map();
    for (const { ja, ko } of known) {
        if (!ko.includes(' ')) continue;
        const [sur, name] = ko.split(' ');
        freq.set(sur, (freq.get(sur) ?? 0) + 1);
        given.set(name, (given.get(name) ?? 0) + 1);
        const tail = ja.match(new RegExp(`${KANA.source}$`, 'u'))?.[0];
        if (!tail || tail.length >= ja.length) continue;
        const kanji = ja.slice(0, -tail.length);   // 結月りあ → 結月
        if (!dict.has(kanji)) dict.set(kanji, new Set());
        dict.get(kanji).add(sur);
    }
    return { dict, freq, given };
}
const cache = new WeakMap();
// 한자만인 이름에서 성이 될 수 있는 글자 수: 2글자 1, 3글자 1~2, 4글자 이상 2~3
const surnameLens = (len) => (len <= 2 ? [1] : len === 3 ? [1, 2] : [2, 3]);

// 읽기를 [성, 이름] 가나로 나눈다. 반환: { kana: [성, 이름] | null, how: 나눈 근거 }
export function splitReading(ja, reading, known = []) {
    const r = toHira(reading);
    // 1) 한자와 가나가 섞인 이름은 가나 부분이 그대로 읽기에 있다(結月りあ, かたよせ萩花).
    const tail = toHira(ja.match(new RegExp(`${KANA.source}$`, 'u'))?.[0] ?? '');
    if (tail && tail.length < ja.length && r.endsWith(tail) && tail.length < r.length) return { kana: [r.slice(0, -tail.length), tail], how: '가나 이름' };
    const head = toHira(ja.match(new RegExp(`^${KANA.source}`, 'u'))?.[0] ?? '');
    if (head && head.length < ja.length && r.startsWith(head) && head.length < r.length) return { kana: [head, r.slice(head.length)], how: '가나 성' };
    if (tail && tail.length < ja.length) return { kana: null, how: '가나가 읽기와 다름' };   // 花衣つばき → はないづばき(연탁)

    // 2) 한자만이거나 가나만인 이름은 다른 배우의 한국어명에서 성·이름을 찾는다.
    if (!cache.has(known)) cache.set(known, surnameData(known));
    const { dict, freq, given } = cache.get(known);
    const full = [...r];
    const kanjiOnly = !hasKana(ja);
    let best = null;
    for (let k = 2; k < full.length - 1; k++) {   // 성·이름 모두 2모라 이상
        // 장음 앞에서는 자르지 않는다(さと|うあすな).
        if (isLong(full[k], vowelOf(kanaToKo(full[k - 1]).at(-1) || '가'))) continue;
        const sur = kanaToKo(full.slice(0, k).join(''));
        let score = 0, how = '';
        for (const n of kanjiOnly ? surnameLens(ja.length) : []) {
            if (dict.get(ja.slice(0, n))?.has(sur)) { score = 100 + n; how = '같은 한자 성'; }
            // 앞 n글자가 같은 다른 배우의 한국어 성(小野寺舞 ↔ 小野寺xx 오노데라)
            else if (!score && known.some((m) => m.ko.includes(' ') && m.ja.startsWith(ja.slice(0, n)) && m.ko.split(' ')[0] === sur)) { score = 50 + n; how = '같은 한자 성'; }
        }
        // 한자만인 이름은 성 한자 수 비율과 모라 비율이 가까운 쪽을 더 쳐 준다(花柳|杏奈 → はなやぎ|あんな).
        const gap = kanjiOnly ? Math.abs(k / full.length - (ja.length >= 5 ? 0.6 : 0.5)) : 0;
        if (!score) {
            const sf = freq.get(sur) ?? 0, gf = given.get(kanaToKo(full.slice(k).join(''))) ?? 0;
            if (sf || gf) { score = ((sf > 0) + (gf > 0)) * 20 + Math.min(sf + gf, 19) / 2 - 40 * gap; how = sf && gf ? '알려진 성·이름' : sf ? '알려진 한국어 성' : '알려진 한국어 이름'; }
            else if (kanjiOnly) { score = -40 * gap; how = '글자 수 비율'; }
        }
        // 4글자 이상 한자 이름을 첫 한자 하나의 성 읽기(花 → 하나)에서 자르면 성이 1글자가 되므로 깎는다.
        if (kanjiOnly && ja.length >= 4 && score < 50 && dict.get(ja[0])?.has(sur)) score -= 30;
        if (how && (!best || score > best.score)) best = { k, score, how };   // 같은 점수면 짧은 성
    }
    return best ? { kana: [full.slice(0, best.k).join(''), full.slice(best.k).join('')], how: best.how } : { kana: null, how: '나누지 못함' };
}

// 규칙 변환 결과. 나누지 못하면 띄어쓰기 없이 준다.
export function ruleKo(ja, reading, known = []) {
    const { kana, how } = splitReading(ja, reading, known);
    return { ko: kana ? kana.map(kanaToKo).join(' ') : kanaToKo(reading), how };
}

// 가슴 표처럼 (ja, 읽기)만 있는 배우 중 "한자 성 + 가나 이름" 꼴은 한국어명 없이도 성·이름을 안다. 나누기 사전에 더한다.
export function readingNames(rows) {
    return rows.flatMap(({ ja, reading }) => {
        const { kana, how } = splitReading(ja, reading);
        return how === '가나 이름' ? [{ ja, ko: kana.map(kanaToKo).join(' ') }] : [];
    });
}

// 두 한국어명 비교: '같음' | '띄어쓰기' | '장음' | '다름'
const norm = (s) => s.replace(/\s+/g, '');
const dropLong = (s) => norm(s).replace(/([코토노호모요로고도보포조소초쇼료쿄])[우오]/g, '$1').replace(/([쿠누후무유루구두부푸주수추슈류큐])우/g, '$1');
export function compareKo(a, b) {
    if (a === b) return '같음';
    if (norm(a) === norm(b)) return '띄어쓰기';
    if (dropLong(a) === dropLong(b)) return '장음';
    return '다름';
}

function distance(a, b) {
    [a, b] = [[...a], [...b]];
    let row = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
        row = next;
    }
    return row[b.length];
}

// 배우 태그가 달린 글 제목에서 규칙 결과와 가장 가까운 한글 낱말(1~2개)을 고른다. 글자의 1/3 넘게 다르면 null.
const STOP = new Set(['모파', '자막', '자막파일포함', '자막포함', '작품']);
export function titleKo(titles, rule) {
    let best = null;
    for (const title of titles) {
        const words = (title.match(/[가-힣]+/g) ?? []).filter((w) => !STOP.has(w));
        for (let i = 0; i < words.length; i++) for (const n of [1, 2]) {
            if (i + n > words.length) continue;
            const ko = words.slice(i, i + n).join(' ');
            const d = distance(norm(ko), norm(rule)) / Math.max(norm(rule).length, 1);
            if (!best || d < best.d) best = { ko, d, title };
        }
    }
    return best && best.d <= 0.34 ? { ko: best.ko, title: best.title } : null;
}

export const SOURCE_RULE = '(읽기 변환)';
export const SOURCE_COMMUNITY = '(커뮤니티 표기)';
const FOREIGN = /[ァィゥェォヴー]/;   // 외래어 가타카나(クリスティーナ, シエル는 커뮤니티 표기가 규칙과 다르다)

// 한 배우의 한국어명을 정한다.
// alias: 배우_활동명의 한국어명, titles: 그 배우 태그가 달린 글 제목들.
// 반환: { ko, sure: '높음' | '추정', source, how, note, check: 채우지 말고 확인할 이유('' 이면 채움) }
export function decideKo({ ja, reading, known = [], alias = '', titles = [] }) {
    const rule = ruleKo(ja, reading, known);
    const hit = alias ? { ko: alias, title: '배우_활동명' } : titleKo(titles, rule.ko);
    const same = hit && compareKo(rule.ko, hit.ko);
    const result = { rule: rule.ko, how: rule.how, note: hit ? `${hit.ko} (${hit.title})` : '' };
    if (hit && same !== '다름') {
        // 띄어쓰기는 띄어 쓴 쪽, 장음은 커뮤니티 쪽을 따른다.
        const ko = same === '띄어쓰기' && !hit.ko.includes(' ') ? rule.ko : hit.ko;
        return { ...result, ko, sure: '높음', source: SOURCE_COMMUNITY, check: '' };
    }
    const check = hit ? '커뮤니티 표기가 규칙과 다름'
        : !rule.ko.includes(' ') ? '띄어쓰기 미정'
        : rule.how === '글자 수 비율' ? '성·이름 경계가 글자 수 추측'
        : FOREIGN.test(reading) || FOREIGN.test(ja) ? '외래어 가타카나'
        : rule.how.startsWith('가나') ? '' : oddParts(rule.ko);
    return { ...result, ko: rule.ko, sure: '추정', source: SOURCE_RULE, check };
}

// 한 글자짜리 성이나 이름(蘭々 → 란 란)은 잘못 띄웠을 수 있다. 가나로 나눈 이름(堀北わん → 호리키타 완)은 믿는다.
const oddParts = (ko) => (ko.split(' ').some((part) => part.length < 2) ? '한 글자 성·이름' : '');
