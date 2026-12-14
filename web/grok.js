import { spawn } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { createInterface } from 'readline';
import { parseEnv } from 'util';
import { isRefusal } from './titles.js';

const MODEL = 'grok-4.7';
export const PROMPT = '다음 일본 AV 작품 제목을 자연스러운 한국어로 번역해줘.\n'
    + '설명 없이 번역된 제목만 한 줄로 답해. 번역할 수 없으면 "번역불가"라고만 답해.\n제목: ';

// .env의 XAI_API_KEY. 매번 읽으므로 키를 넣은 뒤 서버를 다시 켜지 않아도 된다.
export function grokKey(envFile) {
    return (existsSync(envFile) && parseEnv(readFileSync(envFile, 'utf-8')).XAI_API_KEY?.trim()) || '';
}

export async function translateWithGrok(title, key) {
    const res = await fetch('https://api.x.ai/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        // store: false → xAI 서버에 대화를 30일 보관하지 않는다.
        body: JSON.stringify({ model: MODEL, reasoning: { effort: 'low' }, store: false, input: PROMPT + title }),
        signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Grok 번역 실패: ${data.error?.message || data.error || `HTTP ${res.status}`}`);

    const text = (data.output || []).filter(item => item.type === 'message')
        .flatMap(item => item.content).find(part => part.type === 'output_text')?.text;
    return checked(text);
}

export function checked(text, name = 'Grok') {
    const ko = (text || '').trim().split('\n')[0].trim();
    // 거절 문구가 제목으로 저장되지 않게 한다.
    if (!/[가-힣]/.test(ko) || isRefusal(ko)) throw new Error(`${name} 번역 실패: 이 제목을 번역하지 않았습니다.`);
    return ko;
}

// 공식 Grok CLI의 실행 파일. 설치와 로그인이 모두 되어 있지 않으면 빈 문자열.
export function grokCli(home = homedir()) {
    const cli = ['grok.exe', 'grok'].map(name => join(home, '.grok/bin', name)).find(file => existsSync(file));
    return cli && existsSync(join(home, '.grok/auth.json')) ? cli : '';
}

// 제목은 외부 사이트에서 온 글이므로 도구 없이 실행한다. 기본값으로는 파일·셸과
// 로그인한 계정에 연결된 도구(Gmail 등)까지 Grok에 제공된다.
const CLI_ARGS = [
    '--output-format', 'streaming-messages-json', '--max-turns', '1', '--effort', 'low',
    '--tools', 'todo_write',
    '--disallowed-tools', 'todo_write,search_tool,use_tool,CallMcpTool,GetMcpTools,FetchMcpResource,ListMcpResources',
    '--deny', 'MCPTool', '--deny', 'mcp__*', '--permission-mode', 'dontAsk',
    '--disable-web-search', '--no-subagents', '--no-memory', '--no-auto-update',
];
// Claude Code의 지침·훅·MCP 설정을 불러오지 않는다.
const CLI_ENV = Object.fromEntries(['AGENTS', 'HOOKS', 'MCPS', 'RULES', 'SKILLS'].map(name => [`GROK_CLAUDE_${name}_ENABLED`, '0']));

// 로그인한 계정의 사용량을 쓴다.
export const translateWithCli = (title, cli) => askCli(PROMPT + title, cli);

export const askCli = (prompt, cli, check, timeout = 90000) => readAnswer(spawn(cli, ['-p', prompt, ...CLI_ARGS], {
    cwd: tmpdir(), stdio: ['ignore', 'pipe', 'ignore'], timeout, env: { ...process.env, ...CLI_ENV }, windowsHide: true,
}), check);

export async function readAnswer(child, check = checked) {
    child.on('error', () => {});   // 실행하지 못하면 아래에서 응답 없음으로 알린다.
    try {
        let toolsChecked = false;
        for await (const line of createInterface({ input: child.stdout })) {
            if (!line.startsWith('{')) continue;
            const event = JSON.parse(line);
            if (event.subtype === 'init') {
                if (event.tools?.length !== 0) throw new Error('Grok 번역 중단: 도구가 꺼지지 않았습니다.');
                toolsChecked = true;
            }
            if (event.type !== 'result') continue;
            if (event.is_error) throw new Error(`Grok 번역 실패: ${event.result || event.errors?.[0] || event.subtype}`);
            if (!toolsChecked) throw new Error('Grok 번역 중단: 도구가 꺼졌는지 확인하지 못했습니다.');
            return check(event.result);
        }
        throw new Error('Grok 번역 실패: Grok CLI가 응답하지 않습니다.');
    } finally {
        child.kill();
    }
}
