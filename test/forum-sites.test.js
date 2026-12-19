import { expect, it } from 'vitest';
import { FORUMS, actorsIn, bakusaiPeople, bakusaiPost, bakusaiScreen, NAME_ONLY, threadReviews, codesIn, etolandPost } from '../web/forum-sites.js';
import { matchActors } from '../web/feed.js';

it('제목의 품번: -가 빠져도 찾고 연도는 뺀다', () => {
    expect(codesIn('sone 991 세토 칸나')).toEqual(['SONE-991']);
    expect(codesIn('SNOS517 아오이 스즈')).toEqual(['SNOS-517']);
    expect(codesIn('ITZY 2024 예지')).toEqual([]);
    expect(codesIn('후기', '본문 IPX-811 언급')).toEqual(['IPX-811']);
    expect(codesIn('300MIUM-161 후기', '본문 1300NTK-387')).toEqual(['300MIUM-161']);
});

it('제목의 품번: 일반 낱말·계정·단위가 붙은 수는 빼고, 처음 보는 앞글자와 앞 숫자 접두는 찾는다', () => {
    for (const title of ['차트를 지배한 판매량 퀸 TOP 100', '女優ランキングTOP100も', '爆乳ちゃんBEST 480分', 'HD 980円', 'RTX 3090 질문', 'LTX 103部',
        'スーパーベストBOX694分', 'MAX5000円台', '社員旅行NTR209位', '瀬戸環奈さん @kanna_seto0510 森', '@chee828']) expect(codesIn(title), title).toEqual([]);
    expect(codesIn('ssis001 후기')).toEqual(['SSIS-001']);
    expect(codesIn('ipx-123')).toEqual(['IPX-123']);
    expect(codesIn('300NTK387 / 300mium 161')).toEqual(['300NTK-387', '300MIUM-161']);
    expect(codesIn('urpw 057 amateur')).toEqual(['URPW-057']);
    expect(codesIn('#SONE991人妻 (max112) CLUB 251')).toEqual(['SONE-991', 'MAX-112', 'CLUB-251']);
    expect(codesIn('TOP 10 SONE 991분위기')).toEqual(['SONE-991']);
});

it('이토랜드 배우: 띄어쓰기와 상관없이 찾고, 더 긴 이름 안의 짧은 이름은 따로 세지 않는다', () => {
    const html = '<main><section><h1>SNOS-517 아오이 스즈</h1></section><div class="view-content"><p>아오이 스즈 신작</p></div></main>';
    const known = new Map([['아오이스즈', '蒼井すず'], ['아오이', '葵']]);
    const post = etolandPost(html, known);
    expect(post.actors.map(actor => actor.ja)).toEqual(['蒼井すず']);
});

it('글 제목 배우(코네): 더 긴 한국어명 안의 짧은 이름은 빼고, 따로 적힌 짧은 이름은 남긴다', () => {
    const names = [
        { ja: '田野憂', ko: '타노유', main: '' },
        { ja: '波多野結衣', ko: '하타노유이', main: '' },
        { ja: '葵', ko: '아오이', main: '' },
    ];
    expect(matchActors('LTX_CJOD-539 하타노 유이 (4.96GB)', names)).toEqual(['波多野結衣']);
    expect(matchActors('하타노 유이, 타노 유 합본', names)).toEqual(['波多野結衣', '田野憂']);
});

it('바쿠사이 배우: 긴 일본어명 안의 짧은 이름은 따로 세지 않는다', () => {
    const post = bakusaiPost('<div id="title_thr"><strong>七海ティナ総合</strong></div>', new Set(['七海', '七海ティナ']));
    expect(post.actors.map(actor => actor.ja)).toEqual(['七海ティナ']);
});

const BOARD = 'https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=1/';
const OTHER = BOARD.replace('bid=49', 'bid=245');

it('바쿠사이 여배우 게시판: 배우는 제목에서만 찾고 품번은 읽지 않는다', () => {
    const html = `<div id="title_thr"><strong>《Hカップ》本真ゆり（相内つかさ） IPX-811</strong></div><dl id="res_list"><div class="res_list_article">
        <span class="resnumb">#1</span><div class="resbody">紗倉まなのほうがいい SSIS-001</div></div></dl>`;
    const known = new Set(['本真ゆり', '相内つかさ', '紗倉まな']);
    const post = bakusaiPost(html, known, BOARD);
    expect(post.actors.map(actor => actor.ja).sort()).toEqual(['本真ゆり', '相内つかさ'].sort());
    expect(post.codes).toEqual([]);
    expect(post.text).toContain('紗倉まな');
    // 다른 게시판(수집 보류)은 전과 같다.
    expect(bakusaiPost(html, known, OTHER)).toMatchObject({ codes: ['IPX-811', 'SSIS-001'], actors: { length: 3 } });
});

