import { describe, expect, it } from 'vitest';
import { parseAvKenkyukaiList } from '../web/avkenkyukai.js';

const PAGE_URL = 'https://av-kenkyukai.com/av-kenkyukai/popular-av-work/';

const FIXTURE_HTML = `
<div class="column-main">
  <section>
    <div class="work-details-work-title-01">
      <h2><i class="fa-solid fa-fire"></i>&nbsp;直近24時間のホット&nbsp;<i class="fa-solid fa-fire"></i></h2>
    </div>
    <div class="popular-titles-all">
      <div class="popular-titles-parts pw-card">
        <a href="/av-kenkyukai/work/av-work-bib00047/?utm=1">
          <div class="popular-titles-parts-img">
            <img src="https://pics.dmm.co.jp/digital/video/bib00047/bib00047pl.jpg" alt="射精寸前の絶頂SEX6時間"/>
          </div>
          <div class="popular-titles-parts-text"><p>射精寸前の絶頂SEX6時間</p></div>
        </a>
        <div class="popular-titles-parts-text-02">
          <p>出演：<a href="https://av-kenkyukai.com/av-kenkyukai/actress/actress-3602/">亜希菜</a>、<a href="https://av-kenkyukai.com/av-kenkyukai/actress/actress-22411/">小谷理紗</a><span>&nbsp;他59名</span></p>
        </div>
        <div class="popular-titles-parts-next bottom-div">
          <a href="https://av-kenkyukai.com/av-kenkyukai/work/av-work-bib00047/"><p>詳細を見る&nbsp;&gt;&gt;</p></a>
        </div>
      </div>
      <div class="popular-titles-parts pw-card">
        <a href="https://av-kenkyukai.com/av-kenkyukai/work/av-work-h_237ambs00083/">
          <div class="popular-titles-parts-img">
            <img src="https://pics.dmm.co.jp/digital/video/h_237ambs00083/h_237ambs00083pl.jpg" alt="サンプル作品"/>
          </div>
          <div class="popular-titles-parts-text"><p>LTX サンプル作品タイトル</p></div>
        </a>
        <div class="popular-titles-parts-text-02">
          <p>出演：<span class="pink-only">江波りゅう（RYU)</span>、<a href="https://av-kenkyukai.com/av-kenkyukai/actress/actress-16582/">烏丸まどか</a></p>
        </div>
      </div>
    </div>
  </section>
  <section>
    <div class="work-details-work-title-01">
      <h2>&nbsp;今週のホット&nbsp;</h2>
    </div>
    <div class="popular-titles-all">
      <div class="popular-titles-parts pw-card">
        <a href="https://av-kenkyukai.com/av-kenkyukai/work/av-work-bib00047/?from=weekly">
          <div class="popular-titles-parts-img">
            <img src="https://pics.dmm.co.jp/digital/video/bib00047/bib00047pl.jpg" alt="duplicate"/>
          </div>
          <div class="popular-titles-parts-text"><p>重複カード</p></div>
        </a>
      </div>
    </div>
  </section>
</div>
`;

