import { it, expect } from 'vitest';
import { run, newState, wanted } from '../scripts/fill-works.mjs';

const found = async code => ({ code, found: true, title: `제목${code}` });

it('대기열 순서대로 조회하고, 찾음과 못 찾음을 나눈다', async () => {
    const state = newState(['A-1', 'B-2', 'C-3']);
    const read = [];
    const lines = [];
    expect(await run(state, { save: () => {}, log: line => lines.push(line), read: async (code) => {
        read.push(code);
        return code === 'B-2' ? { code, found: false } : found(code);
    } })).toBe('done');
    expect(read).toEqual(['A-1', 'B-2', 'C-3']);
    expect(state.done).toEqual([{ code: 'A-1', title: '제목A-1' }, { code: 'C-3', title: '제목C-3' }]);
    expect(state.notFound).toEqual(['B-2']);
    expect(state).toMatchObject({ queue: [], now: null, failed: [] });
    expect(lines[0]).toMatch(/^A-1 찾음 제목A-1 \(남음 2\) \d+초$/);
    expect(lines[1]).toMatch(/^B-2 못 찾음 \(남음 1\)/);
});

it('조회 전에 품번을 now에 적고, 끊기면 그 품번부터 다시 조회한다', async () => {
    const state = newState(['A-1', 'B-2', 'C-3']);
    let disk = '';
    let atCrash = '';
    await run(state, { save: () => { disk = JSON.stringify(state); }, read: async (code) => { if (code === 'B-2') atCrash = disk; return found(code); } });
    const again = JSON.parse(atCrash);
    expect(again.now).toBe('B-2');
    expect(again.done.map(item => item.code)).toEqual(['A-1']);

    const read = [];
    expect(await run(again, { save: () => {}, read: async (code) => { read.push(code); return found(code); } })).toBe('done');
    expect(read).toEqual(['B-2', 'C-3']);
    expect(again.done.map(item => item.code)).toEqual(['A-1', 'B-2', 'C-3']);
    expect(again.now).toBe(null);
});

it('사람 확인이나 로그인이 필요하면 품번을 남기고 멈춘다', async () => {
    for (const message of ['사람 확인을 마치지 않았습니다.', '로그인이 필요합니다.']) {
        const state = newState(['A-1', 'B-2']);
        expect(await run(state, { save: () => {}, read: async () => { throw new Error(message); } })).toBe('human');
        expect(state).toMatchObject({ queue: ['A-1', 'B-2'], now: null, failed: [] });
    }
});

it('연속 3번 실패하면 멈추고, 중간에 성공하면 다시 센다', async () => {
    const state = newState(['a', 'b', 'c', 'd']);
    expect(await run(state, { save: () => {}, read: async () => { throw new Error('끊김'); } })).toBe('errors');
    expect(state.queue).toEqual(['d']);
    expect(state.failed.map(item => item.code)).toEqual(['a', 'b', 'c']);

    const other = newState(['a', 'b', 'c', 'd', 'e']);
    expect(await run(other, { save: () => {}, read: async (code) => { if (code === 'c') return found(code); throw new Error('끊김'); } })).toBe('done');
    expect(other.failed.map(item => item.code)).toEqual(['a', 'b', 'd', 'e']);
});

it('멈추라고 하면 지금 품번까지 하고 멈춘다', async () => {
    let stop = false;
    const state = newState(['a', 'b']);
    expect(await run(state, { save: () => {}, stopped: () => stop, read: async (code) => { stop = true; return found(code); } })).toBe('stopped');
    expect(state.queue).toEqual(['b']);
});

it('품번 사이를 3초 이상 띄운다', async () => {
    const waits = [];
    await run(newState(['a', 'b', 'c']), { save: () => {}, read: found, wait: ms => { waits.push(ms); } });
    expect(waits).toHaveLength(2);
    for (const ms of waits) expect(ms).toBeGreaterThan(2900);
});

it('이미 끝낸 품번과 FC2는 대기열에 넣지 않는다', () => {
    const state = { ...newState([]), done: [{ code: 'A-1', title: '' }], notFound: ['B-2'], failed: [{ code: 'C-3', error: '' }] };
    expect(wanted(['A-1', 'B-2', 'C-3', 'FC2-PPV-1234567', 'D-4'], state)).toEqual(['D-4']);
    expect(wanted(['A-1', 'FC2-PPV-1'], null)).toEqual(['A-1']);
});
