// bakusai.com(爆サイ, 바쿠사이) 스레드 목록과 스레드를 읽는다. 익명 게시판이라 스레드(제목=주로 배우 이름이나 품번) 하나를 피드의 글 하나로 본다.
// 목록: /thr_tl/acode=3/ctrid=0/ctgid=122/bid=49/ 의 #thrListInner li. 스레드 링크(a[href*="/thr_res/"]), 갱신 시각('4分前'),
//   閲覧数(.chart_count_area), レス数(.comment_count_area). 목록 주소와 bid가 같은 스레드만 고른다.
// 스레드: /thr_res/acode=3/ctgid=122/bid=49/tid=12855505/tp=1/ 의 제목(#title_thr strong)과 레스(#res_list .res_list_article).
//   레스마다 번호(.resnumb '#869'), 시각([itemprop=commentTime] '2026/12/14 20:55'), 본문(.resbody).
//
// 본문 선택자: #res_list .res_list_article .resbody
// 뺀 영역: 머리글 뉴스(.headerNews…, 다른 게시판 스레드), 「HOT! オススメ」 게시판 링크, 앵커에 마우스를 올리면 뜨는 인용(data-tipso 속성),
//   작성자 이름(dd.name, '匿名さん' 등), Good/Bad 단추, 로그인 안내, 스탬프 목록, 견본 레스(#res0, 시각 '0000/00/00')
// 사진은 레스 칸(dd.body) 안의 <img>만 읽고 사이트 부품(/p/img/: 아이콘·스탬프·로딩), 이모지는 뺀다.
import { load } from 'cheerio';

const ORIGIN = 'https://bakusai.com';
const JST = 9 * 60 * 60 * 1000;

const clean = text => text.replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');
const number = text => {
    const digits = (text || '').normalize('NFKC').replace(/[^\d]/g, '');
    return digits ? Number(digits) : null;
};

// Cloudflare 등의 사람 확인 페이지면 멈춘다.
function checkChallenge(html) {
    if (/<title>\s*Just a moment|challenge-platform|cf-chl|cf_chl_opt/i.test(html)) throw new Error('바쿠사이 사람 확인이 필요합니다.');
}

// 주소 경로의 'key=value' 조각들
function pathParams(href) {
    if (!href || !URL.canParse(href, ORIGIN)) return null;
    const address = new URL(href, ORIGIN);
    if (address.hostname !== 'bakusai.com') return null;
    const parts = address.pathname.split('/').filter(Boolean);
    return { kind: parts[0], ...Object.fromEntries(parts.slice(1).map(part => part.split('=')).filter(pair => pair.length === 2)) };
}

// 스레드 주소를 'https://bakusai.com/thr_res/acode=3/ctgid=122/bid=49/tid=12855505/' 꼴로. 스레드가 아니면 ''.
export function bakusaiThreadUrl(href) {
    const p = pathParams(href);
    if (p?.kind !== 'thr_res' || ![p.acode, p.ctgid, p.bid, p.tid].every(v => /^\d+$/.test(v || ''))) return '';
    return `${ORIGIN}/thr_res/acode=${p.acode}/ctgid=${p.ctgid}/bid=${p.bid}/tid=${p.tid}/`;
}

// Date → 일본 시각 'YYYY-MM-DD HH:MM'
function jstText(date) {
    const d = new Date(date.getTime() + JST);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// '2026/12/14 20:55' → '2026-12-14 20:55'. '0000/00/00'처럼 없는 날짜는 ''.
function absoluteTime(text) {
    const m = text.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m || m[1] === '0000') return '';
    return `${m[1]}-${pad(m[2])}-${pad(m[3])}` + (m[4] ? ` ${pad(m[4])}:${m[5]}` : '');
}

