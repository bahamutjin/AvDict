import { readFileSync } from 'fs';
import { parseEnv } from 'util';

// v1에는 '-latest' 모델 이름이 없다.
const URL_GENERATE = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent';
// 작품 제목이 안전 필터에 막히지 않게 한다.
const SAFETY = ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT']
    .map(name => ({ category: `HARM_CATEGORY_${name}`, threshold: 'BLOCK_NONE' }));

export function geminiKey(envFile) {
    try {
        return parseEnv(readFileSync(envFile, 'utf-8')).GEMINI_API_KEY || '';
    } catch (err) {
        if (err.code === 'ENOENT') return '';
        throw err;
    }
}

// 일본어 제목을 한국어 한 줄로 번역한다.
export async function translateWithGemini(title, key) {
    const prompt = `다음 일본 AV 작품 제목을 자연스러운 한국어로 번역해줘.\n설명 없이 번역된 제목만 한 줄로 답해.\n제목: ${title}`;
    let res;
    try {
        res = await fetch(URL_GENERATE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },   // 주소에 넣으면 기록에 남는다.
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], safetySettings: SAFETY }),
            signal: AbortSignal.timeout(60000),
        });
    } catch (err) {
        throw new Error(`Gemini API 번역 실패: ${err.name === 'TimeoutError' ? '응답이 없습니다.' : '접속하지 못했습니다.'}`);
    }
    if (!res.ok) {
        const reason = { 400: 'API 키나 요청이 올바르지 않습니다.', 403: 'API 키에 권한이 없습니다.', 429: '사용량 한도를 넘었습니다.' }[res.status];
        throw new Error(`Gemini API 번역 실패: ${reason || `HTTP ${res.status}`}`);
    }
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || []).filter(part => !part.thought).map(part => part.text || '').join('').trim();
    return text.split(/\r?\n/)[0].trim();
}
