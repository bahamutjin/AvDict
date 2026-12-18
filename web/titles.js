import { cleanName } from '../lib/actress.js';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 번역할 본문: 앞의 품번과 끝의 배우명(읽는 법 포함)을 뗀다.
// 품번의 앞 숫자 접두는 떼고 찾는다. 300NTK-387로 찾았어도 사이트 제목은 'NTK-387 …'일 수 있다(lib/fetcher.js search).
export function titleBody({ id, title, actresses }) {
    const body = title.replace(new RegExp(`^.*?${escape(id.replace(/^\d+(?=[A-Z])/i, ''))}(?!\\d)[\\s\\-:\\[\\]()｜|]*`, 'i'), '').trim();
    const names = actresses.map(cleanName).filter(Boolean).map(escape);
    if (!names.length) return body;
    return body.replace(new RegExp(`(?:\\s+(?:${names.join('|')})(?:\\s+[ぁ-んー]+)?)+$`), '').trim() || body;
}

// 번역 대신 AI가 보낸 거절 문구인지. 예: 해당 요청은 … 수행할 수 없습니다.
export const isRefusal = (ko) => /^["']?(번역 ?불가|죄송)/.test(ko)
    || (/요청|번역|불법|정책|지침|콘텐츠/.test(ko) && /(없|않|어렵|못합|불법입)(습)?니다/.test(ko));

// 한글이 있고 일본어 가나가 없으면 이미 한국어 제목이다. 예: AVJB
export const isKorean = (text) => /[가-힣]/.test(text) && !/[ぁ-んァ-ヶ]/.test(text);