// 목록의 갱신 시각: '4分前', '2時間前', '3日前', '2026/12/14 20:55', '12/14 20:55'
function listTime(text, now) {
    const value = clean(text).normalize('NFKC');
    const ago = value.match(/(\d+)\s*(秒|分|時間|日)前/);
    if (ago) {
        const unit = { 秒: 1e3, 分: 6e4, 時間: 36e5, 日: 864e5 }[ago[2]];
        return jstText(new Date(now.getTime() - Number(ago[1]) * unit));
    }
    const full = absoluteTime(value);
    if (full) return full;
    const short = value.match(/(?<![\d/])(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/);
    if (!short) return '';
    // 해는 지금(일본 시각) 기준. 앞날이 되면 지난해로 본다.
    const today = jstText(now);
    let year = Number(today.slice(0, 4));
    const result = y => `${y}-${pad(short[1])}-${pad(short[2])} ${pad(short[3])}:${short[4]}`;
    if (result(year) > today) year -= 1;
    return result(year);
}

// 목록 페이지: [{ url, title, updated, views, comments }]
export function parseBakusaiList(html, listUrl, now = new Date()) {
    checkChallenge(html);
    const bid = pathParams(listUrl)?.bid;
    const $ = load(html);
    const seen = new Set();
    const threads = [];
    $('#thrListInner li').each((_, li) => {
        const a = $(li).find('a[href*="/thr_res/"]').first();
        const url = bakusaiThreadUrl(a.attr('href'));
        if (!url || seen.has(url) || (bid && pathParams(url).bid !== bid)) return;
        seen.add(url);
        const info = $(li).find('.thrListContent').first();
        threads.push({
            url,
            title: clean(a.attr('title') || a.text()),
            updated: listTime(info.children('span').first().text(), now),
            views: number(info.find('.chart_count_area > span').last().text()),
            comments: number(info.find('.comment_count_area > span').last().text()),
        });
    });
    return threads;
}

// 레스 본문 글자. 인용 풍선(data-tipso)은 속성이라 글자에 들어가지 않고, '>>861' 앵커는 그대로 남는다.
function bodyText($, node) {
    const copy = node.clone();
    copy.find('script, style').remove();
    copy.find('br').replaceWith('\n');
    return copy.text().split('\n').map(clean).filter(Boolean).join('\n');
}

// 스레드 하나: { title, date, comments, views, replies: [{ no, date, text }], text, images }
export function parseBakusaiThread(html, url) {
    checkChallenge(html);
    const $ = load(html);
    const head = $('#title_thr strong').first();
    const title = clean(head.attr('content') || head.text()) || clean($('[itemprop="headline"]').first().attr('content') || '');
    if (!title) throw new Error('바쿠사이 스레드를 찾지 못했습니다');

    const all = [];
    const images = [];
    $('#res_list .res_list_article').each((_, el) => {
        const no = number($(el).find('.resnumb').first().text()) || 0;
        const date = absoluteTime($(el).find('[itemprop="commentTime"]').first().text());
        const text = bodyText($, $(el).find('.resbody').first());
        if (!no || !text) return;   // 견본 레스(#res0)
        all.push({ no, date, text });
        $(el).find('dd.body img').each((__, img) => images.push($(img).attr('data-original') || $(img).attr('data-src') || $(img).attr('src') || ''));
    });
    // 최근 것부터 30개
    const replies = all.sort((a, b) => b.no - a.no).slice(0, 30);

    // 스레드 머리의 閲覧数·レス数
    const counts = $('#thr_top .thrListContent').first();
    const top = $('.thr_top .posts').first().text();
    const unique = [...new Set(images.map(src => src && URL.canParse(src, ORIGIN) ? new URL(src, ORIGIN).href : '')
        .filter(src => /^https?:\/\//.test(src) && !/\/p\/img\/|emoji|icon|stamp|loading|dummy/i.test(src)))];
    return {
        title,
        date: replies.map(r => r.date).filter(Boolean).sort().at(-1) || absoluteTime(top),
        comments: number(counts.find('.comment_count_area > span').last().text()) ?? (all.length ? Math.max(...all.map(r => r.no)) : null),
        views: number(counts.find('.chart_count_area > span').last().text()),
        replies,
        text: replies.map(r => r.text).join('\n').slice(0, 4000),
        images: unique,
    };
}
