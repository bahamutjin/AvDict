// 활동명을 바꾼 배우의 이름을 대표(지금 이름) 하나로 잇는 규칙. 저장은 web/feed.js, 사이트 읽기는 web/avdbs.js가 한다.
const bare = text => text.normalize('NFC').replace(/\s/g, '');
const KO = '[가-힣]+(?: [가-힣]+)?';
const PAIR = new RegExp(`(${KO})\\s*\\((${KO})\\)`, 'g');

// 이름이 바뀐 듯한 배우: 한국어명이 같은 다른 배우, 「아스카 아카(나기 히카루)」 꼴의 글 제목, 활동명을 말한 소개와 X 게시물
// people: [{ ja, ko, main }], titles: [제목], comments와 tweets: [[배우, 글]]
export function nameCandidates({ people, titles, comments, tweets }) {
    const byKo = new Map();
    for (const { ja, ko, main } of people) if (ko && !main) byKo.set(bare(ko), [...byKo.get(bare(ko)) ?? [], ja]);
    const found = [...byKo.values()].filter(list => list.length > 1).flat();
    for (const title of titles) for (const [, a, b] of title.matchAll(PAIR)) found.push(...byKo.get(bare(a)) ?? [], ...byKo.get(bare(b)) ?? []);
    for (const [ja, text] of comments) if (/활동명|개명|예명|이름으로 데뷔/.test(text)) found.push(ja);
    for (const [ja, text] of tweets) if (text.includes(ja) && /改名|旧名|旧芸名/.test(text)) found.push(ja);
    const mains = new Map(people.filter(({ main }) => main).map(({ ja, main }) => [ja, main]));
    return [...new Set(found.map(ja => mains.get(ja) ?? ja))];
}

// actor: avdbs의 이름들. screenNames: 본인 X 계정의 표시 이름. people: 배우 정보 [{ ja, ko, birth, main }]
// counts: 모은 X 게시물에 나온 횟수 { 일본어명: 수 }. avdbs가 개명을 늦게 반영할 때가 있다.
// 대표는 본인 계정에 쓰는 이름, 없으면 요즘 게시물에 훨씬 많이 나오는 이름(4자 이상), 없으면 avdbs의 지금 이름이다. 다른 사람일 수 있는 이름은 '후보'로 남긴다.
// avdbs에 없어도 한국어명이 같고 생년월일이 어긋나지 않는 배우는 후보로 넣는다.
export function decideNames(actor, screenNames, people, counts = {}) {
    const births = Object.fromEntries(people.map(({ ja, birth }) => [ja, birth]));
    const names = [{ ja: actor.ja, ko: actor.ko, kind: '예전 활동명' }, ...actor.aliases];
    const used = names.filter(({ ja }) => screenNames.some(name => bare(name).includes(bare(ja)))).sort((a, b) => b.ja.length - a.ja.length)[0];
    const times = ({ ja }) => counts[ja] ?? 0;
    const often = names.filter(name => [...name.ja].length > 3 && times(name) >= 10 && times(name) >= 3 * times(names[0])).sort((a, b) => times(b) - times(a))[0];
    const main = used ?? often ?? names[0];
    const rows = names.filter(name => name !== main).map(({ ja, ko, kind }) => {
        const birth = births[ja];
        const sure = birth === undefined || (birth && actor.birth ? birth === actor.birth : [...ja].length > 2);
        return { ja, ko, kind: !ko ? kind : bare(ko) === bare(main.ko) ? '표기 차이' : '예전 활동명', state: sure ? '확인' : '후보' };
    });
    for (const { ja, ko, birth, main: linked } of people) {
        if (linked || !ko || bare(ko) !== bare(main.ko) || names.some(name => name.ja === ja) || (birth && actor.birth && birth !== actor.birth)) continue;
        rows.push({ ja, ko, kind: '표기 차이', state: '후보' });
    }
    return { main: { ja: main.ja, ko: main.ko }, rows };
}
