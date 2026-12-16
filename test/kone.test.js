import { expect, it, vi } from 'vitest';
import { parseKoneList } from '../web/kone.js';
import { LoginRequired } from '../web/login.js';

const url = 'https://kone.gg/s/pornvideo?q=title%3Altx&p=3';
const saved = '<a href="/saved">저장</a>';
const row = (id, category, title, time) => `
    <a class="group/article relative block" href="https://kone.gg/s/pornvideo/${id.repeat(22)}?q=ltx">
        <div class="hidden md:block"><div title="${title}" class="md:grid grid-cols-[4rem_minmax(0,1fr)_6rem_4.5rem_3.5rem_3.5rem]">
            <div>${category}</div><div><!--[0--><span class="overflow-hidden text-nowrap text-ellipsis">${title}</span> [3]</div>
            <div>cookoo</div><div>${time}</div><div>3,489</div><div>0</div>
        </div></div><div class="md:hidden">모바일 사본</div>
    </a>`;

it('데스크톱 목록에서 공지, 품번, 한국 날짜와 마지막 페이지를 읽는다', () => {
    vi.useFakeTimers();
    try {
        vi.setSystemTime(new Date('2026-01-01T15:57:00Z'));
        const title = '(복구요청)LTX 모파 MIDE 594 + STARS-147 / 14.8GB';
        const result = parseKoneList(saved + row('a', '🔔공지', '안내', '24.05.03')
            + row('b', '🙏요청', title, '00:57') + row('c', 'AV', '[ltx] KTB-104 [7.95GB]', '12.31')
            + '<a href="/s/pornvideo?q=title%3Altx&p=5">5</a><a href="/s/pornvideo?q=title%3Altx&p=31">31</a>', url);
        expect(result).toMatchObject({ loggedIn: true, lastPage: 31, posts: [
            { notice: true, date: '2024-05-03' },
            { title, notice: false, time: '00:57', date: '2026-01-02', author: 'cookoo', views: '3,489',
                likes: '0', comments: '3', codes: ['MIDE-594', 'STARS-147'], url: 'https://kone.gg/s/pornvideo/' + 'b'.repeat(22) },
            { codes: ['KTB-104'], ltx: true, date: '2025-12-31' },
        ] });
    } finally {
        vi.useRealTimers();
    }
});

it('로그아웃 상태에서 목록도 없어야 로그인을 요청한다', () => {
    expect(() => parseKoneList('<a href="/account/signin">로그인</a>', url)).toThrow(LoginRequired);
    expect(parseKoneList(saved, url)).toEqual({ loggedIn: true, lastPage: 3, posts: [] });
    expect(parseKoneList(row('d', 'AV', 'SSIS924', '01.01'), url)).toMatchObject({
        loggedIn: false, posts: [{ codes: ['SSIS-924'] }],
    });
});
