import { readFileSync } from 'fs';
import { randomUUID } from 'crypto';
import { challengeLimit } from './wait-limit.js';

const MANIFEST = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf-8'));
export const VERSION = MANIFEST.version;

// 확장 프로그램이 읽을 수 있는 사이트. 예: https://*.javdb.com/*
const HOSTS = MANIFEST.host_permissions.map(pattern => pattern.match(/^https:\/\/\*\.([^/]+)\//)?.[1]).filter(Boolean);
const isAllowed = ({ protocol, hostname }) => protocol === 'https:' && HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`));

const NOT_CONNECTED = 'Chrome 확장 프로그램이 연결되지 않았습니다. Chrome을 켜고 AvDict 확장 프로그램이 켜져 있는지 확인하세요.';
const OUTDATED = 'Chrome의 AvDict 확장 프로그램이 옛 버전입니다. chrome://extensions에서 새로고침하세요.';

const TAB_MS = 30 * 60 * 1000;   // 확장 프로그램이 사람 확인 탭을 남겨 두는 시간(extension/background.js CHALLENGE_LIMIT)

// 확장 프로그램이 준 오류 코드를 화면에 보여줄 문구로 바꾼다.
function explain({ error, status, title }, host) {
    const messages = {
        blocked: `${host} 접속이 차단되었습니다${status ? `(오류 ${status})` : ''}. VPN을 쓰는 사이트라면 VPN이 켜져 있는지 확인하세요.`,
        closed: `${host} 탭이 닫혀서 건너뛰었습니다.`,
        challenge: `${host}의 사람 확인을 마치지 않았습니다.`,
        load: `${host} 페이지가 열리지 않았습니다${title ? `(${title})` : ''}.`,
    };
    return Object.assign(new Error(messages[error] || `${host} 페이지를 읽지 못했습니다. ${error}`), { code: error });
}

// 서버와 Chrome 확장 프로그램을 잇는다. 확장 프로그램이 next()로 할 일을 가져가고 finish()로 결과를 준다.
// holdMs: 할 일이 없을 때 next()가 기다리는 시간. 확장 프로그램의 서비스 워커는 응답이 30초 넘게 걸리면 꺼진다.
// connectMs: 확장 프로그램이 할 일을 가져갈 때까지 기다리는 시간. 꺼진 서비스 워커는 30초마다 다시 연결한다.
// lostMs: 가져간 쪽의 연락이 이만큼 없으면 Chrome이 꺼진 것으로 본다.
export function createBridge({ holdMs = 20000, connectMs = 40000, lostMs = 60000 } = {}) {
    const jobs = new Map();     // { id: { task, client, resolve, reject } }. client가 없으면 아직 가져가지 않은 일
    const waiting = new Set();  // 할 일을 기다리는 next()의 { client, give }
    const seen = new Map();     // { client: 마지막으로 연락한 시각 }
    const paused = new Map();   // { host: { id, until } }. 사람 확인을 제때 마치지 못해 잠시 읽지 않는 사이트
    let outdated = false;       // 마지막으로 연락한 확장 프로그램이 옛 버전인지

    function take(client) {
        const job = [...jobs.values()].find(item => !item.client);
        if (!job) return null;
        job.client = client;
        job.taken = Date.now();
        return job.task;
    }

    function ask(kind, url, selector) {
        const address = new URL(url);
        if (!isAllowed(address)) return Promise.reject(new Error(`확장 프로그램이 읽을 수 없는 사이트입니다: ${address.host}`));
        // 사람 확인 탭이 떠 있는 동안 같은 사이트의 탭을 더 열지 않는다.
        if (kind === 'read' && paused.get(address.host)?.until > Date.now()) return Promise.reject(explain({ error: 'challenge' }, address.host));
        const id = randomUUID();
        const limit = challengeLimit();
        return new Promise((resolve, reject) => {
            const watch = setInterval(() => {
                const { client, taken } = jobs.get(id);
                if (client && Date.now() - seen.get(client) > lostMs) settle(reject, new Error('Chrome 확장 프로그램과 연결이 끊겼습니다. 다시 시도하세요.'));
                // 페이지는 30초 안에 읽히거나 실패하므로, 이보다 오래 걸리면 사람 확인을 기다리는 것이다.
                // 탭은 확장 프로그램이 30분까지 남겨 둔다. 그 안에 사용자가 마치면 finish()에서 다시 읽기 시작한다.
                else if (kind === 'read' && client && Date.now() - taken > limit) {
                    paused.set(address.host, { id, until: taken + TAB_MS });
                    settle(reject, explain({ error: 'challenge' }, address.host));
                }
            }, Math.min(lostMs, 5000));
            const connect = setTimeout(() => { if (!jobs.get(id).client) settle(reject, new Error(outdated ? OUTDATED : NOT_CONNECTED)); }, connectMs);
            function settle(done, value) {
                clearInterval(watch);
                clearTimeout(connect);
                jobs.delete(id);
                done(value);
            }
            jobs.set(id, {
                task: { id, kind, url, selector },
                finish: (result) => (result.error ? settle(reject, explain(result, address.host)) : settle(resolve, result.html)),
            });
            const [first] = waiting;
            first?.give(take(first.client));
        });
    }

    // signal: 확장 프로그램이 연결을 끊으면 기다리기를 멈춰, 받을 수 없는 쪽에 일을 주지 않는다.
    async function next({ client, version }, signal) {
        if (typeof client !== 'string' || !client) throw new Error('확장 프로그램의 요청이 아닙니다.');
        outdated = version !== VERSION;
        if (outdated) throw new Error(OUTDATED);
        seen.set(client, Date.now());
        const job = take(client) ?? await new Promise((resolve) => {
            const entry = { client, give };
            const timer = setTimeout(give, holdMs, null);
            function give(task) {
                clearTimeout(timer);
                waiting.delete(entry);
                resolve(task);
            }
            waiting.add(entry);
            signal?.addEventListener('abort', () => give(null), { once: true });
        });
        seen.set(client, Date.now());
        return { job };
    }

    // 이미 끝났거나 모르는 일의 결과는 무시한다. 사람 확인 탭이 끝났으면 그 사이트를 다시 읽는다.
    function finish({ id, client, ...result }) {
        for (const [host, item] of paused) if (item.id === id) paused.delete(host);
        const job = jobs.get(id);
        if (job && job.client === client) job.finish(result);
        return {};
    }

    return {
        next,
        finish,
        read: (url, selector) => ask('read', url, selector),
        login: (url, selector) => ask('login', url, selector),
    };
}
