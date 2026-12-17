import { it, expect } from 'vitest';
import { drain, newState } from '../scripts/collect-kone.mjs';

const ok = { codes: [], images: 1, saved: 1 };
const start = urls => ({ ...newState('목록'), queue: urls.map(url => ({ url })) });

it('읽기 전에 글을 적어 두고, 끊기면 그 글부터 처음부터 다시 읽는다', async () => {
    const state = start(['a', 'b', 'c']);
    let disk = '';
    const save = () => { disk = JSON.stringify(state); };
    // b를 읽는 도중 프로그램이 꺼진 때의 파일
    let atCrash = '';
    await drain(state, { save, read: async ({ url }) => { if (url === 'b') atCrash = disk; return ok; } });
    const again = JSON.parse(atCrash);
    expect(again.now.url).toBe('b');
    expect(again.done.map(item => item.url)).toEqual(['a']);

    const read = [];
    expect(await drain(again, { save: () => {}, read: async (item) => { read.push(item); return ok; } })).toBe('done');
    expect(read).toEqual([{ url: 'b', again: true }, { url: 'c' }]);
    expect(again.done.map(item => item.url)).toEqual(['a', 'b', 'c']);
    expect(again.now).toBe(null);
});

it('사람 확인이 필요하면 글을 남기고 멈춘다', async () => {
    const state = start(['a']);
    const read = async () => { throw new Error('kone.gg의 사람 확인을 마치지 않았습니다.'); };
    expect(await drain(state, { save: () => {}, read })).toBe('human');
    expect(state).toMatchObject({ queue: [{ url: 'a' }], failed: [] });
});

it('못 읽은 글과 작품 정보가 없는 글은 끝에 한 번만 더 읽는다', async () => {
    const state = start(['a', 'b']);
    const read = [];
    await drain(state, { save: () => {}, read: async (item) => {
        read.push(item.url);
        if (item.url === 'a') throw new Error('열리지 않았습니다');
        return { ...ok, codes: ['X-1'], works: [] };
    } });
    expect(read).toEqual(['a', 'b', 'a', 'b']);
    expect(state.failed.map(item => item.url)).toEqual(['a']);
    expect(state.noWork).toEqual(['b']);
});

it('연속 3번 실패하거나 멈추라고 하면 남은 글을 두고 멈춘다', async () => {
    const state = start(['a', 'b', 'c', 'd']);
    expect(await drain(state, { save: () => {}, read: async () => { throw new Error('끊김'); } })).toBe('errors');
    expect(state.queue).toEqual([{ url: 'd' }]);
    let stop = false;
    const other = start(['a', 'b']);
    expect(await drain(other, { save: () => {}, stopped: () => stop, read: async () => { stop = true; return ok; } })).toBe('stopped');
    expect(other.queue).toEqual([{ url: 'b' }]);
});
