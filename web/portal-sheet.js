// 피드 탭(JAV 포털)에 보이는 내용을 구글 시트 「포털-*」 탭으로 만든다. 클로드 듀엣 미니앱이 DB 없이 이 시트만 읽어 포털처럼 보여 준다.
// 값은 화면과 같은 함수(web/feed-view.js, 화면 표시 함수는 web/feed-tab.js·web/feed-people.js)로 만들고 새로 계산하지 않는다.
// 이미지는 시트에 넣지 않고 data/feed 기준 상대 경로만 적는다(미니앱이 휴대폰의 Syncthing 폴더 경로 + '/' + 상대 경로로 찾음).
// 내보내기는 web/sheet-mirror.js mirrorSheets가 다른 탭과 함께 한다(바뀐 줄만, 시트에만 있는 줄은 지우지 않음).
// 같은 내용을 data/feed/_portal/portal.json에도 쓴다(savePortalJson). Syncthing이 휴대폰에 옮기고 안드로이드 앱이 읽는다.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { bodyTags } from './body-tags.js';
import { postImages, readActorCounts, readActorPage, readFeed, readFeedPage, readOppaiImages, readOppaiList, readTrending, readWorkCodes, oppaiSummary } from './feed-view.js';
import { oppaiSections } from './feed-oppai.js';
import { SCORE_PARTS } from './oppai.js';
import { activeLabel, castKind, galleryOf, latestRanks, mainPhoto, rankLabel } from './feed-tab.js';
import { isGuessedKo, nameLines, oppaiLines, snsLinks, sortWorks } from './feed-people.js';
import { SOURCE_AI, SOURCE_COMMUNITY, SOURCE_RULE } from './kana-ko.js';

export const PORTAL_VERSION = 'v1.5';
export const PORTAL_DATE = '2026-12-19';
export const IMAGE_BASE = '이미지 기준 경로';   // 포털-설정에서 사용자가 값을 넣는 줄. AvDict는 값을 보내지 않는다.
export const STAMP = '내보낸 시각';            // 다른 포털 탭이 바뀐 때만 고친다(안 바뀌면 다시 돌려도 바뀔 줄 0).
// 탭별 바뀐 시각: 그 탭에 보낸(새·바뀐) 줄이 있을 때만 고친다. 미니앱은 이 값이 달라진 탭만 다시 읽는다.
export const STAMPED_TABS = ['포털-글', '포털-배우', '포털-작품', '포털-요즘', '포털-이미지'];
export const tabStamp = name => `${name} 바뀐 시각`;
export const CELL_LIMIT = 2000000;             // 포털 탭 합계가 이보다 많으면 쓰지 않는다(구글 시트 전체 1000만 칸).
const MAX_CHARS = 49000;                       // 구글 시트 칸 하나는 50,000자까지
const ACTOR_WORKS = 60;                        // 배우 프로필 출연작 수(feed-view.js readActor와 같음)
const TRENDING = 20;                           // 화면의 요즘 뜨는 배우·작품 수(feed-tab.js)
const PAGE = 60;                               // readFeedPage 한 번에 읽는 최대 글 수

export const POST_HEADER = ['키', '사이트', '분류', '요청 글', 'LTX', '🔥', '글 제목', '작성자', '글 날짜', '조회', '추천', '댓글', '만료일',
    '배우(원문)', '배우(한국어)', '품번', '메모', '요약', '평가 태그', '정리(JSON)', '확인 횟수', '최근 확인', '저장',
    '이미지 수', '대표 이미지', '갤러리', '작품 구분'];
export const ACTOR_HEADER = ['키', '배우(원문)', '배우(한국어)', '한국어명 추정', '한국어명 출처', '로마자', '다른 이름', '쓰리사이즈', '몸매 태그',
    '생년월일', '신장', '데뷔일', '레이블', '소속사', '출신', '활동 기간', '은퇴', 'SNS', '전체 글 수', '최근 30일 글 수', '🔥', '순위',
    '팔로우', '출연작 수', '출연작 품번', '가슴', '가슴 사진', '가슴 사진 수', '팬 반응 소식', '팬 반응', '프로필 이미지', '사진 수', '가슴 평점'];
export const WORK_HEADER = ['키', '품번', '제목(한국어)', '제목(일본어)', '배우(원문)', '배우(한국어)', '발매일', '제작사', 'LTX',
    '전체 글 수', '최근 30일 글 수', '🔥', '순위', '커버 이미지', '스크린샷 수', '작품 구분', '소개 요약', '반응 요약', '요약 날짜'];
