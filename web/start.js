// start-web.cmd(맥은 start-web.command)가 실행한다. 서버를 켜고 Chrome으로 화면을 연다.
// 이미 켜져 있으면 그 서버와 서버를 띄운 창을 닫고 새로 켠다.
import { setTimeout as sleep } from 'timers/promises';
import { openPage, stopServer } from './platform.js';

const PORT = Number(process.env.PORT) || 4310;
const PAGE = `http://localhost:${PORT}/`;

// 'avdict', 'other'(다른 프로그램이 쓰는 중), 'off'
async function state() {
    try {
        const res = await fetch(PAGE, { signal: AbortSignal.timeout(3000) });
        return (await res.text()).includes('<title>AvDict') ? 'avdict' : 'other';
    } catch (err) {
        return err.cause?.code === 'ECONNREFUSED' || err.cause?.errors?.every(e => e.code === 'ECONNREFUSED') ? 'off' : 'other';
    }
}

// 사이트 조회에 Chrome이 필요하므로 Chrome으로 연다(web/platform.js).
function showPage() {
    if (process.env.AVDICT_NO_BROWSER) return;
    openPage(PAGE, () => console.log(`브라우저에서 ${PAGE} 를 여세요.`));
}

const now = await state();
if (now === 'other') {
    console.error(`${PORT}번 포트를 다른 프로그램이 쓰고 있어 AvDict를 켤 수 없습니다.`);
    process.exitCode = 1;
} else {
    if (now === 'avdict') {
        console.log('이미 켜져 있던 AvDict를 끄고 새로 켭니다.');
        await stopServer(PORT);
        for (let i = 0; i < 40 && await state() !== 'off'; i++) await sleep(250);
        if (await state() !== 'off') {
            console.error('이미 켜져 있던 AvDict를 끄지 못했습니다. 그 창을 직접 닫고 다시 실행하세요.');
            process.exit(1);
        }
    }
    await import('./server.js');
    for (let i = 0; i < 20 && await state() !== 'avdict'; i++) await sleep(250);
    console.log('이 창을 닫으면 AvDict가 꺼집니다.');
    showPage();
}
