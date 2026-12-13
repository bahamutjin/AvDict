import { execFileSync } from 'child_process';

// 在用户的 Chrome 中打开新标签页，读取 HTML 后关闭（仅 macOS）
// 出现 Cloudflare 人机验证时切换到前台，并发出通知，一直等待用户手动点击（最多 30 分钟，关闭标签页则跳过）
export const WAIT_LIMIT = 35 * 60 * 1000;   // 略长于脚本内的等待上限

const SCRIPT = `
on run argv
    set pageUrl to item 1 of argv
    set readySelector to item 2 of argv
    set stateJs to "document.documentElement.outerHTML.includes('_cf_chl_opt') ? 'challenge' : document.querySelector('" & readySelector & "') && document.readyState === 'complete' ? 'ready' : document.querySelector('iframe[src*=captcha], iframe[src*=cloudflare], .cf-turnstile') ? 'challenge' : 'other'"
    tell application "Google Chrome"
        if (count of windows) = 0 then make new window
        set w to front window
        set previousTab to active tab index of w
        set t to make new tab at end of tabs of w with properties {URL:pageUrl}
        set tabId to id of t
        try
            set html to ""
            set prompted to false
            set otherCount to 0
            set deadline to (current date) + 1800
            repeat while (current date) < deadline
                delay 1
                if (count of (tabs of w whose id is tabId)) = 0 then error "the tab was closed in Chrome"
                set pageState to "other"
                try
                    set pageState to execute t javascript stateJs
                on error message number code
                    if code is 12 then error message number code
                end try
                if pageState is "ready" then
                    set html to execute t javascript "document.documentElement.outerHTML"
                    exit repeat
                else if pageState is "challenge" then
                    set otherCount to 0
                    if not prompted then
                        repeat with i from 1 to count of tabs of w
                            if id of tab i of w is tabId then set active tab index of w to i
                        end repeat
                        set index of w to 1
                        activate
                        tell me to display notification "Chrome에 뜬 사람 확인을 눌러 주세요. 누를 때까지 기다립니다." with title "AvDict"
                        set prompted to true
                    end if
                else
                    set otherCount to otherCount + 1
                    if otherCount > 15 then error "page did not load in Chrome"
                end if
            end repeat
            if html is "" then error "human verification was not completed in Chrome"
        on error message number code
            try
                close t
                set active tab index of w to previousTab
            end try
            error message number code
        end try
        close t
        set active tab index of w to previousTab
        return html
    end tell
end run
`;

// readySelector：页面加载完成的标志元素，默认用于 JavLibrary
export function chromeArgs(url, readySelector = '#rightcolumn, #video_id') {
    return ['-e', SCRIPT, url, readySelector];
}

export function fetchHtmlWithChrome(url) {
    try {
        return execFileSync('osascript', chromeArgs(url), {
            timeout: WAIT_LIMIT,
            maxBuffer: 1024 * 1024 * 10,
            stdio: ['ignore', 'pipe', 'pipe'],
        }).toString();
    } catch (err) {
        throw new Error(err.stderr?.toString().trim() || err.code || 'osascript failed');
    }
}
