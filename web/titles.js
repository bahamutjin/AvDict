import { cleanName } from '../lib/actress.js';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 번역할 본문: 앞의 품번과 끝의 배우명(읽는 법 포함)을 뗀다.
export function titleBody({ id, title, actresses }) {
    const body = title.replace(new RegExp(`^.*?${escape(id)}(?!\\d)[\\s\\-:\\[\\]()｜|]*`, 'i'), '').trim();
    const names = actresses.map(cleanName).filter(Boolean).map(escape);
    if (!names.length) return body;
    return body.replace(new RegExp(`(?:\\s+(?:${names.join('|')})(?:\\s+[ぁ-んー]+)?)+$`), '').trim() || body;
}

// 한글이 있고 일본어 가나가 없으면 이미 한국어 제목이다. 예: AVJB
export const isKorean = (text) => /[가-힣]/.test(text) && !/[ぁ-んァ-ヶ]/.test(text);