export const TRENDING_HEADER = ['키', '종류', '값', '순위', '이름', '최근 30일 글 수', '전체 글 수', '🔥', '이미지'];
export const IMAGE_HEADER = ['키', '종류', '대상 키', '순서', '파일 크기'];
export const SETTING_HEADER = ['키', '값', '설명'];
export const GUIDE_HEADER = ['키', '구분', '항목', '내용', '비고'];

// 한국어명을 추정·커뮤니티 표기로 채웠다는 표시만 옮긴다(배우정보 source의 다른 값은 쓰리사이즈 출처 등이라 뺌, sheet-mirror.js와 같음).
const KO_SOURCES = [SOURCE_AI, SOURCE_RULE, SOURCE_COMMUNITY];
const yes = value => (value ? 'O' : '');
const text = value => (value === null || value === undefined ? '' : String(value));
const clip = value => (value.length > MAX_CHARS ? `${value.slice(0, MAX_CHARS)}…` : value);
// data 아래 경로('feed/…') → data/feed 기준 상대 경로. feed 밖 경로는 ''.
export const relative = path => (String(path ?? '').startsWith('feed/') ? String(path).slice(5) : '');

// Turso에서 포털 화면 자료를 읽는다(SELECT만). run: statements => Turso 결과
export async function readPortal(run, dataDir) {
    const posts = [];
    const postActors = new Map();
    const postWorks = new Map();
    let before = '';
    do {
        const page = await readFeedPage(run, { before, limit: PAGE });
        for (const post of page.posts) post.images = await postImages(dataDir, post);
        posts.push(...page.posts);
        for (const actor of page.actors) postActors.set(actor.ja, actor);
        for (const work of page.works) postWorks.set(work.code, work);
        before = page.next;
    } while (before);

    const oppai = (await readOppaiList(run)).actors;
    // 출연작 평가가 있는 가슴 배우(oppaiScore가 세는 것과 같은 조건)
    const [reviewed] = await run([[`SELECT DISTINCT ja FROM 가슴_작품 WHERE 평점 > 0 AND "평가 수" > 0`]]);
    const reviewedJa = new Set(reviewed.rows.map(([cell]) => cell.value));
    for (const actor of oppai) actor.reviewed = reviewedJa.has(actor.ja);
    const { counts, sizes } = await readActorCounts(run);
    // 글이 없는 가슴 배우도 가슴 화면에서 프로필을 열 수 있으므로 목록 뒤에 붙인다.
    const listed = new Set(counts.map(([ja]) => ja));
    const list = [...counts, ...oppai.filter(({ ja }) => !listed.has(ja)).map(({ ja }) => [ja, '0', '0'])];
    const actors = [];
    let start = 0;
    do {
        const page = await readActorPage(run, list, { before: start, limit: 80 }, sizes);
        actors.push(...page.actors);
        start = page.next;
    } while (start !== null);

    const { works } = await readFeed(run, { posts: [], codes: await readWorkCodes(run) });
    const trending = await readTrending(run, { limit: TRENDING });
    const [summaries] = await run([[`SELECT 품번, 소개, 반응, 갱신일 FROM 작품_요약 WHERE 소개 <> ''`]]);
    const workSummaries = new Map(summaries.rows.map(row => row.map(cell => cell.value ?? '')).map(([code, intro, reaction, date]) => [code, { intro, reaction, date }]));
    const portal = { posts, postActors, postWorks, actors, works, workSummaries, trending, oppai, oppaiImages: await readOppaiImages(run) };
    const fileSizes = new Map();
    await Promise.all(imageRefs(portal).map(async ({ path }) => {
        const info = await stat(join(dataDir, 'feed', path)).catch(() => null);
        if (info) fileSizes.set(path, info.size);
    }));
    return { ...portal, fileSizes };
}

