// AvDict 서버에 페이지 읽기를 부탁하고 HTML을 stdout으로 낸다.
// 사용법: node lib/chrome-page.js <URL> <준비 요소 선택자>
// 사람 확인을 오래 기다릴 수 있어, 5분에서 끊기는 fetch 대신 http를 쓴다.
import { request } from 'http';

const port = Number(process.env.AVDICT_PORT) || 4310;
const [url, selector] = process.argv.slice(2);

function fail(message) {
    process.stderr.write(message);
    process.exitCode = 1;
}

const req = request({ host: '127.0.0.1', port, path: '/ext/read', method: 'POST', headers: { 'Content-Type': 'application/json' } }, async (res) => {
    try {
        let text = '';
        for await (const chunk of res.setEncoding('utf-8')) text += chunk;
        const { html, error } = JSON.parse(text);
        if (error) fail(error);
        else process.stdout.write(html);
    } catch (err) {
        fail(`AvDict 서버의 응답을 읽지 못했습니다(${err.message}).`);
    }
});
req.on('error', () => fail('AvDict 서버가 꺼져 있어 Chrome으로 조회할 수 없습니다.'));
req.end(JSON.stringify({ url, selector }));
