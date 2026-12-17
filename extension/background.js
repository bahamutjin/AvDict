// AvDict 서버(127.0.0.1:4310)가 부탁한 페이지를 새 탭에서 열어 읽고 돌려준다.
// 사람 확인과 로그인은 사용자가 직접 한다. 자동으로 누르거나 입력하지 않는다.
const SERVER = 'http://127.0.0.1:4310/ext/';
const { version } = chrome.runtime.getManifest();
const client = crypto.randomUUID();

const LOGIN_LIMIT = 4 * 60 * 1000;
const LOAD_TRIES = 30;   // 뒤쪽 탭에서는 광고가 많은 사이트가 다 열리는 데 15초쯤 걸린다.

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function post(path, body) {
    const res = await fetch(SERVER + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client, version, ...body }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

// 페이지 안에서 실행된다. 차단 화면에도 준비 요소가 있을 수 있어 먼저 확인한다.
function readState(selector, withHtml) {
    const html = document.documentElement.outerHTML;
    const status = performance.getEntriesByType('navigation')[0]?.responseStatus;
    if (html.includes('_cf_chl_opt')) return { state: 'challenge' };
    if (status === 451 || document.querySelector('#cf-error-details')) return { state: 'blocked', status };
    if (document.querySelector(selector) && document.readyState === 'complete') return { state: 'ready', html: withHtml ? html : '' };
    if (document.querySelector('iframe[src*=captcha], iframe[src*=cloudflare], .cf-turnstile')) return { state: 'challenge' };
    return { state: 'other', title: document.title };
}

async function openTab(url, active) {
    // 열린 창이 없으면 탭을 만들 수 없다.
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    if (!windows.length) return (await chrome.windows.create({ url, focused: active })).tabs[0];
    return chrome.tabs.create({ url, active });
}

async function show(tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true, drawAttention: true });
}

// challengeMs: 사람 확인을 기다리는 시간. 서버가 요일과 시각을 보고 정한다(web/wait-limit.js).
async function work({ kind, url, selector, challengeMs }) {
    const isLogin = kind === 'login';
    const tab = await openTab(url, isLogin);
    if (isLogin) await show(tab);
    const deadline = Date.now() + (isLogin ? LOGIN_LIMIT : challengeMs);
    let shown = isLogin;
    let others = 0;
    let keep = false;
    try {
        while (Date.now() < deadline) {
            await sleep(1000);
            if (!await chrome.tabs.get(tab.id).catch(() => null)) return { error: 'closed' };
            // 페이지가 넘어가는 중이거나 Chrome 오류 화면이면 실행할 수 없다.
            const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readState, args: [selector, !isLogin] }).catch(() => []);
            const page = frame?.result ?? { state: 'other' };
            if (page.state === 'ready') return { html: page.html };
            if (page.state === 'blocked') return { error: 'blocked', status: page.status };
            if (isLogin) continue;
            if (page.state === 'challenge') {
                others = 0;
                if (!shown) await show(tab);
                shown = true;
            } else if (++others > LOAD_TRIES) {
                return { error: 'load', title: page.title };
            }
        }
        keep = isLogin;   // 로그인 중인 탭은 남겨 두어 이어서 할 수 있게 한다.
        return { error: isLogin ? 'timeout' : 'challenge' };
    } finally {
        if (!keep) await chrome.tabs.remove(tab.id).catch(() => {});
    }
}

async function run(job) {
    const result = await work(job).catch(err => ({ error: err.message }));
    await post('result', { id: job.id, ...result }).catch(err => console.error(err));
}

let connected = false;
async function connect() {
    if (connected) return;
    connected = true;
    try {
        for (;;) {
            const { job } = await post('next');
            if (job) run(job);   // 사람 확인을 기다리는 동안에도 다른 일을 받는다.
            await chrome.runtime.getPlatformInfo();   // 확장 API를 부르지 않으면 30초 뒤에 꺼진다.
        }
    } catch {
        // 서버가 꺼져 있다. 알람이나 AvDict 화면이 깨우면 다시 연결한다.
    } finally {
        connected = false;
    }
}

chrome.alarms.create('connect', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onMessage.addListener(() => { connect(); });
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();
