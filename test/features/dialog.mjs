// 폴더 선택 창을 찾고 누른다.
import { spawn } from 'child_process';

const TITLE = '품번 폴더가 들어 있는 상위 폴더를 선택하세요';
const CODE = `using System;using System.Text;using System.Runtime.InteropServices;
public static class Dialogs {
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static string Find(int button) {
    int count = 0; bool top = true;
    EnumWindows((h, l) => {
      var text = new StringBuilder(200); GetWindowText(h, text, 200);
      if (text.ToString() != "${TITLE}" || !IsWindowVisible(h)) return true;
      count++; top &= (GetWindowLong(h, -20) & 8) != 0;
      if (button > 0) PostMessage(h, 0x111, (IntPtr)button, IntPtr.Zero);
      return true; }, IntPtr.Zero);
    return count + "," + top;
  }
}`;

// 맥은 선택 창을 찾지 못하므로 null을 준다(폴더 선택 시험을 생략함).
export async function dialogs() {
    if (process.platform !== 'win32') return null;
    const shell = spawn('powershell', ['-NoProfile', '-Command', '-'], { stdio: ['pipe', 'pipe', 'inherit'] });
    let text = '', done;
    shell.stdout.setEncoding('utf8').on('data', (data) => {
        text += data;
        if (!text.includes('##')) return;
        const answer = text.replace('##', '').trim();
        text = '';
        done(answer);
    });
    const run = (line) => new Promise((resolve) => { done = resolve; shell.stdin.write(`${line}; '##'\n`); });
    await run(`Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(CODE).toString('base64')}')))`);
    const find = async (button = 0) => {
        const [count, top] = (await run(`[Dialogs]::Find(${button})`)).split(',');
        return { count: Number(count), top: top === 'True' };
    };
    return { count: async () => (await find()).count, top: async () => (await find()).top, ok: () => find(1), cancel: () => find(2), close: () => shell.kill() };
}
