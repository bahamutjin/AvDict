// 피드 글에서 긁어온 제작사 이름을 대표 이름으로 묶는 규칙.
// 원본 값은 바꾸지 않고, 대표 이름을 따로 계산만 한다(저장·DB는 다루지 않음).

// 대표 이름(영문 공식 표기)과 별칭. labels는 레이블 이름만 단독으로 올라온 경우 상위 제작사로 묶는다.
export const MAKERS = [
    { name: 'S1 NO.1 STYLE', aliases: ['S1', 'S1 넘버원 스타일', 'エスワン ナンバーワンスタイル', 'エスワン'] },
    { name: 'MOODYZ', aliases: ['무디즈', 'MOODIZ', 'ムーディーズ'] },
    { name: 'IDEA POCKET', aliases: ['IDEAPOCKET', '아이디어 포켓', 'アイデアポケット'] },
    { name: 'Madonna', aliases: ['마돈나', 'マドンナ'] },
    { name: 'PRESTIGE', aliases: ['프레스티지', 'プレステージ'] },
    { name: 'SOD Create', aliases: ['SOD크리에이트', 'SOD CTEATE', 'SODクリエイト'] },
    { name: 'kawaii*', aliases: ['kawaii', '카와이'] },
    { name: 'E-BODY', aliases: ['이바디'] },
    { name: 'FALENO', aliases: ['팔레노'], labels: ['FALENO star', 'FALENO TUBE'] },
    { name: 'Attackers', aliases: ['어태커즈', 'アタッカーズ'] },
    { name: 'MAX-A', aliases: ['맥스에이'] },
    { name: 'Premium', aliases: ['프리미엄', 'PRIMIUM', 'プレミアム'] },
    { name: 'OPPAI', aliases: ['옵파이', 'おっぱい'] },
    { name: 'KMP', aliases: ['ケイ・エム・プロデュース'] },
    { name: 'DAHLIA', aliases: ['달리아', 'ダリア'] },
    { name: 'DAS!', aliases: ['다슷!', 'ダスッ!'] },
    { name: 'Tameike Goro', aliases: ['TAMEIKE', '타메이케', '타메이케고로', '溜池ゴロー'] },
    { name: 'HONNAKA', aliases: ['혼나카', '本中'] },
    { name: 'MUTEKI', aliases: ['무테키'] },
    { name: 'CENTER VILLAGE', aliases: ['센터 빌리지', 'センタービレッジ'] },
    { name: 'NAGAE STYLE', aliases: ['나가에스타일', 'ナガエスタイル'] },
    { name: 'Fitch', aliases: ['ファイチ'] },
    { name: 'Takara Eizou', aliases: ['타카라 영상', 'タカラ映像'] },
    { name: 'Chijo Heaven', aliases: ['치녀 헤븐', '痴女ヘブン'] },
    { name: 'GLORY QUEST', aliases: ['글로리퀘스트', 'グローリークエスト'] },
    { name: 'ROYAL', aliases: [] },
    { name: 'MARRION', aliases: [] },
    { name: 'PLANET PLUS', aliases: ['플라넷플라스', 'プラネットプラス'] },
    { name: 'Wanz Factory', aliases: ['완즈 팩토리', 'ワンズファクトリー'] },
    { name: 'VENUS', aliases: [] },
    { name: 'JET Eizou', aliases: ['JET 영상', 'JET映像'] },
    { name: "DEEP'S", aliases: ['딥스', 'ディープス'] },
    { name: 'Alice Japan', aliases: ['アリスJAPAN'] },
    { name: 'Dream Ticket', aliases: ['드림 티켓', 'ドリームチケット'] },
    { name: 'h.m.p', aliases: [] },
    { name: 'SHIGEKI', aliases: [] },
    { name: 'CANDY', aliases: [] },
    { name: 'Karma', aliases: ['카루마', 'カルマ'] },
    { name: 'Plum', aliases: ['뿌라무', 'ぷらむ'] },
    { name: 'Momotaro Eizou Shuppan', aliases: ['모모타로 영상 출판', '桃太郎映像出版'] },
    { name: 'MAXING', aliases: ['맥싱', 'マキシング'] },
    { name: 'Mother', aliases: ['마더', 'マザー'] },
    { name: 'GAIN CORPORATION', aliases: ['게인코포레이션', 'ゲインコーポレーション'] },
    // 영문 공식 표기를 확인하지 못한 곳은 일본어 원표기를 대표 이름으로 둔다.
    { name: '青春リクリエイター', aliases: [] },
    { name: '素人CLOVER', aliases: [] },
    { name: 'ラハイナ東海', aliases: [] },
    { name: 'なまなま', aliases: [] },
    { name: 'ROOKIE', aliases: [] },
    { name: 'KUKI', aliases: [] },
    { name: 'JIMMY SCANDAL', aliases: [] },
    { name: 'Hsoda', aliases: [] },
    { name: 'First Star', aliases: [] },
    { name: 'DOC', aliases: [] },
    { name: 'BeFree', aliases: [] },
];