// 글 한 줄. actorBy·workBy: 글 묶음과 함께 받은 배우·작품(readFeedPage)
export function postRow(post, actorBy, workBy) {
    const digests = post.digests ?? [];
    const marks = [...new Set(digests.flatMap(item => item.marks))];
    const hot = post.actors.some(ja => actorBy.get(ja)?.hot) || post.codes.some(code => workBy.get(code)?.hot);
    const own = post.images?.length ? post.images : post.image ? [post.image] : [];
    return {
        키: post.url, 사이트: post.site, 분류: post.category, '요청 글': yes(post.request), LTX: yes(post.ltx), '🔥': yes(hot),
        '글 제목': post.title, 작성자: post.author, '글 날짜': post.date, 조회: text(post.views), 추천: text(post.likes), 댓글: text(post.comments),
        만료일: post.expires, '배우(원문)': post.actors.join(', '), '배우(한국어)': post.actors.map(ja => actorBy.get(ja)?.ko || '').join(', '),
        품번: post.codes.join(', '), 메모: digests.find(item => item.memo)?.memo ?? '', 요약: clip(post.summary), '평가 태그': marks.join(', '),
        '정리(JSON)': digests.length ? clip(JSON.stringify(digests.map(({ kind, value, memo, summary, marks: tags }) => ({ 종류: kind, 값: value, 메모: memo, 요약: summary, '평가 태그': tags })))) : '',
        '확인 횟수': text(post.seen?.count), '최근 확인': post.seen?.last ?? '', 저장: yes(post.saved),
        '이미지 수': own.length ? String(own.length) : '', '대표 이미지': relative(post.image),
        갤러리: galleryOf(post, workBy).map(relative).filter(Boolean).join('\n'), '작품 구분': castKind(post),
    };
}

// 「가슴 평점」 줄: 종합(가슴 화면과 같은 값)과 항목(5점 만점). 자료가 없어 기본값으로 계산된 항목은 뺀다.
export function scoreLines(actor) {
    const known = { size: actor.sizeRating !== null, natural: actor.natural + actor.fake > 0, shape: Boolean(actor.shapeCode), popular: actor.favorites > 0, works: actor.reviewed };
    return [['종합', actor.score], ...SCORE_PARTS.filter(([key]) => known[key]).map(([key, label]) => [label, actor.parts[key]])].map(([label, value]) => `${label} ${value.toFixed(1)}`);
}

// 배우 한 줄. works: 포털-작품의 작품들(출연작), oppaiBy: 가슴 배우(ja → 가슴 화면 줄)
export function actorRow(actor, works, oppaiBy) {
    const names = [actor.ja, ...(actor.names ?? []).map(name => name.ja)];
    const cast = sortWorks(works.filter(work => work.actors.some(ja => names.includes(ja)))).slice(0, ACTOR_WORKS);
    const breast = names.map(ja => oppaiBy.get(ja)).find(Boolean);
    const oppai = breast ? oppaiSummary(breast) : null;
    const active = actor.active ? activeLabel(actor.active).replace(/^활동 /, '') : '';
    return {
        키: actor.ja, '배우(원문)': actor.ja, '배우(한국어)': actor.ko, '한국어명 추정': yes(isGuessedKo(actor)),
        '한국어명 출처': actor.ko && KO_SOURCES.includes(actor.koSource) ? actor.koSource : '', 로마자: actor.roman, '다른 이름': nameLines(actor).join('\n'),
        쓰리사이즈: actor.sizes, '몸매 태그': bodyTags(actor.sizes).join(', '), 생년월일: actor.birth, 신장: actor.height, 데뷔일: actor.debut,
        레이블: actor.label, 소속사: actor.agency, 출신: actor.home, '활동 기간': active, 은퇴: yes(actor.active?.retired),
        SNS: snsLinks(actor).map(({ label, url }) => `${label} ${url}`).join('\n'),
        '전체 글 수': String(actor.mentions), '최근 30일 글 수': String(actor.recent), '🔥': yes(actor.hot),
        순위: latestRanks(actor.ranks ?? []).map(rankLabel).join('\n'), 팔로우: yes(actor.followed),
        '출연작 수': cast.length ? String(cast.length) : '', '출연작 품번': cast.map(work => work.code).join(', '),
        가슴: oppaiLines(oppai).map(([label, value]) => `${label} ${value}`).join('\n'), '가슴 사진': relative(oppai?.chest), '가슴 사진 수': '',
        '팬 반응 소식': clip(actor.reaction?.news ?? ''), '팬 반응': clip(actor.reaction?.mood ?? ''),
        '프로필 이미지': relative(mainPhoto(actor.images ?? [])), '사진 수': actor.images?.length ? String(actor.images.length) : '',
        '가슴 평점': breast ? scoreLines(breast).join('\n') : '',
    };
}

