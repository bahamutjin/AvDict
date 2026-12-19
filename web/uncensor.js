// 사이트가 제목에서 ●로 가린 단어를 번역하기 전에 원래 단어로 바꾼다. 예: レ●プ → レイプ
const MASK = '[●○◯〇＊*■]';
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// censored_words.txt의 내용을 [찾을 정규식, 원래 단어] 목록으로 바꾼다. 긴 단어부터 찾아야 일부만 바뀌지 않는다.
export const parseWords = (text) => text.replace(/^﻿/, '').split('\n')
    .filter(line => !line.trim().startsWith('#')).map(line => line.normalize('NFC').split('=').map(word => word.trim()))
    .filter(([masked, word]) => word && new RegExp(MASK).test(masked))
    .sort(([a], [b]) => b.length - a.length)
    .map(([masked, word]) => [new RegExp(masked.split(new RegExp(MASK)).map(escape).join(MASK), 'g'), word]);

export const restore = (title, words) => words.reduce((text, [masked, word]) => text.replace(masked, () => word), title);

// 글자 사이나 앞뒤에 붙은 것만 가린 글자로 본다. '5月○日'이나 따로 떨어진 장식은 제외한다.
const isMasked = (title) => new RegExp(`[\\p{L}ー]${MASK}|${MASK}[\\p{L}ー]`, 'u').test(title.replace(/[年月]\S日/g, ''));

// 미성년자를 가리키는 말이 있는 제목은 가린 단어를 되살리지 않는다. 中●し(中出し)는 中学이 아니다.
const MINOR = new RegExp(`小学|中学生|高校生|校生|学生服|幼女|幼児|児童|園児|ロリ|少女|未成年|[JＪ][SCKＳＣＫ](?![A-Za-z])`
    + `|女子${MASK}|${MASK}(学|校)?生|学${MASK}|[小高]${MASK}|中${MASK}(?!し)|${MASK}[校学]|幼${MASK}|少${MASK}|ロ${MASK}|${MASK}リ(?!ー)|[JＪ]${MASK}|${MASK}[CKＣＫ](?![A-Za-z])`
    + `|초등|중학생|고등학생|고교생|여학생|여고생|여중생|소녀|로리|미성년|${MASK}등|${MASK}학생|[여초중고]${MASK}|${MASK}생`);

export const isMinorTitle = title => MINOR.test(title);

// 가린 단어를 되살려 번역할 제목인지
export const isCensored = (title) => isMasked(title) && !MINOR.test(title);

// 번역을 부탁할 글. 가린 단어를 원래 단어로 바꾸고, 목록에 없어 남은 단어는 문맥에 맞게 번역하게 한다.
export function toTranslate(title, words) {
    if (!isCensored(title)) return title;
    const restored = restore(title, words);
    const term = restored.includes('中出し') ? " 中出し는 '나카다시'로 번역해." : '';
    const rest = isMasked(restored) ? ' ●, ○, * 등은 사이트가 단어를 가린 글자이니 문맥에 맞는 원래 단어로 보고 번역해. 단, 미성년자를 가리키는 말이면 가린 그대로 둬.' : '';
    return `${restored}\n(참고: 단어를 순화하거나 ●, ○, *로 가리지 말고 뜻 그대로 번역해.${term}${rest} 이 참고는 번역하지 마.)`;
}

// texts의 앞 글부터 모든 번역기에 차례로 부탁한다. 마음에 드는(good) 번역이 없으면 처음 받은 번역을 쓴다.
export async function translateInOrder(ways, texts, good) {
    const errors = new Set();
    for (const text of texts) {
        let spare;
        for (const [name, translate] of ways) {
            try {
                const ko = await translate(text);
                if (good(ko)) return { name, ko };
                spare ??= { name, ko };
            } catch (err) {
                errors.add(err.message);
            }
        }
        if (spare) return spare;
    }
    throw new Error([...errors].join(' / '));
}
