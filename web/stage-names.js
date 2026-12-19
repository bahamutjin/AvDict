// 활동명을 바꾼 듯하거나 이름이 겹치는 배우를 고르는 규칙. 같은 사람인지는 사용자가 정하고, 저장은 web/feed.js가 한다.
const bare = text => text.normalize('NFC').replace(/\s/g, '');
const KO = '[가-힣]+(?: [가-힣]+)?';
const PAIR = new RegExp(`(${KO})\\s*\\((${KO})\\)`, 'g');

// 대표 이름(mains: Map 이름 → 대표)을 끝까지 따라간 이름. 대표가 없으면 자기 이름, 서로를 가리켜 끝나지 않으면 ''.
export function topName(ja, mains) {
    const seen = new Set();
    let name = ja;
    while (mains.get(name)) {
        if (seen.has(name)) return '';
        seen.add(name);
        name = mains.get(name);
    }
    return name;
}

// 한국어명이 같은 다른 배우, 「아스카 아카(나기 히카루)」 꼴의 글 제목, 활동명을 말한 소개와 X 게시물에서 찾는다.
// people: [{ ja, ko, main }], titles: [제목], comments와 tweets: [[배우, 글]], aliases: 글에 적힌 이전 예명 [[배우, 이름, 한국어명, 출처주소]], seen: 이미 정한 일본어명
// 반환: [{ ja, ko, other, otherKo, why }]. other는 같은 사람일 수 있는 이름(모르면 '')
export function nameCandidates({ people, titles, comments, tweets, aliases = [], seen = new Set() }) {
    const by = new Map(people.map(person => [person.ja, person]));
    const mainOf = ja => by.get(ja)?.main || ja;
    const byKo = new Map();
    for (const { ja, ko } of people) if (ko) byKo.set(bare(ko), new Set([...byKo.get(bare(ko)) ?? [], mainOf(ja)]));
    const found = new Map();
    const add = (ja, other, why, otherKo = '') => {
        if (ja === other || (seen.has(ja) && (!other || seen.has(other)))) return;
        const key = [ja, other].sort().join('\n');
        if (!found.has(key)) found.set(key, { ja, ko: by.get(ja)?.ko ?? '', other, otherKo: by.get(other)?.ko || otherKo, why });
    };
    for (const [first, ...rest] of byKo.values()) for (const other of rest) add(first, other, '한국어명이 같음');
    for (const title of titles) {
        for (const [, a, b] of title.matchAll(PAIR)) {
            const [[now] = [], [old] = []] = [a, b].map(name => [...byKo.get(bare(name)) ?? []]);
            if (now || old) add(now ?? old, now && old ? old : '', `글 제목: ${title}`);
        }
    }
    for (const [ja, text] of comments) if (/활동명|개명|예명|이름으로 데뷔/.test(text)) add(mainOf(ja), '', `소개 글: ${text}`);
    for (const [ja, text] of tweets) if (text.includes(ja) && /改名|旧名|旧芸名/.test(text)) add(mainOf(ja), '', `X 게시물: ${text}`);
    for (const [ja, name, ko, url] of aliases) add(mainOf(ja), name, `글에 적힌 이전 예명: ${url}`, ko);
    return [...found.values()];
}