// summary: 작품_요약의 { intro, reaction, date }(요약이 없으면 없음)
export function workRow(work, koOf, summary) {
    return {
        키: work.code, 품번: work.code, '제목(한국어)': work.ko, '제목(일본어)': work.ja, '배우(원문)': work.actors.join(', '),
        '배우(한국어)': work.actors.map(koOf).join(', '), 발매일: work.date, 제작사: work.makers.join(', '), LTX: yes(work.ltx),
        '전체 글 수': String(work.mentions), '최근 30일 글 수': String(work.recent), '🔥': yes(work.hot),
        순위: latestRanks(work.ranks ?? []).map(rankLabel).join('\n'), '커버 이미지': relative(work.cover),
        '스크린샷 수': work.shots.length ? String(work.shots.length) : '', '작품 구분': castKind(work),
        '소개 요약': summary?.intro ?? '', '반응 요약': summary?.reaction ?? '', '요약 날짜': summary?.date ?? '',
    };
}

export function trendingRows({ actors, works }) {
    return [
        ...actors.map((actor, i) => ({ 키: `배우|${actor.ja}`, 종류: '배우', 값: actor.ja, 순위: String(i + 1), 이름: actor.ko || actor.ja,
            '최근 30일 글 수': String(actor.recent), '전체 글 수': String(actor.mentions), '🔥': yes(actor.hot), 이미지: relative(mainPhoto(actor.images ?? [])) })),
        ...works.map((work, i) => ({ 키: `품번|${work.code}`, 종류: '품번', 값: work.code, 순위: String(i + 1), 이름: work.ko || work.ja || work.code,
            '최근 30일 글 수': String(work.recent), '전체 글 수': String(work.mentions), '🔥': yes(work.hot), 이미지: relative(work.cover) })),
    ];
}

// 가슴 화면 상세에 보이는 사진 차례: 가슴 사진·얼굴 사진(머리), 가슴 사진 목록, 자주 보는 플레이, 플레이별 갤러리(web/feed-oppai.js oppaiSections).
// 자주 보는 플레이 사진은 처음 나온 분류 차례로 둔다(화면은 가슴_플레이 차례지만 지금은 모두 경로가 없어 결과가 같음).
export function oppaiPhotos(actor, images = []) {
    const plays = [...new Set(images.filter(i => i.kind === '자주 보는 플레이').map(i => i.group))].map(name => ({ name }));
    const { chest, plays: played, gallery } = oppaiSections(images, plays);
    return [actor.chest, actor.face, ...chest.map(i => i.path), ...played.flatMap(p => p.images.map(i => i.path)), ...gallery.flatMap(g => g.images.map(i => i.path))];
}

// 포털 탭에 나오는 이미지(상대 경로). 같은 파일은 처음 나온 곳(글 → 작품 → 배우 → 가슴) 한 줄만. 순서는 대상 안의 화면 차례.
// 가슴 사진의 대상 키는 포털-배우의 키(대표 ja). 가슴 배우가 포털-배우에 없으면 가슴의 ja.
export function imageRefs({ posts, works, actors, oppai, oppaiImages = new Map() }) {
    const mainOf = new Map();
    for (const actor of actors) for (const ja of [actor.ja, ...(actor.names ?? []).map(name => name.ja)]) if (!mainOf.has(ja)) mainOf.set(ja, actor.ja);
    const refs = new Map();
    const add = (kind, target, paths) => paths.map(relative).filter(Boolean).forEach((path, i) => {
        if (!refs.has(path)) refs.set(path, { path, kind, target, order: i + 1 });
    });
    for (const post of posts) add('글', post.url, post.images?.length ? post.images : [post.image]);
    for (const work of works) add('작품', work.code, [work.cover, ...work.shots]);
    for (const actor of actors) add('배우', actor.ja, (actor.images ?? []).map(image => image.path));
    for (const actor of oppai) add('가슴', mainOf.get(actor.ja) ?? actor.ja, oppaiPhotos(actor, oppaiImages.get(actor.ja)));
    return [...refs.values()];
}

