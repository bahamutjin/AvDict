// FANZA 배우 사진 파일 이름(pics.dmm.co.jp/mono/actjpgs/<성_이름>.jpg)을 만든다. 순수 함수만 둔다.
// FANZA는 가나를 그대로 훈령식으로 적는다: し→si, ち→ti, つ→tu, ふ→hu, じ→zi, しょ→syo, 장음도 적는다(こう→kou, ゆう→yuu).
//   (2026-12-18 확인: takahasi_syouko, huzimori_riho, asou_nozomi, asakura_yuu는 있고 shouko·fujimori·aso는 없음)
// 가나 읽기가 있으면 그대로 바꾸고, 한국어명·헵번식 로마자만 있으면 장음을 모르므로 장음을 하나씩 넣어 본 후보를 더한다.
// 쓰는 곳: scripts/fill-profile-photos-2.mjs
import { kanaToKo, splitReading } from './kana-ko.js';

const toHira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const KANA1 = {
    あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
    が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', さ: 'sa', し: 'si', す: 'su', せ: 'se', そ: 'so',
    ざ: 'za', じ: 'zi', ず: 'zu', ぜ: 'ze', ぞ: 'zo', た: 'ta', ち: 'ti', つ: 'tu', て: 'te', と: 'to',
    だ: 'da', ぢ: 'zi', づ: 'zu', で: 'de', ど: 'do', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
    は: 'ha', ひ: 'hi', ふ: 'hu', へ: 'he', ほ: 'ho', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
    ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
    や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'wo', ん: 'n', ゔ: 'bu',
    ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
};
const SMALL = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
const YOON_HEAD = { き: 'ky', ぎ: 'gy', し: 'sy', じ: 'zy', ち: 'ty', ぢ: 'zy', に: 'ny', ひ: 'hy', び: 'by', ぴ: 'py', み: 'my', り: 'ry' };

// 가나 → 훈령식 로마자. 모르는 글자가 있으면 ''
export function kanaToDmm(kana) {
    const s = toHira(String(kana).replace(/\s+/g, ''));
    let out = '', double = false;
    for (let i = 0; i < s.length; i++) {
        const c = s[i], next = s[i + 1];
        let syl;
        if (c === 'っ') { double = true; continue; }
        if (c === 'ー') { out += out.match(/[aiueo]$/)?.[0] ?? ''; continue; }
        if (YOON_HEAD[c] && SMALL[next]) { syl = YOON_HEAD[c] + SMALL[next]; i++; }
        else syl = KANA1[c];
        if (!syl) return '';
        if (double && /^[^aiueon]/.test(syl)) syl = syl[0] + syl;
        double = false;
        out += syl;
    }
    return out;
}

// 한글 한 글자(일본 이름 한국어 표기) → 훈령식 로마자 후보. 받침은 ㄴ·ㅇ(→n), ㅅ(→다음 자음 겹침)만
const VOWEL = { 0: 'a', 1: 'e', 2: 'ya', 4: 'o', 5: 'e', 6: 'yo', 8: 'o', 9: 'wa', 12: 'yo', 13: 'u', 14: 'wo', 16: 'wi', 15: 'we', 17: 'yu', 18: 'u', 19: 'i', 20: 'i' };
const INITIAL = ['g', 'k', 'n', 'd', 't', 'r', 'm', 'b', 'p', 's', 's', '', 'z', 't', 't', 'k', 't', 'p', 'h'];
function hangulSyllable(ch) {
    const code = ch.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return null;
    const l = Math.floor(code / 588), v = Math.floor((code % 588) / 28), t = code % 28;
    const vowel = VOWEL[v];
    if (!vowel || ![0, 4, 21, 19].includes(t)) return null;
    let c = INITIAL[l];
    const u = v === 18;   // ㅡ
    let options;
    if (l === 14 || ((l === 10 || l === 13) && u)) {   // ㅊ, 쓰·쯔
        options = [u ? 'tu' : vowel === 'i' ? 'ti' : vowel.startsWith('y') ? 't' + vowel : 'ty' + vowel];
    } else if (l === 16 && u) options = ['to'];   // 트
    else if (l === 12) {   // ㅈ: 자=ざ/じゃ, 조=ぞ/じょ, 주=じゅ/ず, 즈=ず
        options = u ? ['zu'] : vowel === 'i' ? ['zi'] : vowel.startsWith('y') ? ['z' + vowel]
            : vowel === 'a' ? ['za', 'zya'] : vowel === 'o' ? ['zo', 'zyo'] : vowel === 'u' ? ['zyu', 'zu'] : ['ze'];
    } else if (l === 9 || l === 10) {   // ㅅ: 시=si, 샤=sya, 쇼=syo, 슈=syu
        options = [vowel === 'i' ? 'si' : 's' + vowel];
    } else if (l === 18 && vowel === 'u') options = ['hu'];
    else options = [c + vowel];
    return { options, final: t === 19 ? 'double' : t ? 'n' : '' };
}