describe('parseAvKenkyukaiList', () => {
    it('parses fields, section names, and keeps the rank of each section', () => {
        const result = parseAvKenkyukaiList(FIXTURE_HTML, PAGE_URL);

        expect(result.lastPage).toBe(1);
        expect(result.posts.map(post => [post.section, post.rank, post.id])).toEqual([
            ['直近24時間のホット', 1, 'av-work-bib00047'], ['直近24時間のホット', 2, 'av-work-h_237ambs00083'], ['今週のホット', 1, 'av-work-bib00047'],
        ]);

        expect(result.posts[0]).toEqual({
            id: 'av-work-bib00047',
            url: 'https://av-kenkyukai.com/av-kenkyukai/work/av-work-bib00047/',
            title: '射精寸前の絶頂SEX6時間',
            thumbnail: 'https://pics.dmm.co.jp/digital/video/bib00047/bib00047pl.jpg',
            actresses: ['亜希菜', '小谷理紗'],
            section: '直近24時間のホット',
            rank: 1,
            category: '인기작품',
            date: '',
            codes: ['BIB-047'],
            ltx: false,
            notice: false,
        });

        expect(result.posts[1]).toEqual({
            id: 'av-work-h_237ambs00083',
            url: 'https://av-kenkyukai.com/av-kenkyukai/work/av-work-h_237ambs00083/',
            title: 'LTX サンプル作品タイトル',
            thumbnail: 'https://pics.dmm.co.jp/digital/video/h_237ambs00083/h_237ambs00083pl.jpg',
            actresses: ['烏丸まどか'],
            section: '直近24時間のホット',
            rank: 2,
            category: '인기작품',
            date: '',
            codes: ['AMBS-083'],
            ltx: true,
            notice: false,
        });
    });

    it('tracks sections, converts slug codes, prefers title codes, and skips cards without work links', () => {
        const html = `
        <section>
          <div class="work-details-work-title-01"><h2>&nbsp;直近24時間のホット&nbsp;</h2></div>
          <div class="popular-titles-parts pw-card">
            <a href="https://av-kenkyukai.com/av-kenkyukai/actress/actress-1/">
              <div class="popular-titles-parts-text"><p>女優カード</p></div>
            </a>
          </div>
          <div class="popular-titles-parts pw-card">
            <a href="https://av-kenkyukai.com/av-kenkyukai/work/av-work-snos00067/">
              <img src="https://pics.dmm.co.jp/digital/video/snos00067/snos00067pl.jpg"/>
              <div class="popular-titles-parts-text"><p>タイトルに品番なし</p></div>
            </a>
            <div class="popular-titles-parts-text-02">
              <p>出演：<a href="https://av-kenkyukai.com/av-kenkyukai/actress/actress-119785/">渚あいり</a></p>
            </div>
          </div>
        </section>
        <section>
          <div class="work-details-work-title-01"><h2>&nbsp;今週のホット&nbsp;</h2></div>
          <div class="popular-titles-parts pw-card">
            <a href="https://av-kenkyukai.com/av-kenkyukai/work/av-work-118abp00005/">
              <img src="https://pics.dmm.co.jp/digital/video/118abp00005/118abp00005pl.jpg"/>
              <div class="popular-titles-parts-text"><p>先頭数字あり</p></div>
            </a>
          </div>
          <div class="popular-titles-parts pw-card">
            <a href="https://av-kenkyukai.com/av-kenkyukai/work/av-work-parathd04471/">
              <img src="https://pics.dmm.co.jp/digital/video/parathd04471/parathd04471pl.jpg"/>
              <div class="popular-titles-parts-text"><p>4桁品番テスト</p></div>
            </a>
          </div>
          <div class="popular-titles-parts pw-card">
            <a href="https://av-kenkyukai.com/av-kenkyukai/work/av-work-bib00047/">
              <img src="https://pics.dmm.co.jp/digital/video/bib00047/bib00047pl.jpg"/>
              <div class="popular-titles-parts-text"><p>SSIS-123 タイトル優先</p></div>
            </a>
          </div>
        </section>
        `;

        const { posts, lastPage } = parseAvKenkyukaiList(html, PAGE_URL);

        expect(lastPage).toBe(1);
        expect(posts).toHaveLength(4);

        expect(posts[0].id).toBe('av-work-snos00067');
        expect(posts[0].section).toBe('直近24時間のホット');
        expect(posts[0].codes).toEqual(['SNOS-067']);
        expect(posts[0].actresses).toEqual(['渚あいり']);

        expect(posts[1].section).toBe('今週のホット');
        expect(posts[1].codes).toEqual(['ABP-005']);

        expect(posts[2].section).toBe('今週のホット');
        expect(posts[2].codes).toEqual(['PARATHD-4471']);

        expect(posts[3].section).toBe('今週のホット');
        expect(posts[3].codes).toEqual(['SSIS-123']);
    });
});