export const GUIDE = [
    ['개요', '목적', 'AvDict(맥) 피드 탭 「JAV 포털」에 보이는 내용을 탭으로 나눠 둔 시트입니다. 미니앱은 DB 없이 이 시트만 읽어 포털처럼 보여 줍니다.', ''],
    ['개요', '버전', `${PORTAL_VERSION} / ${PORTAL_DATE}`, '열이나 뜻이 바뀌면 버전을 올립니다.'],
    ['개요', '읽기 전용', '미니앱은 시트에 쓰지 않습니다. 포털-설정의 「이미지 기준 경로」 값만 사용자가 손으로 넣습니다.', ''],
    ['개요', '갱신', '맥 AvDict가 6시간마다(그리고 손으로 scripts/sheet-mirror.mjs) 바뀐 줄만 고칩니다. 시트에만 있는 줄은 지우지 않으므로 DB에서 사라진 글·배우 줄이 남을 수 있습니다.', ''],
    ['개요', 'portal.json', '포털-글·배우·작품·요즘·이미지·설정·지침의 같은 내용이 맥 data/feed/_portal/portal.json에도 있습니다(v1.3). Syncthing이 휴대폰의 「이미지 기준 경로」 아래 _portal/portal.json으로 옮기며, 안드로이드 앱이 읽습니다.', '미니앱은 계속 이 시트를 읽습니다.'],
    ['공통', '키', '모든 탭의 첫 열 「키」가 줄을 가리킵니다. 같은 키는 한 줄입니다.', ''],
    ['공통', '배우 이름', '배우는 일본어 대표 이름(배우정보 main, 없으면 ja)으로 적습니다. 「배우(한국어)」는 같은 순서의 한국어명이며 모르면 빈칸입니다.', ''],
    ['공통', '목록 값', '여러 값은 「, 」로, 여러 줄 값(갤러리·SNS·순위·다른 이름·가슴·가슴 평점)은 줄바꿈으로 나눕니다. O는 예, 빈칸은 아니오입니다.', ''],
    ['공통', '🔥', '최근 30일 글이 2개 이상인 배우·작품. 글은 🔥 배우나 작품이 나오면 🔥입니다.', '「SNS 모음」 글은 최근 30일 수에 세지 않습니다.'],
    ['이미지', '전체 경로', '이미지 파일 = 포털-설정 「이미지 기준 경로」 + \'/\' + 상대 경로. 상대 경로는 맥 data/feed(Syncthing 폴더 루트) 기준이고 구분자는 \'/\'입니다.', '이미지는 시트나 클라우드에 올리지 않습니다.'],
    ['이미지', '움짤', '.mp4로 끝나는 경로는 소리 없는 짧은 동영상(움짤)입니다. 반복 재생합니다.', ''],
    ['이미지', '없는 파일', '맥에 파일이 없는 사진(받지 못한 사진)은 포털-이미지에 넣지 않습니다. 다른 탭의 경로가 포털-이미지에 없으면 보이지 않는 사진이니 건너뜁니다.', ''],
    ['탭', '포털-글', '글 한 줄(키: 원문 URL). 홈 피드와 같은 글(코네 요청 글 중 같은 품번의 다른 글이 있는 것은 뺌)입니다. 홈 차례는 「글 날짜」 새로운 순, 같으면 키(URL) 역순입니다.', '카드: 사이트·분류·글 날짜, 메모, 제목(원문 링크), 요약, 배우·품번 태그, 갤러리, 정리, 조회·추천·댓글'],
    ['탭', '포털-글 카테고리', '「사이트」는 사이트 이름(코네, 메모리레인, ええぬき 등), 「분류」는 그 사이트의 게시판·글 분류(🌸 AV, 배우추천, SNS 모음 등)입니다. 포털의 사이트 거르기는 「사이트」, LTX만은 「LTX」, 🔥는 「🔥」 열로 합니다.', '「요청 글」: 제목에 요청이 든 코네 글'],
    ['탭', '포털-글 정리(JSON)', '배우·품번마다의 정리: [{"종류":"배우|품번","값":…,"메모":…,"요약":…,"평가 태그":[…]}]. 「메모」 열은 첫 메모(카드 맨 위 굵은 줄)입니다.', ''],
    ['탭', '포털-글 갤러리', '카드 사진 최대 10장(상대 경로, 줄바꿈). 글 사진이 한 장 이하이면 다룬 작품의 커버를 더합니다. 「대표 이미지」는 글의 첫 사진입니다.', ''],
    ['탭', '작품 구분', '포털-글의 맨 뒤 열, 포털-작품의 「스크린샷 수」 다음 열(v1.2). 작품 하나(포털-작품의 줄, 품번이 하나인 글)에 배우가 대표 이름으로 2명 이상이면 「단체작」, 아니면 빈칸입니다. 여러 배우를 다룬 글(순위·목록·소식)과 바쿠사이 글은 빈칸입니다.', '카드와 작품에 작은 배지로 보입니다.'],
    ['탭', '포털-배우', '배우 한 줄(키: 대표 ja). 배우 목록과 프로필 값입니다. 목록 차례는 「최근 30일 글 수」 많은 순, 같으면 「전체 글 수」 많은 순입니다. 글이 없는 가슴 배우는 뒤에 붙습니다.', '「몸매 태그」: 슬렌더·글래머·빈유·폭유·육덕·엉덩이(쓰리사이즈로 계산)'],
    ['탭', '포털-배우 출연작', '「출연작 품번」은 프로필 출연작(발매일 새로운 순, 최대 60편). 작품 정보는 포털-작품에서 품번으로 찾습니다.', ''],
    ['탭', '포털-배우 한국어명', '「한국어명 추정」이 O이면 가나 읽기 규칙·AI로 추정한 이름이라 화면에 「추정」을 붙입니다.', ''],
    ['탭', '포털-배우 가슴 평점', '맨 뒤 열 「가슴 평점」(v1.5). 줄마다 「이름 점수」이고 5점 만점입니다. 첫 줄 「종합」은 가슴 화면의 종합 평점과 같고, 「크기」「천연」「모양」「인기」「작품」은 항목 점수입니다. 종합 = 크기 25% + 천연 25% + 모양 20% + 인기 15% + 작품 15%.', '자료가 없어 기본값으로 계산한 항목은 줄이 없습니다(종합에는 기본값이 들어감). 가슴 자료가 없는 배우는 빈칸입니다.'],
    ['탭', '포털-작품', '품번 한 줄(키: 품번). 글에 나온 품번과 작품정보의 품번입니다. 품번이 같아도 다른 작품일 수 있어 제목·발매일을 함께 봅니다.', ''],
    ['탭', '포털-작품 요약', '맨 뒤 열 「소개 요약」「반응 요약」「요약 날짜」(v1.4). 글이 3개 이상인 작품을 다룬 글들의 내용을 AI가 줄인 글입니다(여러 줄은 줄바꿈). 「소개 요약」은 어떤 작품인지, 「반응 요약」은 글에 나온 실제 평가·감상·판매 순위입니다. 「요약 날짜」는 요약한 날(YYYY-MM-DD)입니다.', '평가가 없으면 「반응 요약」은 빈칸입니다. 세 열이 모두 빈칸이면 요약이 없는 작품이니 요약 칸을 보이지 않습니다.'],
    ['탭', '포털-요즘', '요즘 뜨는 배우·작품 각 20개(키: 종류|값). 「순위」는 종류 안의 차례입니다.', '종류: 배우 / 품번'],
    ['탭', '포털-이미지', '이미지 파일 한 줄(키: 상대 경로). 「종류」 글·작품·배우·가슴, 「대상 키」는 그 탭의 키(글 URL·품번·배우 대표 ja), 「순서」는 대상 안의 화면 차례(작은 수부터, 빈 번호가 있을 수 있음), 「파일 크기」는 바이트.', '같은 파일은 처음 나온 대상 한 줄만'],
    ['탭', '포털-이미지 가슴', '종류 「가슴」은 가슴 화면 상세의 사진입니다. 순서: 가슴 사진·얼굴 사진, 가슴 사진 목록, 자주 보는 플레이, 플레이별 갤러리(분류별). 포털-배우 「가슴 사진 수」가 그 배우의 줄 수입니다.', '가슴 배우가 포털-배우에 없으면 대상 키는 가슴 사이트의 일본어명'],
    ['탭', '포털-설정', '키·값·설명. 「이미지 기준 경로」는 사용자가 휴대폰의 Syncthing 받은 폴더 경로를 넣습니다(AvDict가 덮어쓰지 않음). 「내보낸 시각」은 마지막으로 바뀐 줄을 보낸 한국 시각입니다. 「포털-… 바뀐 시각」은 탭별 시각입니다(캐시 참고).', ''],
    ['캐시', '탭별 바뀐 시각', `포털-설정의 ${STAMPED_TABS.map(name => `「${tabStamp(name)}」`).join('')}은 그 탭에 새 줄이나 바뀐 줄을 보낸 한국 시각(YYYY-MM-DD HH:MM)입니다. 보낸 줄이 없으면 고치지 않습니다. 줄이 처음 생길 때는 그때 시각입니다.`, '포털-지침·포털-설정은 탭별 시각이 없습니다(「지침 버전」으로 봅니다).'],
    ['캐시', '보관', '미니앱은 마지막으로 읽은 탭 내용과 각 탭의 바뀐 시각을 기기에 화면용으로 보관합니다. 보관본은 시트의 사본일 뿐이며 시트에 쓰지 않습니다.', ''],
    ['캐시', '열 때', '열면 보관본으로 바로 그린 뒤 포털-설정만 읽어, 바뀐 시각이 보관본과 다른 탭만 다시 읽습니다. 보관본이 없거나 「지침 버전」이 다르면 모든 탭을 다시 읽습니다.', ''],
    ['캐시', '다시 그리기', '다시 읽은 탭은 키별로 보관본과 비교해 바뀐 카드만 다시 그리고, 새 키는 끼워 넣고, 없어진 키는 뺍니다. 스크롤 위치·펼친 카드·입력 중인 검색은 그대로 둡니다.', ''],
];

