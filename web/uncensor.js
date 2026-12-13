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

// 번역을 부탁할 글. 목록에 없는 단어가 남아 있으면 문맥에 맞는 단어로 번역하게 한다.
export function toTranslate(title, words) {
    const restored = restore(title, words);
    return isMasked(restored) ? `${restored}\n(참고: ●, ○, * 등은 사이트가 단어를 가린 글자다. 문맥에 맞는 원래 단어로 보고 번역하고, 가린 글자를 번역에 남기지 마. 단, 미성년자를 가리키는 말이면 가린 그대로 둬.)` : restored;
}
