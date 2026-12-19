import { describe, expect, it } from 'vitest';
import { codeOfCid, parseOppai, toFive } from '../web/oppai.js';

describe('おっぱい名鑑 파서', () => {
    it('별점을 5점 만점으로 바꾼다', () => {
        expect(toFive('5段階中5')).toBe(5);
        expect(toFive('5段階中3')).toBe(3);
        expect(toFive('3段階中2')).toBe(3.3);
        expect(toFive('')).toBe(null);
    });

    it('DMM 이미지 cid를 품번으로 바꾼다', () => {
        expect(codeOfCid('1start00415')).toBe('START-415');
        expect(codeOfCid('h_706naac00025b')).toBe('NAAC-025');
        expect(codeOfCid('jufe00618')).toBe('JUFE-618');
    });

    it('DMM 제작사 번호는 떼고, MGS 접두 짝 그대로인 cid만 접두를 남긴다', () => {
        expect(codeOfCid('1sdam00184')).toBe('SDAM-184');
        expect(codeOfCid('h_1711maan01177')).toBe('MAAN-1177');
        expect(codeOfCid('1stcv00596')).toBe('STCV-596');
        expect(codeOfCid('433neo00123')).toBe('NEO-123');
        expect(codeOfCid('300mium161')).toBe('300MIUM-161');
        expect(codeOfCid('259luxu01892')).toBe('259LUXU-1892');
        expect(codeOfCid('300luxu01892')).toBe('LUXU-1892');
    });

    it('배우 페이지에서 특징·투표·갤러리·댓글·작품을 읽는다', () => {
        const html = `<article class="oppai" data-om-id="10304"><header class="ohead">
            <div><span class="ohead__real"><span class="slide"><img src="https://x/chest.jpg"><img src="https://x/chest2.jpg"></span></span> </div>
            <span class="ohead__face"> <img width="125" src="https://x/face.jpg" /></span>
            <h1 class="ohead__name">彩月七緒</h1><span class="ohead__kana">さつきなお</span>
            <span class="ohead__debut"> 2024.01.23 デビュー </span><b data-om-favn>61</b></header>
            <section><h2 id="om-spec">おっぱいの特徴</h2><dl class="ospec">
            <div><dt>大きさ</dt><dd><a href="/search-oppai/?bust_size%5B%5D=huge"><span aria-label="5段階中5"></span></a></dd></div>
            <div><dt>形</dt><dd><a href="/search-oppai/?bust_type%5B%5D=relaxed">垂れ</a><a href="/search-oppai/?bust_type%5B%5D=side-set">離れ</a></dd></div>
            <div><dt>乳輪の色</dt><dd><a href="/search-oppai/?areola_color%5B%5D=brown"><span style="--swatch:#aa6158"></span>茶色</a></dd></div>
            <div><dt>乳首サイズ</dt><dd><a href="/search-oppai/?nipple_size%5B%5D=nipple-normalsize"><span aria-label="3段階中2"></span></a></dd></div>
            </dl></section>
            <section><h2>天然度</h2><span data-om-yesn>139票</span><span data-om-non>72票</span></section>
            <section><h2 id="om-talk"> このおっぱいについて <span>1件</span></h2>
            <li id="comment-82"><span class="tcom__who">みゃーお</span><time datetime="2026-10-19T00:07:40+09:00"></time><div class="tcom__text"><p>デカい</p></div></li></section>
            <section><h2>プレイ別ギャラリー</h2><div class="opgal__group"><p class="opgal__label">パイズリ<i>1</i></p>
            <img src="https://pics.dmm.co.jp/digital/video/jufe00618/jufe00618jp-9.jpg"></div></section>
            <section><h2>出演作品</h2><article class="wcard"><a class="wcard__link" href="https://oppaimeikan.com/work/hmn-935/">
            <img src="https://x/w.jpg"><span class="wcard__hinban">HMN-935</span><h3 class="wcard__ttl">제목</h3></a>
            <a class="wcard__play" href="#"> パイズリ </a><span class="wcard__release"> 2026.12.11 <small>発売</small></span></article>
            <a class="ocard ocard--mine" href="#"><span class="ocard__hinban">HMN-935</span><span class="ocard__star" title="評価 4.5（3件）"></span></a></section>`;
        const o = parseOppai(html, 'https://oppaimeikan.com/oppai/satsukinao/');
        expect(o).toMatchObject({ id: 10304, slug: 'satsukinao', name: '彩月七緒', kana: 'さつきなお', debut: '2024-01-23', favorites: 61,
            chests: ['https://x/chest.jpg', 'https://x/chest2.jpg'], face: 'https://x/face.jpg', natural: { yes: 139, no: 72 } });
        expect(o.spec.bust_size).toMatchObject({ slug: 'huge', ko: '폭유', rating: 5 });
        expect(o.spec.bust_type).toMatchObject({ slug: 'relaxed,side-set', ko: '처짐, 벌어짐', rating: null });
        expect(o.spec.areola_color).toMatchObject({ ko: '갈색', color: '#aa6158' });
        expect(o.spec.nipple_size.rating).toBe(3.3);
        expect(o.comments).toEqual([{ id: 82, who: 'みゃーお', date: '2026-10-19', text: 'デカい' }]);
        expect(o.gallery).toEqual([{ play: 'パイズリ', order: 1, url: 'https://pics.dmm.co.jp/digital/video/jufe00618/jufe00618jp-9.jpg', code: 'JUFE-618' }]);
        expect(o.works).toEqual([{ code: 'HMN-935', title: '제목', release: '2026-12-11', plays: ['パイズリ'], rating: 4.5, reviews: 3,
            article: 'https://oppaimeikan.com/work/hmn-935/', image: 'https://x/w.jpg' }]);
    });
});