// 한국어명 한 단어 → 훈령식 로마자 후보들(자·조·주 두 갈래). 한글이 아닌 글자가 있으면 []
export function hangulToDmm(word) {
    let list = [''];
    let double = false;
    for (const ch of String(word)) {
        const syl = hangulSyllable(ch);
        if (!syl) return [];
        list = list.flatMap((head) => syl.options.map((o) => head + (double && /^[^aiueo]/.test(o) ? o[0] : '') + o));
        double = syl.final === 'double';
        if (syl.final === 'n') list = list.map((s) => s + 'n');
    }
    return [...new Set(list)].slice(0, 4);
}

// 헵번식 로마자 한 단어 → 훈령식. 영문자가 아닌 것이 남으면 ''
export function hepburnToDmm(word) {
    const s = String(word).toLowerCase().replace(/[ōô]/g, 'ou').replace(/[ūû]/g, 'uu').replace(/[āâ]/g, 'aa').replace(/['’-]/g, '')
        .replace(/oh(?=[^aiueo]|$)/g, 'oo').replace(/m(?=[bp])/g, 'n')
        .replace(/tch/g, 'tty').replace(/sh/g, 'sy').replace(/ch/g, 'ty').replace(/tsu/g, 'tu').replace(/j/g, 'zy').replace(/fu/g, 'hu')
        .replace(/syi/g, 'si').replace(/tyi/g, 'ti').replace(/zyi/g, 'zi').replace(/zye/g, 'ze');
    return /^[a-z]+$/.test(s) ? s : '';
}

// 장음을 모르는 이름에 장음을 하나 넣은 후보(점수 높은 순). last: 성의 마지막 음절이면 to·do 등을 먼저
const SYLLABLE = /[^aiueo]*[aiueo]|[^aiueo]+$/g;
function lengthened(word, isSurname) {
    const parts = word.match(SYLLABLE) ?? [];
    const out = [];
    parts.forEach((p, i) => {
        let score = 0, longer = '';
        if (/yu$/.test(p)) { score = 3; longer = p + 'u'; }
        else if (/[^aiueo]yo$/.test(p)) { score = 3; longer = p + 'u'; }
        else if (p === 'o' && i === 0) { score = 1; longer = 'oo'; }
        else if (/[^aiueo]o$/.test(p)) {
            score = isSurname && i === parts.length - 1 && /(^|n)(t|d|k|g|s|n|h|b|y)o$/.test(p) ? 2 : /(^|n)(k|y|s|t|r)o$/.test(p) ? 1.5 : 0;
            if (score) longer = p + 'u';
        }
        if (longer) out.push({ score, word: [...parts.slice(0, i), longer, ...parts.slice(i + 1)].join('') });
    });
    return out.sort((a, b) => b.score - a.score);
}

// 장음 줄인 이름(yuumi→yumi, ryou→ryo, oosima→osima)
export const shorten = (word) => word.replace(/ou/g, 'o').replace(/uu/g, 'u').replace(/oo/g, 'o');

// 성·이름 후보들(장음 모름)에서: 그대로인 것 모두 → 장음 하나 넣은 것들(점수 순)
function guessNames(surs, givens, max) {
    // 자·조·주를 두 갈래로 읽은 조합은 첫 조합보다 낮게 친다.
    const combos = surs.flatMap((sur) => givens.map((given) => [sur, given]));
    const scored = combos.flatMap(([sur, given], c) => [
        ...(c ? [{ score: 1.8 - c / 10, name: `${sur}_${given}` }] : []),
        ...lengthened(sur, true).map((x) => ({ score: x.score - c, name: `${x.word}_${given}` })),
        ...lengthened(given, false).map((x) => ({ score: x.score - c, name: `${sur}_${x.word}` })),
    ]);
    return [`${combos[0][0]}_${combos[0][1]}`, ...scored.sort((a, b) => b.score - a.score).map((x) => x.name)].slice(0, max);
}

const dropLong = (s) => s.replace(/\s+/g, '').replace(/([코토노호모요로고도보포조소초쇼료쿄])[우오]/g, '$1').replace(/([쿠누후무유루구두부푸주수추슈류큐])우/g, '$1');

// 가나 읽기를 한국어명의 띄어쓰기에 맞춰 [성, 이름]으로 나눈다. 못 나누면 null
export function splitByKo(reading, ko) {
    const r = [...toHira(String(reading).replace(/\s+/g, ''))];
    const words = String(ko).trim().split(/\s+/);
    if (words.length !== 2) return null;
    const sur = dropLong(words[0]), all = dropLong(words.join(''));
    if (dropLong(kanaToKo(r.join(''))) !== all) return null;
    // 맞는 자리 중 가장 긴 성(さとう|ゆうみ, さと|うゆうみ 중 앞)
    for (let k = r.length - 1; k >= 1; k--) {
        if (/[ゃゅょっぁぃぅぇぉー]/.test(r[k])) continue;
        if (dropLong(kanaToKo(r.slice(0, k).join(''))) === sur) return [r.slice(0, k).join(''), r.slice(k).join('')];
    }
    return null;
}

const valid = (name) => /^[a-z]+(_[a-z]+)?$/.test(name);

// 배우 한 명의 FANZA 이름 후보(최대 max개, 앞이 먼저). actor: { ja, reading(가나), ko(한국어명), roman(헵번식) }
// 반환: [{ name, how }]
export function dmmCandidates({ ja = '', reading = '', ko = '', roman = '' }, max = 4) {
    const out = [];
    const add = (name, how) => { if (valid(name) && !out.some((x) => x.name === name)) out.push({ name, how }); };
    if (reading) {
        const parts = splitByKo(reading, ko) ?? splitReading(ja, reading).kana;
        if (parts) {
            const [sur, given] = parts.map(kanaToDmm);
            if (sur && given) {
                add(`${sur}_${given}`, '가나 읽기');
                add(`${shorten(sur)}_${shorten(given)}`, '가나 읽기(장음 줄임)');
            }
        }
    }
    const koWords = String(ko).trim().split(/\s+/).filter(Boolean);
    if (out.length < max && koWords.length === 2) {
        const [surs, givens] = koWords.map(hangulToDmm);
        if (surs.length && givens.length) for (const name of guessNames(surs, givens, max)) add(name, '한국어명');
    }
    const romanWords = String(roman).trim().split(/\s+/).filter(Boolean);
    if (romanWords.length === 2) {
        const [given, sur] = romanWords.map(hepburnToDmm);
        if (sur && given) {
            const names = guessNames([sur], [given], max);
            // 로마자에서 나온 이름은 한국어명 후보보다 앞에 둔다(가나 읽기 후보 뒤)
            const firstKo = out.findIndex((x) => x.how === '한국어명');
            for (const name of names.reverse()) {
                if (out.some((x) => x.name === name)) continue;
                out.splice(firstKo < 0 ? out.length : firstKo, 0, { name, how: '로마자' });
            }
        }
    }
    return out.slice(0, max);
}