// 보기 좋게 정리: NFKC(전각→반각 등), 따옴표 통일, 공백 하나로.
function clean(s) {
    return String(s ?? '')
        .normalize('NFKC')
        .replace(/[‘’`´]/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

// 비교용 키: 공백 제거 + 소문자.
function keyOf(s) {
    return clean(s).replace(/ /g, '').toLowerCase();
}

const MAKER_INDEX = new Map(); // 키 → 대표 이름
const LABEL_INDEX = new Map(); // 키 → { maker, label }
for (const m of MAKERS) {
    for (const a of [m.name, ...m.aliases]) MAKER_INDEX.set(keyOf(a), m.name);
    for (const l of m.labels ?? []) LABEL_INDEX.set(keyOf(l), { maker: m.name, label: l });
}

// 이름 하나를 찾는다. '카와이(kawaii)'처럼 괄호가 있으면 전체 → 괄호 밖 → 괄호 안 순서로 본다.
function lookup(name) {
    const candidates = [name];
    const paren = name.match(/^(.*?)\s*\((.*)\)\s*$/);
    if (paren) candidates.push(paren[1], paren[2]);
    for (const c of candidates) {
        const k = keyOf(c);
        if (MAKER_INDEX.has(k)) return { maker: MAKER_INDEX.get(k), label: '' };
        if (LABEL_INDEX.has(k)) return LABEL_INDEX.get(k);
    }
    return null;
}

// raw → { maker, label, raw, known }. '제작 / 레이블'은 앞을 제작사, 뒤를 레이블로 본다.
export function normalizeMaker(raw) {
    const text = clean(raw);
    if (!text) return { maker: '', label: '', raw, known: false };
    const slash = text.indexOf('/');
    const head = slash >= 0 ? text.slice(0, slash).trim() : text;
    const tail = slash >= 0 ? text.slice(slash + 1).trim() : '';
    const found = lookup(head);
    if (!found) return { maker: head, label: tail, raw, known: false };
    return { maker: found.maker, label: tail || found.label, raw, known: true };
}

// [{ name, count }] → { groups: [{ maker, count, names }], unknown: [{ name, count }] }
// groups는 대표 이름별 합계 내림차순, unknown은 사람이 확인할 후보.
export function groupMakers(list) {
    const groups = new Map();
    const unknown = [];
    for (const { name, count = 0 } of list) {
        const r = normalizeMaker(name);
        if (!r.maker) continue;
        if (!r.known) {
            unknown.push({ name, count });
            continue;
        }
        if (!groups.has(r.maker)) groups.set(r.maker, { maker: r.maker, count: 0, names: [] });
        const g = groups.get(r.maker);
        g.count += count;
        g.names.push({ name, count, label: r.label });
    }
    return {
        groups: [...groups.values()].sort((a, b) => b.count - a.count),
        unknown: unknown.sort((a, b) => b.count - a.count),
    };
}
