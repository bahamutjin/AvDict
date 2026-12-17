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

    it('배우 페이지에서 특징·투표·갤러리·댓글·작품을 읽는다', () => {
        const html = `<article class="oppai" data-om-id="10304"><header class="ohead">
            <span class="ohead__real"><img src="https://x/chest.jpg" alt="胸写真"></span>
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
            chest: 'https://x/chest.jpg', face: 'https://x/face.jpg', natural: { yes: 139, no: 72 } });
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
