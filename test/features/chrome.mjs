// 임시 프로필의 Chrome을 DevTools로 조작한다.
import { spawn } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
const BROWSER = process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function chrome(port) {
  const dir = mkdtempSync(join(tmpdir(), 'avdict-ui-'));
  const p = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
  let t; for (let i = 0; i < 60 && !t; i++) { await sleep(250); t = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(x => x.type === 'page')).catch(() => null); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const wait = new Map(), logs = [];
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { wait.get(m.id)(m); wait.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') logs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Page.javascriptDialogOpening') logs.push('대화상자 ' + m.params.message); };
  const cmd = (method, params = {}) => new Promise((res, rej) => { wait.set(++id, m => m.error ? rej(new Error(m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id, method, params })); });
  await cmd('Page.enable'); await cmd('Runtime.enable');
  const js = async (expression) => { const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const until = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr).catch(() => false)) return Date.now() - t0; await sleep(100); } throw new Error('시간 초과: ' + expr + ' / 안내문: ' + await js(`document.getElementById('message')?.textContent`).catch(() => '?')); };
  const click = async (sel) => { const r = await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2,e.disabled]})()`); if (r[2]) throw new Error('잠긴 버튼 ' + sel); for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x: r[0], y: r[1], button: 'left', clickCount: 1 }); };
  return { cmd, js, until, click, logs, go: async url => { await cmd('Page.navigate', { url }); await sleep(800); }, shot: async f => writeFileSync(f, Buffer.from((await cmd('Page.captureScreenshot')).data, 'base64')), close: async () => { await cmd('Browser.close').catch(() => {}); await sleep(800); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch {} } };
}
