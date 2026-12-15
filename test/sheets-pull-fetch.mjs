// test/sheets-pull.test.js가 서버를 켤 때 --import로 넣는 가짜 구글 시트. 다른 주소는 원래 fetch로 보낸다.
// AVDICT_TEST_SHEET: hang(응답 없음), html(로그인 페이지처럼 HTML을 200으로 줌), sheet(배우 정보 시트를 줌)
const real = globalThis.fetch;
const reply = (body) => new Response(JSON.stringify({ ok: true, version: 3, url: 'https://docs.google.com/spreadsheets/d/test', ...body }));

globalThis.fetch = async (url, options = {}) => {
    if (!String(url).startsWith('https://script.google.com/')) return real(url, options);
    const mode = process.env.AVDICT_TEST_SHEET;
    if (mode === 'hang') return new Promise(() => {});
    if (mode === 'html') return new Response('<html>로그인</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    if (options.method === 'POST') return reply({ changed: 0 });
    return reply({ rows: [['ja', 'ko', 'sizes', '생년월일'], ['新人', '신인', '', '2000-01-01']] });
};
