import { it, expect } from 'vitest';
import { quotaRest } from '../web/agy.js';

it('한도 오류에서 쉬어야 할 시간을 읽는다', () => {
    expect(quotaRest('Individual quota reached. Please upgrade. Resets in 1h28m15s.')).toBe((88 * 60 + 15) * 1000);
    expect(quotaRest('Individual quota reached. Resets in 45s.')).toBe(45000);
    expect(quotaRest('Individual quota reached.')).toBe(600000);
    expect(quotaRest('다른 오류')).toBe(0);
    expect(quotaRest(undefined)).toBe(0);
});
