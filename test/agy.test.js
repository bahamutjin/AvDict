import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { agyCli, koreanNameWithAgy, translateWithAgy } from '../web/agy.js';

describe('agy', () => {
    it('JSON 형식으로 받은 번역만 돌려주고, 나머지는 오류로 알린다', async () => {
        const home = mkdtempSync(join(tmpdir(), 'avdict-agy-'));
        const cli = join(home, '.local/bin/agy');
        expect(agyCli(home)).toBe('');
        mkdirSync(join(home, '.local/bin'), { recursive: true });
        const script = (text, status = 0) => writeFileSync(cli, `#!/bin/sh\n[ "$1" = login ] && exit ${status}\n${text}\n`, { mode: 0o755 });
        const answer = (data) => script(`cat <<'END'\n${JSON.stringify(data)}\nEND`);

        answer({ status: 'SUCCESS', structured_output: { ko: '혼자 떠난 여행' } });
        expect(agyCli(home)).toBe(cli);
        expect(await translateWithAgy('一人旅', cli)).toBe('혼자 떠난 여행');

        answer({ status: 'SUCCESS', structured_output: { ko: '우스이 세리나' } });
        expect(await koreanNameWithAgy('碓井せりな', cli)).toBe('우스이 세리나');
        answer({ status: 'SUCCESS', structured_output: { ko: '우스이 세리나(碓井せりな)' } });
        await expect(koreanNameWithAgy('碓井せりな', cli)).rejects.toThrow('쓸 수 없는 답');

        // 실제로 받은 적이 있는 답: 번역 대신 계획 문서를 썼다는 안내
        answer({ status: 'SUCCESS', response: '계획을 작성했습니다.' });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('번역하지 않았습니다');
        answer({ status: 'SUCCESS', structured_output: { ko: '번역불가' } });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('번역하지 않았습니다');
        answer({ status: 'ERROR', response: 'quota exceeded' });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('quota exceeded');
        script('echo "Error: network" >&2; exit 1');
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('network');
        script('touch "$0.called"', 1);
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('agy login');
        expect(existsSync(`${cli}.called`)).toBe(false);
        script('exit 1');
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('응답하지 않습니다');
        rmSync(home, { recursive: true });
    });
});
