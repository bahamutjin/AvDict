import { readFileSync } from 'fs';

// 로그인 URL만 둔다. 아이디와 비밀번호는 Chrome 비밀번호 관리자가 채우고 보안문자는 사용자가 입력한다.
export const SITES = JSON.parse(readFileSync(new URL('./sites.json', import.meta.url), 'utf-8'));

export class LoginRequired extends Error {
    constructor(site) {
        super(`${SITES[site].name} 로그인이 필요합니다.`);
        this.site = site;
    }
}

// 로그인 탭을 앞으로 띄우고 완료될 때까지 최대 4분 기다린 뒤 탭을 닫는다.
const SCRIPT = `
on run argv
    set checkJs to item 2 of argv
    tell application "Google Chrome"
        if (count of windows) = 0 then make new window
        set w to front window
        set previousTab to active tab index of w
        set t to make new tab at end of tabs of w with properties {URL:item 1 of argv}
        set tabId to id of t
        set prompted to false
        set deadline to (current date) + 240
        repeat while (current date) < deadline
            delay 1
            if (count of (tabs of w whose id is tabId)) = 0 then error "LOGIN_CLOSED"
            set pageState to "loading"
            try
                set pageState to execute t javascript checkJs
            on error message number code
                if code is 12 then
                    close t
                    error message number code
                end if
            end try
            if pageState is "in" then
                close t
                set active tab index of w to previousTab
                return "ok"
            else if pageState is "out" and not prompted then
                activate
                set prompted to true
            end if
        end repeat
        error "LOGIN_TIMEOUT"
    end tell
end run
`;

export function loginArgs(site) {
    const { loginUrl, loggedInSelector } = SITES[site];
    const check = `document.readyState !== 'complete' ? 'loading' : document.querySelector(${JSON.stringify(loggedInSelector)}) ? 'in' : 'out'`;
    return ['-e', SCRIPT, loginUrl, check];
}

export async function waitForLogin(site, run) {
    if (!Object.hasOwn(SITES, site || '')) throw new Error('설정에 없는 사이트입니다.');
    const { code, stderr } = await run('osascript', loginArgs(site));
    if (code === 0) return { ok: true };
    const { name } = SITES[site];
    if (stderr.includes('LOGIN_CLOSED')) throw new Error(`${name} 로그인 창이 닫혀서 멈췄습니다.`);
    if (stderr.includes('LOGIN_TIMEOUT')) throw new Error(`${name} 로그인이 4분 안에 완료되지 않아 멈췄습니다. 열린 탭에서 로그인한 뒤 다시 시도하세요.`);
    throw new Error(`${name} 로그인 창을 열지 못했습니다. ${stderr.trim()}`);
}