export const guideRows = () => GUIDE.map(([part, item, content, note]) => ({ 키: `${part}|${item}`, 구분: part, 항목: item, 내용: content, 비고: note }));

export function settingRows({ now, counts }) {
    return [
        { 키: IMAGE_BASE, 값: '', 설명: '휴대폰에서 Syncthing으로 받은 맥 data/feed 폴더의 경로. 사용자가 넣습니다(AvDict는 이 값을 보내지 않음).' },
        { 키: '이미지 상대 경로 기준', 값: 'data/feed', 설명: '상대 경로는 맥 AvDict data/feed(Syncthing 폴더 루트) 기준, 구분자 /' },
        { 키: '지침 버전', 값: `${PORTAL_VERSION} / ${PORTAL_DATE}`, 설명: '포털-지침 참고' },
        ...Object.entries(counts).map(([name, total]) => ({ 키: `${name} 줄 수`, 값: String(total), 설명: '마지막 내보내기 때 AvDict가 만든 줄 수' })),
        { 키: STAMP, 값: now, 설명: '마지막으로 바뀐 줄을 보낸 한국 시각(바뀐 줄이 없으면 고치지 않음)' },
        ...STAMPED_TABS.map(name => ({ 키: tabStamp(name), 값: now, 설명: `${name}에 새 줄이나 바뀐 줄을 보낸 한국 시각(보낸 줄이 없으면 고치지 않음). 미니앱은 이 값이 달라진 탭만 다시 읽습니다.` })),
    ];
}