describe('가슴 종합 평점과 목록', async () => {
    const { oppaiScore } = await import('../web/oppai.js');
    it('항목 점수를 가중 평균하고, 표·평가가 적으면 가운데로 당긴다', () => {
        const full = oppaiScore({ sizeRating: 5, natural: 139, fake: 72, shape: 'normal-type', nippleType: 'nipple-normaltype', favorites: 61, works: [{ rating: 5, reviews: 7 }] }, 61);
        expect(full.parts).toEqual({ size: 5, natural: 3.3, shape: 4, popular: 5, works: 4.6 });
        expect(full.score).toBe(4.3);
        const empty = oppaiScore({ sizeRating: 1, shape: 'fake', nippleType: 'nipple-kanbotsu' }, 0);
        expect(empty.parts).toEqual({ size: 1, natural: 2.5, shape: 1, popular: 2.5, works: 3.5 });
    });
    it('크기로 거르고 고른 기준으로 정렬한다', async () => {
        const { pickOppai, stars, picture } = await import('../web/feed-oppai.js');
        const actors = [{ ja: 'a', sizeCode: 'huge', score: 3, favorites: 1 }, { ja: 'b', sizeCode: 'big,huge', score: 4, favorites: 0 }, { ja: 'c', sizeCode: 'small', score: 2, favorites: 9 }];
        expect(pickOppai(actors, { size: 'huge' }).map(a => a.ja)).toEqual(['b', 'a']);
        expect(pickOppai(actors, { sort: 'favorites' }).map(a => a.ja)).toEqual(['c', 'a', 'b']);
        expect(stars(3.3)).toBe('★★★☆☆ 3.3');
        expect(picture({ path: 'feed/oppai/x/a.jpg', url: 'https://u' })).toBe('/feed/oppai/x/a.jpg');
        expect(picture({ path: '', url: 'https://u' })).toBe('https://u');
    });
    it('모양과 천연 비율로 거른다(투표 없는 배우는 전체에서만)', async () => {
        const { pickOppai, shapeChoices } = await import('../web/feed-oppai.js');
        const actors = [
            { ja: 'a', sizeCode: 'huge', shape: '둥근', naturalRatio: 0.9, score: 3 }, { ja: 'b', sizeCode: 'big', shape: '둥근, 처진', naturalRatio: 0.6, score: 4 },
            { ja: 'c', sizeCode: 'small', shape: '', naturalRatio: null, score: 5 }, { ja: 'd', sizeCode: 'big', shape: '처진', naturalRatio: 0.2, score: 1 },
        ];
        expect(shapeChoices(actors)).toEqual([['둥근', 2], ['처진', 2]]);
        expect(pickOppai(actors, { shape: '처진' }).map(a => a.ja)).toEqual(['b', 'd']);
        expect(pickOppai(actors, { natural: '70' }).map(a => a.ja)).toEqual(['a']);
        expect(pickOppai(actors, { natural: '50' }).map(a => a.ja)).toEqual(['b', 'a']);
        expect(pickOppai(actors, { natural: 'low' }).map(a => a.ja)).toEqual(['d']);
        expect(pickOppai(actors, { size: 'big', shape: '둥근', natural: '50' }).map(a => a.ja)).toEqual(['b']);
        expect(pickOppai(actors).map(a => a.ja)).toEqual(['c', 'b', 'a', 'd']);
        // 천연 비율·크기 평점이 없는 배우도 그 정렬에서 NaN 없이 뒤로 간다.
        expect(pickOppai(actors, { sort: 'natural' }).map(a => a.ja)).toEqual(['a', 'b', 'd', 'c']);
    });
    it('수집 진행을 받은 수/전체로 보이고, 다 받거나 전체를 모르면 줄인다', async () => {
        const { progressLabel } = await import('../web/feed-oppai.js');
        expect(progressLabel({ done: 312, total: 821 })).toBe('312/821명');
        expect(progressLabel({ done: 821, total: 821 })).toBe('821명');
        expect(progressLabel({ done: 5, total: null })).toBe('5명');
    });
});
