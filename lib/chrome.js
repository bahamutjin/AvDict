import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

// 사람 확인을 기다리는 시간(30분)보다 조금 길다.
export const WAIT_LIMIT = 35 * 60 * 1000;

const READER = fileURLToPath(new URL('./chrome-page.js', import.meta.url));

// AvDict 서버에 연결된 Chrome 확장 프로그램으로 페이지를 읽는다. 별도 프로세스가 기다리므로 동기로 쓸 수 있다.
// readySelector: 페이지가 준비됐음을 알리는 요소. 기본값은 JavLibrary용이다.
export function fetchHtmlWithChrome(url, readySelector = '#rightcolumn, #video_id') {
    try {
        return execFileSync(process.execPath, [READER, url, readySelector], {
            timeout: WAIT_LIMIT,
            maxBuffer: 1024 * 1024 * 20,
            stdio: ['ignore', 'pipe', 'pipe'],
        }).toString();
    } catch (err) {
        throw new Error(err.stderr?.toString().trim() || err.code || 'Chrome 조회 실패');
    }
}