it('바쿠사이 제목 거르기: 여배우 게시판은 아는 배우가 있어야 하고, 미성년자·신상 제목은 어느 게시판이든 읽지 않는다', () => {
    const known = new Set(['市川京子', '橋本名津', 'キャロリン', '向井藍', '藤かんな']);
    const screen = (title, url = BOARD) => bakusaiScreen(url, title, known);
    expect(screen('《Lカップ》市川京子❤')).toBe('');
    expect(screen('人気のＡＶ女優さんは？')).toBe('제목에 아는 배우가 없음');
    expect(screen('人気のＡＶ女優さんは？', OTHER)).toBe('');
    for (const title of ['過激ジュニアアイドルの思い出', '過激ｼﾞｭﾆｱｱｲﾄﾞﾙ', '未成年', '女子高生', '女子中学生', '小学生', '児童', '関西援交 6シーズン目', 'ロリ系', '現役JK', 'ＪＫ', 'jc',
        '市川京子 JS時代', '女優の身バレ情報局⑱', '市川京子の本名', '市川京子の住所', '特定班', '個人情報']) {
        expect([title, screen(title), screen(title, OTHER)]).toEqual([title, '미성년자·신상 관련 제목', '미성년자·신상 관련 제목']);
    }
    // 배우 이름이나 다른 낱말의 일부는 거르지 않는다.
    for (const title of ['橋本名津②', 'キャロリン', '向井藍 JKT48', '向井藍 NJKS', '藤かんな バレリーナAV女優']) expect([title, screen(title)]).toEqual([title, '']);
    expect(screen('橋本名津の本名')).toBe('미성년자·신상 관련 제목');
});

it('일본어 배우 이름은 띄어쓰기를 무시하고 찾되, 줄이 다르면 잇지 않는다', () => {
    const known = new Set(['あやみ旬果', '橋本 名津']);
    expect(actorsIn('あやみ 旬果 ②', known)).toEqual([{ ja: 'あやみ旬果', ko: '' }]);
    expect(actorsIn('あやみ　旬果', known)).toHaveLength(1);
    expect(actorsIn('あやみ\n旬果', known)).toEqual([]);
    expect(bakusaiScreen(BOARD, '橋本名津②', known)).toBe('');
    expect(bakusaiScreen(BOARD, '橋本 名津の本名', known)).toBe('미성년자·신상 관련 제목');
});

it('누구 이야기인지 고를 후보: 제목과 레스의 배우를 대표 이름 하나로 묶는다', () => {
    const names = [{ ja: '本真ゆり', ko: '혼마유리', main: '' }, { ja: '相内つかさ', ko: '', main: '本真ゆり' }, { ja: '紗倉まな', ko: '사쿠라마나', main: '' }];
    const known = new Set(names.map(name => name.ja));
    expect(bakusaiPeople('本真 ゆり', '相内つかさ時代がいい\n紗倉まなも好き', names, known)).toEqual([
        { ja: '本真ゆり', ko: '혼마유리', names: ['本真ゆり', '相内つかさ'], titled: true },
        { ja: '紗倉まな', ko: '사쿠라마나', names: ['紗倉まな'], titled: false },
    ]);
});

it('배우별 평가: 있으면 그것만 쓰고, 예전 글은 제목의 배우에게만 전체 요약을 쓴다', () => {
    const mainOf = ja => (ja === '相内つかさ' ? '本真ゆり' : ja);
    const namesOf = main => (main === '本真ゆり' ? ['相内つかさ'] : []);
    const post = { title: '相内つかさ②', summary: '전체' };
    expect(threadReviews(post, [['本真ゆり', ''], ['紗倉まな', '']], mainOf, namesOf)).toEqual([['本真ゆり', '전체'], ['紗倉まな', NAME_ONLY]]);
    expect(threadReviews(post, [['本真ゆり', '유리 평가'], ['紗倉まな', '마나 평가'], ['七海', '']], mainOf, namesOf))
        .toEqual([['本真ゆり', '유리 평가'], ['紗倉まな', '마나 평가'], ['七海', NAME_ONLY]]);
    expect(threadReviews({ title: '推しのＡＶ女優', summary: '전체' }, [['紗倉まな', '']], mainOf, namesOf)).toEqual([['紗倉まな', NAME_ONLY]]);
});

it('0 채움 품번은 0을 뗀 품번 하나로 모으고, 원래 5자리인 품번은 그대로 둔다', () => {
    expect(codesIn('SNOS-00299 후기', 'SNOS-299, HODV-21878')).toEqual(['SNOS-299', 'HODV-21878']);
});

it('글 주소 모양: 게시판마다 저장하는 주소로 맞추고, 이토랜드는 제목이 바뀌어도 같은 글 번호로 본다', () => {
    const { postUrl, postId } = FORUMS['etoland.co.kr'];
    const address = 'https://etoland.co.kr/b/r_board/view/snos-517-9667819';
    expect(postUrl('https://www.etoland.co.kr/b/r_board/view/snos-517-9667819?category=1#c')).toBe(address);
    expect(postId('https://etoland.co.kr/b/r_board/view/new-title-9667819')).toBe(postId(address));
    expect(postId('https://etoland.co.kr/b/star02/view/snos-517-9667819')).not.toBe(postId(address));
    expect(FORUMS['jkforum.net'].postUrl('https://www.jkforum.net/p/thread-111-3-2.html?x=1')).toBe('https://jkforum.net/p/thread-111-1-1.html');
});