// readPortal 결과 → 탭 목록([{ name, header, key, rows }], sheet-mirror.js mirrorTables와 같은 모양). 포털-설정은 맨 뒤(STAMP 처리).
export function portalTables(portal, { now }) {
    const koOf = new Map([...portal.postActors.values(), ...portal.actors].map(actor => [actor.ja, actor.ko]));
    const oppaiBy = new Map(portal.oppai.map(actor => [actor.ja, actor]));
    // 맥에 파일이 없는 사진은 넣지 않고 종류별로 센다.
    const refs = imageRefs(portal);
    const images = refs.filter(({ path }) => portal.fileSizes.has(path));
    const missing = {};
    for (const { kind, path } of refs) if (!portal.fileSizes.has(path)) missing[kind] = (missing[kind] ?? 0) + 1;
    const breastCount = new Map();
    for (const { kind, target } of images) if (kind === '가슴') breastCount.set(target, (breastCount.get(target) ?? 0) + 1);
    const tables = [
        { name: '포털-글', header: POST_HEADER, rows: portal.posts.map(post => postRow(post, portal.postActors, portal.postWorks)) },
        { name: '포털-배우', header: ACTOR_HEADER, rows: portal.actors.map(actor => ({
            ...actorRow(actor, portal.works, oppaiBy), '가슴 사진 수': text(breastCount.get(actor.ja) || '') })) },
        { name: '포털-작품', header: WORK_HEADER, rows: portal.works.map(work => workRow(work, ja => koOf.get(ja) || '', portal.workSummaries?.get(work.code))) },
        { name: '포털-요즘', header: TRENDING_HEADER, rows: trendingRows(portal.trending) },
        { name: '포털-이미지', header: IMAGE_HEADER, rows: images.map(({ path, kind, target, order }) => ({
            키: path, 종류: kind, '대상 키': target, 순서: String(order), '파일 크기': String(portal.fileSizes.get(path)) })), missing },
        { name: '포털-지침', header: GUIDE_HEADER, rows: guideRows() },
    ];
    const counts = Object.fromEntries(tables.slice(0, 5).map(table => [table.name, table.rows.length]));
    tables.push({ name: '포털-설정', header: SETTING_HEADER, rows: settingRows({ now, counts }), stamp: STAMP, stamps: Object.fromEntries(STAMPED_TABS.map(name => [tabStamp(name), name])) });
    return tables.map(table => ({ ...table, key: '키', portal: true }));
}

