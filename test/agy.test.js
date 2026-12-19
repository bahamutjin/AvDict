import { describe, it, expect, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { agyCli, koreanName, translateWithAgy } from '../web/agy.js';

// 가짜 agy. 로그인 상태와 번역 답을 정한다.
const fake = vi.hoisted(() => ({ signedIn: true, stdout: '', stderr: '', failed: false, calls: [] }));
vi.mock('child_process', async (original) => ({
    ...await original(),
    execFile: (cli, args, options, done) => {
        const login = args[0] === 'login';
        fake.calls.push(login ? 'login' : 'print');
        const failed = login ? !fake.signedIn : fake.failed;
        queueMicrotask(() => done(failed ? new Error('실패') : null, login ? '' : fake.stdout, login ? '' : fake.stderr));
        return { stdin: { on() {}, end() {} } };
    },
}));

describe('agy', () => {
    it('JSON 형식으로 받은 번역만 돌려주고, 나머지는 오류로 알린다', async () => {
        const home = mkdtempSync(join(tmpdir(), 'avdict-agy-'));
        const cli = join(home, 'AppData/Local/agy/bin/agy.exe');
        expect(agyCli(home)).toBe('');
        mkdirSync(join(home, '.local/bin'), { recursive: true });
        writeFileSync(join(home, '.local/bin/agy'), '');
        expect(agyCli(home)).toBe(join(home, '.local/bin/agy'));
        mkdirSync(join(home, 'AppData/Local/agy/bin'), { recursive: true });
        writeFileSync(cli, '');
        const reply = (values) => Object.assign(fake, { signedIn: true, stdout: '', stderr: '', failed: false, calls: [] }, values);
        const answer = (data) => reply({ stdout: JSON.stringify(data) });

        answer({ status: 'SUCCESS', structured_output: { ko: '혼자 떠난 여행' } });
        expect(agyCli(home)).toBe(cli);
        expect(await translateWithAgy('一人旅', cli)).toBe('혼자 떠난 여행');

        // 실제로 받은 적이 있는 답: 번역 대신 계획 문서를 썼다는 안내
        answer({ status: 'SUCCESS', response: '계획을 작성했습니다.' });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('번역하지 않았습니다');
        answer({ status: 'SUCCESS', structured_output: { ko: '번역불가' } });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('번역하지 않았습니다');
        answer({ status: 'ERROR', response: 'quota exceeded' });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('quota exceeded');
        reply({ stderr: 'Error: network\n', failed: true });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('network');
        reply({ signedIn: false });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('agy login');
        expect(fake.calls).toEqual(['login']);
        reply({ failed: true });
        await expect(translateWithAgy('一人旅', cli)).rejects.toThrow('응답하지 않습니다');
        rmSync(home, { recursive: true });
    });

    it('배우명은 한글 표기만 받는다', () => {
        const { prompt, check } = koreanName('碓井せりな');
        expect(prompt).toContain('이름: 碓井せりな');
        expect(check('우스이 세리나')).toBe('우스이 세리나');
        expect(() => check('우스이 세리나(碓井せりな)')).toThrow('쓸 수 없는 답');
    });
});
