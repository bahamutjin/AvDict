import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createBridge, VERSION } from '../web/bridge.js';

const URL_OK = 'https://javdb.com/search?q=A-1';

describe('Chrome 확장 프로그램 연결', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => vi.useRealTimers());
    const me = { client: 'a', version: VERSION };

    it('기다리던 확장 프로그램에 일을 주고 결과를 돌려준다', async () => {
        const bridge = createBridge();
        const next = bridge.next(me);
        const page = bridge.read(URL_OK, 'nav');
        const { job } = await next;
        expect(job).toMatchObject({ kind: 'read', url: URL_OK, selector: 'nav' });
        bridge.finish({ id: job.id, client: 'b', html: '다른 쪽' });
        bridge.finish({ id: job.id, client: 'a', html: '내용' });
        expect(await page).toBe('내용');
    });

    it('나중에 연결해도 밀린 일을 하나씩 가져간다', async () => {
        const bridge = createBridge();
        const pages = [bridge.read(URL_OK, 'a'), bridge.read(URL_OK, 'b')];
        for (const name of ['a', 'b']) {
            const { job } = await bridge.next(me);
            expect(job.selector).toBe(name);
            bridge.finish({ id: job.id, client: 'a', html: name });
        }
        expect(await Promise.all(pages)).toEqual(['a', 'b']);
    });

    it('일이 없으면 빈 답을 주고, 연결을 끊은 쪽에는 일을 주지 않는다', async () => {
        const bridge = createBridge({ holdMs: 100 });
        const idle = bridge.next(me);
        await vi.advanceTimersByTimeAsync(100);
        expect(await idle).toEqual({ job: null });
        const gone = new AbortController();
        const left = bridge.next(me, gone.signal);
        gone.abort();
        expect(await left).toEqual({ job: null });
        bridge.read(URL_OK, 'a').catch(() => {});
        expect((await bridge.next({ ...me, client: 'b' })).job.selector).toBe('a');
        await vi.runOnlyPendingTimersAsync();
    });

    it('연결되지 않았거나, 옛 버전이거나, 도중에 꺼지면 이유를 알린다', async () => {
        const bridge = createBridge({ connectMs: 1000, lostMs: 3000 });
        const none = expect(bridge.read(URL_OK, 'a')).rejects.toThrow('연결되지 않았습니다');
        await vi.advanceTimersByTimeAsync(1000);
        await none;
        await expect(bridge.next({ client: 'a', version: '0' })).rejects.toThrow('새로고침');
        const old = expect(bridge.read(URL_OK, 'a')).rejects.toThrow('옛 버전');
        await vi.advanceTimersByTimeAsync(1000);
        await old;
        const lost = expect(bridge.read(URL_OK, 'a')).rejects.toThrow('연결이 끊겼습니다');
        await bridge.next(me);
        await vi.advanceTimersByTimeAsync(10000);
        await lost;
    });

    it('차단된 사이트와 닫힌 탭을 구분한다', async () => {
        const bridge = createBridge();
        for (const [result, message] of [[{ error: 'blocked', status: 451 }, '차단되었습니다(오류 451). VPN'], [{ error: 'closed' }, '탭이 닫혀서']]) {
            const page = expect(bridge.read(URL_OK, 'a')).rejects.toThrow(message);
            const { job } = await bridge.next(me);
            bridge.finish({ id: job.id, client: 'a', ...result });
            await page;
        }
    });

    it('사람 확인을 제때 마치지 않으면 그 사이트만 쉬고, 마치면 다시 읽는다', async () => {
        vi.setSystemTime(new Date(2026, 11, 17, 12));   // 평일 낮은 3분
        const bridge = createBridge({ lostMs: 60 * 60 * 1000 });
        const late = expect(bridge.read(URL_OK, 'a')).rejects.toThrow('사람 확인');
        const { job } = await bridge.next(me);
        await vi.advanceTimersByTimeAsync(3 * 60 * 1000 + 5000);
        await late;
        await expect(bridge.read(URL_OK, 'b')).rejects.toThrow('사람 확인');
        bridge.read('https://kone.gg/s/a', 'other').catch(() => {});
        const { job: other } = await bridge.next(me);
        expect(other.selector).toBe('other');
        bridge.finish({ id: other.id, client: 'a', html: '' });
        bridge.finish({ id: job.id, client: 'a', html: '늦게 마침' });
        const page = bridge.read(URL_OK, 'c');
        const { job: next } = await bridge.next(me);
        bridge.finish({ id: next.id, client: 'a', html: '내용' });
        expect(await page).toBe('내용');
    });

    it('정해 둔 사이트만 연다', async () => {
        const bridge = createBridge();
        for (const url of ['https://example.com/', 'http://javdb.com/', 'https://evil-javdb.com/', 'http://127.0.0.1:4310/'])
            await expect(bridge.read(url, 'a')).rejects.toThrow('읽을 수 없는 사이트');
    });
});