export const cellCount = tables => tables.reduce((sum, table) => sum + table.rows.length * table.header.length, 0);

const JSON_TABS = [...STAMPED_TABS, '포털-설정', '포털-지침'];
export const portalJsonFile = dataDir => join(dataDir, 'feed', '_portal', 'portal.json');

// portalTables 결과를 지난 파일 내용(lastText, 없으면 '')과 비교해 새 portal.json 내용을 만든다.
// 탭별 바뀐 시각은 시트와 상관없이 지난 파일과 머리글·줄이 다른 탭만 now로 바꾼다. 모두 그대로면 text가 lastText와 같다.
export function portalJson(tables, { now, lastText = '' }) {
    let last = null;
    try { last = JSON.parse(lastText); } catch { /* 없거나 깨진 파일: 모두 새로 쓴다 */ }
    const tabs = Object.fromEntries(JSON_TABS.map(name => {
        const { header, rows } = tables.find(table => table.name === name);
        return [name, { header, rows: rows.map(row => header.map(title => text(row[title]))) }];
    }));
    const changed = STAMPED_TABS.filter(name => !last?.changedAt?.[name] || JSON.stringify(last.tabs?.[name]) !== JSON.stringify(tabs[name]));
    const changedAt = Object.fromEntries(STAMPED_TABS.map(name => [name, changed.includes(name) ? now : last.changedAt[name]]));
    const build = (exportedAt) => {
        // 포털-설정의 시각 줄도 이 파일의 시각으로 맞춘다.
        const stamps = new Map([[STAMP, exportedAt], ...STAMPED_TABS.map(name => [tabStamp(name), changedAt[name]])]);
        const settings = { header: SETTING_HEADER, rows: tabs['포털-설정'].rows.map(([key, value, note]) => [key, stamps.get(key) ?? value, note]) };
        return JSON.stringify({ format: 1, guideVersion: `${PORTAL_VERSION} / ${PORTAL_DATE}`, exportedAt, changedAt, tabs: { ...tabs, '포털-설정': settings } });
    };
    const same = last?.exportedAt && build(last.exportedAt) === lastText;
    return { text: same ? lastText : build(now), changed, same: Boolean(same) };
}

// portal.json을 쓴다. 바뀐 것이 없거나 dry면 쓰지 않는다.
// 임시 파일은 Syncthing이 자기 임시 파일로 보고 옮기지 않는 이름(.syncthing.<이름>.tmp)을 쓴다.
export function savePortalJson(tables, { dataDir, now, dry = true, log = console.log }) {
    const file = portalJsonFile(dataDir);
    let lastText = '';
    try { lastText = readFileSync(file, 'utf-8'); } catch { /* 첫 쓰기 */ }
    const { text: next, changed, same } = portalJson(tables, { now, lastText });
    const bytes = Buffer.byteLength(next);
    const written = !dry && !same;
    if (written) {
        const temp = join(dirname(file), '.syncthing.portal.json.tmp');
        mkdirSync(dirname(file), { recursive: true });
        try {
            writeFileSync(temp, next);
            renameSync(temp, file);
        } catch (err) {
            rmSync(temp, { force: true });
            throw err;
        }
    }
    const rows = tables.reduce((sum, table) => sum + table.rows.length, 0);
    log(`portal.json: ${rows}줄, ${bytes}바이트, 바뀐 탭 ${changed.join(', ') || '없음'}${same ? ' (그대로라 쓰지 않음)' : dry ? ' (시험이라 쓰지 않음)' : ' (씀)'}`);
    return { written, changed, bytes };
}
