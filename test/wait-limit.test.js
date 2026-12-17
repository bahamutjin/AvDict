import { it, expect } from 'vitest';
import { challengeLimit } from '../web/wait-limit.js';

const minutes = (...at) => challengeLimit(new Date(...at)) / 60000;

it('평일 8시부터 19시 전까지는 3분, 나머지 시간은 10분 기다린다', () => {
    // 2026-12-17은 목요일
    expect(minutes(2026, 11, 17, 7, 59)).toBe(10);
    expect(minutes(2026, 11, 17, 8, 0)).toBe(3);
    expect(minutes(2026, 11, 17, 18, 59)).toBe(3);
    expect(minutes(2026, 11, 17, 19, 0)).toBe(10);
});

it('주말, 공휴일, 대체공휴일에는 낮에도 10분 기다린다', () => {
    expect(minutes(2026, 11, 19, 12)).toBe(10);   // 토요일
    expect(minutes(2026, 11, 20, 12)).toBe(10);   // 일요일
    expect(minutes(2026, 11, 25, 12)).toBe(10);   // 크리스마스(금요일)
    expect(minutes(2027, 1, 9, 12)).toBe(10);     // 설날 대체공휴일(화요일)
});
