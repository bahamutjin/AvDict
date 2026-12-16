import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { checked, PROMPT } from './grok.js';

// 제목은 외부 사이트에서 온 글이므로 파일·명령·MCP 도구를 막는다.
// plan 모드는 번역 대신 "계획을 작성했습니다"라고 답할 때가 있어 쓰지 않고, 답을 JSON 형식으로만 받는다.
const CLI_ARGS = [
    '--output-format', 'json', '--sandbox', '--print-timeout', '60s', '--model', 'gemini-4-carbon-low',
    '--json-schema', JSON.stringify({ type: 'object', properties: { ko: { type: 'string' } }, required: ['ko'] }),
    '--settings', JSON.stringify({ permissions: { deny: ['mcp(*)', 'command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)'] } }),
];

// 공식 Antigravity CLI의 실행 파일(윈도우, 맥 순서). 없으면 빈 문자열.
export function agyCli(home = homedir()) {
    const cli = ['AppData/Local/agy/bin/agy.exe', '.local/bin/agy'].map((path) => join(home, path)).find(existsSync);
    return cli ?? '';
}

function run(cli, args, timeout) {
    return new Promise((resolve) => {
        const child = execFile(cli, args, { cwd: tmpdir(), timeout },
            (err, stdout, stderr) => resolve({ failed: Boolean(err), stdout, stderr }));
        child.stdin.on('error', () => {});
        child.stdin.end();
    });
}

// 로그인한 Google AI Pro 계정의 사용량을 쓴다. 긴 글은 seconds를 늘린다.
async function ask(prompt, cli, { check = checked, seconds = 60 } = {}) {
    // 로그인하지 않은 채 실행하면 제목마다 로그인 창을 띄우고 멈추므로 먼저 확인한다.
    if ((await run(cli, ['login', '--status'], 15000)).failed) throw new Error('Gemini AI Pro 번역 실패: 터미널에서 agy login으로 로그인하세요.');
    const args = CLI_ARGS.map(arg => (arg === '60s' ? `${seconds}s` : arg));
    const { stdout, stderr } = await run(cli, ['--print', prompt, ...args], (seconds + 10) * 1000);
    let data;
    try {
        data = JSON.parse(stdout);
    } catch {
        throw new Error(`Gemini AI Pro 번역 실패: ${stderr.trim().split('\n').pop() || 'agy가 응답하지 않습니다.'}`);
    }
    if (data.status !== 'SUCCESS') throw new Error(`Gemini AI Pro 번역 실패: ${data.error || data.response || data.status}`);
    return check(data.structured_output?.ko, 'Gemini AI Pro');
}

export const translateWithAgy = (title, cli) => ask(PROMPT + title, cli);

// 일본어 배우명을 한국어 발음으로 적는다. 한자 이름은 읽는 법이 다를 수 있다.
export async function koreanNameWithAgy(ja, cli) {
    const ko = await ask('다음 일본 배우 이름을 한국어 발음으로 음차해줘. 성과 이름 사이는 띄어 써.\n'
        + `설명 없이 한국어 표기만 한 줄로 답해.\n이름: ${ja}`, cli);
    if (!/^[가-힣]+( [가-힣]+)*$/.test(ko)) throw new Error(`한국어 배우명으로 쓸 수 없는 답입니다: ${ko}`);
    return ko;
}

// 폴더명에 들어가게 번역 제목을 줄인다.
export const shortenWithAgy = (titleKo, cli, length) => ask(
    `다음 작품 제목을 핵심 내용만 남겨 공백 포함 ${length}자 이내의 자연스러운 한국어 제목으로 줄여줘.\n`
    + `원문에 없는 내용은 넣지 말고, 설명 없이 줄인 제목만 한 줄로 답해.\n제목: ${titleKo}`, cli);

const checkSummary = (summary, name) => {
    const result = (summary || '').trim();
    if (!/[가-힣]/.test(result)) throw new Error(`${name} 요약 실패: 요약하지 않았습니다.`);
    return result;
};

// 블로그 글을 소제목마다 한두 문장으로 요약한다. 지나치게 줄이지 않고 이름·품번·날짜는 그대로 둔다.
// actor를 주면(게시물 모음 글) 그 배우에 대한 사실만 추린다.
export const summarizeWithAgy = (text, cli, actor = '') => ask((actor
    ? `다음은 일본 AV 배우 ${actor}에 관한 게시물을 모은 글이야. ${actor} 본인에 대한 사실(데뷔, 소속, 이적, 새 작품, 수상, 이벤트, 활동)만 골라 자연스러운 한국어로 요약해줘.\n`
        + '한 줄에 한 문장씩 최대 3줄, 각 줄은 "- "로 시작해. 사람 이름은 한국어 발음으로 쓰고 처음 나올 때만 괄호 안에 원문을 적어.\n'
        + '할인·판매 광고, 다른 배우 이야기, 품번 나열, 글을 모은 날짜, "트윗이 게시되었다" 같은 말은 빼. 성적인 묘사는 쓰지 마. 원문에 없는 내용은 넣지 마.\n글:\n'
    : '다음 블로그 글을 한국어로 요약해줘. 소제목(또는 배우)마다 1~2문장으로, 의미가 잘 전달될 만큼만 줄여.\n'
        + '배우 이름, 품번, 날짜, 제작사·소속사 이름은 원문 그대로 쓰고, 원문에 없는 내용은 넣지 마.\n'
        + '각 항목은 "- "로 시작하는 줄로 써.\n글:\n') + text.slice(0, 30000), cli, { seconds: 180, check: checkSummary });
